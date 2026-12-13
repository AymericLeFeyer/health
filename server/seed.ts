// Données de démonstration (fictives) pour les captures d'écran du README : 90 jours de bague, de sorties,
// de repas, de pesées et de temps d'écran, jusqu'à maintenant. Aucune donnée réelle, aucun appel réseau.
//   DATA_DIR=/tmp/health-demo node --disable-warning=ExperimentalWarning server/seed.ts
// Refuse de toucher une base existante.
import fs from 'node:fs';
import path from 'node:path';
import { addDays, dayStart, localDate, localHour } from '../shared/time.ts';
import { emptyRingDay, type RingDay, type RingInsight } from '../shared/metrics.ts';
import { estimateIntake, type PortionSize } from '../shared/food.ts';

if (!process.env.DATA_DIR) throw new Error('DATA_DIR est obligatoire (dossier vide pour la démo)');
if (fs.existsSync(path.join(path.resolve(process.env.DATA_DIR), 'move.db'))) throw new Error('Une base existe déjà dans DATA_DIR : la démo ne s’écrit que dans un dossier neuf');

const { run, setSetting, tx } = await import('./db.ts');
const { TZ } = await import('./config.ts');
const { saveSettings } = await import('./settings.ts');

const DAYS = 182;
const NOW = Date.now();
const TODAY = localDate(NOW, TZ);
const NOW_H = localHour(NOW, TZ);

// hasard reproductible
let seed = 20261213;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const between = (a: number, b: number) => a + rnd() * (b - a);
const chance = (p: number) => rnd() < p;
const gauss = (sd = 1) => (rnd() + rnd() + rnd() - 1.5) * 2 * sd;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const round = (v: number, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const pickOne = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];
/** Instant (ms) de l'heure décimale `h` du jour local `date` (h ≥ 24 : lendemain). */
const at = (date: string, h: number) => dayStart(date, TZ) + h * 3600e3;
const hhmm = (h: number) => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;

const dates = Array.from({ length: DAYS }, (_, i) => addDays(TODAY, i - DAYS + 1));
const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 = dimanche
/** Progrès au fil des semaines : la personne bouge un peu plus vers la fin. */
const progress = (i: number) => i / (DAYS - 1);

// ── Sorties (Home Assistant) ─────────────────────────────
interface Out { start: number; end: number; state: string; walk: number } // heures locales ; walk = pas par minute
const outings = new Map<string, Out[]>();
dates.forEach((d, i) => {
  const w = dow(d), p = progress(i), list: Out[] = [];
  if (w === 4) list.push({ start: between(8.4, 8.9), end: between(17.8, 18.6), state: 'Bureau', walk: 0 });
  else if (w >= 1 && w <= 5) {
    if (chance(0.35 + 0.35 * p)) { const s = between(12.2, 12.8); list.push({ start: s, end: s + between(0.3, 0.75), state: 'not_home', walk: between(85, 105) }); }
    if (chance(0.3)) { const s = between(17.6, 18.6); list.push({ start: s, end: s + between(0.4, 0.9), state: 'not_home', walk: between(30, 50) }); }
  } else if (w === 6) {
    const s = between(10.2, 10.9); list.push({ start: s, end: s + between(0.9, 1.5), state: 'not_home', walk: between(25, 40) });
    if (chance(0.55)) { const t = between(14.5, 15.5); list.push({ start: t, end: t + between(1.5, 3.5), state: 'not_home', walk: between(45, 70) }); }
  } else if (chance(0.45 + 0.3 * p)) { const s = between(14, 15.2); list.push({ start: s, end: s + between(1.2, 2.6), state: chance(0.3) ? 'Parc' : 'not_home', walk: between(70, 95) }); }
  if (d === TODAY && !list.length && NOW_H > 11.5) list.push({ start: 10.4, end: 11.05, state: 'not_home', walk: 75 }); // boulangerie
  // aujourd'hui : ce qui a déjà commencé ; une sortie pas encore finie reste en cours
  outings.set(d, d === TODAY ? list.filter((o) => o.start < NOW_H - 0.3) : list);
});

