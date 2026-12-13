// Temps d'écran (app Screen Time) : catégories, et le lien avec la nuit mesurée par la bague.
import { localHour } from './time.ts';

/** Noms des catégories de Screen Time. */
export const SCREEN_CATEGORIES: Record<string, string> = {
  travail: 'Travail', jeu: 'Jeu', divertissement: 'Divertissement', social: 'Réseaux sociaux',
  communication: 'Communication', utilitaire: 'Utilitaires', aucune: 'Non classé',
};

/** Ce que Health garde d'une journée de Screen Time. */
export interface ScreenDay {
  date: string;
  total_min: number;
  by_category: Record<string, number>; // minutes
  /** Extinction des écrans pour la nuit qui commence le soir de `date` (ms epoch), et premier écran ensuite. */
  night_off: number | null;
  night_on: number | null;
}

/** Champs ajoutés à une journée de Health. */
export interface ScreenFields {
  /** Temps d'écran de la journée (minutes, tous appareils, sans double compte). */
  screen_min: number | null;
  screen_by_category: Record<string, number> | null;
  /** Dernier écran avant la nuit qui se termine ce jour-là, en heure locale (24.5 = 0 h 30). */
  screen_off_hour: number | null;
  /** Heure locale de l'endormissement (premier sommeil sur l'hypnogramme, sinon le coucher). */
  sleep_onset_hour: number | null;
  /** Minutes entre la fin des écrans et l'endormissement (négatif : écran encore allumé après). */
  screen_to_sleep_min: number | null;
}

/** Heure du soir « continue » : 0 h 45 → 24.75, pour garder l'ordre des horaires de coucher. */
export const eveningHour = (ms: number, tz: string) => { const h = localHour(ms, tz); return h < 15 ? h + 24 : h; };

/** Endormissement : début du premier segment de sommeil de l'hypnogramme, sinon le coucher (secondes epoch). */
export function sleepOnset(ring: { bedtime_start?: number | null; hypnogram?: [number, number, string][] | null } | undefined): number | null {
  const first = ring?.hypnogram?.find(([, , t]) => t !== 'awake');
  return first?.[0] ?? ring?.bedtime_start ?? null;
}

/**
 * Relie la nuit de Screen Time (soir de la veille) à la nuit de la bague (qui finit le jour J).
 * Une extinction après le réveil, ou plus de 10 h avant l'endormissement, est ignorée (données incomplètes).
 */
export function screenFields(day: ScreenDay | undefined, prev: ScreenDay | undefined,
  ring: { bedtime_start?: number | null; bedtime_end?: number | null; hypnogram?: [number, number, string][] | null } | undefined, tz: string): ScreenFields {
  const onset = sleepOnset(ring);
  let off = prev?.night_off ?? null;
  if (off !== null && ring?.bedtime_end && off > ring.bedtime_end * 1000) off = null;
  let gap = off !== null && onset !== null ? Math.round((onset * 1000 - off) / 60_000) : null;
  if (gap !== null && gap > 600) { off = null; gap = null; }
  return {
    screen_min: day ? day.total_min : null,
    screen_by_category: day ? day.by_category : null,
    screen_off_hour: off !== null ? eveningHour(off, tz) : null,
    sleep_onset_hour: onset !== null ? eveningHour(onset * 1000, tz) : null,
    screen_to_sleep_min: gap,
  };
}

/** « 1 h 10 avant de dormir », « écran jusqu'à l'endormissement ». */
export function screenGapText(min: number | null | undefined): string | null {
  if (min === null || min === undefined) return null;
  if (min <= 5) return 'écran jusqu’à l’endormissement';
  const m = Math.round(min);
  return `${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`} sans écran avant de dormir`;
}
