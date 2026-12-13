// Alimentation : repas planifiés dans Mealie (via Bonap), encas et boissons saisis dans Health.
// Toutes les valeurs sont des estimations : le but est de voir des tendances, pas de compter au gramme.

export type PortionSize = 'small' | 'normal' | 'large';
export const PORTIONS: PortionSize[] = ['small', 'normal', 'large'];

/** Mêmes facteurs que Bonap : petite = −15 % de kcal, grande = +15 %. */
export const PORTION_FACTORS: Record<PortionSize, number> = { small: 0.85, normal: 1, large: 1.15 };
export const PORTION_LABELS: Record<PortionSize, string> = { small: 'Petite', normal: 'Normale', large: 'Grande' };

/** Ce qu'on peut ajouter en deux clics. kcal et caféine pour une prise « normale ». */
export interface IntakeKind {
  key: string;
  label: string;
  group: 'snack' | 'drink';
  kcal: number;
  caffeine: number; // mg
  /** Facteurs appliqués selon la taille (petite / normale / grande). */
  sizes: Record<PortionSize, number>;
  /** Libellé de chaque taille (ex. « 25 cl »). */
  sizeLabels: Record<PortionSize, string>;
  soda?: boolean;
  /** Pour une phrase : « à cause du Holy Energy ». */
  of: string;
}

const SNACK_SIZES = { small: 0.5, normal: 1, large: 1.75 };
const SNACK_LABELS = { small: 'Petit', normal: 'Normal', large: 'Grand' };
const CAN_SIZES = { small: 0.75, normal: 1, large: 1.5 };
const CAN_LABELS = { small: '25 cl', normal: '33 cl', large: '50 cl' };
const DOSE_SIZES = { small: 0.5, normal: 1, large: 2 };
const DOSE_LABELS = { small: '½ dose', normal: '1 dose', large: '2 doses' };
const CUP_SIZES = { small: 0.8, normal: 1, large: 1.6 };
const CUP_LABELS = { small: 'Expresso', normal: 'Tasse', large: 'Mug' };

export const INTAKE_KINDS: IntakeKind[] = [
  { key: 'sweet', label: 'Encas sucré', of: 'de l’encas sucré', group: 'snack', kcal: 200, caffeine: 0, sizes: SNACK_SIZES, sizeLabels: SNACK_LABELS },
  { key: 'salty', label: 'Encas salé', of: 'de l’encas salé', group: 'snack', kcal: 230, caffeine: 0, sizes: SNACK_SIZES, sizeLabels: SNACK_LABELS },
  { key: 'holy_energy', label: 'Holy Energy', of: 'du Holy Energy', group: 'drink', kcal: 20, caffeine: 100, sizes: DOSE_SIZES, sizeLabels: DOSE_LABELS },
  { key: 'coffee', label: 'Café', of: 'du café', group: 'drink', kcal: 2, caffeine: 80, sizes: CUP_SIZES, sizeLabels: CUP_LABELS },
  { key: 'holy_hydration', label: 'Holy Hydration', of: 'du Holy Hydration', group: 'drink', kcal: 15, caffeine: 0, sizes: DOSE_SIZES, sizeLabels: DOSE_LABELS },
  { key: 'cola', label: 'Cola', of: 'du cola', group: 'drink', kcal: 140, caffeine: 32, sizes: CAN_SIZES, sizeLabels: CAN_LABELS, soda: true },
  { key: 'cola_zero', label: 'Cola zéro', of: 'du cola zéro', group: 'drink', kcal: 1, caffeine: 34, sizes: CAN_SIZES, sizeLabels: CAN_LABELS, soda: true },
  { key: 'soda', label: 'Soda sucré', of: 'du soda', group: 'drink', kcal: 140, caffeine: 0, sizes: CAN_SIZES, sizeLabels: CAN_LABELS, soda: true },
];
export const INTAKE_KIND = Object.fromEntries(INTAKE_KINDS.map((k) => [k.key, k])) as Record<string, IntakeKind>;

/** kcal et caféine estimées d'une prise. */
export function estimateIntake(kind: string, size: PortionSize): { kcal: number; caffeine: number } {
  const k = INTAKE_KIND[kind];
  if (!k) return { kcal: 0, caffeine: 0 };
  const f = k.sizes[size];
  return { kcal: Math.round(k.kcal * f), caffeine: Math.round(k.caffeine * f) };
}