// ── Nuits (la nuit d'un jour J va de J-1 au matin de J) ─
interface Night { bed: number; wake: number } // bed en heures du soir de J-1 (24.5 = 0 h 30), wake en heures du matin de J
const nights = new Map<string, Night>();
for (const d of dates) {
  const weekendEve = [0, 6].includes(dow(d)); // samedi et dimanche matin : nuit plus tardive
  const bed = clamp(23.25 + (weekendEve ? 0.6 : 0) + gauss(0.35), 22.4, 25.4);
  const wake = clamp((weekendEve ? 8.3 : 7.25) + gauss(0.3), 6.4, 9.6);
  nights.set(d, { bed, wake });
}

/** Hypnogramme d'une nuit : cycles d'environ 90 min, plus de profond au début, plus de paradoxal à la fin. */
function hypnogram(startS: number, endS: number): [number, number, string][] {
  const segs: [number, number, string][] = [];
  let t = startS;
  const push = (type: string, min: number) => { const e = Math.min(endS, t + Math.round(min * 60)); if (e > t) segs.push([t, e, type]); t = e; };
  push('awake', between(6, 16));
  let cycle = 0;
  while (t < endS - 600) {
    const late = cycle / 5;
    push('light_sleep', between(18, 32));
    push('deep_sleep', between(18, 38) * (1 - late * 0.75));
    push('light_sleep', between(8, 16));
    push('rem_sleep', between(10, 18) + late * between(12, 22));
    if (chance(0.55)) push('awake', between(3, 11));
    cycle++;
  }
  if (t < endS) push('awake', (endS - t) / 60);
  return segs;
}

