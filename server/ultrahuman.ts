// Ultrahuman : récupération des mesures quotidiennes et extraction des indicateurs.
import zlib from 'node:zlib';
import { all, get, getSetting, logSync, run, setSetting, tx } from './db.ts';
import { HttpError } from './http.ts';
import { settings } from './settings.ts';
import { TZ } from './config.ts';
import { addDays, dayStart, localDate, localHour } from '../shared/time.ts';
import { emptyRingDay, type RingDay, type RingInsight } from '../shared/metrics.ts';

const BASE = 'https://partner.ultrahuman.com/api/v1/partner/daily_metrics';
/** L'API refuse les plages de plus de 7 jours. */
const WINDOW = 7;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Obj = Record<string, any>;
interface Item { type: string; object: Obj }

/** Erreur renvoyée telle quelle au client ; un refus ou une panne du service distant devient 502. */
export class UltrahumanError extends HttpError {
  constructor(status: number, msg: string) { super(status === 401 || status === 403 ? 502 : status >= 500 || status < 400 ? 502 : status, msg); }
}

async function call(query: string, token: string): Promise<Record<string, Item[]>> {
  const r = await fetch(`${BASE}?${query}`, { headers: { Authorization: token }, signal: AbortSignal.timeout(60_000) });
  const j = (await r.json().catch(() => null)) as { data?: { metrics?: Record<string, Item[]> }; error?: string } | null;
  if (r.status === 401 || r.status === 403) throw new UltrahumanError(r.status, 'Token Ultrahuman refusé (expiré ou révoqué ?)');
  if (!r.ok || !j?.data) throw new UltrahumanError(r.status, `Ultrahuman : ${j?.error || `erreur ${r.status}`}`);
  return j.data.metrics || {};
}

/** Mesures brutes des jours de `from` à `to` (au plus 7 jours, bornes incluses). */
export async function fetchRange(from: string, to: string, token: string): Promise<Record<string, Item[]>> {
  const s = Math.floor(dayStart(from, TZ) / 1000);
  // borne de fin : début du dernier jour voulu ; pour aujourd'hui, maintenant, sinon la nuit qui finit ce matin
  // (et ce qui a été mesuré depuis minuit) peut être laissée de côté par l'API
  const e = Math.floor((to === localDate(Date.now(), TZ) ? Date.now() : dayStart(to, TZ)) / 1000);
  return call(`start_epoch=${s}&end_epoch=${e}`, token);
}

const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
const avg = (vals: Obj[] | undefined, keep: (v: number) => boolean = () => true): number | null => {
  const xs = (vals || []).map((x) => n(x?.value)).filter((x): x is number => x !== null && keep(x));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
};

const TONE: Record<string, RingInsight['tone']> = { optimal: 'good', good: 'good', warning: 'warning', needs_attention: 'warning', poor: 'bad', bad: 'bad', low_activity: 'warning' };
const FR: Record<string, string> = {
  'Sleep Efficiency': 'Efficacité', Temperature: 'Température', Restfulness: 'Calme du sommeil', 'Total Sleep': 'Durée totale',
  'HR Drop': 'Baisse de la FC', Timing: 'Horaire', 'Restorative Sleep': 'Sommeil réparateur',
  Consistency: 'Régularité', 'Sleep Consistency': 'Régularité', Elevated: 'Élevée', Fair: 'Correct', Excellent: 'Excellent', 'Pay attention': 'À surveiller',
  'Needs Attention': 'À surveiller', 'Very Low': 'Très faible', Normal: 'Normal', Average: 'Moyen', pending: 'en attente',
  Optimal: 'Optimal', Good: 'Bon', 'Within Range': 'Dans la norme', 'Needs attention': 'À surveiller', Poor: 'Faible', Low: 'Faible', High: 'Élevé',
};
/** Les phrases sur l'agitation nocturne sont en anglais : on les résume en français quand on les reconnaît. */
function tossText(t: string, count: number | null): string {
  const c = count !== null ? ` (${count} retournements)` : '';
  if (/slight restlessness/i.test(t)) return `Légère agitation${c}`;
  if (/restless/i.test(t)) return `Sommeil agité${c}`;
  if (/calm|still|peaceful|minimal/i.test(t)) return `Sommeil calme${c}`;
  return t;
}
const fr = (s: unknown) => (typeof s === 'string' ? FR[s.trim()] || s.trim() : '');

