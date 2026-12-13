// Tests de l'API : un vrai serveur sur un dossier de données temporaire, sans accès réseau externe.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
let proc: ChildProcess;
let dir: string;

async function req(method: string, p: string, body?: unknown) {
  const r = await fetch(BASE + p, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j: unknown = t;
  try { j = JSON.parse(t); } catch { /* texte */ }
  return { status: r.status, body: j as Record<string, unknown> & unknown[] };
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-test-'));
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dir, MOVE_NO_SCHEDULER: '1', UH_TOKEN: '', HA_URL: '', HA_TOKEN: '', ANTHROPIC_API_KEY: '', MEALIE_URL: '', MEALIE_TOKEN: '', SCREENTIME_URL: '' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + '/healthz')).ok) return; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('le serveur ne démarre pas');
});
after(() => { proc.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

test('l’API répond sans authentification, et refuse les requêtes d’une autre origine', async () => {
  assert.equal((await req('GET', '/api/status')).status, 200);
  const r = await fetch(BASE + '/api/weights', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://ailleurs.example' }, body: '{}' });
  assert.equal(r.status, 403);
});

test('réglages : les secrets ne sont jamais renvoyés en clair', async () => {
  const r = await req('PUT', '/api/settings', { anthropic_key: 'sk-ant-abcdef123456', height_cm: 180 });
  assert.equal(r.status, 200);
  assert.equal(r.body.anthropic_key, '••••3456');
  assert.equal(r.body.height_cm, 180);
  // le formulaire renvoie la valeur masquée : la vraie clé est conservée
  await req('PUT', '/api/settings', { anthropic_key: '••••3456' });
  const ctx = await req('GET', '/api/settings');
  assert.equal(ctx.body.anthropic_key, '••••3456');
  assert.equal((ctx.body.configured as Record<string, boolean>).claude, true);
  assert.equal((await req('PUT', '/api/settings', { ha_person: 'pas une entité' })).status, 400);
});

test('poids : saisie, remplacement le même jour, rappel', async () => {
  const st0 = await req('GET', '/api/status');
  assert.equal((st0.body.weight as { due: boolean }).due, true);
  const today = st0.body.today as string;
  assert.equal((await req('POST', '/api/weights', { date: today, kg: 81.2 })).status, 200);
  assert.equal((await req('POST', '/api/weights', { date: today, kg: 80.9, note: 'matin' })).status, 200);
  const list = await req('GET', '/api/weights');
  assert.equal(list.body.length, 1);
  assert.equal((list.body[0] as { kg: number }).kg, 80.9);
  assert.equal(((await req('GET', '/api/status')).body.weight as { due: boolean }).due, false);
  assert.equal((await req('POST', '/api/weights', { date: '2999-01-01', kg: 80 })).status, 400);
  assert.equal((await req('POST', '/api/weights', { date: today, kg: 5 })).status, 400);
  const days = await req('GET', `/api/days?from=${today}&to=${today}`);
  assert.equal((days.body[0] as { weight: number }).weight, 80.9);
});

test('contexte envoyé à Claude', async () => {
  const r = await req('GET', '/api/ai/context?days=7');
  assert.equal(r.status, 200);
  assert.match(String(r.body), /Taille : 180 cm/);
  assert.match(String(r.body), /IMC 25/);
  assert.match(String(r.body), /date,pas,mouvement/);
});

test('synchro sans configuration : erreur lisible', async () => {
  const r = await req('POST', '/api/sync/ultrahuman', {});
  assert.equal(r.status, 400);
  assert.match(String(r.body.error), /Token Ultrahuman/);
});

test('push : clé publique, abonnement, désabonnement', async () => {
  const k = await req('GET', '/api/push');
  assert.equal(k.status, 200);
  assert.match(String(k.body.key), /^[A-Za-z0-9_-]{80,}$/);
  assert.equal((await req('GET', '/api/push')).body.key, k.body.key); // stable
  const sub = { endpoint: 'https://push.example.invalid/abc', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } };
  assert.equal((await req('POST', '/api/push/subscribe', { subscription: sub, label: 'test' })).status, 200);
  assert.equal(((await req('GET', '/api/push')).body.devices as unknown[]).length, 1);
  assert.equal((await req('POST', '/api/push/subscribe', { subscription: { endpoint: 'pas une url', keys: {} } })).status, 400);
  assert.equal((await req('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint })).status, 200);
  assert.equal(((await req('GET', '/api/push')).body.devices as unknown[]).length, 0);
  assert.equal((await req('POST', '/api/push/test', {})).status, 400);
});

test('alimentation : encas et boissons, résumé dans les journées, Mealie non configuré', async () => {
  const today = (await req('GET', '/api/status')).body.today as string;
  const a = await req('POST', '/api/intakes', { date: today, time: '15:30', kind: 'holy_energy' });
  assert.equal(a.status, 200);
  assert.equal(a.body.kcal, 20);
  assert.equal(a.body.caffeine, 100);
  const b = await req('POST', '/api/intakes', { date: today, time: '22:10', kind: 'salty', size: 'large', kcal: 450 });
  assert.equal(b.body.kcal, 450);
  assert.equal((await req('PUT', `/api/intakes/${b.body.id}`, { size: 'small' })).body.kcal, 115);
  assert.equal((await req('POST', '/api/intakes', { date: today, time: '25:00', kind: 'sweet' })).status, 400);
  assert.equal((await req('POST', '/api/intakes', { date: today, time: '10:00', kind: 'whisky' })).status, 400);
  const food = await req('GET', `/api/food?from=${today}`);
  assert.equal((food.body.intakes as unknown[]).length, 2);
  const day = (await req('GET', `/api/days?from=${today}&to=${today}`)).body[0] as Record<string, number | null>;
  assert.equal(day.kcal_extra, 135);
  assert.equal(day.caffeine_late_mg, 100);
  assert.equal(day.kcal_late, 115);
  assert.equal(day.kcal_total, null); // aucun repas planifié
  assert.equal((await req('DELETE', `/api/intakes/${a.body.id}`)).status, 200);
  const sync = await req('POST', '/api/sync/mealie', {});
  assert.equal(sync.status, 400);
  assert.match(String(sync.body.error), /Mealie non configuré/);
  const st = await req('PUT', '/api/settings', { mealie_url: 'http://mealie.invalid:9000/', mealie_token: 'tok-abcdef9876', kcal_goal: 2200 });
  assert.equal(st.body.mealie_token, '••••9876');
  assert.equal(st.body.mealie_url, 'http://mealie.invalid:9000');
  assert.equal((st.body.configured as Record<string, boolean>).mealie, true);
});

test('temps d’écran : non configuré, la synchro et le détail répondent 400 ; les journées gardent leurs champs vides', async () => {
  assert.equal((await req('POST', '/api/sync/screentime', {})).status, 400);
  assert.equal((await req('GET', '/api/screen/day?date=2026-01-01')).status, 400);
  assert.equal((await req('POST', '/api/test/screentime', { url: 'pas une adresse' })).status, 400);
  const st = await req('GET', '/api/status');
  assert.equal((st.body as unknown as { sources: { screentime: { configured: boolean } } }).sources.screentime.configured, false);
  const days = (await req('GET', '/api/days?from=2026-01-01&to=2026-01-02')).body as unknown as { screen_min: number | null }[];
  assert.equal(days[0].screen_min, null);
});
