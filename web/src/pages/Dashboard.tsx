// Centre de contrôle : la journée en cours, la silhouette 3D, et les tendances longues.
import { lazy, Suspense, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useStatus, useDays } from '@/lib/api';
import { Panel, Notice, SetupHint, COLORS } from '@/components/ui';
import { Gauge, Heatmap, DayStrip, Progress, Sparkline } from '@/components/charts';
import { RingInsights } from '@/components/RingInsights';
import { NightVerdict } from '@/components/NightVerdict';
import { FoodEffects } from '@/components/FoodEffects';
import { sleepEffects } from '@/lib/food';
import { addDays } from '@shared/time';
import { formatDuration, formatClock, type Day } from '@shared/metrics';
import { fmt, longDate, cx } from '@/lib/format';
import { avgOf, bmi, bmiLabel, series, streaks } from '@/lib/derive';

const Body3D = lazy(() => import('@/components/Body3D'));

export function Dashboard() {
  const { data: status } = useStatus();
  const today = status?.today;
  const from = today ? addDays(today, -181) : undefined;
  const { data: days = [] } = useDays(from, today);
  // Jour affiché (?jour=AAAA-MM-JJ), borné à la fenêtre chargée ; aujourd'hui par défaut.
  const [params, setParams] = useSearchParams();
  const asked = params.get('jour');
  const selected = today && from && asked && asked >= from && asked < today ? asked : today;
  const isToday = selected === today;
  const idx = selected ? days.findIndex((d) => d.date === selected) : -1;
  const td = (idx >= 0 ? days[idx] : undefined) as Day | undefined;
  const yd = (idx > 0 ? days[idx - 1] : undefined) as Day | undefined;
  const goTo = (date: string) => setParams(date === today ? {} : { jour: date }, { replace: true });
  const last30 = days.slice(-30);
  const last14 = days.slice(-14);
  const p = status?.profile;
  const w = status?.weight;
  const kg = w?.last?.kg ?? null;
  const b = bmi(kg, p?.height_cm);
  const bl = bmiLabel(b);

  const outStats = useMemo(() => {
    const known = last30.filter((d) => d.outside_min !== null);
    return {
      known: known.length,
      outDays: known.filter((d) => (d.outside_min ?? 0) > 0).length,
      avg: avgOf(known, 'outside_min'),
      noOut: streaks(days.slice(0, -1), (d) => (d.outside_min === null ? null : d.outside_min === 0)),
    };
  }, [days, last30]);

  const pick = (k: keyof Day) => (td?.[k] ?? yd?.[k] ?? null) as number | null;
  const firstWithData = days.findIndex((d) => d.has_ring || d.outside_min !== null);
  const heatDays = firstWithData >= 0 ? days.slice(Math.max(0, Math.min(firstWithData, days.length - 84))) : days.slice(-84);
  const sleepSeg = td?.bedtime_end && td?.wake_hour !== null && td?.wake_hour !== undefined ? [{ start: 0, end: td.wake_hour }] : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <div className="label !text-hud/80">Centre de contrôle{selected && !isToday && <> · <button className="hover:text-hud" onClick={() => today && goTo(today)}>revenir à aujourd’hui</button></>}</div>
          <div className="flex items-center gap-1">
            <DayButton label="Jour précédent" disabled={!selected || !from || selected <= from} onClick={() => selected && goTo(addDays(selected, -1))}><ChevronLeft size={20} /></DayButton>
            <h1 className="text-2xl font-semibold capitalize md:text-3xl">{selected ? longDate(selected) : '…'}</h1>
            <DayButton label="Jour suivant" disabled={!selected || isToday} onClick={() => selected && goTo(addDays(selected, 1))}><ChevronRight size={20} /></DayButton>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs text-muted">
          <span className={cx('h-2 w-2 rounded-full', status?.home_state && status.home_state !== 'home' ? 'bg-good pulse' : 'bg-outside')} />
          <span className="label">{status?.home_state === 'home' ? 'À la maison' : status?.home_state ? 'Dehors' : 'Position inconnue'}</span>
        </div>
      </div>

      <SetupHint status={status} need={['ring', 'presence']} />
      {w?.due && (
        <Notice tone="warn" action={<Link to="/poids" className="btn btn-primary">Me peser</Link>}>
          {w.days_since === null ? 'Aucune pesée enregistrée pour l’instant.' : `Dernière pesée il y a ${w.days_since} jours.`} Mets ton poids à jour.
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_1.15fr_0.85fr]">
        {/* Journée en cours */}
        <Panel title={isToday ? 'Journée en cours' : 'Journée'} accent={COLORS.activity}>
          <div className="space-y-5">
            <div>
              <div className="flex items-baseline justify-between">
                <span className="label">Pas</span>
                <span className="num text-xs text-muted">objectif {fmt(p?.steps_goal)}</span>
              </div>
              <div className="num text-5xl font-semibold" style={{ color: 'var(--activity)', textShadow: 'var(--num-glow, none)' }}>{fmt(td?.steps)}</div>
              <Progress value={td?.steps} max={p?.steps_goal ?? 7000} color={COLORS.activity} className="mt-2" />
              {td?.steps_hourly && <HourBars values={td.steps_hourly} />}
            </div>
            <div>
              <div className="flex items-baseline justify-between">
                <span className="label">Temps dehors</span>
                <span className="num text-xs text-muted">objectif {formatDuration(p?.outside_goal_min)}</span>
              </div>
              <div className="num text-3xl font-semibold" style={{ color: 'var(--outside)' }}>{td?.outside_min === null || !td ? '—' : formatDuration(td.outside_min)}</div>
              <Progress value={td?.outside_min} max={p?.outside_goal_min || 60} color={COLORS.outside} className="mt-2" />
              <div className="mt-3"><DayStrip segments={td?.segments ?? []} sleep={sleepSeg} hours /></div>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-line pt-4">
              <Mini label="Minutes actives" value={fmt(td?.active_minutes)} />
              <Mini label="Temps inactif" value={formatDuration(td?.inactive_minutes)} />
              <Mini label="Sorties" value={fmt(td?.outings)} />
              <Mini label="Mouvement" value={fmt(td?.movement_index)} />
            </div>
          </div>
        </Panel>

        {/* Silhouette */}
        <Panel className="overflow-hidden !p-0">
          <div className="relative">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-full overflow-hidden"><div className="scanline h-24 w-full" /></div>
            <div className="absolute left-4 top-3 label !text-hud/80">Scan corporel</div>
            <Suspense fallback={<div className="h-[440px]" />}>
              <Body3D height={440} />
            </Suspense>
            <Callout className="left-3 top-12" label="Poids" value={kg ? `${fmt(kg, 1)} kg` : '—'} sub={w?.last ? `il y a ${w.days_since} j` : 'à saisir'} color={COLORS.body} />
            <Callout className="right-3 top-12 text-right" label="IMC" value={b ? fmt(b, 1) : '—'} sub={p?.height_cm ? bl.text : 'taille à saisir'} color={bl.tone} />
            <Callout className="left-3 top-[42%]" label="FC repos" value={pick('rhr') ? `${fmt(pick('rhr'))} bpm` : '—'} color={COLORS.recovery} />
            <Callout className="right-3 top-[42%] text-right" label="VFC" value={pick('hrv_avg') ? `${fmt(pick('hrv_avg'))} ms` : '—'} color={COLORS.recovery} />
            <Callout className="bottom-4 left-3" label="Temp. peau" value={pick('skin_temp') ? `${fmt(pick('skin_temp'), 1)} °C` : '—'} color={COLORS.hud} />
            <Callout className="bottom-4 right-3 text-right" label="VO2 max" value={fmt(pick('vo2_max'))} sub={pick('spo2') ? `SpO2 ${pick('spo2')} %` : undefined} color={COLORS.hud} />
          </div>
        </Panel>

        {/* Cadrans */}
        <Panel title="Indices du jour" accent={COLORS.hud}>
          <div className="grid grid-cols-3 gap-2 lg:grid-cols-1 lg:gap-1">
            <Gauge label="Mouvement" value={pick('movement_index')} color="var(--activity)" size={128} />
            <Gauge label="Récupération" value={pick('recovery_index')} color="var(--recovery)" size={128} />
            <Gauge label="Sommeil" value={td?.sleep_score ?? null} color="var(--sleep)" size={128}
              sub={td?.sleep_total_min ? <span className="num">{formatDuration(td.sleep_total_min)} · {formatClock(td.bedtime_hour)}→{formatClock(td.wake_hour)}</span> : undefined} />
          </div>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
        <Panel title="Graphe des sorties" accent={COLORS.outside} right={<Link to="/sorties" className="label hover:text-hud">détails →</Link>}>
          <Heatmap cells={heatDays.map((d) => ({ date: d.date, value: d.outside_min, known: d.outside_min !== null }))} color="var(--outside)" max={Math.max(60, p?.outside_goal_min ?? 60) * 2}
            format={(c) => (c.value ? `${formatDuration(c.value)} dehors` : 'pas sorti')} legend={['pas sorti', '2 h +']} />
          <div className="mt-4 grid grid-cols-3 gap-3 border-t border-line pt-3">
            <Mini label="Jours sortis (30 j)" value={outStats.known ? `${outStats.outDays}/${outStats.known}` : '—'} />
            <Mini label="Moyenne dehors" value={formatDuration(outStats.avg)} />
            <Mini label="Record sans sortir" value={outStats.noOut.best ? `${outStats.noOut.best} j` : '—'} />
          </div>
        </Panel>
        <Panel title="Ce que dit la bague" accent={COLORS.sleep}>
          <RingInsights day={td?.insights?.length ? td : yd} />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
        <Panel title="Pas quotidiens" accent={COLORS.activity} right={<Link to="/activite" className="label hover:text-hud">détails →</Link>}>
          <Heatmap cells={heatDays.map((d) => ({ date: d.date, value: d.steps ?? null, known: d.has_ring }))} color="var(--activity)" max={(p?.steps_goal ?? 7000) * 1.25}
            format={(c) => `${fmt(c.value)} pas`} legend={['0', `${fmt((p?.steps_goal ?? 7000) * 1.25)} +`]} />
        </Panel>
        <FoodTile day={td} lastFood={selected ? addDays(selected, -1) : undefined} days={days.slice(-90)} goal={p?.kcal_goal ?? null} link={selected && !isToday ? `/alimentation?jour=${selected}` : '/alimentation'} />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Trend label="Pas · 14 j" values={series(last14, 'steps')} color="var(--activity)" avg={avgOf(last14, 'steps')} f={(v) => fmt(v)} />
        <Trend label="Dehors · 14 j" values={series(last14, 'outside_min')} color="var(--outside)" avg={avgOf(last14, 'outside_min')} f={formatDuration} />
        <Trend label="Sommeil · 14 j" values={series(last14, 'sleep_score')} color="var(--sleep)" avg={avgOf(last14, 'sleep_score')} f={(v) => fmt(v)} />
        <Trend label="Récupération · 14 j" values={series(last14, 'recovery_index')} color="var(--recovery)" avg={avgOf(last14, 'recovery_index')} f={(v) => fmt(v)} />
      </div>
    </div>
  );
}

