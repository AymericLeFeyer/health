// Notifications Web Push de cet appareil : activation, test, liste des appareils abonnés.
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bell, BellOff, Send } from 'lucide-react';
import { api } from '@/lib/api';
import { COLORS } from '@/components/ui';
import { Panel } from 'vibe-design';

interface PushInfo { key: string; devices: { endpoint: string; label: string; created_at: number }[] }

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

function b64ToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Appareil';
  return `${os}${standalone() ? ' · app' : ' · navigateur'}`;
}

export function PushPanel() {
  const qc = useQueryClient();
  const info = useQuery({ queryKey: ['push'], queryFn: () => api<PushInfo>('/api/push') });
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supported()) return;
    navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((sub) => setEndpoint(sub?.endpoint ?? null)).catch(() => {});
  }, []);

  const subscribed = !!endpoint && !!info.data?.devices.some((d) => d.endpoint === endpoint);

  async function enable() {
    setBusy(true);
    try {
      if (!info.data) throw new Error('Serveur injoignable');
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications refusées : autorise-les dans les réglages du téléphone ou du navigateur.');
      const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (sub && sub.options.applicationServerKey) {
        const cur = new Uint8Array(sub.options.applicationServerKey);
        const want = b64ToBytes(info.data.key);
        if (cur.length !== want.length || cur.some((b, i) => b !== want[i])) { await sub.unsubscribe(); sub = null; }
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(info.data.key) });
      await api('/api/push/subscribe', 'POST', { subscription: sub.toJSON(), label: deviceLabel(), origin: location.origin });
      setEndpoint(sub.endpoint);
      await qc.invalidateQueries({ queryKey: ['push'] });
      toast.success('Notifications activées sur cet appareil');
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true);
    try {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (sub) { await api('/api/push/unsubscribe', 'POST', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      setEndpoint(null);
      await qc.invalidateQueries({ queryKey: ['push'] });
      toast.success('Notifications désactivées sur cet appareil');
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  const test = () => api<{ sent: number }>('/api/push/test', 'POST', {})
    .then((r) => toast.success(`Envoyée à ${r.sent} appareil(s)`)).catch((e) => toast.error((e as Error).message));

  const forget = (ep: string) => api('/api/push/unsubscribe', 'POST', { endpoint: ep }).then(() => qc.invalidateQueries({ queryKey: ['push'] }));

  let hint: string | null = null;
  if (!window.isSecureContext) hint = 'Les notifications demandent une adresse en https.';
  else if (isIOS() && !standalone()) hint = 'Sur iPhone : Partager → « Sur l’écran d’accueil », puis ouvre Health depuis l’icône et active les notifications ici.';
  else if (!supported()) hint = 'Ce navigateur ne gère pas les notifications push.';

  return (
    <Panel title="Notifications sur cet appareil" accent={COLORS.hud} right={subscribed ? <span className="chip border-good/40 text-good"><Bell size={11} />actives</span> : <span className="chip border-line text-muted"><BellOff size={11} />inactives</span>}>
      <p className="text-xs text-muted">Rappel de pesée et rappel du soir quand tu n’es pas assez sorti. Les heures se règlent dans « Profil et objectifs ».</p>
      {hint && <p className="mt-2 text-xs text-warn">{hint}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {subscribed
          ? <button className="btn" disabled={busy} onClick={disable}><BellOff size={14} />Désactiver ici</button>
          : <button className="btn btn-primary" disabled={busy || !!hint} onClick={enable}><Bell size={14} />Activer ici</button>}
        <button className="btn" disabled={!info.data?.devices.length} onClick={test}><Send size={14} />Envoyer un test</button>
      </div>
      {!!info.data?.devices.length && (
        <ul className="mt-3 space-y-1 text-[12px]">
          {info.data.devices.map((d) => (
            <li key={d.endpoint} className="flex items-center gap-3">
              <span className="text-muted">{d.label || 'Appareil'}{d.endpoint === endpoint && ' (celui-ci)'}</span>
              <span className="num text-faint">{new Date(d.created_at).toLocaleDateString('fr-FR')}</span>
              {d.endpoint !== endpoint && <button className="ml-auto text-faint hover:text-bad" onClick={() => forget(d.endpoint)}>retirer</button>}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
