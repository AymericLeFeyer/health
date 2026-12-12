// Alimentation × nuit suivante : comparaisons simples, lisibles sur une tuile.
import type { Day } from '@shared/metrics';
import { nextNightSplit } from '@shared/food';
import { mean, numbers } from '@shared/stats';

export interface Effect {
  key: string;
  label: string;
  hint: string;
  with: number | null;
  without: number | null;
  withN: number;
  withoutN: number;
  /** Écart « avec − sans », null si un des deux groupes a moins de 2 nuits. */
  delta: number | null;
}

const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const flag = (v: number | null | undefined, above = 0): boolean | null => (v === null || v === undefined ? null : v > above);

/** Habitudes testées : chacune compare la nuit qui suit les jours « avec » et les jours « sans ». */
export function sleepEffects(days: Day[], target: keyof Day = 'sleep_score', kcalGoal?: number | null): Effect[] {
  const kcalRef = kcalGoal ?? median(numbers(days.map((d) => d.kcal_total)));
  const dinnerRef = median(numbers(days.map((d) => d.dinner_kcal)));
  const tests: [string, string, string, (d: Day) => boolean | null][] = [
    ['caffeine_late', 'Caféine après 14 h', 'Holy Energy, cola… pris l’après-midi ou le soir', (d) => flag(d.caffeine_late_mg)],
    ['late_snack', 'Grignotage après 21 h', 'un encas ou une boisson sucrée tard le soir', (d) => flag(d.kcal_late)],
    ['soda', 'Soda dans la journée', 'au moins un soda, sucré ou zéro', (d) => flag(d.sodas)],
    ['big_day', kcalGoal ? 'Au-dessus de l’objectif kcal' : 'Journée plus copieuse que d’habitude', kcalGoal ? `plus de ${kcalGoal} kcal` : 'plus de kcal que la médiane de la période', (d) => (kcalRef === null ? null : flag(d.kcal_total, kcalRef))],
    ['big_dinner', 'Dîner copieux', 'dîner au-dessus de la médiane de la période', (d) => (dinnerRef === null ? null : flag(d.dinner_kcal, dinnerRef))],
  ];
  return tests.map(([key, label, hint, test]) => {
    const r = nextNightSplit(days, test, (d) => d[target] as number | null | undefined);
    const w = mean(r.with), wo = mean(r.without);
    return { key, label, hint, with: w, without: wo, withN: r.with.length, withoutN: r.without.length, delta: r.with.length >= 2 && r.without.length >= 2 && w !== null && wo !== null ? w - wo : null };
  });
}

/** Heure actuelle, « 16:30 ». */
export const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
