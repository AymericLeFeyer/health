// Notifications Web Push vers les appareils où la PWA est installée.
import * as webpush from 'web-push';
import { all, getSetting, logSync, run, setSetting } from './db.ts';
import { PUBLIC_URL } from './config.ts';

interface Vapid { publicKey: string; privateKey: string }

/** Clés VAPID du serveur, créées au premier besoin et gardées dans la base. */
export function vapid(): Vapid {
  let k = getSetting<Vapid>('vapid');
  if (!k?.publicKey || !k.privateKey) { k = webpush.generateVAPIDKeys(); setSetting('vapid', k); }
  return k;
}

/** Contact VAPID : l'adresse https de l'app (Apple refuse les sujets invalides). */
function subject(): string {
  const o = getSetting<string>('push_origin') || PUBLIC_URL;
  return o && /^https:\/\//.test(o) ? o : 'https://health.invalid';
}

export interface Subscription { endpoint: string; keys: { p256dh: string; auth: string } }

export function subscribe(sub: Subscription, label: string, origin: string | null): void {
  run(`INSERT INTO push_subs(endpoint,p256dh,auth,label,created_at) VALUES(?,?,?,?,?)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh, auth=excluded.auth, label=excluded.label`,
  sub.endpoint, sub.keys.p256dh, sub.keys.auth, label.slice(0, 80), Date.now());
  if (origin && /^https:\/\//.test(origin)) setSetting('push_origin', origin);
}
export const unsubscribe = (endpoint: string) => run('DELETE FROM push_subs WHERE endpoint=?', endpoint);
export const devices = () => all<{ endpoint: string; label: string; created_at: number }>('SELECT endpoint, label, created_at FROM push_subs ORDER BY created_at');

export interface PushMessage { title: string; body: string; url?: string; tag?: string }

/** Envoie à tous les appareils ; supprime les abonnements expirés. Renvoie le nombre d'envois réussis. */
export async function pushAll(msg: PushMessage): Promise<number> {
  const subs = all<{ endpoint: string; p256dh: string; auth: string }>('SELECT endpoint, p256dh, auth FROM push_subs');
  if (!subs.length) return 0;
  const k = vapid();
  const payload = JSON.stringify(msg);
  let ok = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
        vapidDetails: { subject: subject(), publicKey: k.publicKey, privateKey: k.privateKey },
        TTL: 12 * 3600, urgency: 'normal', timeout: 15_000,
      });
      ok++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) unsubscribe(s.endpoint);
      logSync('push', false, `Envoi refusé (${code ?? (e as Error).message})`);
    }
  }));
  return ok;
}
