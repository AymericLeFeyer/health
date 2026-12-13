// Catalogue des mesures suivies : type des données d'un jour et description de chaque indicateur.
import type { FoodDay } from './food.ts';
import type { ScreenFields } from './screen.ts';

/** Mesures extraites de la bague pour une journée locale. Le sommeil d'un jour J est la nuit de J-1 à J. */
export interface RingDay {
  steps: number | null;
  movement_index: number | null;
  recovery_index: number | null;
  active_minutes: number | null;
  inactive_minutes: number | null;
  vo2_max: number | null;
  hr_avg: number | null;
  /** Dernière mesure de FC de la journée et son horodatage (secondes epoch). */
  hr_last: number | null;
  hr_last_at: number | null;
  hr_min: number | null;
  hr_max: number | null;
  /** FC moyenne par heure locale (24 cases, null sans mesure). */
  hr_hourly: (number | null)[] | null;
  /** VFC moyenne par heure locale (24 cases, null sans mesure). */
  hrv_hourly: (number | null)[] | null;
  /** Minutes actives sur les 7 derniers jours (cumul Ultrahuman). */
  weekly_active_minutes: number | null;
  /** Vivacité matinale : minutes pour être pleinement réveillé. */
  alertness_min: number | null;
  hrv_avg: number | null;
  rhr: number | null;
  spo2: number | null;
  skin_temp: number | null;
  sleep_score: number | null;
  sleep_total_min: number | null;
  sleep_in_bed_min: number | null;
  sleep_efficiency: number | null;
  sleep_deep_min: number | null;
  sleep_rem_min: number | null;
  sleep_light_min: number | null;
  sleep_awake_min: number | null;
  sleep_restorative_pct: number | null;
  sleep_hrv: number | null;
  sleep_rhr: number | null;
  sleep_cycles: number | null;
  sleep_tosses: number | null;
  sleep_temp_dev: number | null;
  bedtime_start: number | null; // secondes epoch
  bedtime_end: number | null;
  hr_drop_time: string | null;
  /** Pas par heure locale (24 cases). */
  steps_hourly: number[] | null;
  /** Hypnogramme : [début, fin, phase] en secondes epoch. */
  hypnogram: [number, number, string][] | null;
  /** Ce que la bague dit elle-même de la journée (états, badges, tendances). */
  insights: RingInsight[];
}

export interface RingInsight {
  area: 'sleep' | 'activity' | 'recovery';
  title: string;
  text: string;
  tone: 'good' | 'neutral' | 'warning' | 'bad';
}

export const emptyRingDay = (): RingDay => ({
  steps: null, movement_index: null, recovery_index: null, active_minutes: null, inactive_minutes: null, vo2_max: null,
  hr_avg: null, hr_last: null, hr_last_at: null, hr_min: null, hr_max: null, hr_hourly: null, hrv_hourly: null, weekly_active_minutes: null, alertness_min: null, hrv_avg: null, rhr: null, spo2: null, skin_temp: null, sleep_score: null, sleep_total_min: null,
  sleep_in_bed_min: null, sleep_efficiency: null, sleep_deep_min: null, sleep_rem_min: null, sleep_light_min: null,
  sleep_awake_min: null, sleep_restorative_pct: null, sleep_hrv: null, sleep_rhr: null, sleep_cycles: null,
  sleep_tosses: null, sleep_temp_dev: null, bedtime_start: null, bedtime_end: null, hr_drop_time: null,
  steps_hourly: null, hypnogram: null, insights: [],
});

/** Une journée complète telle que servie à l'interface. */
export interface Day extends Partial<RingDay>, Partial<FoodDay>, Partial<ScreenFields> {
  date: string;
  has_ring: boolean;
  outside_min: number | null;
  outings: number | null;
  segments: { start: number; end: number; zone: string | null }[];
  weight: number | null; // pesée du jour, si saisie
  bedtime_hour: number | null; // heure locale du coucher (ex. 23.5, ou 24.75 pour 0h45)
  wake_hour: number | null;
}

export type Category = 'activité' | 'sommeil' | 'récupération' | 'sorties' | 'corps' | 'alimentation' | 'écrans';

export interface MetricDef {
  key: string;
  label: string;
  short?: string;
  unit: string;
  category: Category;
  /** Sens souhaitable : plus c'est haut, mieux c'est (1), l'inverse (-1), neutre (0). */
  better: 1 | -1 | 0;
  digits?: number;
  /** Durée en minutes : affichée en « 7 h 32 ». */
  duration?: boolean;
  /** Horaire en heure décimale : affichée en « 23:40 ». */
  clock?: boolean;
  help?: string;
}

