// Captures d'écran du README, prises sur des données de démonstration fictives : npm run screenshots
// Chromium complet (pas la version « headless shell ») : les champs date et heure y suivent --lang=fr-FR.
// PW_CHANNEL=msedge ou chrome pour utiliser le navigateur de la machine.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type Page } from '@playwright/test';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.github', 'assets');
const PORT = '3296';
const BASE = `http://127.0.0.1:${PORT}`;
const node = (file: string, env: Record<string, string>) => ({
  args: ['--disable-warning=ExperimentalWarning', file],
  opts: { cwd: ROOT, env: { ...process.env, ...env } },
});

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-shots-'));
// aucune synchro automatique ; les variables des sources sont vidées pour ne jamais joindre un vrai service
const env = {
  DATA_DIR: dataDir, PORT, HOST: '127.0.0.1', PUBLIC_URL: '', TZ: 'Europe/Paris', MOVE_NO_SCHEDULER: '1',
  UH_TOKEN: '', HA_URL: '', HA_TOKEN: '', HA_PERSON: '', ANTHROPIC_API_KEY: '', MEALIE_URL: '', MEALIE_TOKEN: '', SCREENTIME_URL: '',
};
const seed = node('server/seed.ts', env);
if (spawnSync(process.execPath, seed.args, { ...seed.opts, stdio: 'inherit' }).status !== 0) throw new Error('Données de démo impossibles à créer');
const srv = node('server/index.ts', env);
const server = spawn(process.execPath, srv.args, { ...srv.opts, stdio: ['ignore', 'ignore', 'inherit'] });
const exited = new Promise((r) => server.once('exit', r));

async function ready() {
  for (let i = 0; i < 50; i++) {
    // un autre serveur déjà sur le port répondrait à sa place : on vérifie que le nôtre tourne encore
    if (server.exitCode !== null) throw new Error(`Le serveur s'est arrêté (port ${PORT} déjà pris ?)`);
    try { if ((await fetch(`${BASE}/healthz`)).ok && server.exitCode === null) return; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Le serveur ne répond pas');
}

/** Détail du temps d'écran d'une journée, normalement lu dans l'app Screen Time : servi ici sans réseau. */
async function screenDay(date: string) {
  const days = await (await fetch(`${BASE}/api/days?from=${date}&to=${date}`)).json() as { screen_min: number | null; screen_by_category: Record<string, number> | null }[];
  const total = days[0]?.screen_min ?? 0;
  const cats = days[0]?.screen_by_category ?? {};
  const top = [['Xcode', 'travail', cats.travail], ['YouTube', 'divertissement', cats.divertissement], ['Instagram', 'social', cats.social], ['Rocket League', 'jeu', cats.jeu]]
    .filter(([, , m]) => (m as number) >= 1).map(([name, category, m]) => ({ name, category, min: Math.round((m as number) * 0.7) }))
    .sort((a, b) => b.min - a.min).slice(0, 3);
  return {
    date, total_min: total, by_category: Object.fromEntries(Object.entries(cats).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])),
    devices: [{ name: 'Mac', min: Math.round(total * 0.55) }, { name: 'iPhone', min: Math.round(total * 0.3) }, { name: 'iPad', min: Math.round(total * 0.15) }],
    top, night_off: null, url: '',
  };
}

async function open(browser: Browser, theme: 'light' | 'dark', mobile: boolean): Promise<Page> {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    colorScheme: theme, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  await ctx.addInitScript((t) => {
    localStorage.setItem('move-theme', t);
    localStorage.setItem('move:section:Sources', 'open');
  }, theme);
  await ctx.route('**/api/screen/day?**', async (route) => {
    const date = new URL(route.request().url()).searchParams.get('date') ?? '';
    await route.fulfill({ json: await screenDay(date) });
  });
  return ctx.newPage();
}

async function shot(page: Page, url: string, name: string, before?: (p: Page) => Promise<void>) {
  await page.goto(BASE + url);
  await page.waitForLoadState('networkidle');
  await page.evaluate('document.fonts.ready');
  if (before) await before(page);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`  ${name}.png`);
}

try {
  await ready();
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chromium', args: ['--lang=fr-FR', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

  const dark = await open(browser, 'dark', false);
  await shot(dark, '/', 'controle');
  await shot(dark, '/sommeil', 'sommeil');
  await shot(dark, '/activite', 'activite');
  await shot(dark, '/sorties', 'sorties');

  const light = await open(browser, 'light', false);
  await shot(light, '/', 'controle-clair');
  await shot(light, '/alimentation', 'alimentation');
  await shot(light, '/poids', 'poids');

  const phone = await open(browser, 'dark', true);
  await shot(phone, '/', 'mobile-controle');

  await browser.close();
} finally {
  if (server.exitCode === null) { server.kill(); await exited; }
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
