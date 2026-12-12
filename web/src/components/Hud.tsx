// Fenêtres « HUD » (projection holographique) et récap « En bref » en pastilles de couleur.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Moon, X } from 'lucide-react';
import type { Tone } from '@/lib/insights';
import { ICON, InsightCard, useActivityInsight, useFoodInsight, useOutingsInsight, useRecoveryInsight } from '@/components/Insight';
import { NightVerdict, useNightVerdict, VERDICT_TONE } from '@/components/NightVerdict';
import { addDays } from '@shared/time';
import { cx } from '@/lib/format';
import { useMedia } from '@/components/ui';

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

/** « En bref » : une pastille par sujet, rouge / jaune / vert ; un clic ouvre la zone correspondante sur le scan corporel. */
export function BriefStrip({ date, active, onFocus, onPick }: {
  date?: string; active?: string | null; onFocus?: (zone: string | null) => void; onPick?: (zone: string | null) => void;
}) {
  const verdict = useNightVerdict(date ? addDays(date, -1) : undefined);
  const recovery = useRecoveryInsight(date);
  const activity = useActivityInsight(date);
  const outings = useOutingsInsight(date);
  const food = useFoodInsight(date);
  // desktop : la carte pilote le scan voisin ; mobile (scan loin au-dessus) : la carte s'ouvre sur place
  const desktop = useMedia('(min-width: 1024px)');
  const [open, setOpen] = useState<BriefKey | null>(null);
  const box = useDismiss<HTMLDivElement>(open !== null, () => setOpen(null));

  const items: { key: BriefKey; label: string; tone: Tone; icon: typeof Moon; color: string; text?: string; body: ReactNode }[] = [
    { key: 'night', label: 'Nuit', tone: verdict ? VERDICT_TONE[verdict.state] : 'none', icon: Moon, color: 'var(--sleep)', text: verdict?.headline,
      body: <NightVerdict foodDate={date ? addDays(date, -1) : undefined} /> },
    ...([['recovery', 'Récupération', recovery, 'var(--recovery)'], ['activity', 'Activité', activity, 'var(--activity)'],
      ['outings', 'Sorties', outings, 'var(--outside)'], ['food', 'Alimentation', food, 'var(--food)']] as const).map(([key, label, i, color]) => ({
      key, label, tone: i?.tone ?? 'none', icon: ICON[i?.key ?? key] ?? Moon, color, text: i?.headline,
      body: i ? <InsightCard insight={i} /> : <p className="text-sm text-muted">Pas encore de donnée.</p>,
    })),
  ];

  // desktop — survol : aperçu sur le scan ; clic : la zone reste ouverte
  return (
    <div ref={box} className="grid gap-2.5 sm:grid-cols-2">
      {items.map((it, n) => {
        const zone = BRIEF_ZONE[it.key], on = desktop ? active === zone : open === it.key;
        if (!desktop && on) {
          return (
            <HudPop key={it.key} title={it.label} color={it.color} tone={it.tone} icon={it.icon} onClose={() => setOpen(null)}
              className={cx('w-full max-w-none', n === 0 && 'sm:col-span-2')}>
              {it.body}
            </HudPop>
          );
        }
        return (
          <button key={it.key} type="button" aria-pressed={on} aria-expanded={!desktop ? on : undefined}
            // pointerdown arrêté : sinon le scan le prendrait pour un clic en dehors et se refermerait
            onPointerDown={(e) => desktop && e.nativeEvent.stopImmediatePropagation()}
            onClick={() => (desktop ? onPick?.(on ? null : zone) : setOpen(it.key))}
            onMouseEnter={() => desktop && onFocus?.(zone)} onMouseLeave={() => desktop && onFocus?.(null)}
            className={cx('hud-tag flex items-start gap-3 rounded-md px-3.5 py-3 text-left', n === 0 && 'sm:col-span-2')} data-on={on}
            style={{ ['--c' as string]: on ? it.color : STATUS[it.tone] }}>
            <it.icon size={18} className="mt-0.5 shrink-0" style={{ color: it.color }} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="text-sm font-semibold">{it.label}</span>
                <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-[10px] uppercase tracking-wider" style={{ color: STATUS[it.tone] }}>
                  <StatusDot tone={it.tone} size={7} />{STATUS_WORD[it.tone]}
                </span>
              </span>
              {it.text && <span className="mt-1 line-clamp-2 block text-[12.5px] leading-snug text-muted">{it.text}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
