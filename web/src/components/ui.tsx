// Briques d'interface communes : panneau HUD, tuile chiffrée, sélecteur de période, messages.
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AlertTriangle, ChevronLeft, ChevronRight, Info, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemePref } from '@/lib/theme';
import { cx, dayLabel, longDate } from '@/lib/format';
import { addDays } from '@shared/time';
import type { Status } from '@/lib/api';

export function Panel({ title, right, children, className, accent, id }: {
  title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; accent?: string; id?: string;
}) {
  return (
    <section id={id} className={cx('panel p-4', className)}>
      {(title || right) && (
        <header className="mb-3 flex items-center gap-2">
          {accent && <span className="h-3 w-[3px] rounded-full" style={{ background: accent, boxShadow: `0 0 8px ${accent}` }} />}
          {title && <h2 className="label !text-[11px] !text-text/80">{title}</h2>}
          <div className="ml-auto flex items-center gap-2">{right}</div>
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, unit, color, sub, children }: {
  label: string; value: ReactNode; unit?: string; color?: string; sub?: ReactNode; children?: ReactNode;
}) {
  return (
    <div className="panel flex flex-col gap-1 p-3.5">
      <div className="label flex items-center gap-1.5">
        {color && <span className="h-1.5 w-1.5 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />}
        {label}
      </div>
      <div className="flex items-baseline gap-1">
        <span className="num text-2xl font-semibold text-text">{value}</span>
        {unit && <span className="text-xs text-muted">{unit}</span>}
      </div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
      {children}
    </div>
  );
}

export function PageHeader({ title, kicker, right }: { title: string; kicker?: string; right?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end gap-3">
      <div>
        {kicker && <div className="label !text-hud/80">{kicker}</div>}
        <h1 className="text-2xl font-semibold text-text md:text-3xl">{title}</h1>
      </div>
      <div className="ml-auto flex items-center gap-2">{right}</div>
    </div>
  );
}

export const PERIODS = [
  { days: 7, label: '7 J' },
  { days: 30, label: '30 J' },
  { days: 90, label: '90 J' },
  { days: 365, label: '1 AN' },
];

/** Période affichée, mémorisée par page. */
export function usePeriod(key: string, def = 30) {
  const [days, setDays] = useState<number>(() => Number(localStorage.getItem(`move:period:${key}`)) || def);
  return [days, (d: number) => { localStorage.setItem(`move:period:${key}`, String(d)); setDays(d); }] as const;
}
export const rangeFor = (today: string | undefined, days: number) => (today ? { from: addDays(today, -(days - 1)), to: today } : { from: undefined, to: undefined });

export function PeriodPicker({ value, onChange }: { value: number; onChange: (d: number) => void }) {
  return (
    <div className="flex rounded-md border border-line bg-panel p-0.5" role="group" aria-label="Période">
      {PERIODS.map((p) => (
        <button key={p.days} onClick={() => onChange(p.days)} aria-pressed={value === p.days}
          className={cx('num rounded px-2.5 py-1 text-[11px] transition', value === p.days ? 'bg-hud/15 text-hud shadow-[0_0_10px_color-mix(in_srgb,var(--hud)_20%,transparent)]' : 'text-muted hover:text-text')}>
          {p.label}
        </button>
      ))}
    </div>
  );
}

/** Jour affiché par une page, dans l'URL (?jour=AAAA-MM-JJ) ; aujourd'hui par défaut, jamais dans le futur. */
export function useDay(today: string | undefined, min?: string) {
  const [params, setParams] = useSearchParams();
  const asked = params.get('jour');
  const selected = today && asked && asked < today && (!min || asked >= min) ? asked : today;
  const goTo = (date: string) => setParams((p) => { const n = new URLSearchParams(p); if (date === today) n.delete('jour'); else n.set('jour', date); return n; }, { replace: true });
  return { today, selected, isToday: selected === today, goTo };
}

/** Barre commune : le jour à gauche (chevrons), la période à droite. */
export function DayBar({ day, right, min }: { day: ReturnType<typeof useDay>; right?: ReactNode; min?: string }) {
  const { selected, isToday, today, goTo } = day;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex min-w-0 items-center gap-1">
        <DayStep label="Jour précédent" disabled={!selected || (!!min && selected <= min)} onClick={() => selected && goTo(addDays(selected, -1))}><ChevronLeft size={20} /></DayStep>
        <h2 className="truncate text-xl font-semibold capitalize md:text-2xl">
          {selected ? <><span className="sm:hidden">{dayLabel(selected)}</span><span className="hidden sm:inline">{longDate(selected)}</span></> : '…'}
        </h2>
        <DayStep label="Jour suivant" disabled={!selected || isToday} onClick={() => selected && goTo(addDays(selected, 1))}><ChevronRight size={20} /></DayStep>
        {!isToday && <button className="label ml-2 whitespace-nowrap hover:text-hud" onClick={() => today && goTo(today)}>aujourd’hui</button>}
      </div>
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}

function DayStep({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted transition hover:bg-panel-2 hover:text-hud disabled:pointer-events-none disabled:opacity-25">
      {children}
    </button>
  );
}

export function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'warn'; children: ReactNode; action?: ReactNode }) {
  const warn = tone === 'warn';
  return (
    <div className={cx('flex items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm', warn ? 'border-warn/40 bg-warn/10 text-warn' : 'border-hud/30 bg-hud/5 text-hud')}>
      {warn ? <AlertTriangle size={16} className="shrink-0" /> : <Info size={16} className="shrink-0" />}
      <div className="flex-1 text-text/90">{children}</div>
      {action}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="flex min-h-24 items-center justify-center rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{children}</div>;
}

/** Bandeau de configuration manquante. */
export function SetupHint({ status, need }: { status?: Status; need: ('ring' | 'presence')[] }) {
  if (!status) return null;
  const missing: string[] = [];
  if (need.includes('ring') && !status.sync.ultrahuman) missing.push('la bague Ultrahuman');
  if (need.includes('presence') && !status.sync.home_assistant) missing.push('Home Assistant');
  if (!missing.length) return null;
  return <Notice action={<Link to="/reglages" className="btn btn-primary">Configurer</Link>}>Connecte {missing.join(' et ')} pour remplir cette page.</Notice>;
}

export const COLORS = {
  activity: 'var(--activity)', sleep: 'var(--sleep)', recovery: 'var(--recovery)', outside: 'var(--outside)', body: 'var(--body)', food: 'var(--food)', hud: 'var(--hud)',
};

/** Choix du thème : système, sombre ou clair. */
export function ThemePicker() {
  const { pref, setPref } = useTheme();
  const opts: [ThemePref, string, typeof Monitor][] = [['system', 'Système', Monitor], ['dark', 'Sombre', Moon], ['light', 'Clair', Sun]];
  return (
    <div className="inline-flex rounded-md border border-line bg-panel p-0.5" role="group" aria-label="Thème">
      {opts.map(([v, label, Icon]) => (
        <button key={v} onClick={() => setPref(v)} aria-pressed={pref === v}
          className={cx('inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-[12px] transition', pref === v ? 'bg-hud/15 text-hud' : 'text-muted hover:text-text')}>
          <Icon size={13} />{label}
        </button>
      ))}
    </div>
  );
}

/** Bouton compact qui fait tourner Système → Sombre → Clair. */
export function ThemeToggle({ className }: { className?: string }) {
  const { pref, setPref } = useTheme();
  const next: Record<ThemePref, ThemePref> = { system: 'dark', dark: 'light', light: 'system' };
  const Icon = pref === 'system' ? Monitor : pref === 'dark' ? Moon : Sun;
  const name = pref === 'system' ? 'système' : pref === 'dark' ? 'sombre' : 'clair';
  return (
    <button onClick={() => setPref(next[pref])} className={cx('text-muted hover:text-text', className)} aria-label={`Thème ${name}, changer`} title={`Thème ${name}`}>
      <Icon size={18} />
    </button>
  );
}

/** Suit une media query CSS (ex. « (min-width: 1024px) » pour la mise en page desktop). */
export function useMedia(query: string) {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}
