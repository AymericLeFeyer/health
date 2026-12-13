// Routes de l'API.
import { z } from 'zod';
import { route, parse, bad, notFound } from './http.ts';
import { all, get, run } from './db.ts';
import { TZ } from './config.ts';
import { SECRETS, SettingsSchema, envLocked, isMasked, publicSettings, saveSettings, settings, type Settings } from './settings.ts';
import { getDays, status, weights } from './days.ts';
import { syncUltrahuman, reextractAll, fetchRange, rawShape } from './ultrahuman.ts';
import { discover, notify, syncPresence } from './homeassistant.ts';
import { analyses, deleteAnalysis, PRESETS, buildContext } from './ai.ts';
import { outsideNudge, weightReminder } from './scheduler.ts';
import { devices, pushAll, subscribe, unsubscribe, vapid } from './push.ts';
import { addDays, localDate } from '../shared/time.ts';
import { intake, intakes, meals, setMealPortion, syncMeals, testMealie } from './food.ts';
import { screenDay, syncScreenTime, testScreenTime } from './screentime.ts';
import { estimateIntake, INTAKE_KIND, PORTIONS } from '../shared/food.ts';

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide (AAAA-MM-JJ)');

route('GET', '/api/status', () => status());

route('GET', '/api/days', ({ query }) => {
  const today = localDate(Date.now(), TZ);
  const to = query.get('to') ? parse(DATE, query.get('to')) : today;
  const from = query.get('from') ? parse(DATE, query.get('from')) : addDays(to, -89);
  if (from > to) throw bad('Période invalide');
  if (to > addDays(from, 800)) throw bad('Période trop longue');
  return getDays(from, to);
});

// ── Poids ───────────────────────────────────────────────
const WeightBody = z.object({
  date: DATE,
  kg: z.number({ message: 'Poids invalide' }).min(20, 'Poids invalide').max(400, 'Poids invalide'),
  note: z.string().trim().max(200).default(''),
});
route('GET', '/api/weights', () => weights());
route('POST', '/api/weights', ({ body }) => {
  const w = parse(WeightBody, body);
  if (w.date > localDate(Date.now(), TZ)) throw bad('La date est dans le futur');
  run(`INSERT INTO weights(date,kg,note,created_at) VALUES(?,?,?,?)
       ON CONFLICT(date) DO UPDATE SET kg=excluded.kg, note=excluded.note`, w.date, w.kg, w.note, Date.now());
  return get('SELECT id, date, kg, note FROM weights WHERE date=?', w.date);
});
route('DELETE', '/api/weights/:id', ({ params }) => {
  if (!run('DELETE FROM weights WHERE id=?', Number(params.id)).changes) throw notFound();
  return { ok: true };
});

// ── Alimentation ────────────────────────────────────────
const TIME = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure invalide (HH:MM)');
const SIZE = z.enum(PORTIONS as [string, ...string[]], { message: 'Taille invalide' });
const IntakeBody = z.object({
  date: DATE,
  time: TIME,
  kind: z.string().refine((k) => k in INTAKE_KIND, 'Type inconnu'),
  size: SIZE.default('normal'),
  kcal: z.number().min(0).max(5000).optional(),
  caffeine: z.number().min(0).max(2000).optional(),
  note: z.string().trim().max(200).default(''),
});

/** Repas planifiés + encas et boissons d'une période (une journée par défaut). */
route('GET', '/api/food', ({ query }) => {
  const today = localDate(Date.now(), TZ);
  const from = query.get('from') ? parse(DATE, query.get('from')) : today;
  const to = query.get('to') ? parse(DATE, query.get('to')) : from;
  if (from > to || to > addDays(from, 400)) throw bad('Période invalide');
  // une prise du lendemain avant 5 h compte pour la veille : on la sert aussi
  return { meals: meals(from, to), intakes: intakes(from, addDays(to, 1)) };
});
route('POST', '/api/sync/mealie', async ({ body }) => syncMeals({ full: body.full === true }));
route('POST', '/api/test/mealie', async ({ body }) => {
  const s = settings();
  const url = typeof body.url === 'string' && body.url ? body.url.trim().replace(/\/+$/, '') : s.mealie_url;
  const token = typeof body.token === 'string' && body.token && !isMasked(body.token) ? body.token.trim() : s.mealie_token;
  if (!/^https?:\/\//.test(url)) throw bad('Adresse Mealie invalide');
  return testMealie({ mealie_url: url, mealie_token: token });
});
route('PUT', '/api/meals/:id/portion', async ({ params, body }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) throw notFound();
  return setMealPortion(id, parse(SIZE, body.portion, 'portion') as 'small' | 'normal' | 'large');
});
route('POST', '/api/intakes', ({ body }) => {
  const b = parse(IntakeBody, body);
  if (b.date > addDays(localDate(Date.now(), TZ), 1)) throw bad('La date est dans le futur');
  const est = estimateIntake(b.kind, b.size as 'small' | 'normal' | 'large');
  const r = run('INSERT INTO intakes(date,time,kind,size,kcal,caffeine,note,created_at) VALUES(?,?,?,?,?,?,?,?)',
    b.date, b.time, b.kind, b.size, Math.round(b.kcal ?? est.kcal), Math.round(b.caffeine ?? est.caffeine), b.note, Date.now());
  return intake(Number(r.lastInsertRowid));
});
route('PUT', '/api/intakes/:id', ({ params, body }) => {
  const cur = intake(Number(params.id));
  if (!cur) throw notFound();
  const b = parse(IntakeBody.partial(), body);
  const next = { ...cur, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) };
  // taille ou type changés sans valeur imposée : on ré-estime
  if ((b.size || b.kind) && b.kcal === undefined && b.caffeine === undefined) Object.assign(next, estimateIntake(next.kind, next.size));
  run('UPDATE intakes SET date=?, time=?, kind=?, size=?, kcal=?, caffeine=?, note=? WHERE id=?',
    next.date, next.time, next.kind, next.size, Math.round(next.kcal), Math.round(next.caffeine), next.note, cur.id);
  return intake(cur.id);
});
route('DELETE', '/api/intakes/:id', ({ params }) => {
  if (!run('DELETE FROM intakes WHERE id=?', Number(params.id)).changes) throw notFound();
  return { ok: true };
});

