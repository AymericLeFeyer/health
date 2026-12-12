// Résumés en une phrase par module : ce qui se passe ce jour-là, comparé à tes habitudes,
// et ce que tes autres jours disent de l'effet sur la nuit suivante.
import type { Day } from '@shared/metrics';
import { formatClock, formatDuration } from '@shared/metrics';
import { caffeineAt, DEFAULT_BEDTIME, type Intake } from '@shared/food';
import { mean, numbers } from '@shared/stats';
import { addDays } from '@shared/time';
import type { Weight } from '@/lib/api';

export type Tone = 'good' | 'ok' | 'warn' | 'bad' | 'none';
export interface Insight {
  key: string;
  label: string;
  tone: Tone;
  headline: string;
  details: string[];
  evidence?: string | null;
}

const med = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const n0 = (v: number) => Math.round(v).toLocaleString('fr-FR');
const pts = (d: number) => `${Math.abs(d)} point${Math.abs(d) > 1 ? 's' : ''}`;
const nth = (n: number) => (n === 1 ? '1er' : `${n}e`);

/** Score de la nuit suivante, jours « avec » contre jours « sans ». */
export function nightSplit(history: Day[], test: (prev: Day, night: Day) => boolean | null) {
  const w: number[] = [], wo: number[] = [];
  for (let i = 0; i < history.length - 1; i++) {
    const n = history[i + 1];
    if (n.date !== addDays(history[i].date, 1) || typeof n.sleep_score !== 'number') continue;
    const t = test(history[i], n);
    if (t !== null) (t ? w : wo).push(n.sleep_score);
  }
  const mw = mean(w), mwo = mean(wo);
  return w.length >= 2 && wo.length >= 2 && mw !== null && mwo !== null ? { d: Math.round(mw - mwo), w: w.length, wo: wo.length } : null;
}

/** « Les jours où tu sors au moins 1 h, ta nuit suivante gagne 4 points en moyenne (12 jours avec, 9 sans). » */
function dayEvidence(history: Day[], test: (d: Day) => boolean | null, what: string): string | null {
  const s = nightSplit(history, (p) => test(p));
  if (!s) return null;
  const n = `(${s.w} jours avec, ${s.wo} sans)`;
  if (s.d === 0) return `Les jours où ${what}, ta nuit suivante ne change pas vraiment ${n}.`;
  return `Les jours où ${what}, ta nuit suivante ${s.d > 0 ? 'gagne' : 'perd'} ${pts(s.d)} en moyenne ${n}.`;
}

/** Jours consécutifs (en remontant depuis `date` inclus) où `test` est vrai. */
function runBack(history: Day[], date: string, test: (d: Day) => boolean | null): number {
  let n = 0;
  for (let d = date; ; d = addDays(d, -1)) {
    const x = history.find((h) => h.date === d);
    if (!x || test(x) !== true) return n;
    n++;
  }
}

// ── Activité ─────────────────────────────────────────────
export function activityInsight(day: Day | undefined, history: Day[], goal: number, today: string, nowHour = new Date().getHours()): Insight {
  const base = { key: 'activity', label: 'Activité' };
  if (!day?.has_ring || day.steps == null) return { ...base, tone: 'none', headline: 'Pas de données de la bague ce jour-là.', details: [] };
  const past = history.filter((d) => d.date < day.date && d.date >= addDays(day.date, -30) && d.has_ring && d.steps != null);
  const usual = med(numbers(past.map((d) => d.steps)));
  const details: string[] = [];
  const left = goal - day.steps;
  let tone: Tone, headline: string;

  if (day.date === today) {
    // rythme : pas cumulés à cette heure-ci, contre la médiane des 14 derniers jours au même moment
    const upTo = (d: Day) => (d.steps_hourly ? d.steps_hourly.slice(0, nowHour + 1).reduce((a, b) => a + b, 0) : null);
    const usualNow = med(numbers(past.slice(-14).map(upTo)));
    const pace = usualNow ? day.steps / usualNow : null;
    if (left <= 0) { tone = 'good'; headline = `Objectif de pas atteint : ${n0(day.steps)} pas.`; }
    else if (pace !== null && pace < 0.75) { tone = 'warn'; headline = `${n0(day.steps)} pas à ${nowHour} h, en retard sur ton rythme habituel (${n0(usualNow!)} à cette heure).`; }
    else if (pace !== null && pace > 1.15) { tone = 'good'; headline = `${n0(day.steps)} pas à ${nowHour} h, en avance sur ton rythme habituel (${n0(usualNow!)} à cette heure).`; }
    else { tone = 'ok'; headline = `${n0(day.steps)} pas à ${nowHour} h, dans ton rythme habituel.`; }
    if (left > 0) details.push(`Il manque ${n0(left)} pas pour l’objectif, soit environ ${formatDuration(left / 100)} de marche.`);
  } else {
    const pct = Math.round((day.steps / goal) * 100);
    if (left <= 0) {
      const run = runBack(history, day.date, (d) => (d.steps == null ? null : d.steps >= goal));
      tone = 'good'; headline = `${n0(day.steps)} pas, objectif atteint${run > 1 ? ` (${nth(run)} jour d’affilée)` : ''}.`;
    } else {
      tone = pct < 40 ? 'bad' : 'warn';
      headline = `${n0(day.steps)} pas, ${pct} % de l’objectif.`;
    }
  }
  if (usual !== null) details.push(`Ta médiane sur 30 jours : ${n0(usual)} pas.`);
  if (day.inactive_minutes != null && day.inactive_minutes >= 8 * 60) details.push(`${formatDuration(day.inactive_minutes)} d’inactivité dans la journée.`);
  const evidence = dayEvidence(history.filter((d) => d.date !== today), (d) => (d.steps == null ? null : d.steps >= goal), 'tu atteins l’objectif de pas');
  return { ...base, tone, headline, details, evidence };
}