/** Moyenne par heure locale d'une série { value, timestamp } (24 cases, null sans mesure). */
function hourlyAvg(vals: Obj[] | undefined, keep: (v: number) => boolean, tz: string): (number | null)[] | null {
  const sum = new Array(24).fill(0), cnt = new Array(24).fill(0);
  for (const x of vals || []) {
    const v = n(x?.value), ts = n(x?.timestamp);
    if (v === null || ts === null || !keep(v)) continue;
    const h = Math.min(23, Math.floor(localHour(ts * 1000, tz)));
    sum[h] += v; cnt[h]++;
  }
  return cnt.some(Boolean) ? sum.map((x, h) => (cnt[h] ? Math.round(x / cnt[h]) : null)) : null;
}

/** Extrait les indicateurs d'une journée à partir de la liste brute renvoyée par l'API. */
export function extractDay(items: Item[], tz: string = TZ): RingDay {
  const d = emptyRingDay();
  const t: Record<string, Obj> = {};
  for (const it of items || []) if (it?.type) t[it.type.toLowerCase()] = it.object || {};

  d.steps = n(t.steps?.total);
  d.movement_index = n(t.movement_index?.value);
  d.recovery_index = n(t.recovery_index?.value);
  d.active_minutes = n(t.active_minutes?.value);
  d.inactive_minutes = n(t.inactive_time?.value);
  d.vo2_max = n(t.vo2_max?.value);
  d.hr_avg = r1(avg(t.hr?.values, (v) => v > 20));
  // série de FC : dernière mesure, extrêmes, moyenne par heure
  const hrPts = ((t.hr?.values || []) as Obj[])
    .map((x) => [n(x?.timestamp), n(x?.value)] as const)
    .filter((x): x is readonly [number, number] => x[0] !== null && x[1] !== null && x[1] > 20 && x[1] < 230)
    .sort((a, b) => a[0] - b[0]);
  if (hrPts.length) {
    const last = hrPts[hrPts.length - 1];
    d.hr_last = Math.round(last[1]);
    d.hr_last_at = last[0];
    d.hr_min = Math.round(Math.min(...hrPts.map((x) => x[1])));
    d.hr_max = Math.round(Math.max(...hrPts.map((x) => x[1])));
    d.hr_hourly = hourlyAvg(t.hr?.values, (v) => v > 20 && v < 230, tz);
  } else if (n(t.hr?.last_reading) !== null) d.hr_last = n(t.hr.last_reading);
  d.hrv_hourly = hourlyAvg(t.hrv?.values, (v) => v > 0 && v < 400, tz);
  d.weekly_active_minutes = n(t.weekly_active_minutes?.value);
  d.alertness_min = n(t.morning_alertness?.value);
  d.hrv_avg = n(t.hrv?.avg) ?? r1(avg(t.hrv?.values, (v) => v > 0));
  d.rhr = n(t.night_rhr?.avg) ?? n(t.sleep_rhr?.value);
  d.spo2 = n(t.spo2?.avg);
  d.skin_temp = r1(avg(t.temp?.values, (v) => v > 25 && v < 42));
  d.sleep_hrv = n(t.avg_sleep_hrv?.value);
  d.sleep_rhr = n(t.sleep_rhr?.value);

  // pas par heure locale
  const stepVals: Obj[] = t.steps?.values || [];
  if (stepVals.length) {
    const hourly = new Array(24).fill(0);
    for (const v of stepVals) {
      const val = n(v?.value), ts = n(v?.timestamp);
      if (val === null || ts === null) continue;
      hourly[Math.min(23, Math.floor(localHour(ts * 1000, tz)))] += val;
    }
    d.steps_hourly = hourly.map((x) => Math.round(x));
  }

  const s = t.sleep;
  if (s && (n(s.sleep_score?.score) !== null || n(s.total_sleep?.minutes) !== null)) {
    d.sleep_score = n(s.sleep_score?.score);
    d.sleep_total_min = n(s.total_sleep?.minutes);
    d.sleep_in_bed_min = n(s.time_in_bed?.minutes);
    d.sleep_efficiency = n(s.sleep_efficiency?.percentage);
    d.sleep_deep_min = n(s.deep_sleep?.minutes);
    d.sleep_rem_min = n(s.rem_sleep?.minutes);
    d.sleep_light_min = n(s.light_sleep?.minutes);
    const awake = (s.sleep_stages || []).find((x: Obj) => x?.type === 'awake');
    d.sleep_awake_min = awake ? Math.round((n(awake.stage_time) ?? 0) / 60) : null;
    d.sleep_restorative_pct = n(s.restorative_sleep?.percentage);
    d.sleep_cycles = n(s.full_sleep_cycles?.cycles);
    d.sleep_tosses = n(s.tosses_and_turns?.count);
    d.sleep_temp_dev = r1(n(s.temperature_deviation?.celsius) !== null ? n(s.temperature_deviation.celsius)! : null);
    d.bedtime_start = n(s.bedtime_start);
    d.bedtime_end = n(s.bedtime_end);
    d.hr_drop_time = typeof s.hr_drop?.time === 'string' ? s.hr_drop.time : null;
    const graph: Obj[] = s.sleep_graph?.data || [];
    d.hypnogram = graph.length ? graph.filter((g) => n(g?.start) !== null && n(g?.end) !== null).map((g) => [g.start, g.end, String(g.type)] as [number, number, string]) : null;

    for (const x of s.summary || []) {
      if (!x?.title) continue;
      d.insights.push({ area: 'sleep', title: fr(x.title), text: fr(x.state_title), tone: TONE[String(x.state)] || 'neutral' });
    }
    if (s.toss_turn?.subtitle) d.insights.push({ area: 'sleep', title: 'Agitation', text: tossText(String(s.toss_turn.subtitle), n(s.toss_turn.value)), tone: 'neutral' });
    const hrvGist = s.hrv_graph?.gist_object;
    if (hrvGist?.subtitle) d.insights.push({ area: 'recovery', title: 'Zone de VFC', text: `${hrvGist.detail_text ?? ''} ms · ${String(hrvGist.subtitle).replace(/7-Day Average Baseline\s*-?\s*/i, 'référence 7 j : ')}`.trim(), tone: 'neutral' });
  }

  const trend = (key: string, title: string, area: RingInsight['area'], unit = '') => {
    const o = t[key];
    if (!o?.trend_title) return;
    d.insights.push({ area, title, text: `${o.trend_title}${unit} par rapport à ta moyenne`, tone: o.trend_direction === 'positive' ? 'good' : o.trend_direction === 'negative' ? 'warning' : 'neutral' });
  };
  trend('hrv', 'Tendance VFC', 'recovery', ' ms');
  trend('night_rhr', 'Tendance FC au repos', 'recovery', ' bpm');
  trend('spo2', 'Tendance SpO2', 'recovery', ' %');
  if (t.morning_alertness?.status) {
    const st = String(t.morning_alertness.status);
    const mins = d.alertness_min !== null ? ` · pleinement réveillé en ${Math.round(d.alertness_min)} min` : '';
    d.insights.push({ area: 'activity', title: 'Vivacité matinale', text: st === 'low_activity' ? 'Pas assez d’activité le matin pour la mesurer' : st === 'pending' ? 'En attente' : `${fr(st.replace(/_/g, ' '))}${mins}`, tone: TONE[st] || 'neutral' });
  }
  return d;
}