// ── Note d'un repas Mealie ─────────────────────────────────
// Bonap écrit ses métadonnées en préfixe de la note : "[s:4][c:dessert][p:large][b:…][g:…]note".
const PREFIX = /^\[(?:[scp]:[a-z0-9]+|g:[^\]]*|b:(?:fridge|freezer):\d{4}-\d{2}-\d{2})\]/;

function splitMarkers(text: string): { markers: string[]; note: string } {
  const markers: string[] = [];
  let rest = text;
  for (let m = rest.match(PREFIX); m; m = rest.match(PREFIX)) { markers.push(m[0]); rest = rest.slice(m[0].length); }
  return { markers, note: rest };
}

/** Taille de portion lue dans la note ; absente = normale. */
export function portionFromText(text: string | null | undefined): PortionSize {
  const p = splitMarkers(text ?? '').markers.find((m) => m.startsWith('[p:'));
  return p === '[p:small]' ? 'small' : p === '[p:large]' ? 'large' : 'normal';
}

/** Place du plat dans le repas (entrée / plat / dessert). */
export function courseFromText(text: string | null | undefined): 'entree' | 'plat' | 'dessert' {
  const c = splitMarkers(text ?? '').markers.find((m) => m.startsWith('[c:'));
  return c === '[c:entree]' ? 'entree' : c === '[c:dessert]' ? 'dessert' : 'plat';
}

/** Note avec la nouvelle taille de portion, les autres marqueurs et le texte libre intacts (ordre de Bonap : s, c, p, b, g). */
export function setPortionInText(text: string | null | undefined, portion: PortionSize): string {
  const { markers, note } = splitMarkers(text ?? '');
  const kept = markers.filter((m) => !m.startsWith('[p:'));
  const head = kept.filter((m) => m.startsWith('[s:') || m.startsWith('[c:'));
  const tail = kept.filter((m) => !(m.startsWith('[s:') || m.startsWith('[c:')));
  return [...head, ...(portion === 'normal' ? [] : [`[p:${portion}]`]), ...tail].join('') + note;
}

/** Kcal par portion d'une recette : tag `calorie-N` écrit par Bonap (déjà ajusté). */
export function kcalFromTags(tags: { slug?: string; name?: string }[] | null | undefined): number | null {
  const t = tags?.find((x) => (x.slug ?? '').startsWith('calorie-'));
  if (!t) return null;
  const v = Number(t.slug!.slice('calorie-'.length));
  return Number.isFinite(v) && v > 0 ? v : null;
}

export const mealKcal = (base: number | null, portion: PortionSize): number | null =>
  base === null ? null : Math.round(base * PORTION_FACTORS[portion]);

// ── Agrégats par jour ─────────────────────────────────────
export interface Meal {
  id: number;
  date: string;
  entry_type: string;
  title: string;
  recipe_slug: string | null;
  base_kcal: number | null;
  portion: PortionSize;
  course: 'entree' | 'plat' | 'dessert';
  kcal: number | null;
}

export interface Intake {
  id: number;
  date: string;
  time: string; // HH:MM
  kind: string;
  size: PortionSize;
  kcal: number;
  caffeine: number;
  note: string;
}

export interface FoodDay {
  kcal_total: number | null;
  kcal_meals: number | null;
  kcal_extra: number | null;
  kcal_late: number | null;
  dinner_kcal: number | null;
  caffeine_mg: number | null;
  caffeine_late_mg: number | null;
  sodas: number | null;
  /** Encas (sucrés ou salés) notés dans la journée. */
  snacks: number | null;
  last_caffeine_hour: number | null;
  /** Repas planifiés sans calories connues. */
  meals_missing_kcal: number;
}

export const LATE_HOUR = 21; // grignotage « tardif » à partir de 21 h
export const CAFFEINE_CUTOFF = 14; // caféine « tardive » à partir de 14 h
/** Demi-vie de la caféine chez l'adulte : 4 à 6 h, on prend 5 h. */
export const CAFFEINE_HALF_LIFE = 5;
/** Coucher supposé quand la bague ne l'a pas (encore) mesuré. */
export const DEFAULT_BEDTIME = 23;

/** Caféine encore présente à l'heure `at` (même échelle que `hour` : 24.5 = 0h30), en mg. */
export function caffeineAt(doses: { hour: number; caffeine: number }[], at: number): number {
  return doses.reduce((a, d) => a + (d.caffeine > 0 && d.hour <= at ? d.caffeine * 0.5 ** ((at - d.hour) / CAFFEINE_HALF_LIFE) : 0), 0);
}