// ── Bague Ultrahuman ─────────────────────────────────────
const ring = new Map<string, RingDay>();
const activeByDay: number[] = [];
dates.forEach((d, i) => {
  const r = emptyRingDay();
  const isToday = d === TODAY;
  const night = nights.get(d)!, prev = addDays(d, -1);
  const upTo = isToday ? NOW_H : 24;
  const tomorrowBed = (nights.get(addDays(d, 1))?.bed ?? 23.3);

  // pas par heure : un fond à la maison, la marche pendant les sorties, la journée au bureau
  const hourly = new Array(24).fill(0);
  for (let h = 0; h < 24; h++) {
    if (h + 1 <= night.wake || h >= tomorrowBed || h >= upTo) continue;
    hourly[h] = Math.max(0, between(50, 230) + (h === 8 || h === 19 ? 90 : 0)) * Math.min(1, upTo - h);
  }
  let walkMin = 0;
  for (const o of outings.get(d)!) {
    const end = Math.min(o.end, upTo); // sortie en cours : jusqu'à maintenant
    for (let h = Math.floor(o.start); h < Math.ceil(end) && h < 24; h++) {
      const min = (Math.min(end, h + 1) - Math.max(o.start, h)) * 60;
      if (min <= 0 || h >= upTo) continue;
      if (o.state === 'Bureau') hourly[h] += min * between(4, 9) + (h === 8 || h === 12 || h === 17 ? min * 25 : 0);
      else { hourly[h] += min * o.walk; walkMin += o.walk > 60 ? min : min * 0.4; }
    }
    if (o.state === 'Bureau') walkMin += between(35, 55);
  }
  r.steps_hourly = hourly.map((x) => Math.round(x));
  r.steps = r.steps_hourly.reduce((a, b) => a + b, 0);
  r.active_minutes = Math.round(walkMin + between(4, 14));
  activeByDay.push(r.active_minutes);
  r.weekly_active_minutes = activeByDay.slice(-7).reduce((a, b) => a + b, 0);
  r.inactive_minutes = Math.round(clamp((Math.min(upTo, tomorrowBed) - night.wake) * 60 * 0.58 - walkMin, 30, 900));
  r.movement_index = Math.round(clamp(35 + r.steps / 220 + gauss(5), 20, 96));
  r.vo2_max = round(40.6 + progress(i) * 1.2 + gauss(0.2), 1);

  // nuit
  const startS = Math.round(at(prev, night.bed) / 1000), endS = Math.round(at(d, night.wake) / 1000);
  const hyp = hypnogram(startS, endS);
  const stage = (t: string) => Math.round(hyp.filter((s) => s[2] === t).reduce((a, s) => a + s[1] - s[0], 0) / 60);
  r.hypnogram = hyp;
  r.bedtime_start = startS; r.bedtime_end = endS;
  r.sleep_in_bed_min = Math.round((endS - startS) / 60);
  r.sleep_deep_min = stage('deep_sleep'); r.sleep_rem_min = stage('rem_sleep'); r.sleep_light_min = stage('light_sleep'); r.sleep_awake_min = stage('awake');
  r.sleep_total_min = r.sleep_deep_min + r.sleep_rem_min + r.sleep_light_min;
  r.sleep_efficiency = Math.round((r.sleep_total_min / r.sleep_in_bed_min) * 100);
  r.sleep_restorative_pct = Math.round(((r.sleep_deep_min + r.sleep_rem_min) / r.sleep_total_min) * 100);
  r.sleep_cycles = Math.max(3, Math.round(r.sleep_total_min / 92));
  r.sleep_tosses = Math.round(between(14, 38));
  r.sleep_temp_dev = round(gauss(0.25), 1);
  const lateBed = night.bed > 23.9;
  r.sleep_score = Math.round(clamp(65 + (r.sleep_total_min - 430) / 6 + (r.sleep_efficiency - 88) * 0.8 - (lateBed ? 5 : 0) + gauss(4), 50, 94));
  r.sleep_hrv = Math.round(clamp(44 + (r.sleep_score - 75) * 0.4 + progress(i) * 4 + gauss(4), 28, 72));
  r.sleep_rhr = Math.round(clamp(55 - (r.sleep_score - 75) * 0.1 - progress(i) * 1.5 + gauss(1.5), 47, 64));
  r.hrv_avg = Math.round(r.sleep_hrv - between(2, 7));
  r.rhr = r.sleep_rhr;
  r.recovery_index = Math.round(clamp(60 + (r.sleep_score - 72) * 0.7 + (r.sleep_hrv - 44) * 0.8 + gauss(5), 30, 97));
  r.spo2 = Math.round(clamp(97 + gauss(0.6), 95, 99));
  r.skin_temp = round(34.1 + r.sleep_temp_dev + gauss(0.15), 1);
  r.alertness_min = Math.round(between(18, 55));

  // fréquence cardiaque et VFC par heure
  const hr: (number | null)[] = new Array(24).fill(null), hrv: (number | null)[] = new Array(24).fill(null);
  for (let h = 0; h < 24 && h < upTo; h++) {
    const asleep = h < night.wake || h >= tomorrowBed;
    const moving = r.steps_hourly[h] / 60;
    hr[h] = Math.round(asleep ? r.sleep_rhr + between(0, 5) : 64 + moving * 0.6 + between(0, 8));
    hrv[h] = Math.round(asleep ? r.sleep_hrv + between(-6, 10) : r.hrv_avg - between(4, 14));
  }
  r.hr_hourly = hr; r.hrv_hourly = hrv;
  const hrs = hr.filter((x): x is number => x !== null);
  r.hr_avg = round(hrs.reduce((a, b) => a + b, 0) / hrs.length, 1);
  r.hr_min = Math.min(...hrs) - 2;
  r.hr_max = Math.round(Math.max(...hrs) + between(15, 35));
  r.hr_last = isToday ? Math.round(between(66, 76)) : hrs[hrs.length - 1];
  r.hr_last_at = Math.round((isToday ? NOW - between(4, 12) * 60e3 : at(d, 23.9)) / 1000);

  // ce que dit la bague
  const tone = (v: number, good: number, warn: number): RingInsight['tone'] => (v >= good ? 'good' : v >= warn ? 'neutral' : 'warning');
  const word = (t: RingInsight['tone']) => (t === 'good' ? 'Optimal' : t === 'neutral' ? 'Bon' : 'À surveiller');
  const ins = (area: RingInsight['area'], title: string, t: RingInsight['tone'], text = word(t)) => r.insights.push({ area, title, text, tone: t });
  ins('sleep', 'Efficacité', tone(r.sleep_efficiency, 90, 84));
  ins('sleep', 'Durée totale', tone(r.sleep_total_min, 450, 400));
  ins('sleep', 'Sommeil réparateur', tone(r.sleep_restorative_pct, 45, 38));
  ins('sleep', 'Horaire', lateBed ? 'warning' : 'good');
  ins('sleep', 'Température', Math.abs(r.sleep_temp_dev) < 0.3 ? 'good' : 'neutral', Math.abs(r.sleep_temp_dev) < 0.3 ? 'Dans la norme' : 'Élevée');
  ins('sleep', 'Agitation', 'neutral', r.sleep_tosses > 30 ? `Légère agitation (${r.sleep_tosses} retournements)` : `Sommeil calme (${r.sleep_tosses} retournements)`);
  const dHrv = Math.round(gauss(3)), dRhr = Math.round(gauss(1.2));
  r.insights.push({ area: 'recovery', title: 'Zone de VFC', text: `${r.sleep_hrv} ms · référence 7 j : ${r.sleep_hrv - dHrv - 2}-${r.sleep_hrv - dHrv + 6} ms`, tone: 'neutral' });
  r.insights.push({ area: 'recovery', title: 'Tendance VFC', text: `${dHrv >= 0 ? '+' : ''}${dHrv} ms par rapport à ta moyenne`, tone: dHrv > 0 ? 'good' : dHrv < 0 ? 'warning' : 'neutral' });
  r.insights.push({ area: 'recovery', title: 'Tendance FC au repos', text: `${dRhr >= 0 ? '+' : ''}${dRhr} bpm par rapport à ta moyenne`, tone: dRhr < 0 ? 'good' : dRhr > 0 ? 'warning' : 'neutral' });
  r.insights.push({ area: 'activity', title: 'Vivacité matinale', text: `${r.alertness_min < 30 ? 'Optimal' : 'Bon'} · pleinement réveillé en ${r.alertness_min} min`, tone: r.alertness_min < 30 ? 'good' : 'neutral' });
  ring.set(d, r);
});