export const hasData = (d: RingDay) => d.steps !== null || d.sleep_score !== null || d.recovery_index !== null || d.movement_index !== null;

/** Enregistre les jours reçus ; renvoie le nombre de jours contenant des données. */
function store(metrics: Record<string, Item[]>): number {
  let count = 0;
  tx(() => {
    for (const [date, items] of Object.entries(metrics)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const day = extractDay(items);
      if (!hasData(day)) continue;
      count++;
      const raw = zlib.gzipSync(JSON.stringify(items));
      run(`INSERT INTO ring_days(date,metrics,raw,synced_at) VALUES(?,?,?,?)
           ON CONFLICT(date) DO UPDATE SET metrics=excluded.metrics, raw=excluded.raw, synced_at=excluded.synced_at`,
      date, JSON.stringify(day), raw, Date.now());
    }
  });
  return count;
}

let running: Promise<{ days: number }> | null = null;

/**
 * Synchronise les 7 derniers jours, puis (une seule fois) remonte l'historique par fenêtres de 7 jours
 * jusqu'à trouver deux fenêtres vides.
 */
export function syncUltrahuman(opts: { full?: boolean; quick?: boolean } = {}): Promise<{ days: number }> {
  if (running) return running;
  running = (async () => {
    const token = settings().uh_token;
    if (!token) throw new UltrahumanError(400, 'Token Ultrahuman non configuré');
    const today = localDate(Date.now(), TZ);
    let total = 0;
    try {
      // synchro rapide (FC récente) : hier et aujourd'hui seulement
      total += store(await fetchRange(addDays(today, opts.quick ? -1 : -(WINDOW - 1)), today, token));
      if (!opts.quick && (opts.full || !getSetting<boolean>('uh_backfill_done'))) {
        let end = addDays(today, -WINDOW), empty = 0;
        for (let i = 0; i < 104 && empty < 2; i++) {
          const got = store(await fetchRange(addDays(end, -(WINDOW - 1)), end, token));
          total += got;
          empty = got ? 0 : empty + 1;
          end = addDays(end, -WINDOW);
        }
        setSetting('uh_backfill_done', true);
      }
      setSetting('uh_last_sync', Date.now());
      if (!opts.quick) logSync('ultrahuman', true, `${total} jour(s) mis à jour`);
      return { days: total };
    } catch (e) {
      logSync('ultrahuman', false, (e as Error).message);
      throw e;
    }
  })().finally(() => { running = null; });
  return running;
}

