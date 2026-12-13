// Graphiques SVG faits main : cadran, calendrier (« git graph »), barres, courbes, nuage de points, frise 24 h.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cx, dayLabel, shortDate } from '@/lib/format';
import { regression } from '@shared/stats';
import { weekday, addDays } from '@shared/time';

/** Largeur disponible du conteneur (suivie au redimensionnement). */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

interface Tip { x: number; y: number; content: ReactNode }
function Tooltip({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null;
  const left = Math.min(Math.max(tip.x, 70), Math.max(70, width - 70));
  return (
    <div className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-hud/40 bg-overlay/95 px-2.5 py-1.5 text-xs shadow-lg shadow-black/30"
      style={{ left, top: tip.y - 8 }}>
      {tip.content}
    </div>
  );
}

// ── Cadran circulaire (score sur 100, ou valeur / objectif) ─────────────
export function Gauge({ value, max = 100, color, size = 132, label, display, sub }: {
  value: number | null | undefined; max?: number; color: string; size?: number; label: string; display?: string; sub?: ReactNode;
}) {
  const r = size / 2 - 10, c = 2 * Math.PI * r;
  const arc = 0.78; // le cadran fait 280°
  const p = value === null || value === undefined ? 0 : Math.max(0, Math.min(1, value / max));
  const ticks = Array.from({ length: 29 }, (_, i) => i / 28);
  return (
    <div className="flex flex-col items-center" role="img" aria-label={`${label} : ${display ?? value ?? 'pas de donnée'}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
        <g transform={`rotate(${90 + (1 - arc) * 180} ${size / 2} ${size / 2})`}>
          {ticks.map((t) => {
            const a = t * arc * 2 * Math.PI;
            const r1 = r + 6, r2 = r + (t * 28 % 7 === 0 ? 10 : 8);
            return <line key={t} x1={size / 2 + r1 * Math.cos(a)} y1={size / 2 + r1 * Math.sin(a)} x2={size / 2 + r2 * Math.cos(a)} y2={size / 2 + r2 * Math.sin(a)}
              stroke={t <= p ? color : 'var(--line)'} strokeWidth={1.2} opacity={t <= p ? 0.9 : 0.8} />;
          })}
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line-soft)" strokeWidth={7} strokeDasharray={`${c * arc} ${c}`} strokeLinecap="round" />
          {p > 0 && (
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={7} strokeLinecap="round"
              strokeDasharray={`${c * arc * p} ${c}`} style={{ filter: `drop-shadow(0 0 6px ${color})`, transition: 'stroke-dasharray .8s ease' }} />
          )}
        </g>
        <text x="50%" y="48%" textAnchor="middle" dominantBaseline="middle" className="num" fill="var(--text)" fontSize={size * 0.24} fontWeight={600}>
          {display ?? (value === null || value === undefined ? '—' : Math.round(value))}
        </text>
        <text x="50%" y="68%" textAnchor="middle" className="label" fill="var(--muted)" style={{ fontSize: 9.5 }}>{label}</text>
      </svg>
      {sub && <div className="-mt-2 text-xs text-muted">{sub}</div>}
    </div>
  );
}

// ── Calendrier façon « git graph » ─────────────────────────────────────
export interface HeatCell { date: string; value: number | null; known?: boolean }
export function Heatmap({ cells, color, max, format, legend }: {
  cells: HeatCell[]; color: string; max: number; format: (c: HeatCell) => ReactNode; legend?: [string, string];
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  if (!cells.length) return <div ref={ref} />;
  const gap = 3, left = 22, top = 16;
  const dataWeeks = Math.ceil((cells.length + weekday(cells[0].date)) / 7);
  // on remplit toute la largeur : des semaines vides (sans donnée) complètent le passé, comme sur GitHub
  const fit = Math.max(1, Math.floor((width - left) / (15 + gap)));
  const weeks = Math.max(dataWeeks, fit);
  const first = addDays(addDays(cells[0].date, -weekday(cells[0].date)), -(weeks - dataWeeks) * 7);
  const byDate = new Map(cells.map((c) => [c.date, c]));
  const size = Math.max(8, Math.min(22, Math.floor((width - left) / weeks) - gap));
  const step = size + gap;
  const h = top + 7 * step;
  const lastDate = cells[cells.length - 1].date;
  const months: { x: number; label: string }[] = [];
  for (let w = 0; w < weeks; w++) {
    const d = addDays(first, w * 7);
    const prev = addDays(d, -7);
    if (w === 0 || d.slice(5, 7) !== prev.slice(5, 7)) months.push({ x: left + w * step, label: new Date(d + 'T12:00:00Z').toLocaleDateString('fr-FR', { month: 'short', timeZone: 'UTC' }) });
  }
  const level = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
  const OPA = [0, 0.28, 0.5, 0.75, 1];
  return (
    <div ref={ref} className="relative">
      <svg width={Math.min(width, left + weeks * step)} height={h} onMouseLeave={() => setTip(null)}>
        {months.map((m, i) => (i === 0 || m.x - months[i - 1].x > 28) && <text key={m.x} x={m.x} y={10} className="label" fill="var(--faint)" style={{ fontSize: 9 }}>{m.label}</text>)}
        {['L', '', 'M', '', 'V', '', 'D'].map((l, i) => l && <text key={i} x={0} y={top + i * step + size * 0.8} className="label" fill="var(--faint)" style={{ fontSize: 9 }}>{l}</text>)}
        {Array.from({ length: weeks * 7 }, (_, i) => {
          const date = addDays(first, i);
          if (date > lastDate) return null;
          const c = byDate.get(date) ?? { date, value: null, known: false };
          const x = left + Math.floor(i / 7) * step, y = top + (i % 7) * step;
          const known = c.known !== false && c.value !== null;
          const lv = known ? level(c.value!) : 0;
          return (
            <rect key={date} x={x} y={y} width={size} height={size} rx={2.5}
              fill={lv ? color : known ? 'var(--line)' : 'var(--line-soft)'} fillOpacity={lv ? OPA[lv] : known ? 0.9 : 0.45}
              stroke={lv ? color : 'none'} strokeOpacity={0.9} strokeWidth={1}
              onMouseEnter={() => setTip({ x: x + size / 2, y, content: <><div className="label !text-[9.5px]">{dayLabel(date)}</div><div className="num text-text">{known ? format(c) : 'pas de donnée'}</div></> })} />
          );
        })}
      </svg>
      {legend && (
        <div className="mt-2 flex items-center justify-end gap-1.5 text-[10px] text-faint num">
          <span>{legend[0]}</span>
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-line" />
          {OPA.slice(1).map((o) => <span key={o} className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color, opacity: o }} />)}
          <span>{legend[1]}</span>
        </div>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

// ── Barres par jour, avec ligne d'objectif ─────────────────────────────
export function Bars({ data, color, height = 180, goal, format, goalLabel, xLabel = shortDate, tipLabel = (d: string) => dayLabel(d), selected, onPick }: {
  data: { date: string; value: number | null }[]; color: string; height?: number; goal?: number; format: (v: number) => string; goalLabel?: string;
  xLabel?: (key: string) => string; tipLabel?: (key: string) => string;
  /** Barre mise en évidence (jour choisi) ; un clic sur une barre appelle onPick. */
  selected?: string; onPick?: (key: string) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const padL = 40, padB = 20, padT = 8;
  const vals = data.map((d) => d.value ?? 0);
  const max = niceMax(Math.max(goal ?? 0, ...vals, 1));
  const iw = Math.max(0, width - padL), ih = height - padB - padT;
  const bw = data.length ? iw / data.length : 0;
  const y = (v: number) => padT + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={height} onMouseLeave={() => { setTip(null); setHover(null); }}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width} y1={y(t)} y2={y(t)} stroke="var(--line-soft)" />
              <text x={padL - 6} y={y(t) + 3} textAnchor="end" className="num" fill="var(--faint)" fontSize={10}>{format(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const v = d.value;
            const x = padL + i * bw + Math.max(1, bw * 0.14);
            const w = Math.max(2, bw * 0.72);
            const reached = goal !== undefined && v !== null && v >= goal;
            return (
              <g key={d.date} onClick={onPick ? () => onPick(d.date) : undefined} className={onPick ? 'cursor-pointer' : undefined} onMouseEnter={() => { setHover(d.date); setTip({ x: padL + i * bw + bw / 2, y: v === null ? y(0) : y(v), content: <><div className="label !text-[9.5px]">{tipLabel(d.date)}</div><div className="num text-text">{v === null ? 'pas de donnée' : format(v)}</div></> }); }}>
                <rect x={padL + i * bw} y={padT} width={bw} height={ih} fill={selected === d.date ? 'var(--hud)' : 'transparent'} fillOpacity={selected === d.date ? 0.1 : 0} />
                {selected === d.date && <rect x={padL + i * bw} y={y(0)} width={bw} height={2} fill="var(--hud)" />}
                {v !== null && v > 0 && (
                  <path d={roundTop(x, y(v), w, y(0) - y(v), Math.min(3, w / 2))} fill={color} opacity={hover && hover !== d.date ? 0.45 : reached ? 1 : 0.8}
                    style={reached ? { filter: `drop-shadow(0 0 4px ${color})` } : undefined} />
                )}
              </g>
            );
          })}
          {goal !== undefined && (
            <g>
              <line x1={padL} x2={width} y1={y(goal)} y2={y(goal)} stroke="var(--hud)" strokeDasharray="4 4" strokeOpacity={0.7} />
              <text x={width - 2} y={y(goal) - 4} textAnchor="end" className="num" fill="var(--hud)" fontSize={10}>{goalLabel ?? `objectif ${format(goal)}`}</text>
            </g>
          )}
          {data.map((d, i) => (i % Math.ceil(data.length / Math.max(1, Math.floor(iw / 48))) === 0) && (
            <text key={d.date} x={padL + i * bw + bw / 2} y={height - 4} textAnchor="middle" className="num" fill="var(--faint)" fontSize={10}>{xLabel(d.date)}</text>
          ))}
        </svg>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

// ── Courbes ─────────────────────────────────────────────────────────────
export interface Series { key: string; label: string; color: string; values: (number | null)[]; dashed?: boolean }
export function Lines({ dates, series, height = 180, format, domain }: {
  dates: string[]; series: Series[]; height?: number; format: (v: number) => string; domain?: [number, number];
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const padL = 44, padB = 20, padT = 10, padR = 8;
  const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null);
  let lo = domain?.[0] ?? Math.min(...all), hiV = domain?.[1] ?? Math.max(...all);
  if (!all.length) { lo = 0; hiV = 1; }
  if (lo === hiV) { lo -= 1; hiV += 1; }
  const pad = (hiV - lo) * 0.1;
  if (!domain) { lo -= pad; hiV += pad; }
  const iw = Math.max(0, width - padL - padR), ih = height - padB - padT;
  const x = (i: number) => padL + (dates.length <= 1 ? iw / 2 : (i / (dates.length - 1)) * iw);
  const y = (v: number) => padT + ih - ((v - lo) / (hiV - lo)) * ih;
  const path = (vals: (number | null)[]) => {
    let d = '', open = false;
    vals.forEach((v, i) => { if (v === null) { open = false; return; } d += `${open ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; open = true; });
    return d;
  };
  const ticks = [lo + pad, (lo + hiV) / 2, hiV - pad];
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - padL) / iw) * (dates.length - 1));
    setHi(Math.max(0, Math.min(dates.length - 1, i)));
  };
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={height} onMouseMove={onMove} onMouseLeave={() => setHi(null)}>
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke="var(--line-soft)" />
              <text x={padL - 6} y={y(t) + 3} textAnchor="end" className="num" fill="var(--faint)" fontSize={10}>{format(t)}</text>
            </g>
          ))}
          {series.map((s) => (
            <g key={s.key}>
              {!s.dashed && <path d={`${path(s.values)}`} fill="none" stroke={s.color} strokeWidth={6} opacity={0.12} strokeLinejoin="round" />}
              <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth={s.dashed ? 1.5 : 2} strokeDasharray={s.dashed ? '4 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
              {!s.dashed && s.values.map((v, i) => v !== null && (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null &&
                <circle key={i} cx={x(i)} cy={y(v)} r={2.5} fill={s.color} />)}
            </g>
          ))}
          {hi !== null && (
            <g>
              <line x1={x(hi)} x2={x(hi)} y1={padT} y2={padT + ih} stroke="var(--hud)" strokeOpacity={0.4} />
              {series.map((s) => s.values[hi] !== null && <circle key={s.key} cx={x(hi)} cy={y(s.values[hi]!)} r={4} fill={s.color} stroke="var(--bg)" strokeWidth={2} />)}
            </g>
          )}
          {dates.map((d, i) => (i % Math.ceil(dates.length / Math.max(1, Math.floor(iw / 52))) === 0) && (
            <text key={d} x={x(i)} y={height - 4} textAnchor="middle" className="num" fill="var(--faint)" fontSize={10}>{shortDate(d)}</text>
          ))}
        </svg>
      )}
      {hi !== null && (
        <Tooltip width={width} tip={{ x: x(hi), y: padT + 4, content: (
          <>
            <div className="label !text-[9.5px]">{dayLabel(dates[hi])}</div>
            {series.map((s) => (
              <div key={s.key} className="flex items-center gap-2">
                <span className="inline-block h-0.5 w-3" style={{ background: s.color }} />
                <span className="text-muted">{s.label}</span>
                <span className="num ml-auto pl-3 text-text">{s.values[hi] === null ? '—' : format(s.values[hi]!)}</span>
              </div>
            ))}
          </>
        ) }} />
      )}
      {series.length > 1 && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {series.map((s) => <span key={s.key} className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4" style={{ background: s.color, opacity: s.dashed ? 0.6 : 1 }} />{s.label}</span>)}
        </div>
      )}
    </div>
  );
}

