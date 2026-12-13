// Base SQLite : ouverture, schéma, petites aides de requête.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import path from 'node:path';
import { DATA_DIR } from './config.ts';

export const db = new DatabaseSync(process.env.MOVE_DB === ':memory:' ? ':memory:' : path.join(DATA_DIR, 'move.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- une ligne par jour local ; raw = réponse Ultrahuman compressée (pour pouvoir ré-extraire plus tard)
CREATE TABLE IF NOT EXISTS ring_days (
  date TEXT PRIMARY KEY,
  metrics TEXT NOT NULL,
  raw BLOB,
  synced_at INTEGER NOT NULL
);
-- changements d'état de la personne dans Home Assistant (home / not_home / zone)
CREATE TABLE IF NOT EXISTS presence (at INTEGER PRIMARY KEY, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS weights (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL UNIQUE,
  kg REAL NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS analyses (
  id INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL,
  question TEXT NOT NULL,
  days INTEGER NOT NULL,
  model TEXT NOT NULL,
  response TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER
);
-- abonnements Web Push (un par appareil / navigateur)
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
-- repas planifiés dans Mealie (écrits par Bonap), copiés à chaque synchro
CREATE TABLE IF NOT EXISTS meals (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  entry_type TEXT NOT NULL,
  title TEXT NOT NULL,
  recipe_slug TEXT,
  base_kcal REAL,
  text TEXT NOT NULL DEFAULT '',
  synced_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS meals_date ON meals(date);
-- encas et boissons saisis dans Health
CREATE TABLE IF NOT EXISTS intakes (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  kind TEXT NOT NULL,
  size TEXT NOT NULL,
  kcal REAL NOT NULL,
  caffeine REAL NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS intakes_date ON intakes(date);
-- temps d'écran par jour, copié depuis l'app Screen Time (minutes ; extinction le soir en ms epoch)
CREATE TABLE IF NOT EXISTS screen_days (
  date TEXT PRIMARY KEY,
  total_min REAL NOT NULL,
  by_category TEXT NOT NULL,
  night_off INTEGER,
  night_on INTEGER,
  synced_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  source TEXT NOT NULL,
  ok INTEGER NOT NULL,
  message TEXT NOT NULL
);
`);

export type Param = SQLInputValue | boolean | undefined;
export const clean = (v: Param): SQLInputValue => (v === undefined ? null : typeof v === 'boolean' ? +v : v);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export const all = <T = Row>(sql: string, ...p: Param[]): T[] => db.prepare(sql).all(...p.map(clean)) as T[];
export const get = <T = Row>(sql: string, ...p: Param[]): T | undefined => db.prepare(sql).get(...p.map(clean)) as T | undefined;
export const run = (sql: string, ...p: Param[]) => db.prepare(sql).run(...p.map(clean));

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function getSetting<T = unknown>(key: string, def: T | null = null): T | null {
  const r = get<{ value: string }>('SELECT value FROM settings WHERE key=?', key);
  if (!r) return def;
  try { return JSON.parse(r.value); } catch { return def; }
}
export function setSetting(key: string, value: unknown): void {
  if (value === null || value === undefined) { run('DELETE FROM settings WHERE key=?', key); return; }
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));
}

export function logSync(source: string, ok: boolean, message: string): void {
  run('INSERT INTO sync_log(at,source,ok,message) VALUES(?,?,?,?)', Date.now(), source, ok, message.slice(0, 500));
  run('DELETE FROM sync_log WHERE id NOT IN (SELECT id FROM sync_log ORDER BY id DESC LIMIT 200)');
}