// ── Sorties ──────────────────────────────────────────────
export function outingsInsight(day: Day | undefined, history: Day[], goal: number, today: string): Insight {
  const base = { key: 'outings', label: 'Sorties' };
  if (!day || day.outside_min == null) return { ...base, tone: 'none', headline: 'Pas de données de position ce jour-là.', details: [] };
  const isToday = day.date === today;
  const details: string[] = [];
  let tone: Tone, headline: string;
  if (day.outside_min === 0) {
    const run = runBack(history, day.date, (d) => (d.outside_min == null ? null : d.outside_min === 0));
    tone = run >= 2 ? 'bad' : 'warn';
    headline = isToday ? `Pas encore sorti aujourd’hui${run >= 2 ? ` : ${run} jours d’affilée sans sortir` : ''}.` : `Pas sorti ce jour-là${run >= 2 ? ` (${nth(run)} jour d’affilée)` : ''}.`;
    if (isToday) details.push(`Même ${formatDuration(Math.min(goal, 30))} dehors, de préférence avant 17 h, aide à caler le sommeil.`);
  } else {
    const n = day.outings ?? day.segments.length;
    const what = `${formatDuration(day.outside_min)} dehors${n ? ` en ${n} sortie${n > 1 ? 's' : ''}` : ''}`;
    if (day.outside_min >= goal) { tone = 'good'; headline = `${what}, objectif atteint.`; }
    else { tone = 'ok'; headline = `${what}, ${isToday ? 'encore' : 'il manquait'} ${formatDuration(goal - day.outside_min)} pour l’objectif.`; }
    const longest = [...day.segments].sort((a, b) => b.end - b.start - (a.end - a.start))[0];
    if (longest) details.push(`Plus longue sortie : ${formatClock(longest.start)} → ${formatClock(longest.end)}${longest.zone ? ` (${longest.zone})` : ''}.`);
  }
  const week = history.filter((d) => d.date <= day.date && d.date > addDays(day.date, -7) && d.outside_min != null);
  if (week.length >= 3) {
    const out = week.filter((d) => (d.outside_min ?? 0) > 0).length;
    details.push(`Sur 7 jours : sorti ${out} jour${out > 1 ? 's' : ''} sur ${week.length}, ${formatDuration(mean(week.map((d) => d.outside_min!)))} par jour en moyenne.`);
  }
  const evidence = dayEvidence(history.filter((d) => d.date !== today), (d) => (d.outside_min == null ? null : d.outside_min >= goal), `tu passes au moins ${formatDuration(goal)} dehors`);
  return { ...base, tone, headline, details, evidence };
}

