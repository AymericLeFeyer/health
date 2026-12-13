// Analyse IA : Claude lit les chiffres des derniers jours et répond en direct.
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Markdown from 'react-markdown';
import { toast } from 'sonner';
import { BrainCircuit, ChevronDown, Square, Trash2 } from 'lucide-react';
import { api, useSettings } from '@/lib/api';
import { COLORS } from '@/components/ui';
import { cx, Empty, Notice, PageHeader, Panel } from 'vibe-design';

interface Preset { id: string; label: string; days: number; question: string }
interface Analysis { id: number; created_at: number; question: string; days: number; model: string; response: string; input_tokens: number | null; output_tokens: number | null }

export function AnalysisPage() {
  const qc = useQueryClient();
  const { data: settings } = useSettings();
  const { data: presets = [] } = useQuery({ queryKey: ['presets'], queryFn: () => api<Preset[]>('/api/ai/presets') });
  const { data: history = [] } = useQuery({ queryKey: ['analyses'], queryFn: () => api<Analysis[]>('/api/ai/analyses') });
  const [question, setQuestion] = useState('');
  const [days, setDays] = useState(30);
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCtx, setShowCtx] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const ctx = useQuery({ queryKey: ['ai-context', days], queryFn: () => api<string>(`/api/ai/context?days=${days}`), enabled: showCtx });

  const run = async (q = question, d = days) => {
    if (!q.trim()) return;
    setBusy(true); setOut('');
    abort.current = new AbortController();
    try {
      const r = await fetch('/api/ai/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question: q, days: d }), signal: abort.current.signal });
      if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error || `Erreur ${r.status}`);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        setOut((o) => o + dec.decode(value, { stream: true }));
      }
      qc.invalidateQueries({ queryKey: ['analyses'] });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast.error((e as Error).message);
    } finally { setBusy(false); abort.current = null; }
  };

  const del = async (id: number) => { await api(`/api/ai/analyses/${id}`, 'DELETE'); qc.invalidateQueries({ queryKey: ['analyses'] }); };

  return (
    <div className="space-y-4">
      <PageHeader kicker="Module" title="Analyse IA" right={settings && <span className="label">{settings.ai_model} · effort {settings.ai_effort}</span>} />
      {settings && !settings.configured.claude && (
        <Notice action={<Link to="/reglages" className="btn btn-primary">Ajouter la clé</Link>}>Ajoute ta clé API Claude dans les réglages pour lancer des analyses.</Notice>
      )}

      <Panel title="Question" accent={COLORS.hud}>
        <div className="mb-3 flex flex-wrap gap-2">
          {presets.map((p) => (
            <button key={p.id} className="btn !text-xs" disabled={busy} onClick={() => { setQuestion(p.question); setDays(p.days); run(p.question, p.days); }}>{p.label}</button>
          ))}
        </div>
        <textarea rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Pose ta question sur tes données…" className="w-full resize-y"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run(); }} />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-muted">Données des
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="!py-1">
              {[7, 14, 30, 60, 90, 180, 365].map((d) => <option key={d} value={d}>{d} derniers jours</option>)}
            </select>
          </label>
          <button className="text-xs text-muted underline-offset-2 hover:text-hud hover:underline" onClick={() => setShowCtx((v) => !v)}>{showCtx ? 'masquer' : 'voir'} les données envoyées</button>
          <div className="ml-auto flex gap-2">
            {busy && <button className="btn" onClick={() => abort.current?.abort()}><Square size={14} />Arrêter</button>}
            <button className="btn btn-primary" disabled={busy || !question.trim() || !settings?.configured.claude} onClick={() => run()}><BrainCircuit size={15} />Analyser</button>
          </div>
        </div>
        {showCtx && <pre className="mt-3 max-h-72 overflow-auto rounded-md border border-line bg-bg p-3 text-[11px] text-muted">{ctx.data ?? 'chargement…'}</pre>}
      </Panel>

      {(busy || out) && (
        <Panel title={busy ? 'Analyse en cours' : 'Résultat'} accent={COLORS.hud} right={busy && <span className="h-2 w-2 rounded-full bg-hud pulse" />}>
          {out ? <div className="prose-hud"><Markdown>{out}</Markdown></div> : <div className="label pulse">Claude lit tes données…</div>}
        </Panel>
      )}

      <Panel title="Analyses précédentes" accent={COLORS.hud}>
        {history.length ? (
          <ul className="divide-y divide-line-soft">
            {history.map((a) => (
              <li key={a.id} className="py-2">
                <div className="flex items-center gap-3">
                  <button className="flex flex-1 items-center gap-2 text-left" onClick={() => setOpen(open === a.id ? null : a.id)}>
                    <ChevronDown size={14} className={cx('shrink-0 text-muted transition', open === a.id && 'rotate-180')} />
                    <span className="num shrink-0 text-[11px] text-muted">{new Date(a.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                    <span className="line-clamp-1 text-sm">{a.question}</span>
                  </button>
                  <span className="hidden text-[11px] text-faint sm:inline">{a.days} j</span>
                  <button aria-label="Supprimer" className="text-faint hover:text-bad" onClick={() => del(a.id)}><Trash2 size={14} /></button>
                </div>
                {open === a.id && <div className="prose-hud mt-2 border-l border-line pl-4"><Markdown>{a.response}</Markdown>
                  <div className="num mt-2 text-[10.5px] text-faint">{a.model} · {a.input_tokens ?? '?'} → {a.output_tokens ?? '?'} jetons</div></div>}
              </li>
            ))}
          </ul>
        ) : <Empty>Aucune analyse pour l’instant.</Empty>}
      </Panel>
    </div>
  );
}