/** Une prise avant 5 h compte pour la veille (on n'est pas encore couché). */
export const DAY_ROLLOVER = 5;

export const timeToHour = (t: string): number => { const [h, m] = t.split(':').map(Number); return h + (m || 0) / 60; };

/** Journée alimentaire d'une prise : avant 5 h, elle appartient à la veille (heure > 24). */
export function intakeDay(i: Pick<Intake, 'date' | 'time'>, addDays: (d: string, n: number) => string): { date: string; hour: number } {
  const h = timeToHour(i.time);
  return h < DAY_ROLLOVER ? { date: addDays(i.date, -1), hour: h + 24 } : { date: i.date, hour: h };
}

export const emptyFoodDay = (): FoodDay => ({
  kcal_total: null, kcal_meals: null, kcal_extra: null, kcal_late: null, dinner_kcal: null,
  caffeine_mg: null, caffeine_late_mg: null, sodas: null, snacks: null, last_caffeine_hour: null, meals_missing_kcal: 0,
});

/**
 * Résumé d'une journée. `intakes` porte déjà l'heure de la journée alimentaire (voir intakeDay).
 * Sans repas ni prise ce jour-là, tout reste à null : « rien saisi » n'est pas « rien mangé ».
 */
export function foodDay(meals: Meal[], intakes: (Intake & { hour: number })[]): FoodDay {
  if (!meals.length && !intakes.length) return emptyFoodDay();
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const mealK = meals.map((m) => m.kcal).filter((k): k is number => k !== null);
  const dinner = meals.filter((m) => m.entry_type === 'dinner').map((m) => m.kcal).filter((k): k is number => k !== null);
  const caf = intakes.filter((i) => i.caffeine > 0);
  // sans repas planifié, le total serait trompeur (on a sûrement mangé quelque chose) : inconnu
  const kcalMeals = mealK.length ? sum(mealK) : null;
  const kcalExtra = sum(intakes.map((i) => i.kcal));
  return {
    kcal_meals: kcalMeals,
    kcal_extra: kcalExtra,
    kcal_total: kcalMeals === null ? null : kcalMeals + kcalExtra,
    kcal_late: sum(intakes.filter((i) => i.hour >= LATE_HOUR).map((i) => i.kcal)),
    dinner_kcal: dinner.length ? sum(dinner) : null,
    caffeine_mg: sum(caf.map((i) => i.caffeine)),
    caffeine_late_mg: sum(caf.filter((i) => i.hour >= CAFFEINE_CUTOFF).map((i) => i.caffeine)),
    sodas: intakes.filter((i) => INTAKE_KIND[i.kind]?.soda).length,
    snacks: intakes.filter((i) => INTAKE_KIND[i.kind]?.group === 'snack').length,
    last_caffeine_hour: caf.length ? Math.max(...caf.map((i) => i.hour)) : null,
    meals_missing_kcal: meals.filter((m) => m.kcal === null).length,
  };
}

export const ENTRY_LABELS: Record<string, string> = {
  breakfast: 'Petit-déjeuner', lunch: 'Déjeuner', dinner: 'Dîner', side: 'Accompagnement', snack: 'Encas', drink: 'Boisson', dessert: 'Dessert',
};
export const ENTRY_ORDER = ['breakfast', 'lunch', 'snack', 'dinner', 'side', 'dessert', 'drink'];

// ── Effet sur la nuit suivante ────────────────────────────
export interface Split { label: string; hint: string; withN: number; withoutN: number; with: number | null; without: number | null }

/**
 * Compare la mesure `target` de la nuit suivante (jour J+1, puisque le sommeil d'un jour est la nuit qui le précède)
 * entre les jours où `test` est vrai et ceux où il est faux. Les jours sans donnée alimentaire (test → null) sont ignorés.
 */
export function nextNightSplit<D extends { date: string }>(days: D[], test: (d: D) => boolean | null, target: (d: D) => number | null | undefined): { with: number[]; without: number[] } {
  const out = { with: [] as number[], without: [] as number[] };
  for (let i = 0; i < days.length - 1; i++) {
    const t = test(days[i]);
    const v = target(days[i + 1]);
    if (t === null || typeof v !== 'number' || !Number.isFinite(v)) continue;
    (t ? out.with : out.without).push(v);
  }
  return out;
}
