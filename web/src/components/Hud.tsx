// Fenêtres « HUD » (projection holographique) et récap « En bref » en pastilles de couleur.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Moon, X } from 'lucide-react';
import type { Tone } from '@/lib/insights';
import { ICON, InsightCard, useActivityInsight, useFoodInsight, useOutingsInsight, useRecoveryInsight } from '@/components/Insight';
import { NightVerdict, useNightVerdict, VERDICT_TONE } from '@/components/NightVerdict';
import { addDays } from '@shared/time';
import { cx } from '@/lib/format';

/** Rouge, jaune, vert : « normal » compte comme vert. */
export const STATUS: Record<Tone, string> = { good: 'var(--good)', ok: 'var(--good)', warn: 'var(--warn)', bad: 'var(--bad)', none: 'var(--faint)' };
export const STATUS_WORD: Record<Tone, string> = { good: 'Bien', ok: 'Normal', warn: 'À surveiller', bad: 'Alerte', none: 'Pas de donnée' };

/** Ferme au clic en dehors et à Échap. */
export function useDismiss<T extends HTMLElement>(open: boolean, close: () => void) {
  const ref = useRef<T>(null);
  const cb = useRef(close);
  cb.current = close;
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) cb.current(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') cb.current(); };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  return ref;
}

export function StatusDot({ tone, size = 8 }: { tone: Tone; size?: number }) {
  const c = STATUS[tone];
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      {(tone === 'bad' || tone === 'warn') && <span className="ping absolute inset-0 rounded-full" style={{ background: c }} />}
      <span className="relative rounded-full" style={{ width: size, height: size, background: c, boxShadow: `0 0 8px ${c}` }} />
    </span>
  );
}

/** Le cadre : coins coupés, crochets, en-tête « // TITRE » et état. */
export function HudPop({ title, color = 'var(--hud)', tone, icon: Icon, onClose, className, style, children, onMouseEnter, onMouseLeave }: {
  title: string; color?: string; tone?: Tone; icon?: typeof Moon; onClose?: () => void; className?: string; style?: CSSProperties; children: ReactNode;
  onMouseEnter?: () => void; onMouseLeave?: () => void;
}) {
  return (
    <div role="dialog" aria-label={title} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave} className={cx('hud-pop z-30 max-w-[calc(100vw-24px)] p-3.5', !/(^|\s)w-/.test(className ?? '') && 'w-[340px]', !/\b(absolute|fixed)\b/.test(className ?? '') && 'relative', className)} style={{ ...style, ['--c' as string]: color }}>
      <span className="hud-corner right-1 top-1 border-r-[1.5px] border-t-[1.5px]" />
      <span className="hud-corner bottom-1 left-1 border-b-[1.5px] border-l-[1.5px]" />
      <div className="relative mb-2.5 flex items-center gap-2 border-b pb-2" style={{ borderColor: `color-mix(in srgb, ${color} 25%, transparent)` }}>
        {Icon && <Icon size={14} style={{ color }} />}
        <span className="label !text-[10px]" style={{ color }}>// {title}</span>
        {tone && (
          <span className="ml-auto inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider" style={{ color: STATUS[tone] }}>
            <StatusDot tone={tone} size={6} />{STATUS_WORD[tone]}
          </span>
        )}
        {onClose && <button className={cx('text-faint hover:text-text', !tone && 'ml-auto')} aria-label="Fermer" onClick={onClose}><X size={14} /></button>}
      </div>
      <div className="relative">{children}</div>
    </div>
  );
}

/** Une mesure dans une fenêtre HUD. */
export function HudStat({ label, value, color }: { label: string; value: ReactNode; color?: string }) {
  return (
    <div className="min-w-0">
      <div className="label !text-[9px]">{label}</div>
      <div className="num truncate text-lg font-semibold leading-tight" style={color ? { color } : undefined}>{value}</div>
    </div>
  );
}

type BriefKey = 'night' | 'recovery' | 'activity' | 'outings' | 'food';
/** Zone du scan corporel liée à chaque pastille, pour l'allumer au survol. */
export const BRIEF_ZONE: Record<BriefKey, string> = { night: 'sleep', recovery: 'heart', activity: 'steps', outings: 'outside', food: 'food' };

/** « En bref » : une pastille par sujet, rouge / jaune / vert ; un clic ouvre le détail. */
export function BriefStrip({ date, onFocus }: { date?: string; onFocus?: (zone: string | null) => void }) {
  const verdict = useNightVerdict(date ? addDays(date, -1) : undefined);
  const recovery = useRecoveryInsight(date);
  const activity = useActivityInsight(date);
  const outings = useOutingsInsight(date);
  const food = useFoodInsight(date);
  const [open, setOpen] = useState<BriefKey | null>(null);
  const ref = useDismiss<HTMLDivElement>(open !== null, () => setOpen(null));
  useEffect(() => { onFocus?.(open ? BRIEF_ZONE[open] : null); }, [open, onFocus]);

  const items: { key: BriefKey; label: string; tone: Tone; icon: typeof Moon; color: string; body: ReactNode }[] = [
    { key: 'night', label: 'Nuit', tone: verdict ? VERDICT_TONE[verdict.state] : 'none', icon: Moon, color: 'var(--sleep)',
      body: <NightVerdict foodDate={date ? addDays(date, -1) : undefined} /> },
    ...([['recovery', 'Récupération', recovery, 'var(--recovery)'], ['activity', 'Activité', activity, 'var(--activity)'],
      ['outings', 'Sorties', outings, 'var(--outside)'], ['food', 'Alimentation', food, 'var(--food)']] as const).map(([key, label, i, color]) => ({
      key, label, tone: i?.tone ?? 'none', icon: ICON[i?.key ?? key] ?? Moon, color,
      body: i ? <InsightCard insight={i} /> : <p className="text-sm text-muted">Pas encore de donnée.</p>,
    })),
  ];

  return (
    <div ref={ref} className="relative flex flex-wrap gap-2">
      {items.map((it) => {
        const on = open === it.key;
        return (
          <div key={it.key}>
            <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : it.key)}
              onMouseEnter={() => !open && onFocus?.(BRIEF_ZONE[it.key])} onMouseLeave={() => !open && onFocus?.(null)}
              className="hud-tag inline-flex items-center gap-2 rounded-md px-3 py-2 text-left" data-on={on} style={{ ['--c' as string]: STATUS[it.tone] }}>
              <StatusDot tone={it.tone} />
              <it.icon size={14} style={{ color: it.color }} />
              <span className="text-[13px] font-medium">{it.label}</span>
              <span className="hidden font-mono text-[10px] uppercase tracking-wider sm:inline" style={{ color: STATUS[it.tone] }}>{STATUS_WORD[it.tone]}</span>
            </button>
            {on && (
              <HudPop title={it.label} color={it.color} tone={it.tone} icon={it.icon} onClose={() => setOpen(null)}
                className="absolute left-0 top-full mt-2 w-[min(420px,100%)] max-sm:fixed max-sm:inset-x-3 max-sm:bottom-20 max-sm:top-auto max-sm:w-auto">
                {it.body}
              </HudPop>
            )}
          </div>
        );
      })}
    </div>
  );
}
