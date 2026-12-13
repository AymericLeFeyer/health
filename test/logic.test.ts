// Tests de la logique pure : dates, sorties, statistiques, extraction Ultrahuman (données synthétiques).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dayStart, localDate, localHour, weekday } from '../shared/time.ts';
import { distanceM, normalizeFixes, outingsFrom, presenceByDay } from '../shared/presence.ts';
import { pearson, regression, rolling, strength } from '../shared/stats.ts';
import { extractDay } from '../server/ultrahuman.ts';

const TZ = 'Europe/Paris';
const at = (iso: string) => Date.parse(iso);

test('dates locales et changements d’heure', () => {
  assert.equal(dayStart('2026-12-05', TZ), at('2026-12-04T23:00:00Z'));
  assert.equal(dayStart('2026-07-01', TZ), at('2026-06-30T22:00:00Z'));
  assert.equal(dayStart('2026-03-29', TZ), at('2026-03-28T23:00:00Z')); // jour du passage à l'heure d'été
  assert.equal(localDate(at('2026-12-04T23:30:00Z'), TZ), '2026-12-05');
  assert.equal(localHour(at('2026-12-04T23:30:00Z'), TZ), 0.5);
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(weekday('2026-12-07'), 0); // lundi
});

test('sorties : fusion des retours éclair et suppression des sorties trop courtes', () => {
  const tr = [
    { at: at('2026-12-01T08:00:00Z'), state: 'not_home' },
    { at: at('2026-12-01T09:00:00Z'), state: 'home' },
    { at: at('2026-12-01T09:02:00Z'), state: 'Travail' }, // retour de 2 min : fusion
    { at: at('2026-12-01T10:00:00Z'), state: 'home' },
    { at: at('2026-12-01T12:00:00Z'), state: 'not_home' }, // 3 min : ignorée
    { at: at('2026-12-01T12:03:00Z'), state: 'home' },
    { at: at('2026-12-01T13:00:00Z'), state: 'unavailable' }, // ignoré
  ];
  const o = outingsFrom(tr, at('2026-12-01T20:00:00Z'));
  assert.equal(o.length, 1);
  assert.equal(o[0].end - o[0].start, 2 * 3600e3);
  assert.equal(o[0].zone, 'Travail');
});

test('sorties : découpage à minuit et sortie en cours', () => {
  const tr = [
    { at: at('2026-12-01T22:00:00Z'), state: 'home' },
    { at: at('2026-12-01T22:30:00Z'), state: 'not_home' }, // 23h30 heure de Paris
    { at: at('2026-12-02T00:30:00Z'), state: 'home' }, // 1h30
    { at: at('2026-12-02T15:00:00Z'), state: 'not_home' },
  ];
  const now = at('2026-12-02T16:00:00Z');
  const days = presenceByDay(outingsFrom(tr, now), '2026-12-01', '2026-12-03', TZ, at('2026-12-01T22:00:00Z'), now);
  assert.deepEqual(days.map((d) => [d.date, d.outsideMin, d.outings, d.known]), [
    ['2026-12-01', 30, 1, true],
    ['2026-12-02', 90 + 60, 1, true], // 1h30 après minuit + 1 h en cours
    ['2026-12-03', 0, 0, false], // futur
  ]);
});

test('jours sans donnée de présence', () => {
  const days = presenceByDay([], '2026-11-01', '2026-11-02', TZ, null, Date.now());
  assert.ok(days.every((d) => !d.known));
});

test('statistiques', () => {
  assert.equal(pearson([[1, 2], [2, 4], [3, 6]])!.toFixed(3), '1.000');
  assert.equal(pearson([[1, 3], [2, 2], [3, 1]])!.toFixed(3), '-1.000');
  assert.equal(pearson([[1, 1], [2, 1], [3, 1]]), null);
  assert.equal(pearson([[1, 1], [2, 2]]), null);
  assert.deepEqual(regression([[0, 1], [1, 3], [2, 5]]), { a: 1, b: 2 });
  assert.deepEqual(rolling([1, null, 3, 5], 2), [1, 1, 3, 4]);
  assert.equal(strength(0.8), 'forte positive');
  assert.equal(strength(-0.1), 'négligeable');
});

