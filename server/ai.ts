// Analyses par Claude : contexte chiffré des derniers jours + prompt système réglable.
import Anthropic from '@anthropic-ai/sdk';
import type { ServerResponse } from 'node:http';
import { all, get, run } from './db.ts';
import { TZ } from './config.ts';
import { settings } from './settings.ts';
import { bmi, getDays, lastWeight, weights } from './days.ts';
import { HttpError } from './http.ts';
import { addDays, localDate } from '../shared/time.ts';
import { formatClock, type Day } from '../shared/metrics.ts';
import { mean, numbers } from '../shared/stats.ts';

const COLS: [keyof Day, string][] = [
  ['steps', 'pas'], ['movement_index', 'mouvement'], ['active_minutes', 'min_actives'], ['inactive_minutes', 'min_inactives'],
  ['outside_min', 'min_dehors'], ['outings', 'sorties'], ['recovery_index', 'récup'], ['hrv_avg', 'vfc'], ['rhr', 'fc_repos'],
  ['sleep_score', 'score_sommeil'], ['sleep_total_min', 'sommeil_min'], ['sleep_deep_min', 'profond_min'], ['sleep_rem_min', 'paradoxal_min'],
  ['sleep_efficiency', 'efficacité'], ['screen_off_hour', 'fin_écrans'], ['bedtime_hour', 'coucher'], ['sleep_onset_hour', 'endormi'],
  ['screen_to_sleep_min', 'sans_écran_avant_sommeil_min'], ['wake_hour', 'lever'], ['screen_min', 'écran_min'], ['weight', 'poids_kg'],
  ['kcal_total', 'kcal'], ['kcal_extra', 'kcal_hors_repas'], ['kcal_late', 'kcal_après_21h'], ['caffeine_mg', 'caféine_mg'],
  ['caffeine_late_mg', 'caféine_après_14h_mg'], ['sodas', 'sodas'], ['snacks', 'encas'],
];

const cell = (d: Day, k: keyof Day): string => {
  const v = d[k];
  if (v === null || v === undefined) return '';
  if (k === 'bedtime_hour' || k === 'wake_hour' || k === 'screen_off_hour' || k === 'sleep_onset_hour') return formatClock(v as number);
  return String(typeof v === 'number' ? Math.round(v * 10) / 10 : v);
};

/** Texte factuel donné à Claude : profil, tableau jour par jour, moyennes hebdomadaires, avis de la bague. */
export function buildContext(nDays: number): string {
  const s = settings();
  const today = localDate(Date.now(), TZ);
  const from = addDays(today, -(nDays - 1));
  const days = getDays(from, today).filter((d) => d.has_ring || d.outside_min !== null || d.weight !== null || d.kcal_extra != null || d.screen_min != null);
  const lw = lastWeight();
  const lines: string[] = [];
  lines.push(`Date du jour : ${today} (fuseau ${TZ}). Période analysée : ${from} → ${today} (${days.length} jours avec données).`);
  lines.push('');
  lines.push('## Profil');
  if (s.sex) lines.push(`- Sexe : ${s.sex}`);
  if (s.birth_year) lines.push(`- Âge : ~${Number(today.slice(0, 4)) - s.birth_year} ans`);
  if (s.height_cm) lines.push(`- Taille : ${s.height_cm} cm`);
  if (lw) lines.push(`- Dernier poids : ${lw.kg} kg le ${lw.date}${s.height_cm ? ` (IMC ${bmi(lw.kg, s.height_cm)})` : ''}`);
  if (s.weight_goal_kg) lines.push(`- Objectif de poids : ${s.weight_goal_kg} kg`);
  lines.push(`- Objectifs : ${s.steps_goal} pas/jour, ${s.outside_goal_min} min dehors/jour`);
  lines.push('');
  lines.push('## Notes de lecture');
  lines.push('- Le sommeil d\'une date J correspond à la nuit de J-1 à J (coucher la veille au soir).');
  lines.push('- « min_dehors » vient de la géolocalisation du téléphone (Home Assistant) : temps passé hors du domicile. Vide = pas de donnée.');
  lines.push('- La journée en cours est incomplète (pas, temps dehors).');
  lines.push('- mouvement et récup sont des indices Ultrahuman sur 100.');
  lines.push('- Écrans (app Screen Time : iPhone, iPad, Mac, PlayStation, Plex, sans double compte) : « écran_min » = temps d\'écran de la journée ; « fin_écrans » = dernier écran avant la nuit qui se termine à cette date, « endormi » = endormissement mesuré par la bague, « sans_écran_avant_sommeil_min » = écart entre les deux (≤ 5 : écran jusqu\'à l\'endormissement ; négatif : un écran est resté actif après l\'endormissement, vidéo qui tourne ou appareil resté allumé). Les données de l\'iPhone et de l\'iPad arrivent avec quelques heures de retard : la dernière nuit peut être incomplète.');
  lines.push('- kcal : estimation (repas planifiés avec leur taille de portion + encas et boissons saisis, valeurs génériques). Vide = rien de planifié ce jour-là. La nourriture d\'une date J joue sur le sommeil de J+1.');
  lines.push('');
  lines.push('## Données quotidiennes (CSV)');
  lines.push(['date', ...COLS.map((c) => c[1])].join(','));
  for (const d of days) lines.push([d.date, ...COLS.map(([k]) => cell(d, k))].join(','));

  // moyennes par semaine (lundi)
  const weeks = new Map<string, Day[]>();
  for (const d of days) {
    const dt = new Date(d.date + 'T00:00:00Z');
    const monday = addDays(d.date, -((dt.getUTCDay() + 6) % 7));
    (weeks.get(monday) ?? weeks.set(monday, []).get(monday)!).push(d);
  }
  if (weeks.size > 1) {
    lines.push('');
    lines.push('## Moyennes par semaine');
    lines.push('semaine,pas,min_dehors,jours_sans_sortie,score_sommeil,récup,écran_min,sans_écran_avant_sommeil_min');
    for (const [w, ds] of weeks) {
      const m = (k: keyof Day) => { const v = mean(numbers(ds.map((d) => d[k] as number))); return v === null ? '' : String(Math.round(v)); };
      const noOut = ds.filter((d) => d.outside_min === 0).length;
      lines.push([w, m('steps'), m('outside_min'), noOut, m('sleep_score'), m('recovery_index'), m('screen_min'), m('screen_to_sleep_min')].join(','));
    }
  }

  const wh = weights();
  if (wh.length > 1) {
    lines.push('');
    lines.push('## Historique du poids');
    for (const w of wh.slice(-20)) lines.push(`- ${w.date} : ${w.kg} kg${w.note ? ` (${w.note})` : ''}`);
  }

  const recent = days.filter((d) => d.insights?.length).slice(-3);
  if (recent.length) {
    lines.push('');
    lines.push('## Ce que la bague Ultrahuman indique (derniers jours)');
    for (const d of recent) lines.push(`- ${d.date} : ${d.insights!.map((i) => `${i.title} : ${i.text}`).join(' ; ')}`);
  }
  return lines.join('\n');
}