// ── Temps d'écran (Screen Time) ─────────────────────────
route('POST', '/api/sync/screentime', async ({ body }) => syncScreenTime({ full: body.full === true }));
route('GET', '/api/screen/day', async ({ query }) => {
  const d = query.get('date') ? parse(DATE, query.get('date')) : localDate(Date.now(), TZ);
  return screenDay(d);
});
route('POST', '/api/test/screentime', async ({ body }) => {
  const url = typeof body.url === 'string' && body.url.trim() ? body.url.trim().replace(/\/+$/, '') : settings().screentime_url;
  if (!/^https?:\/\//.test(url)) throw bad('Adresse Screen Time invalide');
  return testScreenTime(url);
});

// ── Réglages ────────────────────────────────────────────
route('GET', '/api/settings', () => publicSettings());
route('PUT', '/api/settings', ({ body }) => {
  const patch = parse(SettingsSchema.partial(), body) as Partial<Settings>;
  for (const k of Object.keys(patch) as (keyof Settings)[]) {
    // champ imposé par l'environnement, ou secret renvoyé masqué : on n'y touche pas
    if (envLocked(k) || ((SECRETS as readonly string[]).includes(k) && isMasked(patch[k]))) delete patch[k];
  }
  saveSettings(patch);
  return publicSettings();
});

// ── Synchronisations ────────────────────────────────────
route('POST', '/api/sync/ultrahuman', async ({ body }) => syncUltrahuman({ full: body.full === true }));
route('GET', '/api/ring/raw', ({ query }) => {
  const date = query.get('date') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('date attendue (AAAA-MM-JJ)');
  const shape = rawShape(date);
  if (!shape) throw notFound();
  return shape;
});
route('POST', '/api/sync/presence', async () => syncPresence());
route('POST', '/api/sync/reextract', () => ({ days: reextractAll() }));

/** Vérifie un token Ultrahuman (celui saisi, ou celui enregistré). */
route('POST', '/api/test/ultrahuman', async ({ body }) => {
  const token = typeof body.token === 'string' && body.token && !isMasked(body.token) ? body.token.trim() : settings().uh_token;
  if (!token) throw bad('Aucun token à tester');
  const today = localDate(Date.now(), TZ);
  const m = await fetchRange(today, today, token);
  return { ok: true, days: Object.keys(m).length };
});

route('POST', '/api/test/home-assistant', async ({ body }) => {
  const s = settings();
  const url = typeof body.url === 'string' && body.url ? body.url.trim().replace(/\/+$/, '') : s.ha_url;
  const token = typeof body.token === 'string' && body.token && !isMasked(body.token) ? body.token.trim() : s.ha_token;
  if (!/^https?:\/\//.test(url)) throw bad('Adresse Home Assistant invalide');
  return discover({ ha_url: url, ha_token: token });
});

route('POST', '/api/test/notify', async () => {
  const s = settings();
  if (!s.ha_notify_service) throw bad('Aucun service de notification choisi');
  await notify(s.ha_notify_service, 'Health', 'Notification de test : les rappels de pesée arriveront ici.');
  return { ok: true };
});

// ── Web Push (PWA) ──────────────────────────────────────
const SubSchema = z.object({
  subscription: z.object({ endpoint: z.string().url().max(2000), keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(4).max(100) }) }),
  label: z.string().max(80).default(''),
  origin: z.string().max(200).nullable().default(null),
});
route('GET', '/api/push', () => ({ key: vapid().publicKey, devices: devices().map((d) => ({ endpoint: d.endpoint, label: d.label, created_at: d.created_at })) }));
route('POST', '/api/push/subscribe', ({ body }) => {
  const b = parse(SubSchema, body);
  subscribe(b.subscription, b.label, b.origin);
  return { ok: true };
});
route('POST', '/api/push/unsubscribe', ({ body }) => {
  unsubscribe(parse(z.object({ endpoint: z.string().max(2000) }), body).endpoint);
  return { ok: true };
});
route('POST', '/api/push/test', async () => {
  if (!devices().length) throw bad('Aucun appareil abonné');
  const n = await pushAll({ title: 'Health', body: 'Notification de test : les rappels arriveront ici.', url: '/', tag: 'test' });
  if (!n) throw bad('Aucun envoi réussi (voir le journal)');
  return { sent: n };
});
route('POST', '/api/reminder/run', async () => ({ sent: await weightReminder(), nudge: await outsideNudge() }));

// ── Claude ──────────────────────────────────────────────
route('GET', '/api/ai/presets', () => PRESETS);
route('GET', '/api/ai/analyses', () => analyses());
route('DELETE', '/api/ai/analyses/:id', ({ params }) => { deleteAnalysis(Number(params.id)); return { ok: true }; });
route('GET', '/api/ai/context', ({ query }) => buildContext(Math.min(365, Math.max(1, Number(query.get('days')) || 30))));

route('GET', '/api/logs', () => all('SELECT at, source, ok, message FROM sync_log ORDER BY id DESC LIMIT 100'));