test('extraction Ultrahuman sur une journée synthétique', () => {
  const day0 = dayStart('2026-12-04', TZ) / 1000;
  const items = [
    { type: 'steps', object: { total: 1500, values: [{ value: 100, timestamp: day0 + 3600 * 9 + 60 }, { value: 50, timestamp: day0 + 3600 * 9 + 400 }, { value: 7, timestamp: day0 + 3600 * 23 + 10 }] } },
    { type: 'hr', object: { values: [{ value: 60, timestamp: day0 }, { value: 80, timestamp: day0 + 10 }, { value: 0, timestamp: day0 + 20 }] } },
    { type: 'hrv', object: { avg: 70, trend_title: '-5', trend_direction: 'negative', values: [{ value: 50, timestamp: day0 + 3600 * 2 }, { value: 70, timestamp: day0 + 3600 * 2 + 300 }] } },
    { type: 'night_rhr', object: { avg: 58 } },
    { type: 'temp', object: { values: [{ value: 35.0, timestamp: 1 }, { value: 36.0, timestamp: 2 }, { value: 0, timestamp: 3 }] } },
    { type: 'recovery_index', object: { value: 80 } },
    { type: 'movement_index', object: { value: 40 } },
    { type: 'active_minutes', object: { value: 12 } },
    { type: 'inactive_time', object: { value: 300 } },
    { type: 'vo2_max', object: { value: 33 } },
    { type: 'weekly_active_minutes', object: { value: 95 } },
    { type: 'morning_alertness', object: { status: 'low_activity' } },
    { type: 'Sleep', object: {
      index_valid: false, // la bague met parfois ce drapeau alors que la nuit est complète
      bedtime_start: day0 - 3600, bedtime_end: day0 + 7 * 3600,
      sleep_score: { score: 84 }, total_sleep: { minutes: 450 }, time_in_bed: { minutes: 480 }, sleep_efficiency: { percentage: 90 },
      deep_sleep: { minutes: 80 }, rem_sleep: { minutes: 100 }, light_sleep: { minutes: 270 },
      sleep_stages: [{ type: 'awake', stage_time: 1800 }], full_sleep_cycles: { cycles: 4 }, tosses_and_turns: { count: 6 },
      toss_turn: { subtitle: 'Your movement patterns during sleep indicate slight restlessness.', value: 6 },
      summary: [{ title: 'Restfulness', state: 'warning', state_title: 'Needs attention' }, { title: 'Timing', state: 'optimal', state_title: 'Optimal' }],
      sleep_graph: { data: [{ start: day0 - 3600, end: day0, type: 'light_sleep' }, { start: day0, end: day0 + 7 * 3600, type: 'deep_sleep' }] },
    } },
  ];
  const d = extractDay(items, TZ);
  assert.equal(d.steps, 1500);
  assert.equal(d.steps_hourly![9], 150);
  assert.equal(d.steps_hourly![23], 7);
  assert.equal(d.hr_avg, 70); // les zéros sont ignorés
  assert.equal(d.hr_last, 80);
  assert.equal(d.hr_last_at, day0 + 10);
  assert.equal(d.hr_min, 60);
  assert.equal(d.hr_max, 80);
  assert.equal(d.hr_hourly![0], 70);
  assert.equal(d.hr_hourly![5], null);
  assert.equal(d.hrv_hourly![2], 60);
  assert.equal(d.weekly_active_minutes, 95);
  assert.equal(d.skin_temp, 35.5);
  assert.equal(d.rhr, 58);
  assert.equal(d.sleep_score, 84);
  assert.equal(d.sleep_awake_min, 30);
  assert.equal(d.hypnogram!.length, 2);
  assert.ok(d.insights.some((i) => i.title === 'Calme du sommeil' && i.text === 'À surveiller' && i.tone === 'warning'));
  assert.ok(d.insights.some((i) => i.title === 'Agitation' && i.text === 'Légère agitation (6 retournements)'));
  assert.ok(d.insights.some((i) => i.title === 'Tendance VFC' && i.tone === 'warning'));
});

test('extraction : journée vide', () => {
  const d = extractDay([{ type: 'sleep', object: { index_valid: false } }, { type: 'recovery_index', object: { value: null } }], TZ);
  assert.equal(d.steps, null);
  assert.equal(d.sleep_score, null);
  assert.deepEqual(d.insights, []);
});

