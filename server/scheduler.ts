// Tâches de fond : synchronisations périodiques et rappel de pesée.
import { getSetting, logSync, setSetting } from './db.ts';
import { TZ } from './config.ts';
import { settings } from './settings.ts';
import { syncUltrahuman } from './ultrahuman.ts';
import { mealieConfigured, syncMeals } from './food.ts';
import { screenTimeConfigured, syncScreenTime } from './screentime.ts';
import { currentState, notify, syncPresence } from './homeassistant.ts';
import { getDays, status } from './days.ts';
import { devices, pushAll } from './push.ts';
import { localDate, localHour } from '../shared/time.ts';

const quiet = (p: Promise<unknown>) => p.catch(() => { /* déjà journalisé */ });

/** Envoie sur tous les canaux configurés : Web Push (PWA) et, s'il est choisi, le service notify de Home Assistant. */
export async function send(title: string, body: string, opts: { url?: string; tag?: string } = {}): Promise<number> {
  const s = settings();
  let n = await pushAll({ title, body, ...opts }).catch(() => 0);
  if (s.ha_notify_service && s.ha_url && s.ha_token) {
    try { await notify(s.ha_notify_service, title, body, s); n++; } catch (e) { logSync('rappel', false, (e as Error).message); }
  }
  return n;
}

const channels = () => { const s = settings(); return devices().length > 0 || !!(s.ha_notify_service && s.ha_url && s.ha_token); };

export async function weightReminder(now = Date.now()): Promise<boolean> {
  const s = settings();
  if (!channels() || s.weight_reminder_days <= 0) return false;
  const today = localDate(now, TZ);
  if (localHour(now, TZ) < s.reminder_hour || getSetting('reminder_sent') === today) return false;
  const w = status().weight;
  if (!w.due) return false;
  setSetting('reminder_sent', today);
  const msg = w.days_since === null ? 'Tu ne t’es encore jamais pesé dans Health. Monte sur la balance et note ton poids !'
    : `Dernière pesée il y a ${w.days_since} jours (${w.last!.kg} kg). Monte sur la balance et note ton poids.`;
  const n = await send('⚖️ Pesée', msg, { url: '/poids', tag: 'weight' });
  logSync('rappel', n > 0, n > 0 ? `Rappel de pesée envoyé (${n})` : 'Rappel de pesée : aucun envoi réussi');
  return true;
}

/** Le soir, si l'objectif « dehors » n'est pas atteint et qu'on est à la maison : un petit coup de pied. */
export async function outsideNudge(now = Date.now()): Promise<boolean> {
  const s = settings();
  if (s.outside_nudge_hour === null || !s.ha_person || !channels()) return false;
  const today = localDate(now, TZ);
  if (localHour(now, TZ) < s.outside_nudge_hour || getSetting('nudge_sent') === today) return false;
  if (currentState() !== 'home') return false;
  const d = getDays(today, today)[0];
  const out = d?.outside_min;
  if (out === null || out === undefined || out >= s.outside_goal_min) return false;
  setSetting('nudge_sent', today);
  const steps = typeof d.steps === 'number' ? ` et ${d.steps.toLocaleString('fr-FR')} pas` : '';
  const msg = out < 1 ? `Pas sorti de la journée${steps}. Un tour dehors de 15 minutes ?`
    : `${Math.round(out)} min dehors aujourd’hui${steps}, objectif ${s.outside_goal_min} min. Une petite marche ?`;
  const n = await send('🚶 Dehors', msg, { url: '/sorties', tag: 'outside' });
  logSync('rappel', n > 0, n > 0 ? `Rappel « dehors » envoyé (${n})` : 'Rappel « dehors » : aucun envoi réussi');
  return true;
}

export function startScheduler(): () => void {
  const ring = () => { if (settings().uh_token) quiet(syncUltrahuman()); };
  const ringQuick = () => { if (settings().uh_token) quiet(syncUltrahuman({ quick: true })); };
  const presence = () => { const s = settings(); if (s.ha_url && s.ha_token && s.ha_person) quiet(syncPresence()); };
  const food = () => { if (mealieConfigured()) quiet(syncMeals()); };
  const screen = () => { if (screenTimeConfigured()) quiet(syncScreenTime()); };
  const reminder = () => { quiet(weightReminder()); quiet(outsideNudge()); };
  const first = setTimeout(() => { ring(); presence(); food(); screen(); reminder(); }, 3000);
  const timers = [
    setInterval(ring, 30 * 60_000),
    setInterval(ringQuick, 5 * 60_000), // dernière FC

    setInterval(food, 30 * 60_000),
    setInterval(screen, 10 * 60_000), // l'iPhone et l'iPad arrivent par vagues : on relit souvent
    setInterval(presence, 10 * 60_000),
    setInterval(reminder, 15 * 60_000),
  ];
  return () => { clearTimeout(first); timers.forEach(clearInterval); };
}
