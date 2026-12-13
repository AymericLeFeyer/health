// Assemblage des journées : bague + sorties + poids, plus les résumés servis à l'interface.
import { all, get, getSetting } from './db.ts';
import { TZ } from './config.ts';
import { settings } from './settings.ts';
import { ringDays } from './ultrahuman.ts';
import { coveredFrom, currentState, transitions } from './homeassistant.ts';
import { foodByDay } from './food.ts';
import { screenDays } from './screentime.ts';
import { screenFields } from '../shared/screen.ts';
import { emptyFoodDay } from '../shared/food.ts';
import { outingsFrom, presenceByDay } from '../shared/presence.ts';
import { addDays, dateRange, daysBetween, localDate, localHour } from '../shared/time.ts';
import type { Day } from '../shared/metrics.ts';

export interface Weight { id: number; date: string; kg: number; note: string }

export const weights = (): Weight[] => all<Weight>('SELECT id, date, kg, note FROM weights ORDER BY date');
export const lastWeight = (): Weight | undefined => get<Weight>('SELECT id, date, kg, note FROM weights ORDER BY date DESC LIMIT 1');

export function getDays(from: string, to: string): Day[] {
  const s = settings();
  const now = Date.now();
  const ring = ringDays(from, to);
  const outings = outingsFrom(transitions(), now, { minOutingMin: s.presence_min_outing, mergeGapMin: s.presence_merge_gap });
  const pres = new Map(presenceByDay(outings, from, to, TZ, coveredFrom(), now).map((p) => [p.date, p]));
  const w = new Map(all<{ date: string; kg: number }>('SELECT date, kg FROM weights WHERE date BETWEEN ? AND ?', from, to).map((x) => [x.date, x.kg]));
  const food = foodByDay(from, to);
  const screen = screenDays(addDays(from, -1), to);

  return dateRange(from, to).map((date) => {
    const r = ring.get(date);
    const p = pres.get(date);
    let bedtime: number | null = null, wake: number | null = null;
    if (r?.bedtime_start) {
      const h = localHour(r.bedtime_start * 1000, TZ);
      bedtime = h < 15 ? h + 24 : h; // 0h45 → 24.75 pour garder l'ordre des horaires de coucher
    }
    if (r?.bedtime_end) wake = localHour(r.bedtime_end * 1000, TZ);
    return {
      ...(r || {}),
      ...(food.get(date) ?? emptyFoodDay()),
      ...screenFields(screen.get(date), screen.get(addDays(date, -1)), r, TZ),
      date,
      has_ring: !!r,
      outside_min: p?.known ? p.outsideMin : null,
      outings: p?.known ? p.outings : null,
      segments: p?.segments ?? [],
      weight: w.get(date) ?? null,
      bedtime_hour: bedtime,
      wake_hour: wake,
    } as Day;
  });
}

/** État général : configuration, fraîcheur des données, rappel de pesée. */
export function status() {
  const s = settings();
  const today = localDate(Date.now(), TZ);
  const lw = lastWeight();
  const since = lw ? daysBetween(lw.date, today) : null;
  const firstRing = get<{ d: string | null }>('SELECT MIN(date) AS d FROM ring_days')?.d ?? null;
  const firstPresence = coveredFrom();
  const first = [firstRing, firstPresence ? localDate(firstPresence, TZ) : null, all<{ date: string }>('SELECT MIN(date) AS date FROM weights')[0]?.date ?? null]
    .filter((x): x is string => !!x).sort()[0] ?? today;
  const logs = all<{ at: number; source: string; ok: number; message: string }>('SELECT at, source, ok, message FROM sync_log ORDER BY id DESC LIMIT 20');
  const lastOf = (src: string) => logs.find((l) => l.source === src) ?? null;
  /** État d'une source : dernier relevé réussi, et l'erreur si le dernier essai a échoué depuis. */
  const source = (src: string, configured: boolean, syncedKey: string) => {
    const ok = get<{ at: number }>('SELECT MAX(at) AS at FROM sync_log WHERE source = ? AND ok = 1', src)?.at ?? null;
    const at = Math.max(ok ?? 0, getSetting<number>(syncedKey) ?? 0) || null;
    const lastTry = get<{ at: number; ok: number; message: string }>('SELECT at, ok, message FROM sync_log WHERE source = ? ORDER BY id DESC LIMIT 1', src);
    return { configured, at, error: lastTry && !lastTry.ok && lastTry.at > (at ?? 0) ? lastTry.message : null };
  };
  return {
    today,
    first_date: first,
    tz: TZ,
    home_state: currentState(),
    weight: {
      last: lw ?? null,
      days_since: since,
      reminder_days: s.weight_reminder_days,
      due: s.weight_reminder_days > 0 && (since === null || since >= s.weight_reminder_days),
    },
    profile: { height_cm: s.height_cm, steps_goal: s.steps_goal, outside_goal_min: s.outside_goal_min, weight_goal_kg: s.weight_goal_kg, birth_year: s.birth_year, kcal_goal: s.kcal_goal },
    mealie: !!(s.mealie_url && s.mealie_token),
    sources: {
      ultrahuman: source('ultrahuman', !!s.uh_token, 'uh_last_sync'),
      home_assistant: source('home_assistant', !!(s.ha_url && s.ha_token && s.ha_person), 'ha_synced_until'),
      mealie: source('mealie', !!(s.mealie_url && s.mealie_token), 'mealie_synced'),
      screentime: source('screentime', !!s.screentime_url, 'screentime_synced'),
    },
    screentime_url: s.screentime_url || null,
    sync: { ultrahuman: lastOf('ultrahuman'), home_assistant: lastOf('home_assistant'), mealie: lastOf('mealie') },
    logs,
  };
}

export const bmi = (kg: number | null | undefined, heightCm: number | null | undefined): number | null =>
  kg && heightCm ? Math.round((kg / (heightCm / 100) ** 2) * 10) / 10 : null;