// ── Nuage de points avec droite de tendance ─────────────────────────────
export function Scatter({ points, xLabel, yLabel, color, fx, fy, height = 280 }: {
  points: { x: number; y: number; date: string }[]; xLabel: string; yLabel: string; color: string; fx: (v: number) => string; fy: (v: number) => string; height?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const padL = 48, padB = 34, padT = 10, padR = 12;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const ext = (vs: number[]): [number, number] => { if (!vs.length) return [0, 1]; let a = Math.min(...vs), b = Math.max(...vs); if (a === b) { a -= 1; b += 1; } const p = (b - a) * 0.08; return [a - p, b + p]; };
  const [x0, x1] = ext(xs), [y0, y1] = ext(ys);
  const iw = Math.max(0, width - padL - padR), ih = height - padT - padB;
  const X = (v: number) => padL + ((v - x0) / (x1 - x0)) * iw;
  const Y = (v: number) => padT + ih - ((v - y0) / (y1 - y0)) * ih;
  const reg = regression(points.map((p) => [p.x, p.y]));
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={height} onMouseLeave={() => setTip(null)}>
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={padT + ih * t} y2={padT + ih * t} stroke="var(--line-soft)" />
              <text x={padL - 6} y={padT + ih * t + 3} textAnchor="end" className="num" fill="var(--faint)" fontSize={10}>{fy(y1 - (y1 - y0) * t)}</text>
              <text x={padL + iw * t} y={padT + ih + 14} textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'} className="num" fill="var(--faint)" fontSize={10}>{fx(x0 + (x1 - x0) * t)}</text>
            </g>
          ))}
          <text x={padL + iw / 2} y={height - 2} textAnchor="middle" className="label" fill="var(--muted)" style={{ fontSize: 10 }}>{xLabel} →</text>
          <text x={12} y={padT + ih / 2} textAnchor="middle" transform={`rotate(-90 12 ${padT + ih / 2})`} className="label" fill="var(--muted)" style={{ fontSize: 10 }}>{yLabel} →</text>
          {reg && <line x1={X(x0)} y1={Y(reg.a + reg.b * x0)} x2={X(x1)} y2={Y(reg.a + reg.b * x1)} stroke="var(--hud)" strokeDasharray="5 4" strokeOpacity={0.7} />}
          {points.map((p) => (
            <circle key={p.date} cx={X(p.x)} cy={Y(p.y)} r={5} fill={color} fillOpacity={0.75} stroke="var(--bg)" strokeWidth={1.5}
              onMouseEnter={() => setTip({ x: X(p.x), y: Y(p.y), content: <><div className="label !text-[9.5px]">{dayLabel(p.date)}</div><div className="num">{xLabel} : {fx(p.x)}</div><div className="num">{yLabel} : {fy(p.y)}</div></> })} />
          ))}
        </svg>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

