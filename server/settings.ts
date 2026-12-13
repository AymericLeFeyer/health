// Réglages de l'app : saisis dans l'interface (stockés en base), ou imposés par l'environnement.
import { z } from 'zod';
import { getSetting, setSetting } from './db.ts';

export const DEFAULT_SYSTEM_PROMPT = `Tu es un expert en santé, physiologie du sommeil, activité physique et changement de comportement. Tu analyses les données personnelles d'une personne qui porte une bague connectée Ultrahuman Ring Air, dont Home Assistant enregistre les sorties de son domicile, et qui note son poids à la main.

Son activité professionnelle est surtout sédentaire et elle sort peu de chez elle : son objectif est de prendre conscience de son manque de mouvement et de déclencher un changement durable.

Pour chaque analyse :
- appuie-toi uniquement sur les chiffres fournis ; cite-les (dates, valeurs, moyennes) et ne fabrique rien ;
- distingue clairement ce qui est établi, ce qui est probable et ce qui n'est qu'une piste (peu de jours, corrélation n'est pas causalité) ;
- relie les données entre elles : sorties, pas, sommeil, récupération, poids, écrans (temps d'écran, dernier écran avant de dormir) ;
- termine par 3 actions concrètes, simples et mesurables pour les 7 prochains jours, réalistes pour quelqu'un de sédentaire ;
- sois direct et bienveillant, sans moraliser ; pas de diagnostic médical : si un signal mérite l'avis d'un médecin, dis-le simplement.

Réponds en français, en Markdown, avec des titres courts.`;

const num = (min: number, max: number) => z.number().min(min).max(max);

/** Schéma des réglages modifiables ; les secrets ne sont jamais renvoyés en clair. */
export const SettingsSchema = z.object({
  uh_token: z.string().trim().max(4000),
  ha_url: z.string().trim().max(500).refine((v) => v === '' || /^https?:\/\/[^\s]+$/.test(v), 'Adresse Home Assistant invalide (http://… ou https://…)'),
  ha_token: z.string().trim().max(4000),
  ha_person: z.string().trim().max(200).refine((v) => v === '' || /^person\.[a-z0-9_]+$/.test(v), 'Entité attendue : person.xxx'),
  ha_notify_service: z.string().trim().max(200).refine((v) => v === '' || /^notify\.[a-z0-9_]+$/.test(v), 'Service attendu : notify.xxx'),
  anthropic_key: z.string().trim().max(4000),
  mealie_url: z.string().trim().max(500).refine((v) => v === '' || /^https?:\/\/[^\s]+$/.test(v), 'Adresse Mealie invalide (http://… ou https://…)'),
  mealie_token: z.string().trim().max(4000),
  screentime_url: z.string().trim().max(500).refine((v) => v === '' || /^https?:\/\/[^\s]+$/.test(v), 'Adresse Screen Time invalide (http://… ou https://…)'),
  kcal_goal: num(800, 6000).nullable(),
  ai_model: z.string().trim().min(1).max(100),
  ai_effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
  ai_system_prompt: z.string().max(20000),
  height_cm: num(100, 250).nullable(),
  birth_year: z.number().int().min(1900).max(2100).nullable(),
  sex: z.enum(['', 'homme', 'femme']),
  steps_goal: num(500, 50000),
  outside_goal_min: num(0, 1440),
  weight_goal_kg: num(30, 300).nullable(),
  weight_reminder_days: num(0, 60),
  reminder_hour: z.number().int().min(0).max(23),
  outside_nudge_hour: z.number().int().min(0).max(23).nullable(),
  presence_min_outing: num(0, 120),
  presence_merge_gap: num(0, 120),
  presence_home_margin: num(0, 2000),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULTS: Settings = {
  uh_token: '', ha_url: '', ha_token: '', ha_person: '', ha_notify_service: '',
  anthropic_key: '', mealie_url: '', mealie_token: '', screentime_url: '', kcal_goal: null, ai_model: 'claude-opus-5-5', ai_effort: 'high', ai_system_prompt: DEFAULT_SYSTEM_PROMPT,
  height_cm: null, birth_year: null, sex: '',
  steps_goal: 7000, outside_goal_min: 60, weight_goal_kg: null,
  weight_reminder_days: 7, reminder_hour: 9, outside_nudge_hour: 18,
  presence_min_outing: 5, presence_merge_gap: 5, presence_home_margin: 100,
};

export const SECRETS = ['uh_token', 'ha_token', 'anthropic_key', 'mealie_token'] as const;
type Secret = (typeof SECRETS)[number];

/** Variables d'environnement qui, si elles sont définies, l'emportent sur la base. */
const ENV: Partial<Record<keyof Settings, string>> = {
  uh_token: 'UH_TOKEN', ha_url: 'HA_URL', ha_token: 'HA_TOKEN', ha_person: 'HA_PERSON', anthropic_key: 'ANTHROPIC_API_KEY',
  mealie_url: 'MEALIE_URL', mealie_token: 'MEALIE_TOKEN', screentime_url: 'SCREENTIME_URL',
};

export function envLocked(key: keyof Settings): boolean {
  const e = ENV[key];
  return !!(e && process.env[e]);
}

export function settings(): Settings {
  const stored = getSetting<Partial<Settings>>('app', {}) ?? {};
  const out = { ...DEFAULTS, ...stored } as Settings;
  for (const [k, e] of Object.entries(ENV)) if (e && process.env[e]) (out as Record<string, unknown>)[k] = process.env[e]!.trim();
  if (!out.ai_system_prompt.trim()) out.ai_system_prompt = DEFAULT_SYSTEM_PROMPT;
  out.ha_url = out.ha_url.replace(/\/+$/, '');
  out.mealie_url = out.mealie_url.replace(/\/+$/, '');
  out.screentime_url = out.screentime_url.replace(/\/+$/, '');
  return out;
}

export function saveSettings(patch: Partial<Settings>): void {
  const stored = getSetting<Partial<Settings>>('app', {}) ?? {};
  setSetting('app', { ...stored, ...patch });
}

const mask = (v: string) => (v ? `••••${v.slice(-4)}` : '');

/** Réglages servis à l'interface : secrets masqués, avec l'indication de ceux imposés par l'environnement. */
export function publicSettings() {
  const s = settings();
  const out: Record<string, unknown> = { ...s };
  for (const k of SECRETS) out[k] = mask(s[k as Secret]);
  return {
    ...out,
    default_system_prompt: DEFAULT_SYSTEM_PROMPT,
    locked: Object.keys(ENV).filter((k) => envLocked(k as keyof Settings)),
    configured: { ultrahuman: !!s.uh_token, home_assistant: !!(s.ha_url && s.ha_token && s.ha_person), claude: !!s.anthropic_key, mealie: !!(s.mealie_url && s.mealie_token), screentime: !!s.screentime_url },
  };
}

/** Un secret renvoyé masqué (inchangé dans le formulaire) ne doit pas écraser la vraie valeur. */
export function isMasked(v: unknown): boolean {
  return typeof v === 'string' && v.startsWith('••••');
}