export const METRICS: MetricDef[] = [
  { key: 'steps', label: 'Pas', unit: 'pas', category: 'activité', better: 1 },
  { key: 'movement_index', label: 'Indice de mouvement', short: 'Mouvement', unit: '/100', category: 'activité', better: 1, help: 'Score Ultrahuman : régularité du mouvement sur la journée.' },
  { key: 'active_minutes', label: 'Minutes actives', unit: 'min', category: 'activité', better: 1 },
  { key: 'inactive_minutes', label: 'Temps inactif', unit: 'min', category: 'activité', better: -1, duration: true },
  { key: 'weekly_active_minutes', label: 'Minutes actives sur 7 jours', short: 'Actives 7 j', unit: 'min', category: 'activité', better: 1, help: 'Cumul Ultrahuman ; l’OMS conseille 150 min par semaine.' },
  { key: 'vo2_max', label: 'VO2 max', unit: 'ml/kg/min', category: 'activité', better: 1 },
  { key: 'outside_min', label: 'Temps dehors', short: 'Dehors', unit: 'min', category: 'sorties', better: 1, duration: true },
  { key: 'outings', label: 'Sorties', unit: '', category: 'sorties', better: 1 },
  { key: 'recovery_index', label: 'Indice de récupération', short: 'Récupération', unit: '/100', category: 'récupération', better: 1 },
  { key: 'hrv_avg', label: 'VFC moyenne', unit: 'ms', category: 'récupération', better: 1, help: 'Variabilité de la fréquence cardiaque sur la journée.' },
  { key: 'rhr', label: 'FC au repos', unit: 'bpm', category: 'récupération', better: -1 },
  { key: 'hr_avg', label: 'FC moyenne', unit: 'bpm', category: 'récupération', better: 0 },
  { key: 'hr_min', label: 'FC minimale', unit: 'bpm', category: 'récupération', better: -1 },
  { key: 'hr_max', label: 'FC maximale', unit: 'bpm', category: 'récupération', better: 0 },
  { key: 'spo2', label: 'SpO2', unit: '%', category: 'récupération', better: 1 },
  { key: 'skin_temp', label: 'Température cutanée', unit: '°C', category: 'récupération', better: 0, digits: 1 },
  { key: 'sleep_score', label: 'Score de sommeil', short: 'Sommeil', unit: '/100', category: 'sommeil', better: 1 },
  { key: 'sleep_total_min', label: 'Durée de sommeil', unit: 'min', category: 'sommeil', better: 1, duration: true },
  { key: 'sleep_in_bed_min', label: 'Temps au lit', unit: 'min', category: 'sommeil', better: 0, duration: true },
  { key: 'sleep_efficiency', label: 'Efficacité du sommeil', unit: '%', category: 'sommeil', better: 1 },
  { key: 'sleep_deep_min', label: 'Sommeil profond', unit: 'min', category: 'sommeil', better: 1, duration: true },
  { key: 'sleep_rem_min', label: 'Sommeil paradoxal', unit: 'min', category: 'sommeil', better: 1, duration: true },
  { key: 'sleep_hrv', label: 'VFC nocturne', unit: 'ms', category: 'sommeil', better: 1 },
  { key: 'sleep_rhr', label: 'FC nocturne', unit: 'bpm', category: 'sommeil', better: -1 },
  { key: 'bedtime_hour', label: 'Heure du coucher', unit: '', category: 'sommeil', better: 0, clock: true },
  { key: 'wake_hour', label: 'Heure du lever', unit: '', category: 'sommeil', better: 0, clock: true },
  { key: 'screen_off_hour', label: 'Extinction des écrans', short: 'Écrans off', unit: '', category: 'sommeil', better: 0, clock: true, help: 'Dernier écran avant la nuit (Screen Time : iPhone, iPad, Mac, console, Plex).' },
  { key: 'screen_to_sleep_min', label: 'Sans écran avant de dormir', short: 'Écran → sommeil', unit: 'min', category: 'sommeil', better: 1, duration: true, help: 'Du dernier écran à l’endormissement mesuré par la bague.' },
  { key: 'screen_min', label: 'Temps d’écran', short: 'Écrans', unit: 'min', category: 'écrans', better: -1, duration: true, help: 'Tous appareils confondus, sans double compte (Screen Time).' },
  { key: 'weight', label: 'Poids', unit: 'kg', category: 'corps', better: 0, digits: 1 },
  { key: 'kcal_total', label: 'Calories', short: 'Kcal', unit: 'kcal', category: 'alimentation', better: 0, help: 'Estimation : repas planifiés dans Bonap (taille de portion comprise) + encas et boissons.' },
  { key: 'kcal_extra', label: 'Kcal hors repas', short: 'Encas', unit: 'kcal', category: 'alimentation', better: -1 },
  { key: 'kcal_late', label: 'Grignotage après 21 h', short: 'Grignotage tard', unit: 'kcal', category: 'alimentation', better: -1 },
  { key: 'dinner_kcal', label: 'Kcal du dîner', short: 'Dîner', unit: 'kcal', category: 'alimentation', better: 0 },
  { key: 'caffeine_mg', label: 'Caféine', unit: 'mg', category: 'alimentation', better: 0 },
  { key: 'caffeine_late_mg', label: 'Caféine après 14 h', short: 'Caféine tard', unit: 'mg', category: 'alimentation', better: -1 },
  { key: 'sodas', label: 'Sodas', unit: '', category: 'alimentation', better: -1 },
  { key: 'snacks', label: 'Encas', unit: '', category: 'alimentation', better: -1 },
];

export const METRIC = Object.fromEntries(METRICS.map((m) => [m.key, m])) as Record<string, MetricDef>;

export function formatDuration(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min)) return '—';
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

export function formatClock(h: number | null | undefined): string {
  if (h === null || h === undefined || !Number.isFinite(h)) return '—';
  const total = Math.round(((h % 24) + 24) % 24 * 60);
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function formatMetric(key: string, v: number | null | undefined, withUnit = true): string {
  const def = METRIC[key];
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  if (def?.duration) return formatDuration(v);
  if (def?.clock) return formatClock(v);
  const s = v.toLocaleString('fr-FR', { maximumFractionDigits: def?.digits ?? 0, minimumFractionDigits: def?.digits ?? 0 });
  return withUnit && def?.unit ? `${s} ${def.unit}`.replace(' /100', '/100') : s;
}