// ── Frise d'une journée : périodes dehors sur 24 h ──────────────────────
export function DayStrip({ segments, color = 'var(--outside)', height = 14, hours = false, sleep }: {
  segments: { start: number; end: number; zone?: string | null }[]; color?: string; height?: number; hours?: boolean; sleep?: { start: number; end: number }[];
}) {
  return (
    <div className="relative w-full">
      <div className="relative w-full overflow-hidden rounded-sm bg-line-soft/70" style={{ height }}>
        {[6, 12, 18].map((h) => <div key={h} className="absolute top-0 h-full w-px bg-line" style={{ left: `${(h / 24) * 100}%` }} />)}
        {sleep?.map((s, i) => <div key={'s' + i} className="absolute top-0 h-full bg-sleep/25" style={{ left: `${(s.start / 24) * 100}%`, width: `${((s.end - s.start) / 24) * 100}%` }} />)}
        {segments.map((s, i) => (
          <div key={i} className="absolute top-0 h-full rounded-[2px]" title={s.zone ?? undefined}
            style={{ left: `${(s.start / 24) * 100}%`, width: `max(2px, ${((s.end - s.start) / 24) * 100}%)`, background: color, boxShadow: `0 0 8px ${color}` }} />
        ))}
      </div>
      {hours && (
        <div className="relative mt-1 h-3 text-[9.5px] text-faint num">
          {[0, 6, 12, 18, 24].map((h) => <span key={h} className="absolute -translate-x-1/2" style={{ left: `${(h / 24) * 100}%` }}>{h}h</span>)}
        </div>
      )}
    </div>
  );
}