export const PRESETS = [
  { id: 'bilan', label: 'Bilan de la semaine', days: 7, question: 'Fais le bilan de ma dernière semaine : mouvement, sorties, sommeil, récupération. Qu\'est-ce qui a bien marché, qu\'est-ce qui coince ?' },
  { id: 'sedentarite', label: 'Ma sédentarité', days: 30, question: 'À quel point suis-je sédentaire ? Compare-moi à des repères concrets (pas, temps dehors, minutes actives) et montre-moi l\'écart sans édulcorer.' },
  { id: 'correlations', label: 'Liens entre mes données', days: 60, question: 'Quels liens vois-tu entre mes sorties, mes pas, mon sommeil et ma récupération ? Les jours où je sors, est-ce que je dors mieux ?' },
  { id: 'sommeil', label: 'Mon sommeil', days: 30, question: 'Analyse mon sommeil : régularité des horaires, durée, phases, récupération, et le temps entre mon dernier écran et l\'endormissement. Que puis-je améliorer ?' },
  { id: 'plan', label: 'Plan pour bouger', days: 14, question: 'Propose-moi un plan progressif sur 4 semaines pour bouger plus et sortir davantage, adapté à mon niveau actuel.' },
];

/** Lance une analyse et renvoie le texte au fil de l'eau ; l'analyse terminée est enregistrée. */
export async function streamAnalysis(res: ServerResponse, question: string, nDays: number): Promise<void> {
  const s = settings();
  if (!s.anthropic_key) throw new HttpError(400, 'Clé API Claude non configurée (Réglages)');
  const client = new Anthropic({ apiKey: s.anthropic_key });
  const context = buildContext(nDays);

  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  let text = '';
  try {
    const stream = client.beta.messages.stream({
      model: s.ai_model,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: s.ai_effort },
      system: [{ type: 'text', text: s.ai_system_prompt, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: `<donnees>\n${context}\n</donnees>\n\n${question}` }],
    });
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
        text += ev.delta.text;
        res.write(ev.delta.text);
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') {
      const note = '\n\n> Claude a refusé de répondre à cette demande.';
      text += note; res.write(note);
    } else if (final.stop_reason === 'max_tokens') {
      const note = '\n\n> Réponse tronquée (limite de longueur atteinte).';
      text += note; res.write(note);
    }
    if (text.trim()) {
      run('INSERT INTO analyses(created_at,question,days,model,response,input_tokens,output_tokens) VALUES(?,?,?,?,?,?,?)',
        Date.now(), question, nDays, final.model, text, final.usage.input_tokens, final.usage.output_tokens);
    }
  } catch (e) {
    let msg = (e as Error).message;
    if (e instanceof Anthropic.AuthenticationError) msg = 'Clé API Claude refusée.';
    else if (e instanceof Anthropic.RateLimitError) msg = 'Limite de requêtes Claude atteinte, réessaie dans un moment.';
    else if (e instanceof Anthropic.NotFoundError) msg = `Modèle inconnu : ${s.ai_model}`;
    else if (e instanceof Anthropic.APIError) msg = `Erreur Claude (${e.status ?? '?'}) : ${e.message}`;
    console.error('analyse:', msg);
    res.write(`\n\n> ⚠️ ${msg}`);
  } finally {
    res.end();
  }
}

export const analyses = () => all('SELECT id, created_at, question, days, model, response, input_tokens, output_tokens FROM analyses ORDER BY id DESC LIMIT 50');
export const deleteAnalysis = (id: number) => { if (!get('SELECT id FROM analyses WHERE id=?', id)) throw new HttpError(404, 'Introuvable'); run('DELETE FROM analyses WHERE id=?', id); };
