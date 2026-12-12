// Alimentation × nuit suivante : comparaisons simples, lisibles sur une tuile.
import type { Day } from '@shared/metrics';
import { CAFFEINE_CUTOFF, DEFAULT_BEDTIME, INTAKE_KIND, LATE_HOUR, caffeineAt, nextNightSplit, type Intake } from '@shared/food';
import { formatClock } from '@shared/metrics';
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

// ── Verdict d'une nuit : « mal dormi, probablement à cause du Holy de 17 h 30 » ──
export interface Suspect {
  key: string;
  /** « Holy Energy à 17:30 » */
  title: string;
  /** « ~45 mg encore actifs au coucher (23:10) » */
  detail: string;
  /** Pour la phrase : « du Holy Energy pris à 17:30 » */
  cause: string;
  weight: number;
}

export interface NightVerdict {
  /** pending : la nuit n'est pas encore passée ; unknown : pas de mesure de la bague. */
  state: 'pending' | 'unknown' | 'bad' | 'ok' | 'good';
  score: number | null;
  usual: number | null;
  delta: number | null;
  bedtime: number;
  bedtimeMeasured: boolean;
  caffeineAtBed: number;
  suspects: Suspect[];
  headline: string;
  /** Ce que disent les autres nuits : « chez toi, −6 points en moyenne après de la caféine l'après-midi (14 nuits). » */
  evidence: string | null;
  logged: boolean;
}

const BAD = -5, GOOD = 5;
const joinFr = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`);

/**
 * Explique la nuit qui suit la journée alimentaire `foodDate`.
 * `intakes` porte l'heure de la journée alimentaire (voir intakeDay) ; `history` contient les jours autour (la nuit = foodDate + 1).
 */
export function nightVerdict(opts: {
  foodDate: string;
  nightDate: string;
  today: string;
  intakes: (Intake & { hour: number })[];
  history: Day[];
  hasMeals: boolean;
}): NightVerdict {
  const { foodDate, nightDate, today, intakes, history } = opts;
  const night = history.find((d) => d.date === nightDate);
  const fd = history.find((d) => d.date === foodDate);
  const before = history.filter((d) => d.date < nightDate).slice(-30);
  const usual = median(numbers(before.map((d) => d.sleep_score)));
  const usualBed = median(numbers(before.map((d) => d.bedtime_hour)));
  const score = night?.sleep_score ?? null;
  const bedtimeMeasured = typeof night?.bedtime_hour === 'number';
  const bedtime = bedtimeMeasured ? night!.bedtime_hour! : usualBed ?? DEFAULT_BEDTIME;

  const suspects: Suspect[] = [];
  const caffeineAtBed = Math.round(caffeineAt(intakes, bedtime));
  for (const i of intakes) {
    const k = INTAKE_KIND[i.kind];
    if (!k || i.hour > bedtime) continue;
    if (i.caffeine > 0 && i.hour >= CAFFEINE_CUTOFF) {
      const left = Math.round(caffeineAt([i], bedtime));
      if (left >= 15) suspects.push({ key: `c${i.id}`, title: `${k.label} à ${i.time}`, detail: `~${left} mg de caféine encore actifs au coucher (${formatClock(bedtime)})`, cause: `${k.of} pris à ${i.time}`, weight: left });
    } else if (i.hour >= LATE_HOUR && i.kcal >= 100) {
      suspects.push({ key: `s${i.id}`, title: `${k.label} à ${i.time}`, detail: `${i.kcal} kcal tard le soir, la digestion peut gêner l’endormissement`, cause: `${k.of} pris à ${i.time}`, weight: i.kcal / 8 });
    }
  }
  const dinners = numbers(before.filter((d) => d.date !== foodDate).map((d) => d.dinner_kcal));
  const usualDinner = dinners.length >= 5 ? median(dinners) : null;
  if (fd?.dinner_kcal != null && usualDinner && fd.dinner_kcal > usualDinner * 1.25) {
    suspects.push({ key: 'dinner', title: 'Dîner copieux', detail: `${Math.round(fd.dinner_kcal)} kcal, contre ~${Math.round(usualDinner)} d’habitude`, cause: 'du dîner copieux', weight: (fd.dinner_kcal - usualDinner) / 10 });
  }
  suspects.sort((a, b) => b.weight - a.weight);

  const delta = score !== null && usual !== null ? score - usual : null;
  const state: NightVerdict['state'] = score === null ? (nightDate >= today ? 'pending' : 'unknown')
    : delta === null ? (score < 70 ? 'bad' : score >= 85 ? 'good' : 'ok') : delta <= BAD ? 'bad' : delta >= GOOD ? 'good' : 'ok';
  const logged = intakes.length > 0 || opts.hasMeals;
  const top = suspects.slice(0, 2).map((s) => s.cause);
  const causes = joinFr(top);
  const despite = joinFr(top.map((c) => c.replace(/^du /, 'le ').replace(/^de l’/, 'l’')));
  const headline = {
    bad: suspects.length ? `Nuit moins bonne que d’habitude, probablement à cause ${causes}.` : logged ? 'Nuit moins bonne que d’habitude, mais rien de noté dans la journée ne l’explique.' : 'Nuit moins bonne que d’habitude. Rien n’est noté ce jour-là pour chercher une cause.',
    ok: suspects.length ? `Nuit dans la moyenne malgré ${despite}.` : 'Nuit dans la moyenne.',
    good: suspects.length ? `Bonne nuit, malgré ${despite}.` : 'Bonne nuit.',
    pending: suspects.length ? `À surveiller cette nuit : ${caffeineAtBed >= 15 ? `~${caffeineAtBed} mg de caféine encore actifs vers ${formatClock(bedtime)}` : suspects[0].title.toLowerCase()}.` : 'Rien de noté qui devrait gêner la nuit à venir.',
    unknown: 'Pas de mesure de sommeil pour cette nuit.',
  }[state];

  let evidence: string | null = null;
  const caf = suspects.some((s) => s.key.startsWith('c'));
  const eff = sleepEffects(history.filter((d) => d.date <= nightDate), 'sleep_score').find((e) => e.key === (caf ? 'caffeine_late' : suspects.some((s) => s.key.startsWith('s')) ? 'late_snack' : 'big_dinner'));
  if (suspects.length && eff?.delta != null) {
    const d = Math.round(eff.delta);
    const what = caf ? 'de la caféine après 14 h' : eff.key === 'late_snack' ? 'un grignotage après 21 h' : 'un dîner copieux';
    evidence = d < 0 ? `Chez toi, le score perd ${-d} point${-d > 1 ? 's' : ''} en moyenne après ${what} (${eff.withN} nuits avec, ${eff.withoutN} sans).`
      : `Sur tes autres nuits, ${what} ne fait pas baisser le score (${d >= 0 ? '+' : ''}${d}, ${eff.withN} nuits avec) : la cause est peut-être ailleurs.`;
  }
  return { state, score, usual, delta, bedtime, bedtimeMeasured, caffeineAtBed, suspects, headline, evidence, logged };
}
