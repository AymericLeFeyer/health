// Centre de contrôle : la journée en cours, la silhouette 3D, et les tendances longues.
import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useStatus, useDays } from '@/lib/api';
import { Panel, Notice, SetupHint, COLORS, useMedia } from '@/components/ui';
import { Gauge, Heatmap, Progress, Sparkline } from '@/components/charts';
import { RingInsights } from '@/components/RingInsights';
import { BodyScan } from '@/components/BodyScan';
import { BriefStrip } from '@/components/Hud';
import { FoodEffects } from '@/components/FoodEffects';
import { sleepEffects } from '@/lib/food';
import { addDays } from '@shared/time';
import { formatDuration, type Day } from '@shared/metrics';
import { fmt, longDate, cx } from '@/lib/format';
import { avgOf, dayIndices, series, SNACK_PENALTY, streaks } from '@/lib/derive';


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
  const [focus, setFocus] = useState<string | null>(null);
  const gauge = useMedia('(min-width: 640px)') ? 104 : 92;
  // « En bref » → zone ouverte sur le scan (et on fait défiler jusqu'au scan s'il est hors de l'écran, sur téléphone)
  const [pin, setPin] = useState<{ key: string; n: number } | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const scanRef = useRef<HTMLDivElement>(null);
  const pick3 = (zone: string | null) => {
    setPin(zone ? { key: zone, n: Date.now() } : null);
    if (!zone) setPinned(null);
    const r = scanRef.current?.getBoundingClientRect();
    if (zone && r && (r.bottom < 120 || r.top > window.innerHeight - 120)) scanRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const idx3 = useMemo(() => dayIndices(days, selected, today, p?.kcal_goal), [days, selected, today, p?.kcal_goal]);
  const w = status?.weight;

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

  return (
    <div className="space-y-5 lg:space-y-4">
      {/* mobile : titre et position sur une ligne, sélecteur de jour centré dessous ; desktop : position à droite */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full lg:w-auto">
          <div className="flex items-center gap-2">
            <div className="label !text-hud/80">Centre de contrôle{selected && !isToday && <> · <button className="hover:text-hud" onClick={() => today && goTo(today)}>revenir à aujourd’hui</button></>}</div>
            <Presence state={status?.home_state} className="ml-auto flex lg:hidden" />
          </div>
          <div className="flex items-center justify-center gap-1 lg:justify-start">
            <DayButton label="Jour précédent" disabled={!selected || !from || selected <= from} onClick={() => selected && goTo(addDays(selected, -1))}><ChevronLeft size={20} /></DayButton>
            <h1 className="text-2xl font-semibold capitalize md:text-3xl">{selected ? longDate(selected) : '…'}</h1>
            <DayButton label="Jour suivant" disabled={!selected || isToday} onClick={() => selected && goTo(addDays(selected, 1))}><ChevronRight size={20} /></DayButton>
          </div>
        </div>
        <Presence state={status?.home_state} className="ml-auto hidden lg:flex" />
      </div>

      <SetupHint status={status} need={['ring', 'presence']} />
      {w?.due && (
        <Notice tone="warn" action={<Link to="/poids" className="btn btn-primary">Me peser</Link>}>
          {w.days_since === null ? 'Aucune pesée enregistrée pour l’instant.' : `Dernière pesée il y a ${w.days_since} jours.`} Mets ton poids à jour.
        </Notice>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr] lg:gap-4 [&>*]:min-w-0">
        {/* Gauche : le scan corporel ; il prend la hauteur de la colonne de droite (700 px au moins) */}
        <div ref={scanRef} className="scroll-mt-20">
          <Panel className="h-full overflow-hidden !p-0">
            <BodyScan date={selected} today={today} td={td} yd={yd} focus={focus} pin={pin} onPin={setPinned} />
          </Panel>
        </div>

        {/* Droite : « En bref », puis tous les indices du jour */}
        <div className="flex flex-col gap-5 lg:gap-4">
          <Panel title="En bref" accent={COLORS.hud} className="flex-1">
            <BriefStrip date={selected} active={pinned} onFocus={setFocus} onPick={pick3} />
          </Panel>

          <Panel title="Indices du jour" accent={COLORS.hud}>
            <div className="grid grid-cols-3 gap-x-2 gap-y-3">
              <Gauge label="Mouvement" value={pick('movement_index')} color="var(--activity)" size={gauge} />
              <Gauge label="Récupération" value={pick('recovery_index')} color="var(--recovery)" size={gauge} />
              <Gauge label="Sommeil" value={td?.sleep_score ?? null} color="var(--sleep)" size={gauge}
                sub={td?.sleep_total_min ? <span className="num">{formatDuration(td.sleep_total_min)}</span> : undefined} />
              <Gauge label="Pas" value={idx3.steps.index} color="var(--activity)" size={gauge}
                sub={<span className="num">{fmt(td?.steps)}{idx3.steps.usual !== null && <span className="text-faint"> · hab. {fmt(idx3.steps.usual)}</span>}</span>} />
              <Gauge label="Dehors" value={idx3.outside.index} color="var(--outside)" size={gauge}
                sub={<span className="num">{td?.outside_min == null ? '—' : formatDuration(td.outside_min)}{idx3.outside.usual !== null && <span className="text-faint"> · hab. {formatDuration(idx3.outside.usual)}</span>}</span>} />
              <Gauge label="Alimentation" value={idx3.food.index} color="var(--food)" size={gauge}
                sub={<span className="num">{fmt(td?.kcal_total)} kcal{td?.snacks ? <span className="text-faint"> · {td.snacks} encas (−{td.snacks * SNACK_PENALTY})</span> : null}</span>} />
            </div>
          </Panel>
        </div>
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
        <FoodTile day={td} days={days.slice(-90)} goal={p?.kcal_goal ?? null} link={selected && !isToday ? `/alimentation?jour=${selected}` : '/alimentation'} />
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
function FoodTile({ day, days, goal, link }: { day?: Day; days: Day[]; goal: number | null; link: string }) {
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
      <div className="label mt-4 mb-2 !text-[9.5px]">Score de sommeil la nuit suivante · avec vs sans</div>
      <FoodEffects effects={effects} compact />
    </Panel>
  );
}

function Presence({ state, className }: { state?: string | null; className?: string }) {
  return (
    <div className={cx('items-center gap-2 text-xs text-muted', className)}>
      <span className={cx('h-2 w-2 rounded-full', state && state !== 'home' ? 'bg-good pulse' : 'bg-outside')} />
      <span className="label whitespace-nowrap">{state === 'home' ? 'À la maison' : state ? 'Dehors' : 'Position inconnue'}</span>
    </div>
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