// ── Repas (Bonap / Mealie) ───────────────────────────────
const LUNCH: [string, number][] = [
  ['Salade de lentilles, œuf mollet', 650], ['Bowl quinoa, feta et avocat', 730], ['Croque-monsieur et salade verte', 780],
  ['Wok de nouilles aux légumes', 710], ['Taboulé libanais et falafels', 740], ['Omelette aux fines herbes et pommes sautées', 670],
  ['Pâtes au pesto et tomates cerises', 820], ['Soupe de potiron et tartines', 580], ['Quiche lorraine et salade', 770],
];
const DINNER: [string, number][] = [
  ['Poulet rôti et pommes de terre', 860], ['Curry de lentilles corail', 730], ['Lasagnes à la bolognaise', 950],
  ['Saumon, riz et brocolis', 820], ['Risotto aux champignons', 840], ['Chili sin carne', 770], ['Hachis parmentier', 910],
  ['Blanquette de veau', 940], ['Couscous aux légumes', 830], ['Pizza maison', 1020], ['Tacos au poulet', 890],
  ['Gratin de courgettes', 670], ['Burger maison et frites au four', 1070], ['Velouté de carottes et tartine chèvre', 620],
];
const BREAKFAST: [string, number][] = [['Tartines beurre-confiture', 380], ['Porridge à la banane', 420], ['Granola et yaourt grec', 450], ['Œufs brouillés et pain complet', 470]];
const DESSERT: [string, number][] = [['Yaourt et fruits rouges', 150], ['Compote pomme-cannelle', 110], ['Moelleux au chocolat', 340]];
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const portion = (): string => (chance(0.12) ? '[p:large]' : chance(0.1) ? '[p:small]' : '');