// ── Récupération ─────────────────────────────────────────
export function recoveryInsight(day: Day | undefined, history: Day[]): Insight {
  const base = { key: 'recovery', label: 'Récupération' };
  const v = day?.recovery_index;
  if (!day || v == null) return { ...base, tone: 'none', headline: 'Pas d’indice de récupération ce jour-là.', details: [] };
  const past = history.filter((d) => d.date < day.date && d.date >= addDays(day.date, -30));
  const usual = med(numbers(past.map((d) => d.recovery_index)));
  const d = usual === null ? null : Math.round(v - usual);
  let tone: Tone = 'ok', headline = `Récupération ${Math.round(v)}${usual !== null ? `, dans ta moyenne (${Math.round(usual)})` : ''}.`;
  if (d !== null && d <= -8) { tone = 'warn'; headline = `Récupération ${Math.round(v)}, sous ta moyenne (${Math.round(usual!)}) : journée à prendre plus calmement.`; }
  else if (d !== null && d >= 8) { tone = 'good'; headline = `Bonne récupération : ${Math.round(v)}, au-dessus de ta moyenne (${Math.round(usual!)}).`; }
  const details: string[] = [];
  const cmp = (val: number | null | undefined, key: keyof Day, unit: string, label: string) => {
    const u = med(numbers(past.map((x) => x[key] as number | null)));
    if (val == null || u === null) return;
    details.push(`${label} ${Math.round(val)} ${unit} (d’habitude ${Math.round(u)})`);
  };
  cmp(day.hrv_avg, 'hrv_avg', 'ms', 'VFC');
  cmp(day.rhr, 'rhr', 'bpm', 'FC repos');
  return { ...base, tone, headline, details: details.length ? [details.join(' · ') + '.'] : [] };
}

// ── Alimentation ─────────────────────────────────────────
export function foodInsight(day: Day | undefined, goal: number | null, today: string, intakes: (Intake & { hour: number })[], usualBed: number | null): Insight {
  const base = { key: 'food', label: 'Alimentation' };
  const details: string[] = [];
  let tone: Tone = 'none', headline = 'Rien de noté ni de planifié ce jour-là.';
  const k = day?.kcal_total;
  if (k != null) {
    if (goal) {
      const diff = Math.round(k - goal);
      tone = diff > 150 ? 'warn' : 'good';
      headline = diff > 150 ? `${n0(k)} kcal estimées, ${n0(diff)} au-dessus de l’objectif.` : `${n0(k)} kcal estimées, dans l’objectif (${n0(goal)}).`;
    } else { tone = 'ok'; headline = `${n0(k)} kcal estimées.`; }
    if (day?.kcal_extra) details.push(`Dont ${n0(day.kcal_extra)} hors repas.`);
    if (day?.meals_missing_kcal) details.push(`${day.meals_missing_kcal} repas sans calories dans Bonap : total sous-estimé.`);
  } else if (day?.kcal_extra) {
    tone = 'ok'; headline = `${n0(day.kcal_extra)} kcal d’encas et boissons ; aucun repas planifié dans Bonap.`;
  }
  if (day?.date === today) {
    const bed = usualBed ?? DEFAULT_BEDTIME;
    const left = Math.round(caffeineAt(intakes, bed));
    if (left >= 20) { details.unshift(`~${left} mg de caféine encore actifs vers ${formatClock(bed)} : la nuit risque d’en pâtir.`); tone = 'warn'; }
  } else if (day?.caffeine_late_mg) details.push(`${n0(day.caffeine_late_mg)} mg de caféine après 14 h.`);
  return { ...base, tone, headline, details };
}

// ── Poids ────────────────────────────────────────────────
export function weightInsight(list: Weight[], date: string, goalKg: number | null | undefined): Insight {
  const base = { key: 'weight', label: 'Poids' };
  const upTo = list.filter((w) => w.date <= date);
  const last = upTo[upTo.length - 1];
  if (!last) return { ...base, tone: 'none', headline: 'Aucune pesée pour l’instant.', details: [] };
  const ref = [...upTo].reverse().find((w) => w.date <= addDays(last.date, -21));
  const details: string[] = [];
  let tone: Tone = 'ok', headline = `${last.kg.toFixed(1).replace('.', ',')} kg à la dernière pesée.`;
  if (ref) {
    const weeks = (Date.parse(last.date) - Date.parse(ref.date)) / (7 * 864e5);
    const diff = last.kg - ref.kg;
    const perWeek = diff / weeks;
    const f = (x: number) => `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(1).replace('.', ',')}`;
    headline = `${last.kg.toFixed(1).replace('.', ',')} kg, ${f(diff)} kg en ${Math.round(weeks)} semaines (${f(perWeek)} kg/sem.).`;
    if (goalKg) {
      const toGo = last.kg - goalKg;
      const right = Math.sign(toGo) === Math.sign(diff) * -1 || Math.abs(toGo) < 0.3;
      tone = Math.abs(toGo) < 0.3 ? 'good' : right ? 'good' : 'warn';
      if (Math.abs(toGo) >= 0.3) details.push(right && Math.abs(perWeek) >= 0.05 ? `Objectif ${goalKg} kg : environ ${Math.ceil(Math.abs(toGo / perWeek))} semaines à ce rythme.` : `Objectif ${goalKg} kg : la tendance va dans l’autre sens.`);
    }
  }
  return { ...base, tone, headline, details };
}

export const usualBedtime = (history: Day[]) => med(numbers(history.slice(-30).map((d) => d.bedtime_hour)));