/** Ré-extrait les indicateurs depuis les réponses brutes conservées (après une évolution de l'extraction). */
export function reextractAll(): number {
  const rows = all<{ date: string; raw: Uint8Array | null }>('SELECT date, raw FROM ring_days WHERE raw IS NOT NULL');
  tx(() => {
    for (const r of rows) {
      const items = JSON.parse(zlib.gunzipSync(r.raw!).toString());
      run('UPDATE ring_days SET metrics=? WHERE date=?', JSON.stringify(extractDay(items)), r.date);
    }
  });
  return rows.length;
}

export function ringDays(from: string, to: string): Map<string, RingDay> {
  const m = new Map<string, RingDay>();
  for (const r of all<{ date: string; metrics: string }>('SELECT date, metrics FROM ring_days WHERE date BETWEEN ? AND ? ORDER BY date', from, to)) {
    m.set(r.date, { ...emptyRingDay(), ...JSON.parse(r.metrics) });
  }
  return m;
}

export const firstRingDate = (): string | null => get<{ d: string | null }>('SELECT MIN(date) AS d FROM ring_days')?.d ?? null;

/**
 * Forme de la réponse brute d'un jour (types, champs, dernières valeurs des séries) :
 * pour voir ce que la bague envoie sans tout télécharger.
 */
export function rawShape(date: string): Record<string, unknown> | null {
  const r = get<{ raw: Uint8Array | null; synced_at: number }>('SELECT raw, synced_at FROM ring_days WHERE date = ?', date);
  if (!r?.raw) return null;
  const items = JSON.parse(zlib.gunzipSync(r.raw).toString()) as Item[];
  const trim = (v: unknown, depth: number): unknown => {
    if (Array.isArray(v)) return v.length > 3 ? { length: v.length, last: v.slice(-3).map((x) => trim(x, depth + 1)) } : v.map((x) => trim(x, depth + 1));
    if (v && typeof v === 'object') return depth > 4 ? '{…}' : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x, depth + 1)]));
    return typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)}…` : v;
  };
  return { date, synced_at: r.synced_at, types: Object.fromEntries(items.map((it) => [it.type, trim(it.object, 0)])) };
}

/** À incrémenter quand l'extraction change : l'historique est alors ré-extrait au démarrage. */
const EXTRACT_VERSION = 2;
export function reextractIfNeeded(): void {
  if (getSetting<number>('uh_extract_v') === EXTRACT_VERSION) return;
  reextractAll();
  setSetting('uh_extract_v', EXTRACT_VERSION);
}