let mealId = 1000;
const meals: { id: number; date: string; type: string; title: string; kcal: number; text: string }[] = [];
for (const d of [...dates, addDays(TODAY, 1)]) {
  const tomorrow = d > TODAY;
  if (!tomorrow && chance(0.8)) { const [t, k] = pickOne(BREAKFAST); meals.push({ id: mealId++, date: d, type: 'breakfast', title: t, kcal: k, text: '[s:1][c:plat]' }); }
  if (!tomorrow && dow(d) !== 4 && chance(0.93)) { const [t, k] = pickOne(LUNCH); meals.push({ id: mealId++, date: d, type: 'lunch', title: t, kcal: k, text: `[s:2][c:plat]${portion()}` }); }
  if (tomorrow || chance(0.95)) {
    const [t, k] = pickOne(DINNER);
    meals.push({ id: mealId++, date: d, type: 'dinner', title: t, kcal: k, text: `[s:2][c:plat]${portion()}` });
    if (chance(0.3)) { const [dt, dk] = pickOne(DESSERT); meals.push({ id: mealId++, date: d, type: 'dinner', title: dt, kcal: dk, text: '[s:2][c:dessert]' }); }
  }
}

// ── Encas et boissons ────────────────────────────────────
const intakes: { date: string; time: string; kind: string; size: PortionSize }[] = [];
for (const d of dates) {
  const n = nights.get(d)!;
  const add = (h: number, kind: string, size: PortionSize = 'normal') => {
    if (d === TODAY && h > NOW_H) return;
    intakes.push({ date: h >= 24 ? addDays(d, 1) : d, time: hhmm(h), kind, size });
  };
  add(n.wake + between(0.3, 0.8), 'coffee', chance(0.3) ? 'large' : 'normal');
  if (chance(0.25)) add(between(10, 11.2), 'holy_energy');
  if (chance(0.45)) add(between(13.5, 16.2), 'coffee', 'small');
  if (chance(0.3)) add(between(15.8, 17.2), 'sweet', chance(0.3) ? 'small' : 'normal');
  if (chance(0.2)) add(between(19.5, 20.8), 'cola');
  if (chance(0.2)) add(between(21.4, 23.2), chance(0.6) ? 'salty' : 'sweet');
  if (chance(0.35)) add(between(10, 18), 'holy_hydration');
}

// ── Pesées ───────────────────────────────────────────────
const weights: { date: string; kg: number }[] = [];
for (let i = DAYS - 1, step = 0; i >= 0; i -= step) {
  const d = dates[i];
  weights.push({ date: d, kg: round(82.8 - progress(i) * 3.6 + gauss(0.15), 1) });
  step = i === DAYS - 1 ? 2 : 3 + Math.floor(rnd() * 3);
}

// ── Temps d'écran (Screen Time) ──────────────────────────
const screen: { date: string; total: number; cats: Record<string, number>; off: number | null; on: number | null }[] = [];
for (const d of dates) {
  const w = dow(d), weekend = w === 0 || w === 6, office = w === 4;
  const part = d === TODAY ? clamp((NOW_H - 8) / 15, 0.05, 1) : 1;
  const cats: Record<string, number> = {
    travail: weekend ? between(0, 25) : office ? between(40, 90) : between(260, 380),
    divertissement: weekend ? between(140, 260) : between(50, 140),
    social: between(30, 75), jeu: weekend ? between(40, 150) : chance(0.4) ? between(20, 70) : 0,
    communication: between(15, 45), utilitaire: between(8, 25),
  };
  for (const k of Object.keys(cats)) cats[k] = round(cats[k] * part, 1);
  const next = nights.get(addDays(d, 1));
  const gap = chance(0.25) ? between(0, 8) : between(15, 70);
  screen.push({
    date: d, total: round(Object.values(cats).reduce((a, b) => a + b, 0), 1), cats,
    off: next ? Math.round(at(d, next.bed) - gap * 60e3) : null,
    on: next ? Math.round(at(addDays(d, 1), next.wake + between(0.05, 0.3))) : null,
  });
}