test('présence : un relevé hors zone mais tout près de la maison compte comme à la maison', () => {
  const home = { lat: 48.8566, lon: 2.3522, radius: 35 };
  assert.ok(Math.abs(distanceM(48.8566, 2.3522, 48.8575, 2.3522) - 100) < 1);
  const t0 = Date.parse('2026-12-04T21:00:00Z');
  const m = (min: number) => t0 + min * 60_000;
  const fixes = [
    { at: m(0), state: 'home', lat: 48.8566, lon: 2.3522 },
    // dérive à ~55 m, puis plus rien pendant 3 h
    { at: m(1), state: 'not_home', lat: 48.8571, lon: 2.3522 },
    { at: m(185), state: 'home', lat: 48.8566, lon: 2.3522 },
    // vraie sortie : premier point proche, puis loin
    { at: m(300), state: 'not_home', lat: 48.8570, lon: 2.3522 },
    { at: m(302), state: 'not_home', lat: 48.8700, lon: 2.3522 },
    { at: m(360), state: 'home', lat: 48.8566, lon: 2.3522 },
  ];
  assert.deepEqual(normalizeFixes(fixes, home, 100), [
    { at: m(0), state: 'home' }, { at: m(302), state: 'not_home' }, { at: m(360), state: 'home' },
  ]);
  // sans zone connue ou sans tolérance : états bruts
  assert.equal(normalizeFixes(fixes, null, 100).length, 5);
  assert.equal(normalizeFixes(fixes, home, 0).length, 5);
});

// ── Alimentation ──────────────────────────────────────────
import { caffeineAt, estimateIntake, foodDay, intakeDay, kcalFromTags, nextNightSplit, portionFromText, setPortionInText, type Intake, type Meal } from '../shared/food.ts';

test('note Bonap : lecture et écriture de la taille de portion sans toucher au reste', () => {
  assert.equal(portionFromText('[s:4][c:dessert][p:large][g:Marc]à réchauffer'), 'large');
  assert.equal(portionFromText('[s:2]rien'), 'normal');
  assert.equal(portionFromText(null), 'normal');
  assert.equal(setPortionInText('[s:4][c:dessert][b:fridge:2026-11-02][g:Marc,Julie]note [p:small]', 'small'), '[s:4][c:dessert][p:small][b:fridge:2026-11-02][g:Marc,Julie]note [p:small]');
  assert.equal(setPortionInText('[s:4][p:large]note', 'normal'), '[s:4]note');
  assert.equal(setPortionInText('', 'large'), '[p:large]');
  assert.equal(kcalFromTags([{ slug: 'vegetarien' }, { slug: 'calorie-540' }]), 540);
  assert.equal(kcalFromTags([{ slug: 'vegetarien' }]), null);
});

test('alimentation : estimations, journée alimentaire, résumé du jour', () => {
  assert.deepEqual(estimateIntake('sweet', 'large'), { kcal: 350, caffeine: 0 });
  assert.deepEqual(estimateIntake('holy_energy', 'normal'), { kcal: 20, caffeine: 100 });
  assert.deepEqual(intakeDay({ date: '2026-12-10', time: '00:30' }, addDays), { date: '2026-12-09', hour: 24.5 });
  assert.deepEqual(intakeDay({ date: '2026-12-10', time: '16:15' }, addDays), { date: '2026-12-10', hour: 16.25 });

  const meal = (entry_type: string, kcal: number | null): Meal => ({ id: 1, date: '2026-12-10', entry_type, title: 'x', recipe_slug: null, base_kcal: kcal, portion: 'normal', course: 'plat', kcal });
  const take = (time: string, kind: string, kcal: number, caffeine: number): Intake & { hour: number } => ({ id: 1, date: '2026-12-10', time, kind, size: 'normal', kcal, caffeine, note: '', hour: Number(time.slice(0, 2)) + Number(time.slice(3)) / 60 });
  const d = foodDay([meal('lunch', 600), meal('dinner', 700), meal('dinner', null)], [take('10:00', 'holy_energy', 20, 100), take('16:00', 'cola', 140, 32), take('22:30', 'sweet', 200, 0)]);
  assert.equal(d.kcal_meals, 1300);
  assert.equal(d.kcal_extra, 360);
  assert.equal(d.kcal_total, 1660);
  assert.equal(d.kcal_late, 200);
  assert.equal(d.dinner_kcal, 700);
  assert.equal(d.caffeine_mg, 132);
  assert.equal(d.caffeine_late_mg, 32);
  assert.equal(d.sodas, 1);
  assert.equal(d.snacks, 1); // les boissons ne comptent pas comme encas
  assert.equal(d.last_caffeine_hour, 16);
  assert.equal(d.meals_missing_kcal, 1);
  // rien de planifié : le total reste inconnu ; rien du tout : tout est inconnu
  assert.equal(foodDay([], [take('16:00', 'sweet', 200, 0)]).kcal_total, null);
  assert.equal(foodDay([], []).kcal_extra, null);
});