/** Alimentation du jour + ce qu'elle semble faire au sommeil de la nuit suivante (90 derniers jours). */
function FoodTile({ day, lastFood, days, goal, link }: { day?: Day; lastFood?: string; days: Day[]; goal: number | null; link: string }) {
  const effects = useMemo(() => sleepEffects(days, 'sleep_score', goal), [days, goal]);
  const kcal = day?.kcal_total ?? null;
  return (
    <Panel title="Alimentation × sommeil" accent={COLORS.food} right={<Link to={link} className="label hover:text-hud">détails →</Link>}>
      <div className="flex items-end gap-4">
        <div>
          <div className="label !text-[9.5px]">Kcal estimées</div>
          <div className="num text-3xl font-semibold" style={{ color: 'var(--food)' }}>{fmt(kcal)}</div>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-2 pb-1">
          <Mini label="Hors repas" value={day?.kcal_extra != null ? fmt(day.kcal_extra) : '—'} />
          <Mini label="Caféine" value={day?.caffeine_mg != null ? `${fmt(day.caffeine_mg)} mg` : '—'} />
        </div>
      </div>
      {goal && <Progress value={kcal} max={goal} color="var(--food)" className="mt-2" />}
      <div className="label mt-4 mb-1.5 !text-[9.5px]">Nuit dernière</div>
      <NightVerdict foodDate={lastFood} compact />
      <div className="label mt-4 mb-2 !text-[9.5px]">Score de sommeil la nuit suivante · avec vs sans</div>
      <FoodEffects effects={effects} compact />
    </Panel>
  );
}

function DayButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className="grid h-8 w-8 place-items-center rounded-md text-muted transition hover:bg-panel-2 hover:text-hud disabled:pointer-events-none disabled:opacity-25">
      {children}
    </button>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="label !text-[9.5px]">{label}</div>
      <div className="num text-lg font-medium">{value}</div>
    </div>
  );
}

function Callout({ label, value, sub, color, className }: { label: string; value: string; sub?: string; color: string; className?: string }) {
  return (
    <div className={cx('absolute min-w-24 rounded-md border border-line/80 bg-overlay/70 px-2.5 py-1.5 backdrop-blur-sm', className)}>
      <div className="label !text-[9px]" style={{ color }}>{label}</div>
      <div className="num text-base font-semibold leading-tight">{value}</div>
      {sub && <div className="text-[10.5px] text-muted">{sub}</div>}
    </div>
  );
}

function Trend({ label, values, color, avg, f }: { label: string; values: (number | null)[]; color: string; avg: number | null; f: (v: number) => string }) {
  const last = [...values].reverse().find((v) => v !== null) ?? null;
  return (
    <div className="panel p-3.5">
      <div className="label !text-[9.5px]">{label}</div>
      <div className="mt-1 flex items-end justify-between gap-2">
        <div>
          <div className="num text-xl font-semibold">{last === null ? '—' : f(last)}</div>
          <div className="num text-[11px] text-muted">moy. {avg === null ? '—' : f(avg)}</div>
        </div>
        <Sparkline values={values} color={color} width={110} height={36} />
      </div>
    </div>
  );
}

/** Pas par heure, en petits bâtons sous le compteur. */
function HourBars({ values }: { values: number[] }) {
  const max = Math.max(250, ...values);
  return (
    <div className="mt-3">
      <div className="flex h-10 items-end gap-[2px]" role="img" aria-label="Pas par heure">
        {values.map((v, h) => (
          <div key={h} title={`${h}h : ${v} pas`} className="flex-1 rounded-t-[2px]"
            style={{ height: `${Math.max(v ? 6 : 2, (v / max) * 100)}%`, background: v ? 'var(--activity)' : 'var(--line-soft)', opacity: v ? 0.85 : 1 }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[9.5px] text-faint num"><span>0h</span><span>6h</span><span>12h</span><span>18h</span><span>24h</span></div>
    </div>
  );
}
