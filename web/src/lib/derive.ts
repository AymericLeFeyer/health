// Calculs dérivés côté interface : séries, séries de jours, IMC.
import type { Day } from '@shared/metrics';
import { mean, numbers } from '@shared/stats';

export const series = (days: Day[], key: string): (number | null)[] =>
  days.map((d) => { const v = (d as unknown as Record<string, unknown>)[key]; return typeof v === 'number' ? v : null; });

export const avgOf = (days: Day[], key: string): number | null => mean(numbers(series(days, key)));

/** Dernière valeur connue d'une mesure, avec sa date. */
export function latest(days: Day[], key: string): { value: number; date: string } | null {
  for (let i = days.length - 1; i >= 0; i--) {
    const v = (days[i] as unknown as Record<string, unknown>)[key];
    if (typeof v === 'number') return { value: v, date: days[i].date };
  }
  return null;
}

/** Plus longue série (et série en cours) de jours satisfaisant un critère, parmi les jours connus. */
export function streaks(days: Day[], test: (d: Day) => boolean | null): { current: number; best: number } {
  let cur = 0, best = 0;
  for (const d of days) {
    const t = test(d);
    if (t === null) continue;
    cur = t ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  return { current: cur, best };
}

export const bmi = (kg: number | null | undefined, cm: number | null | undefined) => (kg && cm ? kg / (cm / 100) ** 2 : null);
export function bmiLabel(v: number | null): { text: string; tone: string } {
  if (v === null) return { text: '—', tone: 'var(--muted)' };
  if (v < 18.5) return { text: 'insuffisance pondérale', tone: 'var(--warn)' };
  if (v < 25) return { text: 'corpulence normale', tone: 'var(--good)' };
  if (v < 30) return { text: 'surpoids', tone: 'var(--warn)' };
  return { text: 'obésité', tone: 'var(--bad)' };
}

const median = (xs: number[]) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

/**
 * Indice d'effort, de 0 à 100, rapporté à tes habitudes : 50 = une journée comme d'habitude.
 * Échelle logarithmique : faire le double de d'habitude donne ~87, la moitié ~13 ; au-delà, ça plafonne doucement vers 100.
 */
export const effortScore = (v: number, usual: number) =>
  Math.max(0, Math.min(100, Math.round(50 + 50 * Math.tanh(1.4 * Math.log(Math.max(v, 1e-3) / usual)))));

/** Points perdus par encas sur l'indice d'alimentation. */
export const SNACK_PENALTY = 10;

export type DayIndex = { index: number | null; usual: number | null };

/** Indices Pas, Dehors et Alimentation du jour `date`, comparés aux 30 jours d'avant (au même moment de la journée pour aujourd'hui). */
export function dayIndices(days: Day[], date: string | undefined, today: string | undefined, kcalGoal: number | null | undefined, nowHour = new Date().getHours()) {
  const none = { index: null, usual: null } as DayIndex;
  const at = date ? days.findIndex((d) => d.date === date) : -1;
  if (at < 0) return { steps: none, outside: none, food: none };
  const day = days[at], past = days.slice(Math.max(0, at - 30), at), live = date === today;
  // part de la journée « éveillée » écoulée (7 h → 22 h), pour juger une journée en cours
  const elapsed = live ? Math.min(1, Math.max(0.08, (nowHour + 1 - 7) / 15)) : 1;

  let steps = none;
  if (day.steps != null) {
    const upTo = (d: Day) => (d.steps_hourly ? d.steps_hourly.slice(0, nowHour + 1).reduce((a, b) => a + b, 0) : null);
    const usual = live && day.steps_hourly
      ? median(numbers(past.slice(-14).map(upTo)).filter((x) => x > 0))
      : median(numbers(past.filter((d) => d.has_ring).map((d) => d.steps)).filter((x) => x > 0));
    const ref = usual === null ? null : live && !day.steps_hourly ? usual * elapsed : usual;
    steps = { index: ref ? effortScore(day.steps, Math.max(300, ref)) : null, usual: ref };
  }

  let outside = none;
  if (day.outside_min != null) {
    const usual = median(numbers(past.map((d) => d.outside_min)));
    const ref = usual === null ? null : usual * elapsed;
    outside = { index: ref === null ? null : effortScore(day.outside_min, Math.max(10 * elapsed, ref)), usual: ref };
  }

  // alimentation : l'écart à l'objectif kcal (à défaut, à ta journée habituelle), comparé à ton écart habituel
  // (plus proche que d'habitude = plus haut), puis −10 points par encas
  let food = none;
  if (day.kcal_total != null) {
    const ref = kcalGoal || median(numbers(past.map((d) => d.kcal_total)));
    if (ref) {
      const gap = (k: number) => Math.abs(k - ref);
      const usualGap = median(numbers(past.map((d) => d.kcal_total)).map(gap)) ?? ref * 0.1;
      const base = effortScore(Math.max(ref * 0.08, usualGap), Math.max(ref * 0.03, gap(day.kcal_total)));
      food = { index: Math.max(0, base - SNACK_PENALTY * (day.snacks ?? 0)), usual: ref };
    }
  }
  return { steps, outside, food };
}