test('alimentation : comparaison avec la nuit suivante', () => {
  const days = [
    { date: 'a', late: true, sleep: null }, { date: 'b', late: false, sleep: 60 }, { date: 'c', late: null, sleep: 80 },
    { date: 'd', late: true, sleep: 90 }, { date: 'e', late: false, sleep: 70 },
  ];
  const r = nextNightSplit(days, (d) => d.late, (d) => d.sleep);
  assert.deepEqual(r, { with: [60, 70], without: [80] });
});

test('caféine restante au coucher (demi-vie 5 h)', () => {
  assert.equal(Math.round(caffeineAt([{ hour: 18, caffeine: 100 }], 23)), 50);
  assert.equal(Math.round(caffeineAt([{ hour: 13, caffeine: 100 }, { hour: 18, caffeine: 80 }], 23)), 65);
  assert.equal(caffeineAt([{ hour: 23.5, caffeine: 100 }], 23), 0); // pris après le coucher : ignoré
  assert.deepEqual(estimateIntake('coffee', 'large'), { kcal: 3, caffeine: 128 });
});

import { screenFields, screenGapText, sleepOnset } from '../shared/screen.ts';

test('écrans : du dernier écran à l’endormissement', () => {
  const tz = 'Europe/Paris';
  const at = (iso: string) => Date.parse(iso);
  // écrans coupés à 23:00, au lit à 23:40, endormi à 23:55 (premier segment hors éveil), réveil 07:30
  const prev = { date: '2026-01-09', total_min: 300, by_category: {}, night_off: at('2026-01-09T22:00:00Z'), night_on: at('2026-01-10T07:00:00Z') };
  const day = { date: '2026-01-10', total_min: 120, by_category: { jeu: 60 }, night_off: null, night_on: null };
  const ring = {
    bedtime_start: at('2026-01-09T22:40:00Z') / 1000, bedtime_end: at('2026-01-10T06:30:00Z') / 1000,
    hypnogram: [[at('2026-01-09T22:40:00Z') / 1000, at('2026-01-09T22:55:00Z') / 1000, 'awake'], [at('2026-01-09T22:55:00Z') / 1000, at('2026-01-10T06:30:00Z') / 1000, 'light_sleep']] as [number, number, string][],
  };
  assert.equal(sleepOnset(ring), at('2026-01-09T22:55:00Z') / 1000);
  const f = screenFields(day, prev, ring, tz);
  assert.equal(f.screen_min, 120);
  assert.equal(f.screen_off_hour, 23);
  assert.equal(f.sleep_onset_hour, 23 + 55 / 60);
  assert.equal(f.screen_to_sleep_min, 55);
  // après minuit : 0 h 30 → 24.5 ; écran encore allumé après l'endormissement → écart négatif
  const late = screenFields(day, { ...prev, night_off: at('2026-01-09T23:30:00Z') }, ring, tz);
  assert.equal(late.screen_off_hour, 24.5);
  assert.equal(late.screen_to_sleep_min, -35);
  assert.equal(screenGapText(late.screen_to_sleep_min), 'écran jusqu’à l’endormissement');
  assert.equal(screenGapText(70), '1 h 10 sans écran avant de dormir');
  // extinction après le réveil (données incomplètes) : ignorée ; pas de bague : pas d'écart
  assert.equal(screenFields(day, { ...prev, night_off: at('2026-01-10T08:00:00Z') }, ring, tz).screen_off_hour, null);
  assert.equal(screenFields(day, prev, undefined, tz).screen_to_sleep_min, null);
  assert.equal(screenFields(undefined, undefined, ring, tz).screen_min, null);
});
