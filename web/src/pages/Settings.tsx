// Réglages : connexions (Ultrahuman, Home Assistant, Claude), profil, objectifs, rappels.
import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, CircleDashed, RefreshCw } from 'lucide-react';
import { api, useSettings, type Settings, type SyncLog } from '@/lib/api';
import { COLORS } from '@/components/ui';
import { PushPanel } from '@/components/PushPanel';
import { cx, PageHeader, Panel, ThemePicker } from 'vibe-design';

type Form = Partial<Settings>;
const MODELS = [
  ['claude-opus-5-5', 'Claude Opus 5.5 (recommandé)'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (moins cher)'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5 (très économique)'],
  ['claude-fable-5-2', 'Claude Fable 5.2 (le plus puissant, coûteux)'],
];

export function SettingsPage() {
  const qc = useQueryClient();
  const { data: s } = useSettings();
  const [f, setF] = useState<Form>({});
  useEffect(() => { if (s) setF(s); }, [s]);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setF((x) => ({ ...x, [k]: v }));
  const locked = (k: string) => s?.locked.includes(k) ?? false;

  const save = useMutation({
    mutationFn: (keys: (keyof Settings)[]) => api<Settings>('/api/settings', 'PUT', Object.fromEntries(keys.map((k) => [k, f[k]]))),
    onSuccess: (n) => { qc.setQueryData(['settings'], n); ['status', 'days'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); toast.success('Réglages enregistrés'); },
    onError: (e) => toast.error((e as Error).message),
  });
  const action = (path: string, body: unknown = {}, done?: (r: unknown) => string) => api(path, 'POST', body)
    .then((r) => { toast.success(done ? done(r) : 'OK'); ['status', 'days', 'logs', 'food'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); return r; })
    .catch((e) => { toast.error((e as Error).message); qc.invalidateQueries({ queryKey: ['logs'] }); });

  const [ha, setHa] = useState<{ persons: { id: string; name: string; state: string }[]; notify: string[] } | null>(null);
  const logs = useQuery({ queryKey: ['logs'], queryFn: () => api<SyncLog[]>('/api/logs') });

  if (!s) return <div className="label pulse">chargement…</div>;
  const num = (v: string) => (v === '' ? null : Number(v.replace(',', '.')));

  return (
    <div className="space-y-4">
      <PageHeader kicker="Système" title="Réglages" />

      <Panel title="Apparence" accent={COLORS.hud}>
        <div className="flex flex-wrap items-center gap-3">
          <ThemePicker />
          <span className="text-xs text-muted">« Système » suit le mode clair / sombre du téléphone ou de l’ordinateur. Réglage propre à cet appareil.</span>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Bague Ultrahuman" accent={COLORS.activity} right={<Ok on={s.configured.ultrahuman} />}>
          <Field label="Token API" hint="Application Ultrahuman → Profil → Paramètres → API / Partenaires." locked={locked('uh_token')}>
            <input type="password" autoComplete="off" value={f.uh_token ?? ''} onChange={(e) => set('uh_token', e.target.value)} onFocus={(e) => e.target.value.startsWith('••••') && set('uh_token', '')} className="w-full num" placeholder="eyJ…" />
          </Field>
          <Row>
            <button className="btn btn-primary" onClick={() => save.mutate(['uh_token'])}>Enregistrer</button>
            <button className="btn" onClick={() => action('/api/test/ultrahuman', { token: f.uh_token }, () => 'Token valide ✓')}>Tester</button>
            <button className="btn" onClick={() => action('/api/sync/ultrahuman', {}, (r) => `${(r as { days: number }).days} jour(s) synchronisés`)}><RefreshCw size={14} />Synchroniser</button>
            <button className="btn" onClick={() => action('/api/sync/ultrahuman', { full: true }, (r) => `${(r as { days: number }).days} jour(s) récupérés`)}>Tout l’historique</button>
          </Row>
          <p className="mt-2 text-xs text-muted">Synchronisation automatique toutes les 30 minutes. L’API ne fournit pas les recommandations textuelles de l’app ; Health affiche les états et tendances que la bague calcule (« Ce que dit la bague »).</p>
        </Panel>

        <Panel title="Home Assistant" accent={COLORS.outside} right={<Ok on={s.configured.home_assistant} />}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Adresse" locked={locked('ha_url')}><input value={f.ha_url ?? ''} onChange={(e) => set('ha_url', e.target.value)} placeholder="http://192.168.1.10:8123" className="w-full num" /></Field>
            <Field label="Jeton longue durée" hint="Profil HA → Sécurité → Jetons d’accès longue durée." locked={locked('ha_token')}>
              <input type="password" autoComplete="off" value={f.ha_token ?? ''} onChange={(e) => set('ha_token', e.target.value)} onFocus={(e) => e.target.value.startsWith('••••') && set('ha_token', '')} className="w-full num" />
            </Field>
          </div>
          <Row>
            <button className="btn" onClick={() => action('/api/test/home-assistant', { url: f.ha_url, token: f.ha_token }, (r) => { setHa(r as typeof ha); return 'Connexion réussie ✓'; })}>Tester et lister les entités</button>
          </Row>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Personne suivie" locked={locked('ha_person')}>
              {ha?.persons.length ? (
                <select value={f.ha_person ?? ''} onChange={(e) => set('ha_person', e.target.value)} className="w-full">
                  <option value="">—</option>
                  {ha.persons.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.id}) · {p.state}</option>)}
                </select>
              ) : <input value={f.ha_person ?? ''} onChange={(e) => set('ha_person', e.target.value)} placeholder="person.moi" className="w-full num" />}
            </Field>
            <Field label="Notifications (rappel de pesée)" hint="Service notify de l’app mobile HA.">
              {ha?.notify.length ? (
                <select value={f.ha_notify_service ?? ''} onChange={(e) => set('ha_notify_service', e.target.value)} className="w-full">
                  <option value="">aucune</option>
                  {ha.notify.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              ) : <input value={f.ha_notify_service ?? ''} onChange={(e) => set('ha_notify_service', e.target.value)} placeholder="notify.mobile_app_mon_iphone" className="w-full num" />}
            </Field>
          </div>
          <Row>
            <button className="btn btn-primary" onClick={() => save.mutate(['ha_url', 'ha_token', 'ha_person', 'ha_notify_service'])}>Enregistrer</button>
            <button className="btn" onClick={() => action('/api/sync/presence', {}, (r) => `${(r as { transitions: number }).transitions} changement(s) importés`)}><RefreshCw size={14} />Synchroniser</button>
            <button className="btn" disabled={!s.ha_notify_service} onClick={() => action('/api/test/notify', {}, () => 'Notification envoyée')}>Tester la notification</button>
          </Row>
          <p className="mt-2 text-xs text-muted">Health relève l’historique toutes les 10 minutes et le conserve (Home Assistant n’en garde que quelques jours). Il ne remonte qu’au début de l’historique disponible dans HA.</p>
        </Panel>

        <Panel title="Claude (analyses)" accent={COLORS.hud} right={<Ok on={s.configured.claude} />}>
          <Field label="Clé API" hint="console.anthropic.com → API keys. Facturée à l’usage." locked={locked('anthropic_key')}>
            <input type="password" autoComplete="off" value={f.anthropic_key ?? ''} onChange={(e) => set('anthropic_key', e.target.value)} onFocus={(e) => e.target.value.startsWith('••••') && set('anthropic_key', '')} className="w-full num" placeholder="sk-ant-…" />
          </Field>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Modèle">
              <select value={f.ai_model} onChange={(e) => set('ai_model', e.target.value)} className="w-full">
                {MODELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                {!MODELS.some(([v]) => v === f.ai_model) && <option value={f.ai_model}>{f.ai_model}</option>}
              </select>
            </Field>
            <Field label="Profondeur de réflexion">
              <select value={f.ai_effort} onChange={(e) => set('ai_effort', e.target.value)} className="w-full">
                {[['low', 'Faible (rapide)'], ['medium', 'Moyenne'], ['high', 'Élevée (recommandé)'], ['xhigh', 'Très élevée'], ['max', 'Maximale']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Prompt système" className="mt-3">
            <textarea rows={9} value={f.ai_system_prompt ?? ''} onChange={(e) => set('ai_system_prompt', e.target.value)} className="w-full text-[13px] leading-relaxed" />
          </Field>
          <Row>
            <button className="btn btn-primary" onClick={() => save.mutate(['anthropic_key', 'ai_model', 'ai_effort', 'ai_system_prompt'])}>Enregistrer</button>
            <button className="btn" onClick={() => set('ai_system_prompt', s.default_system_prompt)}>Prompt par défaut</button>
          </Row>
        </Panel>

        <Panel title="Alimentation (Bonap / Mealie)" accent={COLORS.food} right={<Ok on={s.configured.mealie} />}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Adresse Mealie" hint="La même que celle réglée dans Bonap." locked={locked('mealie_url')}>
              <input value={f.mealie_url ?? ''} onChange={(e) => set('mealie_url', e.target.value)} placeholder="http://192.168.1.10:9000" className="w-full num" />
            </Field>
            <Field label="Jeton API" hint="Mealie → Profil → Jetons API." locked={locked('mealie_token')}>
              <input type="password" autoComplete="off" value={f.mealie_token ?? ''} onChange={(e) => set('mealie_token', e.target.value)} onFocus={(e) => e.target.value.startsWith('••••') && set('mealie_token', '')} className="w-full num" />
            </Field>
            <Field label="Objectif kcal / jour" hint="Facultatif : sert de repère sur la page Alimentation.">
              <input inputMode="numeric" value={f.kcal_goal ?? ''} onChange={(e) => set('kcal_goal', num(e.target.value))} placeholder="2200" className="w-full num" />
            </Field>
          </div>
          <Row>
            <button className="btn btn-primary" onClick={() => save.mutate(['mealie_url', 'mealie_token', 'kcal_goal'])}>Enregistrer</button>
            <button className="btn" onClick={() => action('/api/test/mealie', { url: f.mealie_url, token: f.mealie_token }, (r) => `Connexion réussie ✓ (${(r as { meals: number }).meals} repas cette semaine)`)}>Tester</button>
            <button className="btn" onClick={() => action('/api/sync/mealie', {}, (r) => `${(r as { meals: number }).meals} repas synchronisés`)}><RefreshCw size={14} />Synchroniser</button>
          </Row>
          <p className="mt-2 text-xs text-muted">Health lit les repas planifiés et les kcal par portion calculées par Bonap (tag calorie-N), toutes les 30 minutes ou à la demande. Il ne modifie que la taille de portion d’un repas, comme Bonap.</p>
        </Panel>

        <Panel title="Temps d’écran (Screen Time)" accent={COLORS.screen} right={<Ok on={s.configured.screentime} />}>
          <Field label="Adresse de Screen Time" hint="L’app Screen Time (iPhone, iPad, Mac, console, Plex)." locked={locked('screentime_url')}>
            <input value={f.screentime_url ?? ''} onChange={(e) => set('screentime_url', e.target.value)} placeholder="https://screentime.example.fr" className="w-full num" />
          </Field>
          <Row>
            <button className="btn btn-primary" onClick={() => save.mutate(['screentime_url'])}>Enregistrer</button>
            <button className="btn" onClick={() => action('/api/test/screentime', { url: f.screentime_url }, (r) => `Connexion réussie ✓ (${(r as { devices: number }).devices} appareils)`)}>Tester</button>
            <button className="btn" onClick={() => action('/api/sync/screentime', { full: true }, (r) => `${(r as { days: number }).days} jours synchronisés`)}><RefreshCw size={14} />Synchroniser</button>
          </Row>
          <p className="mt-2 text-xs text-muted">Health relit le temps d’écran toutes les 30 minutes : total de la journée, et l’heure du dernier écran le soir, comparée à l’endormissement mesuré par la bague. Pas d’indice du jour : c’est une info, et un suspect possible quand la nuit est moins bonne.</p>
        </Panel>

        <Panel title="Profil & objectifs" accent={COLORS.body}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Field label="Taille (cm)"><input inputMode="decimal" value={f.height_cm ?? ''} onChange={(e) => set('height_cm', num(e.target.value))} className="w-full num" /></Field>
            <Field label="Année de naissance"><input inputMode="numeric" value={f.birth_year ?? ''} onChange={(e) => set('birth_year', num(e.target.value))} className="w-full num" /></Field>
            <Field label="Sexe">
              <select value={f.sex ?? ''} onChange={(e) => set('sex', e.target.value)} className="w-full"><option value="">—</option><option value="homme">Homme</option><option value="femme">Femme</option></select>
            </Field>
            <Field label="Objectif de pas / jour"><input inputMode="numeric" value={f.steps_goal ?? ''} onChange={(e) => set('steps_goal', Number(e.target.value))} className="w-full num" /></Field>
            <Field label="Objectif dehors (min / jour)"><input inputMode="numeric" value={f.outside_goal_min ?? ''} onChange={(e) => set('outside_goal_min', Number(e.target.value))} className="w-full num" /></Field>
            <Field label="Poids visé (kg)"><input inputMode="decimal" value={f.weight_goal_kg ?? ''} onChange={(e) => set('weight_goal_kg', num(e.target.value))} className="w-full num" /></Field>
            <Field label="Rappel de pesée (jours)" hint="0 = jamais"><input inputMode="numeric" value={f.weight_reminder_days ?? ''} onChange={(e) => set('weight_reminder_days', Number(e.target.value))} className="w-full num" /></Field>
            <Field label="Heure du rappel de pesée"><input inputMode="numeric" value={f.reminder_hour ?? ''} onChange={(e) => set('reminder_hour', Number(e.target.value))} className="w-full num" /></Field>
            <Field label="Rappel « sors un peu » (heure)" hint="Vide = jamais. Envoyé si l’objectif dehors n’est pas atteint."><input inputMode="numeric" value={f.outside_nudge_hour ?? ''} onChange={(e) => set('outside_nudge_hour', num(e.target.value))} className="w-full num" /></Field>
          </div>
          <div className="label mt-4">Détection des sorties</div>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <Field label="Sortie minimale (min)" hint="Plus courte : ignorée."><input inputMode="numeric" value={f.presence_min_outing ?? ''} onChange={(e) => set('presence_min_outing', Number(e.target.value))} className="w-full num" /></Field>
            <Field label="Retour éclair (min)" hint="Plus court : sorties fusionnées."><input inputMode="numeric" value={f.presence_merge_gap ?? ''} onChange={(e) => set('presence_merge_gap', Number(e.target.value))} className="w-full num" /></Field>
            <Field label="Tolérance GPS maison (m)" hint="Hors zone mais plus près que ça : à la maison."><input inputMode="numeric" value={f.presence_home_margin ?? ''} onChange={(e) => set('presence_home_margin', Number(e.target.value))} className="w-full num" /></Field>
          </div>
          <Row>
            <button className="btn btn-primary" onClick={() => save.mutate(['height_cm', 'birth_year', 'sex', 'steps_goal', 'outside_goal_min', 'weight_goal_kg', 'weight_reminder_days', 'reminder_hour', 'outside_nudge_hour', 'presence_min_outing', 'presence_merge_gap', 'presence_home_margin'])}>Enregistrer</button>
          </Row>
        </Panel>
      </div>

      <PushPanel />

      <Panel title="Journal de synchronisation" accent={COLORS.hud}>
        <ul className="max-h-64 space-y-1 overflow-auto text-[12px]">
          {(logs.data ?? []).map((l, i) => (
            <li key={i} className="flex gap-3">
              <span className="num shrink-0 text-faint">{new Date(l.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'medium' })}</span>
              <span className={cx('label shrink-0 !text-[10px]', l.ok ? '!text-good' : '!text-bad')}>{l.source}</span>
              <span className="text-muted">{l.message}</span>
            </li>
          ))}
          {!logs.data?.length && <li className="text-muted">Rien pour l’instant.</li>}
        </ul>
      </Panel>
    </div>
  );
}

function Field({ label, hint, children, locked, className }: { label: string; hint?: string; children: ReactNode; locked?: boolean; className?: string }) {
  return (
    <label className={cx('block space-y-1', className)}>
      <span className="label flex items-center gap-2">{label}{locked && <span className="chip border-warn/40 text-warn">imposé par l’environnement</span>}</span>
      <fieldset disabled={locked}>{children}</fieldset>
      {hint && <span className="block text-[11px] text-faint">{hint}</span>}
    </label>
  );
}
const Row = ({ children }: { children: ReactNode }) => <div className="mt-3 flex flex-wrap gap-2">{children}</div>;
const Ok = ({ on }: { on: boolean }) => on
  ? <span className="chip border-good/40 text-good"><CheckCircle2 size={11} />connecté</span>
  : <span className="chip border-line text-muted"><CircleDashed size={11} />à configurer</span>;
