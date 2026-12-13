// Temps d'écran : copie quotidienne depuis l'app Screen Time (même réseau, sans authentification), détail d'une journée à la demande.
import { all, getSetting, logSync, run, setSetting, tx } from './db.ts';
import { HttpError } from './http.ts';
import { TZ } from './config.ts';
import { settings } from './settings.ts';
import { addDays, localDate } from '../shared/time.ts';
import type { ScreenDay } from '../shared/screen.ts';

/** Profondeur de la première synchro, puis fenêtre relue à chaque fois (l'iPhone et l'iPad arrivent avec des heures de retard). */
const FIRST_LOOKBACK_DAYS = 365;
const WINDOW_DAYS = 4;

async function screenTime<T>(base: string, path: string): Promise<T> {
  if (!base) throw new HttpError(400, 'Screen Time non configuré (Réglages → Temps d’écran)');
  let r: Response;
  try {
    r = await fetch(base + path, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    throw new HttpError(502, `Screen Time injoignable (${(e as Error).message})`);
  }
  if (!r.ok) throw new HttpError(502, `Screen Time : erreur ${r.status}`);
  return (await r.json()) as T;
}

interface RangeRow { date: string; total: number; byCategory: Record<string, number>; night: { off: number; on: number | null } | null }

const toMin = (ms: number) => Math.round(ms / 6000) / 10;

let running: Promise<{ days: number; from: string; to: string }> | null = null;

/** Relit le temps d'écran : toute l'année la première fois, puis les derniers jours. */
export function syncScreenTime(opts: { full?: boolean } = {}): Promise<{ days: number; from: string; to: string }> {
  if (running) return running;
  running = (async () => {
    const s = settings();
    const today = localDate(Date.now(), TZ);
    const first = !getSetting('screentime_synced');
    const from = addDays(today, -(first || opts.full ? FIRST_LOOKBACK_DAYS : WINDOW_DAYS));
    try {
      const rows = await screenTime<RangeRow[]>(s.screentime_url, `/api/range?from=${from}&to=${today}`);
      const now = Date.now();
      tx(() => {
        for (const r of rows) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
          const cats = Object.fromEntries(Object.entries(r.byCategory ?? {}).map(([k, v]) => [k, toMin(v)]));
          run(`INSERT INTO screen_days(date,total_min,by_category,night_off,night_on,synced_at) VALUES(?,?,?,?,?,?)
               ON CONFLICT(date) DO UPDATE SET total_min=excluded.total_min, by_category=excluded.by_category,
                 night_off=excluded.night_off, night_on=excluded.night_on, synced_at=excluded.synced_at`,
          r.date, toMin(r.total ?? 0), JSON.stringify(cats), r.night?.off ?? null, r.night?.on ?? null, now);
        }
      });
      setSetting('screentime_synced', now);
      logSync('screentime', true, `${rows.length} jours (${from} → ${today})`);
      return { days: rows.length, from, to: today };
    } catch (e) {
      logSync('screentime', false, (e as Error).message);
      throw e;
    }
  })().finally(() => { running = null; });
  return running;
}

export function screenDays(from: string, to: string): Map<string, ScreenDay> {
  const rows = all<{ date: string; total_min: number; by_category: string; night_off: number | null; night_on: number | null }>(
    'SELECT date, total_min, by_category, night_off, night_on FROM screen_days WHERE date BETWEEN ? AND ?', from, to);
  return new Map(rows.map((r) => [r.date, { date: r.date, total_min: r.total_min, by_category: JSON.parse(r.by_category), night_off: r.night_off, night_on: r.night_on }]));
}

interface DayDetail {
  total: number;
  byCategory: Record<string, number>;
  byDevice: Record<string, number>;
  apps: { name: string; category: string; ms: number }[];
  night: { off: number; on: number | null } | null;
}
interface Status { devices: { id: string; name: string; kind?: string }[] }

/** Détail léger d'une journée pour le scan corporel : appareils, apps principales, extinction du soir. */
export async function screenDay(date: string) {
  const s = settings();
  const [d, st] = await Promise.all([
    screenTime<DayDetail>(s.screentime_url, `/api/day?date=${date}`),
    screenTime<Status>(s.screentime_url, '/api/status').catch(() => ({ devices: [] }) as Status),
  ]);
  const names = new Map(st.devices.map((x) => [x.id, x.name]));
  // une app vue sur plusieurs appareils (Plex sur l'iPad et le serveur) : une seule ligne
  const apps = new Map<string, { name: string; category: string; min: number }>();
  for (const a of d.apps ?? []) {
    const k = a.name.toLowerCase();
    const e = apps.get(k);
    if (e) e.min += a.ms / 60_000; else apps.set(k, { name: a.name, category: a.category, min: a.ms / 60_000 });
  }
  return {
    date,
    total_min: toMin(d.total ?? 0),
    by_category: Object.fromEntries(Object.entries(d.byCategory ?? {}).map(([k, v]) => [k, toMin(v)]).sort((a, b) => (b[1] as number) - (a[1] as number))),
    devices: Object.entries(d.byDevice ?? {}).map(([id, ms]) => ({ name: names.get(id) ?? id, min: toMin(ms) })).sort((a, b) => b.min - a.min),
    top: [...apps.values()].filter((a) => a.min >= 1).sort((a, b) => b.min - a.min).slice(0, 3).map((a) => ({ ...a, min: Math.round(a.min) })),
    night_off: d.night?.off ?? null,
    url: s.screentime_url,
  };
}

export async function testScreenTime(base: string): Promise<{ ok: true; devices: number }> {
  const st = await screenTime<Status>(base, '/api/status');
  if (!Array.isArray(st?.devices)) throw new HttpError(502, 'Cette adresse ne répond pas comme Screen Time');
  return { ok: true, devices: st.devices.length };
}

export const screenTimeConfigured = (s = settings()) => !!s.screentime_url;