// ── Écriture ─────────────────────────────────────────────
tx(() => {
  for (const [d, r] of ring) run('INSERT INTO ring_days(date,metrics,raw,synced_at) VALUES(?,?,NULL,?)', d, JSON.stringify(r), NOW);

  run('INSERT INTO presence(at,state) VALUES(?,?)', at(dates[0], 0), 'home');
  for (const d of dates) for (const o of outings.get(d)!) {
    run('INSERT INTO presence(at,state) VALUES(?,?)', Math.round(at(d, o.start)), o.state);
    if (at(d, o.end) < NOW) run('INSERT INTO presence(at,state) VALUES(?,?)', Math.round(at(d, o.end)), 'home');
  }

  for (const m of meals) run('INSERT INTO meals(id,date,entry_type,title,recipe_slug,base_kcal,text,synced_at) VALUES(?,?,?,?,?,?,?,?)', m.id, m.date, m.type, m.title, slug(m.title), m.kcal, m.text, NOW);
  for (const i of intakes) {
    const e = estimateIntake(i.kind, i.size);
    run('INSERT INTO intakes(date,time,kind,size,kcal,caffeine,note,created_at) VALUES(?,?,?,?,?,?,?,?)', i.date, i.time, i.kind, i.size, e.kcal, e.caffeine, '', NOW);
  }
  for (const w of weights) run('INSERT INTO weights(date,kg,note,created_at) VALUES(?,?,?,?)', w.date, w.kg, '', NOW);
  for (const s of screen) run('INSERT INTO screen_days(date,total_min,by_category,night_off,night_on,synced_at) VALUES(?,?,?,?,?,?)', s.date, s.total, JSON.stringify(s.cats), s.off, s.on, NOW);

  // sources « branchées » avec des valeurs factices (domaines .invalid : rien ne peut être joint)
  saveSettings({
    uh_token: 'demo-ultrahuman-token', ha_url: 'http://homeassistant.invalid', ha_token: 'demo-ha-token', ha_person: 'person.demo',
    mealie_url: 'http://mealie.invalid', mealie_token: 'demo-mealie-token', screentime_url: 'http://screentime.invalid',
    height_cm: 178, birth_year: 1991, sex: 'homme', steps_goal: 7000, outside_goal_min: 60, weight_goal_kg: 78, kcal_goal: 2300,
  });
  setSetting('uh_extract_v', 2);
  setSetting('uh_backfill_done', true);
  setSetting('uh_last_sync', NOW - 3 * 60e3);
  setSetting('ha_person_synced', 'person.demo');
  setSetting('ha_norm', '2:100');
  setSetting('ha_covered_from', at(dates[0], 0));
  setSetting('ha_synced_until', NOW - 4 * 60e3);
  setSetting('mealie_synced', NOW - 12 * 60e3);
  setSetting('screentime_synced', NOW - 6 * 60e3);
  const log = (source: string, ago: number, message: string) => run('INSERT INTO sync_log(at,source,ok,message) VALUES(?,?,1,?)', NOW - ago * 60e3, source, message);
  log('mealie', 12, `${meals.length} repas (${dates[0]} → ${addDays(TODAY, 1)})`);
  log('screentime', 6, '5 jours');
  log('home_assistant', 4, '2 changement(s) d’état');
  log('ultrahuman', 3, '7 jour(s) mis à jour');
});

console.log(`Démo : ${DAYS} jours (${dates[0]} → ${TODAY}), ${meals.length} repas, ${intakes.length} encas et boissons, ${weights.length} pesées`);
