// Scan corporel : la silhouette de face, des étiquettes reliées aux parties du corps (tête = sommeil, cœur, ventre = alimentation,
// bague au doigt, jambes = mouvement, pieds = pas et sorties, socle = balance). Survol ou clic : une fenêtre HUD avec le détail.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Footprints, Gem, HeartPulse, Monitor, Moon, Scale, Trees, Utensils, Zap } from 'lucide-react';
import type { Anchor, Projected } from '@/components/Body3D';
import { HudPop, HudStat, StatusDot, useDismiss } from '@/components/Hud';
import { InsightCard, useActivityInsight, useFoodInsight, useOutingsInsight, useRecoveryInsight, useWeightInsight } from '@/components/Insight';
import { NightVerdict, useNightVerdict, VERDICT_TONE } from '@/components/NightVerdict';
import { RingInsights } from '@/components/RingInsights';
import { DayStrip, HourBars } from '@/components/charts';
import { useScreenDay, useStatus } from '@/lib/api';
import { SCREEN_CATEGORIES } from '@shared/screen';
import type { Insight, Tone } from '@/lib/insights';
import { bmi, bmiLabel } from '@/lib/derive';
import { addDays } from '@shared/time';
import { formatClock, formatDuration, type Day } from '@shared/metrics';
import { cx, fmt } from 'vibe-design';

const Body3D = lazy(() => import('@/components/Body3D'));

type Key = 'sleep' | 'screen' | 'heart' | 'ring' | 'food' | 'movement' | 'steps' | 'outside' | 'weight';
type Zone = {
  key: Key; label: string; icon: typeof Moon; color: string; side: 'left' | 'right'; top: number;
  anchor: Anchor; parts: string[]; short?: string; value: string; sub?: string; tone: Tone; body: ReactNode; link?: string;
};

/** Partie du corps survolée → étiquette. */
const PART_TO_KEY: Record<string, Key> = { head: 'sleep', chest: 'heart', belly: 'food', hand: 'ring', ring: 'ring', legs: 'movement', feet: 'steps' };

/** « 1 830 kcal » → ["1 830", " kcal"] : l'unité saute quand la place manque. */
const unitless = (v: string): [string, string] => { const m = v.match(/^(.*?)(\s?(?:kcal|bpm|kg|ms|°C|%|min))$/); return m ? [m[1], m[2]] : [v, '']; };
const fromInsight = (i: Insight | null): Tone => i?.tone ?? 'none';
const num = (v: number | null | undefined, unit = '', d = 0) => (v === null || v === undefined ? '—' : `${fmt(v, d)}${unit}`);
/** Âge d'une mesure : « 8 min », « 2 h », sinon l'heure. */
function ago(at: number | null | undefined, isToday: boolean): string {
  if (!at) return '';
  const min = Math.round((Date.now() / 1000 - at) / 60);
  if (!isToday || min >= 6 * 60) return formatClock(new Date(at * 1000).getHours() + new Date(at * 1000).getMinutes() / 60);
  return min < 1 ? 'à l’instant' : min < 60 ? `il y a ${min} min` : `il y a ${Math.floor(min / 60)} h`;
}

/** Ce que disent les pas heure par heure : heures actives, pic, plus long creux de la journée éveillée. */
function stepsShape(hourly: number[] | null | undefined, upTo: number) {
  if (!hourly) return null;
  const h = hourly.slice(0, upTo + 1);
  const ACTIVE = 250, QUIET = 100;
  const active = h.filter((v) => v >= ACTIVE).length;
  const peak = h.reduce((b, v, i) => (v > h[b] ? i : b), 0);
  const moving = h.map((v, i) => (v >= QUIET ? i : -1)).filter((i) => i >= 0);
  let still = 0;
  if (moving.length) {
    const first = moving[0], last = upTo < 23 ? upTo : moving[moving.length - 1];
    let run = 0;
    for (let i = first; i <= last; i++) { run = h[i] < QUIET ? run + 1 : 0; still = Math.max(still, run); }
  }
  return { active, peak: h[peak] ? peak : null, still };
}