// ── Mini-courbe ─────────────────────────────────────────────────────────
export function Sparkline({ values, color, width = 120, height = 32 }: { values: (number | null)[]; color: string; width?: number; height?: number }) {
  const vs = values.filter((v): v is number => v !== null);
  if (vs.length < 2) return <svg width={width} height={height} />;
  const lo = Math.min(...vs), hi = Math.max(...vs) || 1;
  const x = (i: number) => (i / (values.length - 1)) * (width - 4) + 2;
  const y = (v: number) => height - 3 - ((v - lo) / (hi - lo || 1)) * (height - 6);
  let d = '', open = false;
  values.forEach((v, i) => { if (v === null) { open = false; return; } d += `${open ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; open = true; });
  const lastI = values.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0).pop()!;
  return (
    <svg width={width} height={height} className="overflow-visible" aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(lastI)} cy={y(values[lastI]!)} r={2.5} fill={color} style={{ filter: `drop-shadow(0 0 4px ${color})` }} />
    </svg>
  );
}

/** Barre de progression fine. */
export function Progress({ value, max, color, className }: { value: number | null | undefined; max: number; color: string; className?: string }) {
  const p = value ? Math.min(1, value / max) : 0;
  return (
    <div className={cx('h-1.5 w-full overflow-hidden rounded-full bg-line-soft', className)}>
      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${p * 100}%`, background: color, boxShadow: `0 0 8px ${color}` }} />
    </div>
  );
}

function niceMax(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
function roundTop(x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Pas par heure, en petits bâtons sous le compteur. */
export function HourBars({ values, color = 'var(--activity)', unit = 'pas', floor = 0, min = 250 }: {
  values: (number | null)[]; color?: string; unit?: string;
  /** Bas de l'échelle (ex. 40 pour la FC) et plancher du haut de l'échelle. */
  floor?: number; min?: number;
}) {
  const nums = values.filter((v): v is number => v !== null);
  const max = Math.max(min, ...nums);
  const h = (v: number) => ((v - floor) / Math.max(1, max - floor)) * 100;
  return (
    <div className="mt-3">
      <div className="flex h-10 items-end gap-[2px]" role="img" aria-label={`${unit} par heure`}>
        {values.map((v, i) => (
          <div key={i} title={`${i}h : ${v === null ? '—' : `${v} ${unit}`}`} className="flex-1 rounded-t-[2px]"
            style={{ height: `${v ? Math.max(6, h(v)) : 2}%`, background: v ? color : 'var(--line-soft)', opacity: v ? 0.85 : 1 }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[9.5px] text-faint num"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div>
    </div>
  );
}
