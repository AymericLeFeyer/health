// Alimentation : repas planifiés dans Mealie (Bonap y écrit les kcal et la taille de portion), encas et boissons saisis dans Health.
import { all, get, getSetting, logSync, run, setSetting, tx } from './db.ts';
import { HttpError } from './http.ts';
import { TZ } from './config.ts';
import { settings, type Settings } from './settings.ts';
import { addDays, localDate } from '../shared/time.ts';
import {
  courseFromText, foodDay, intakeDay, kcalFromTags, mealKcal, portionFromText, setPortionInText,
  type FoodDay, type Intake, type Meal, type PortionSize,
} from '../shared/food.ts';

/** Profondeur de la première synchro, puis fenêtre relue à chaque synchro (les portions changent après coup). */
const FIRST_LOOKBACK_DAYS = 365;
const WINDOW_DAYS = 45;

class MealieError extends HttpError {
  constructor(status: number, msg: string) { super(status === 401 || status === 403 || status >= 500 ? 502 : status, msg); }
}

type Conn = Pick<Settings, 'mealie_url' | 'mealie_token'>;

async function mealie<T>(s: Conn, path: string, init: RequestInit = {}): Promise<T> {
  if (!s.mealie_url || !s.mealie_token) throw new MealieError(400, 'Mealie non configuré (Réglages → Alimentation)');
  let r: Response;
  try {
    r = await fetch(s.mealie_url + path, {
      ...init,
      headers: { Authorization: `Bearer ${s.mealie_token}`, 'content-type': 'application/json', accept: 'application/json', ...(init.headers || {}) },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new MealieError(502, `Mealie injoignable (${(e as Error).message})`);
  }
  if (r.status === 401 || r.status === 403) throw new MealieError(401, 'Jeton Mealie refusé');
  if (!r.ok) throw new MealieError(r.status, `Mealie : erreur ${r.status}`);
  return (await r.json()) as T;
}

interface MealiePlan {
  id: number;
  date: string;
  entryType: string;
  title?: string | null;
  text?: string | null;
  recipeId?: string | null;
  groupId?: string;
  userId?: string;
  recipe?: { name?: string; slug?: string; tags?: { slug?: string; name?: string }[] } | null;
}

const plans = (s: Conn, from: string, to: string) =>
  mealie<{ items: MealiePlan[] }>(s, `/api/households/mealplans?page=1&perPage=-1&start_date=${from}&end_date=${to}`).then((r) => r.items ?? []);

function store(p: MealiePlan, now: number) {
  run(`INSERT INTO meals(id,date,entry_type,title,recipe_slug,base_kcal,text,synced_at) VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET date=excluded.date, entry_type=excluded.entry_type, title=excluded.title, recipe_slug=excluded.recipe_slug,
         base_kcal=excluded.base_kcal, text=excluded.text, synced_at=excluded.synced_at`,
  p.id, p.date.slice(0, 10), p.entryType || 'dinner', (p.recipe?.name || p.title || 'Repas').slice(0, 200), p.recipe?.slug ?? null,
  kcalFromTags(p.recipe?.tags), p.text ?? '', now);
}

let running: Promise<{ meals: number; from: string; to: string }> | null = null;

/** Relit les repas planifiés : tout l'historique la première fois, puis les dernières semaines. */
export function syncMeals(opts: { full?: boolean } = {}): Promise<{ meals: number; from: string; to: string }> {
  if (running) return running;
  running = (async () => {
    const s = settings();
    const today = localDate(Date.now(), TZ);
    const first = !getSetting('mealie_synced');
    const from = addDays(today, -(first || opts.full ? FIRST_LOOKBACK_DAYS : WINDOW_DAYS));
    const to = addDays(today, 1); // demain : un repas planifié d'avance reste visible
    try {
      const items = await plans(s, from, to);
      const now = Date.now();
      tx(() => {
        // ce qui a disparu de Mealie (repas déprogrammé) disparaît aussi ici
        run('DELETE FROM meals WHERE date BETWEEN ? AND ?', from, to);
        for (const p of items) store(p, now);
      });
      setSetting('mealie_synced', now);
      logSync('mealie', true, `${items.length} repas (${from} → ${to})`);
      return { meals: items.length, from, to };
    } catch (e) {
      logSync('mealie', false, (e as Error).message);
      throw e;
    }
  })().finally(() => { running = null; });
  return running;
}

/** Change la taille de portion d'un repas dans Mealie (comme le fait Bonap), puis la copie locale. */
export async function setMealPortion(id: number, portion: PortionSize): Promise<Meal> {
  const s = settings();
  const cur = await mealie<MealiePlan>(s, `/api/households/mealplans/${id}`);
  const text = setPortionInText(cur.text, portion);
  const saved = await mealie<MealiePlan>(s, `/api/households/mealplans/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      id: cur.id, date: cur.date, entryType: cur.entryType, title: cur.title ?? '', text,
      recipeId: cur.recipeId, groupId: cur.groupId, userId: cur.userId,
    }),
  });
  // la réponse ne contient pas toujours la recette : on garde ce qu'on a lu juste avant
  store({ ...cur, ...saved, text, recipe: saved.recipe ?? cur.recipe }, Date.now());
  return meals(cur.date.slice(0, 10), cur.date.slice(0, 10)).find((m) => m.id === id)!;
}

export async function testMealie(c: Conn): Promise<{ ok: true; meals: number }> {
  const today = localDate(Date.now(), TZ);
  return { ok: true, meals: (await plans(c, addDays(today, -7), today)).length };
}

interface MealRow { id: number; date: string; entry_type: string; title: string; recipe_slug: string | null; base_kcal: number | null; text: string }

export function meals(from: string, to: string): Meal[] {
  return all<MealRow>('SELECT id, date, entry_type, title, recipe_slug, base_kcal, text FROM meals WHERE date BETWEEN ? AND ? ORDER BY date, id', from, to).map((r) => {
    const portion = portionFromText(r.text);
    return { id: r.id, date: r.date, entry_type: r.entry_type, title: r.title, recipe_slug: r.recipe_slug, base_kcal: r.base_kcal, portion, course: courseFromText(r.text), kcal: mealKcal(r.base_kcal, portion) };
  });
}

export function intakes(from: string, to: string): Intake[] {
  return all<Intake>('SELECT id, date, time, kind, size, kcal, caffeine, note FROM intakes WHERE date BETWEEN ? AND ? ORDER BY date, time, id', from, to);
}

export const intake = (id: number) => get<Intake>('SELECT id, date, time, kind, size, kcal, caffeine, note FROM intakes WHERE id=?', id);

/** Résumé alimentaire par journée (une prise avant 5 h compte pour la veille). */
export function foodByDay(from: string, to: string): Map<string, FoodDay> {
  const ms = meals(from, to);
  const is = intakes(from, addDays(to, 1)).map((i) => ({ ...i, ...intakeDay(i, addDays) })).filter((i) => i.date >= from && i.date <= to);
  const out = new Map<string, FoodDay>();
  const dates = new Set([...ms.map((m) => m.date), ...is.map((i) => i.date)]);
  for (const d of dates) out.set(d, foodDay(ms.filter((m) => m.date === d), is.filter((i) => i.date === d)));
  return out;
}

export const mealieConfigured = (s = settings()) => !!(s.mealie_url && s.mealie_token);