export function BodyScan({ date, today, td, yd, focus, pin, onPin }: {
  date?: string; today?: string; td?: Day; yd?: Day; focus?: string | null;
  /** Zone à ouvrir depuis l'extérieur (« En bref ») ; `n` change à chaque demande. */
  pin?: { key: string; n: number } | null; onPin?: (key: string | null) => void;
}) {
  const { data: status } = useStatus();
  const p = status?.profile;
  const w = status?.weight;
  const isToday = date === today;
  const verdict = useNightVerdict(date ? addDays(date, -1) : undefined);
  const recovery = useRecoveryInsight(date);
  const activity = useActivityInsight(date);
  const outings = useOutingsInsight(date);
  const food = useFoodInsight(date);
  const weightTrend = useWeightInsight(date);
  // valeurs de la bague : celles du jour, sinon de la veille (la nuit n'est pas encore remontée)
  const pick = (k: keyof Day) => (td?.[k] ?? yd?.[k] ?? null) as number | null;
  const ringDay = td?.insights?.length ? td : yd;
  const kg = w?.last?.kg ?? null;
  const b = bmi(kg, p?.height_cm);

  // temps d'écran en direct (Screen Time), la copie synchronisée sinon : l'étiquette et la fenêtre donnent le même chiffre
  const { data: liveScreen } = useScreenDay(date);
  const screenMin = liveScreen?.total_min ?? td?.screen_min ?? null;

  const zones: Zone[] = useMemo(() => {
    const ringTone: Tone = !ringDay?.insights?.length ? (pick('skin_temp') !== null ? 'ok' : 'none')
      : ringDay.insights.some((i) => i.tone === 'bad') ? 'bad' : ringDay.insights.some((i) => i.tone === 'warning') ? 'warn' : 'good';
    const mv = pick('movement_index');
    const stepsGoal = p?.steps_goal || 7000;
    const shape = stepsShape(td?.steps_hourly, isToday ? new Date().getHours() : 23);
    // distance estimée : foulée ≈ 41,5 % de la taille
    const km = td?.steps != null && p?.height_cm ? (td.steps * p.height_cm * 0.415) / 100_000 : null;
    const sleepSeg = td?.bedtime_end && td?.wake_hour != null ? [{ start: 0, end: td.wake_hour }] : [];
    return [
      { key: 'sleep', label: 'Sommeil', short: 'Nuit', icon: Moon, color: 'var(--sleep)', side: 'left', top: 6, anchor: { at: [0, 1.73, 0.1] }, parts: ['head'],
        value: num(td?.sleep_score, ' %'), sub: td?.sleep_total_min ? `${formatDuration(td.sleep_total_min)} · ${formatClock(td.bedtime_hour)}→${formatClock(td.wake_hour)}` : isToday ? 'pas encore publiée' : 'pas de nuit',
        tone: verdict ? VERDICT_TONE[verdict.state] : 'none', link: '/sommeil',
        body: <>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <HudStat label="Score" value={num(td?.sleep_score)} color="var(--sleep)" />
            <HudStat label="Durée" value={formatDuration(td?.sleep_total_min)} />
            <HudStat label="Profond" value={formatDuration(td?.sleep_deep_min)} />
          </div>
          <NightVerdict foodDate={date ? addDays(date, -1) : undefined} />
        </> },
      { key: 'screen', label: 'Écrans', icon: Monitor, color: 'var(--screen)', side: 'right', top: 4, anchor: { at: [0.036, 1.68, 0.092] }, parts: ['head'],
        value: formatDuration(screenMin), sub: td?.screen_off_hour != null ? `écrans off ${formatClock(td.screen_off_hour)}` : undefined,
        tone: screenMin == null ? 'none' : td?.screen_to_sleep_min != null && td.screen_to_sleep_min < 20 ? 'warn' : 'ok',
        body: <ScreenBody date={date} td={td} isToday={isToday} /> },
      { key: 'heart', label: 'Cœur', icon: HeartPulse, color: 'var(--recovery)', side: 'right', top: 18, anchor: { at: [0.07, 1.33, 0.12] }, parts: ['chest'],
        value: num(td?.hr_last ?? pick('rhr'), ' bpm'), sub: `VFC ${num(pick('hrv_avg'), ' ms')}`, tone: fromInsight(recovery), link: '/sommeil',
        body: <>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <HudStat label={td?.hr_last_at ? `BPM · ${ago(td.hr_last_at, isToday)}` : 'BPM'} value={num(td?.hr_last)} color="var(--recovery)" />
            <HudStat label="BPM repos" value={num(pick('rhr'))} />
            <HudStat label="VFC" value={num(pick('hrv_avg'), ' ms')} />
          </div>
          <div className="mb-1 grid grid-cols-3 gap-2">
            <HudStat label="Min · Max" value={td?.hr_min != null ? `${td.hr_min}–${td.hr_max}` : '—'} />
            <HudStat label="Moyenne" value={num(td?.hr_avg)} />
            <HudStat label="Récup." value={num(pick('recovery_index'))} />
          </div>
          {td?.hr_hourly && <><div className="label mt-3 !text-[9px]">FC par heure</div><HourBars values={td.hr_hourly} color="var(--recovery)" unit="bpm" floor={Math.max(0, (td.hr_min ?? 50) - 10)} min={(td.hr_max ?? 100)} /></>}
          {td?.hrv_hourly && <><div className="label mt-3 !text-[9px]">VFC par heure</div><HourBars values={td.hrv_hourly} color="var(--sleep)" unit="ms" min={60} /></>}
          {recovery && <div className="mt-3"><InsightCard insight={recovery} /></div>}
        </> },
      { key: 'food', label: 'Alimentation', short: 'Repas', icon: Utensils, color: 'var(--food)', side: 'left', top: 34, anchor: { at: [0, 1.0, 0.13] }, parts: ['belly'],
        value: num(td?.kcal_total, ' kcal'), sub: p?.kcal_goal ? `objectif ${fmt(p.kcal_goal)}` : td?.caffeine_mg ? `caféine ${fmt(td.caffeine_mg)} mg` : undefined,
        tone: fromInsight(food), link: date && !isToday ? `/alimentation?jour=${date}` : '/alimentation',
        body: <>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <HudStat label="Kcal" value={num(td?.kcal_total)} color="var(--food)" />
            <HudStat label="Hors repas" value={num(td?.kcal_extra)} />
            <HudStat label="Caféine" value={num(td?.caffeine_mg, ' mg')} />
          </div>
          {food && <InsightCard insight={food} />}
        </> },
      { key: 'ring', label: 'Bague', icon: Gem, color: 'var(--ring)', side: 'right', top: 42, anchor: { at: [0.318, 0.755, 0.06] }, parts: ['ring', 'hand'],
        value: num(pick('skin_temp'), ' °C', 1), sub: `SpO2 ${num(pick('spo2'), ' %')} · VO2 ${num(pick('vo2_max'))}`, tone: ringTone,
        body: <>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <HudStat label="Temp. peau" value={num(pick('skin_temp'), '°', 1)} color="var(--ring)" />
            <HudStat label="SpO2" value={num(pick('spo2'), ' %')} />
            <HudStat label="VO2 max" value={num(pick('vo2_max'))} />
          </div>
          <div className="max-h-56 overflow-y-auto pr-1"><RingInsights day={ringDay} /></div>
        </> },
      { key: 'movement', label: 'Mouvement', short: 'Mouv.', icon: Zap, color: 'var(--activity)', side: 'left', top: 56, anchor: { at: [-0.1, 0.62, 0.1] }, parts: ['legs'],
        value: num(mv, ' %'), sub: `${num(td?.active_minutes)} min actives`, tone: mv === null ? 'none' : mv >= 70 ? 'good' : mv >= 45 ? 'ok' : 'warn', link: '/activite',
        body: <>
          <div className="grid grid-cols-3 gap-2">
            <HudStat label="Indice" value={num(mv)} color="var(--activity)" />
            <HudStat label="Actives" value={num(td?.active_minutes, ' min')} />
            <HudStat label="Inactif" value={formatDuration(td?.inactive_minutes)} />
          </div>
          {shape && <div className="mt-3 grid grid-cols-3 gap-2">
            <HudStat label="Heures actives" value={`${shape.active} h`} />
            <HudStat label="Plus long arrêt" value={shape.still ? `${shape.still} h` : '—'} />
            <HudStat label="Distance" value={km !== null ? `${fmt(km, 1)} km` : '—'} />
          </div>}
          {pick('weekly_active_minutes') !== null && <div className="mt-3 grid grid-cols-3 gap-2">
            <HudStat label="Actives 7 j" value={`${fmt(pick('weekly_active_minutes'))} min`} />
            <HudStat label="Objectif OMS" value="150 min" />
            <HudStat label="Atteint" value={`${Math.min(999, Math.round((pick('weekly_active_minutes')! / 150) * 100))} %`} />
          </div>}
          {td?.steps_hourly && <HourBars values={td.steps_hourly} />}
          {shape?.peak != null && <div className="mt-1 text-[10.5px] text-muted">Pic d’activité vers {shape.peak} h{pick('vo2_max') !== null && <> · VO2 max {num(pick('vo2_max'))}</>}</div>}
        </> },
      { key: 'steps', label: 'Pas', icon: Footprints, color: 'var(--activity)', side: 'left', top: 76, anchor: { at: [-0.11, 0.06, 0.14] }, parts: ['feet'],
        value: num(td?.steps), sub: td?.steps != null ? `${Math.round((td.steps / stepsGoal) * 100)} % de ${fmt(stepsGoal)}` : undefined,
        tone: fromInsight(activity), link: date && !isToday ? `/activite?jour=${date}` : '/activite',
        body: <>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <HudStat label="Pas" value={num(td?.steps)} color="var(--activity)" />
            <HudStat label="Objectif" value={fmt(stepsGoal)} />
            <HudStat label="Reste" value={td?.steps != null ? fmt(Math.max(0, stepsGoal - td.steps)) : '—'} />
          </div>
          {activity && <InsightCard insight={activity} />}
        </> },
      { key: 'outside', label: 'Dehors', icon: Trees, color: 'var(--outside)', side: 'right', top: 64, anchor: { at: [0.11, 0.06, 0.14] }, parts: ['feet'],
        value: formatDuration(td?.outside_min), sub: td?.outings != null ? `${td.outings} sortie${td.outings > 1 ? 's' : ''}` : undefined,
        tone: fromInsight(outings), link: date && !isToday ? `/sorties?jour=${date}` : '/sorties',
        body: <>
          <div className="mb-3"><DayStrip segments={td?.segments ?? []} sleep={sleepSeg} hours /></div>
          {outings && <InsightCard insight={outings} />}
        </> },
      { key: 'weight', label: 'Balance', short: 'Poids', icon: Scale, color: 'var(--body)', side: 'right', top: 84, anchor: { at: [0.26, 0.0, 0.32], fixed: true }, parts: ['all'],
        value: kg ? `${fmt(kg, 1)} kg` : '—', sub: b ? `IMC ${fmt(b, 1)} · ${bmiLabel(b).text}` : 'à saisir', tone: w?.due ? 'warn' : kg ? 'ok' : 'none', link: '/poids',
        body: <>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <HudStat label="Poids" value={kg ? fmt(kg, 1) : '—'} color="var(--body)" />
            <HudStat label="IMC" value={b ? fmt(b, 1) : '—'} />
            <HudStat label="Pesée" value={w?.days_since == null ? '—' : w.days_since === 0 ? 'auj.' : `${w.days_since} j`} />
          </div>
          {weightTrend && <InsightCard insight={weightTrend} />}
        </> },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [td, yd, p, w, kg, b, screenMin, verdict, recovery, activity, outings, food, weightTrend, date, isToday, ringDay]);

  // survol (étiquette ou corps) et sélection épinglée au clic
  const [hover, setHover] = useState<Key | null>(null);
  const [pinned, setPinned] = useState<Key | null>(null);
  const [bodyHover, setBodyHover] = useState<Key | null>(null);
  // fenêtre : zone ouverte au clic (étiquette ou corps), sinon aperçu demandé par « En bref » au survol ;
  // survoler une étiquette ou le corps allume seulement la zone
  const activeKey = pinned ?? (focus as Key | null | undefined) ?? null;
  const active = zones.find((z) => z.key === activeKey) ?? null;
  const lit = active ?? zones.find((z) => z.key === (hover ?? bodyHover)) ?? null;
  const box = useDismiss<HTMLDivElement>(pinned !== null, () => setPinned(null));
  useEffect(() => { setPinned(pin ? (pin.key as Key) : null); }, [pin]);
  useEffect(() => { onPin?.(pinned); }, [pinned, onPin]);

  // traits : de l'étiquette (bord intérieur) au point du corps, recalculés à chaque image
  const tags = useRef<Partial<Record<Key, HTMLButtonElement | null>>>({});
  const lines = useRef<Partial<Record<Key, SVGGElement | null>>>({});
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [box]);
  const anchors = useMemo(() => Object.fromEntries(zones.map((z) => [z.key, z.anchor])), [zones]);
  const onFrame = useCallback((pts: Record<string, Projected>) => {
    for (const z of zones) {
      const g = lines.current[z.key], t = tags.current[z.key], pt = pts[z.key];
      if (!g || !t || !pt) continue;
      const x0 = z.side === 'left' ? t.offsetLeft + t.offsetWidth : t.offsetLeft, y0 = t.offsetTop + t.offsetHeight / 2;
      const ex = x0 + (z.side === 'left' ? 18 : -18);
      g.querySelector('polyline')?.setAttribute('points', `${x0},${y0} ${ex},${y0} ${pt.x},${pt.y}`);
      for (const c of g.querySelectorAll('circle')) { c.setAttribute('cx', String(pt.x)); c.setAttribute('cy', String(pt.y)); }
    }
  }, [zones]);

  const mobile = size.w > 0 && size.w < 512;
  // fenêtre posée sur la colonne d'étiquettes de son côté (en bas sur téléphone), et le corps glisse pour rester visible
  const POP_W = 320;
  const popStyle = (z: Zone, t?: HTMLButtonElement | null): React.CSSProperties => {
    if (mobile || !t) return {};
    const below = z.top > 50;
    return { ...(z.side === 'left' ? { left: 12 } : { right: 12 }), width: POP_W,
      ...(below ? { bottom: Math.max(8, size.h - t.offsetTop - t.offsetHeight) } : { top: Math.max(8, t.offsetTop) }),
      ['--origin' as string]: `${below ? 'bottom' : 'top'} ${z.side}` };
  };
  const shift = useMemo(() => {
    if (!active || !size.w) return null;
    if (mobile) {
      if (active.anchor.fixed) return null;
      const frac = (2.02 - active.anchor.at[1]) / 2.24; // hauteur de la zone dans le cadre (0 = haut)
      return frac > 0.38 ? { x: 0, y: -Math.min(0.55, frac - 0.22) * size.h } : null;
    }
    const bodyHalf = 0.2 * size.h, room = 12 + POP_W + 24 - (size.w / 2 - bodyHalf);
    return room > 0 ? { x: active.side === 'left' ? room : -room, y: 0 } : null;
  }, [active, mobile, size]);

  return (
    <div ref={box} className="@container relative h-[540px] select-none sm:h-[640px] lg:h-full lg:min-h-[700px]">
      {/* grille et graduations de fond */}
      <div className="pointer-events-none absolute inset-0 opacity-60 [background-image:linear-gradient(var(--line-soft)_1px,transparent_1px),linear-gradient(90deg,var(--line-soft)_1px,transparent_1px)] [background-size:32px_32px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-full overflow-hidden"><div className="scanline h-24 w-full" /></div>
      <div className="absolute left-4 top-3 z-10 label !text-hud/80">Scan corporel</div>
      <div className="pointer-events-none absolute right-4 top-3 z-10 num text-[10px] text-faint">{date ?? ''}</div>

      <div className={cx('absolute inset-0', bodyHover && 'cursor-pointer')}
        onClick={() => setPinned((k) => (bodyHover && k !== bodyHover ? bodyHover : null))}>
        <Suspense fallback={null}>
          <Body3D height="100%" anchors={anchors} onFrame={onFrame} shift={shift}
            active={lit ? { zones: lit.parts, color: lit.color } : null}
            onHover={(part) => setBodyHover(part ? PART_TO_KEY[part] ?? null : null)} />
        </Suspense>
      </div>

      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        {zones.map((z) => {
          const on = lit?.key === z.key;
          return (
            <g key={z.key} ref={(el) => { lines.current[z.key] = el; }} style={{ color: z.color }} opacity={on ? 1 : lit ? 0.25 : 0.6}>
              <polyline fill="none" stroke="currentColor" strokeWidth={on ? 1.4 : 1} strokeDasharray={on ? '4 4' : undefined} className={on ? 'dash' : undefined} />
              <circle r={on ? 9 : 6} fill="currentColor" className="ping" opacity={0.5} />
              <circle r={on ? 4 : 3} fill="currentColor" style={{ filter: `drop-shadow(0 0 4px ${z.color})` }} />
            </g>
          );
        })}
      </svg>

      {zones.map((z) => {
        const on = lit?.key === z.key;
        return (
          <button key={z.key} ref={(el) => { tags.current[z.key] = el; }} type="button" aria-expanded={activeKey === z.key}
            onMouseEnter={() => setHover(z.key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(z.key)} onBlur={() => setHover(null)}
            onClick={() => setPinned((k) => (k === z.key ? null : z.key))}
            className={cx('hud-tag absolute z-10 transition-opacity duration-300', active && active.key !== z.key && 'opacity-25', 'w-[90px] rounded-md px-1.5 py-1 @lg:w-[150px] @lg:px-2.5 @lg:py-1.5', z.side === 'left' ? 'left-1.5 text-left @lg:left-4' : 'right-1.5 text-right @lg:right-4')}
            style={{ top: `${z.top}%`, ['--c' as string]: z.color }} data-on={on}>
            <div className={cx('flex items-center gap-1.5', z.side === 'right' && 'flex-row-reverse')}>
              <z.icon size={12} style={{ color: z.color }} className="shrink-0" />
              <span className="label truncate !text-[9px] !tracking-[0.08em] @lg:!tracking-[0.14em]" style={{ color: z.color }}><span className="@lg:hidden">{z.short ?? z.label}</span><span className="hidden @lg:inline">{z.label}</span></span>
              <span className={z.side === 'left' ? 'ml-auto' : 'mr-auto'}><StatusDot tone={z.tone} size={6} /></span>
            </div>
            <div className="num truncate text-[14px] font-semibold leading-tight @lg:text-xl">{unitless(z.value)[0]}{z.value !== '—' && <span className="text-[0.62em] font-medium text-muted @lg:text-[0.7em]">{unitless(z.value)[1]}</span>}</div>
            {z.sub && <div className="hidden truncate text-[10.5px] text-muted @lg:block">{z.sub}</div>}
          </button>
        );
      })}

      {active && (
        <HudPop key={active.key} title={active.label} color={active.color} tone={active.tone} icon={active.icon}
          onClose={pinned ? () => setPinned(null) : undefined}
          className={cx('absolute', mobile && 'inset-x-2 bottom-2 max-h-[52%] w-auto overflow-y-auto')} style={popStyle(active, tags.current[active.key])}>
          {active.body}
          {active.link && <Link to={active.link} className="label mt-3 inline-block hover:text-hud" style={{ color: active.color }}>détails →</Link>}
        </HudPop>
      )}
    </div>
  );
}

/** Temps d'écran du jour : total, fin des écrans la veille, et au clic quelques détails (catégories, apps, appareils). */
function ScreenBody({ date, td, isToday }: { date?: string; td?: Day; isToday: boolean }) {
  const { data: d, isError } = useScreenDay(date);
  const cats = d ? Object.entries(d.by_category).filter(([, m]) => m >= 1).slice(0, 4) : [];
  const max = Math.max(1, ...cats.map(([, m]) => m));
  const gap = td?.screen_to_sleep_min;
  return <>
    <div className="mb-3 grid grid-cols-3 gap-2">
      <HudStat label={isToday ? 'Aujourd’hui' : 'Ce jour-là'} value={formatDuration(d?.total_min ?? td?.screen_min)} color="var(--screen)" />
      <HudStat label="Écrans off (nuit)" value={formatClock(td?.screen_off_hour)} />
      <HudStat label="Avant sommeil" value={gap == null ? '—' : gap <= 5 ? '0 min' : formatDuration(gap)} />
    </div>
    {cats.length > 0 && <div className="space-y-1">
      {cats.map(([k, m]) => (
        <div key={k} className="grid grid-cols-[88px_1fr_52px] items-center gap-2 text-[11.5px]">
          <span className="truncate text-muted">{SCREEN_CATEGORIES[k] ?? k}</span>
          <span className="h-1.5 rounded-full bg-[var(--screen)]" style={{ width: `${Math.max(4, (m / max) * 100)}%`, opacity: 0.4 + 0.6 * (m / max) }} />
          <span className="num text-right">{formatDuration(m)}</span>
        </div>
      ))}
    </div>}
    {d && d.top.length > 0 && <div className="mt-2.5 text-[11.5px] text-muted">Top : {d.top.map((a) => <span key={a.name}><span className="text-text">{a.name}</span> {formatDuration(a.min)}</span>).reduce<ReactNode[]>((acc, x, i) => (i ? [...acc, ' · ', x] : [x]), [])}</div>}
    {d && d.devices.length > 0 && <div className="mt-1 text-[11px] text-faint">{d.devices.slice(0, 4).map((x) => `${x.name} ${formatDuration(x.min)}`).join(' · ')}</div>}
    {isError && <p className="text-[11.5px] text-muted">Détail indisponible (Screen Time injoignable).</p>}
    {gap != null && <p className="mt-2 text-[11.5px] text-muted">{gap < -15 ? `Un écran est resté actif ${formatDuration(-gap)} après l’endormissement la nuit dernière.` : gap <= 5 ? 'Écran jusqu’à l’endormissement la nuit dernière.' : `${formatDuration(gap)} sans écran avant de t’endormir la nuit dernière.`}</p>}
    {d?.url && <a href={d.url} target="_blank" rel="noreferrer" className="label mt-3 inline-block hover:text-hud" style={{ color: 'var(--screen)' }}>ouvrir Screen Time →</a>}
  </>;
}
