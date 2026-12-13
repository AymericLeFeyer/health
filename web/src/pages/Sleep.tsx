// Sommeil : score, durée et phases, horaires, VFC/FC nocturnes, hypnogramme de la dernière nuit.
import { useDays, useStatus } from '@/lib/api';
import { SetupHint, COLORS } from '@/components/ui';
import { Lines } from '@/components/charts';
import { RingInsights } from '@/components/RingInsights';
import { NightVerdict } from '@/components/NightVerdict';
import { RecoveryInsight } from '@/components/Insight';
import { addDays } from '@shared/time';
import { formatClock, formatDuration } from '@/lib/format';
import { avgOf, series } from '@/lib/derive';
import type { Day } from '@shared/metrics';
import { cx, DayBar, dayLabel, Empty, fmt, PageHeader, Panel, PeriodPicker, rangeFor, Stat, useDay, usePeriod, useWidth } from 'vibe-design';

const STAGES = [
  { key: 'sleep_deep_min', label: 'Profond', color: 'var(--sleep-deep)' },
  { key: 'sleep_rem_min', label: 'Paradoxal', color: 'var(--sleep)' },
  { key: 'sleep_light_min', label: 'Léger', color: 'var(--outside)' },
  { key: 'sleep_awake_min', label: 'Éveil', color: 'var(--body)' },
] as const;
const STAGE_OF: Record<string, { y: number; color: string; label: string }> = {
  awake: { y: 0, color: 'var(--body)', label: 'Éveil' }, rem_sleep: { y: 1, color: 'var(--sleep)', label: 'Paradoxal' },
  light_sleep: { y: 2, color: 'var(--outside)', label: 'Léger' }, deep_sleep: { y: 3, color: 'var(--sleep-deep)', label: 'Profond' },
};

export function SleepPage() {
  const { data: status } = useStatus();
  const [period, setPeriod] = usePeriod('sleep', 30);
  const day = useDay(status?.today);
  const { from, to } = rangeFor(day.selected, period);
  const { data: days = [] } = useDays(from, to);
  const nights = days.filter((d) => d.sleep_score !== null && d.sleep_score !== undefined);
  // la nuit d'un jour est celle qui le précède (coucher la veille, lever ce jour-là)
  const night = nights.find((d) => d.date === day.selected);
  const dates = days.map((d) => d.date);
  const bt = series(nights, 'bedtime_hour').filter((v): v is number => v !== null);
  const gaps = nights.filter((d) => d.screen_to_sleep_min != null);
  const sd = bt.length > 1 ? Math.sqrt(bt.reduce((a, v) => a + (v - bt.reduce((x, y) => x + y, 0) / bt.length) ** 2, 0) / bt.length) * 60 : null;

  return (
    <div className="space-y-4">
      <DayBar day={day} kicker="Sommeil" right={<PeriodPicker value={period} onChange={setPeriod} />} />
      <div className="grid gap-2 md:grid-cols-2 [&>*]:min-w-0">
        <NightVerdict foodDate={day.selected ? addDays(day.selected, -1) : undefined} label="La nuit" />
        <RecoveryInsight date={day.selected} />
      </div>
      <SetupHint status={status} need={['ring']} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Score moyen" value={fmt(avgOf(nights, 'sleep_score'))} unit="/100" color={COLORS.sleep} />
        <Stat label="Durée moyenne" value={formatDuration(avgOf(nights, 'sleep_total_min'))} color={COLORS.sleep} sub={`au lit : ${formatDuration(avgOf(nights, 'sleep_in_bed_min'))}`} />
        <Stat label="Coucher moyen" value={formatClock(avgOf(nights, 'bedtime_hour'))} color={COLORS.sleep} sub={sd !== null ? `régularité ± ${Math.round(sd)} min` : undefined} />
        <Stat label="Lever moyen" value={formatClock(avgOf(nights, 'wake_hour'))} color={COLORS.sleep} />
      </div>
      {gaps.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Fin des écrans moyenne" value={formatClock(avgOf(gaps, 'screen_off_hour'))} color={COLORS.screen} sub="dernier écran avant la nuit" />
          <Stat label="Endormissement moyen" value={formatClock(avgOf(gaps, 'sleep_onset_hour'))} color={COLORS.sleep} sub="mesuré par la bague" />
          <Stat label="Sans écran avant de dormir" value={formatDuration(gaps.reduce((a, d) => a + Math.max(0, d.screen_to_sleep_min!), 0) / gaps.length)} color={COLORS.screen} sub={`moyenne sur ${gaps.length} nuit${gaps.length > 1 ? 's' : ''}`} />
          <Stat label="Écran jusqu’au coucher" value={`${gaps.filter((d) => d.screen_to_sleep_min! < 20).length}/${gaps.length}`} color={COLORS.screen} sub="nuits à moins de 20 min" />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Panel title={day.selected ? `Nuit du ${dayLabel(addDays(day.selected, -1), { weekday: 'short', day: 'numeric' })} au ${dayLabel(day.selected, { weekday: 'short', day: 'numeric', month: 'short' })}` : 'Nuit'} accent={COLORS.sleep}
          right={night && <span className="num text-[11px] text-muted">{formatClock(night.bedtime_hour)} → {formatClock(night.wake_hour)}</span>}>
          {night ? (
            <>
              <div className="mb-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
                {[
                  ['Score', fmt(night.sleep_score)], ['Sommeil', formatDuration(night.sleep_total_min)], ['Efficacité', `${fmt(night.sleep_efficiency)} %`],
                  ['VFC', `${fmt(night.sleep_hrv)} ms`], ['FC', `${fmt(night.sleep_rhr)} bpm`], ['Cycles', fmt(night.sleep_cycles)],
                ].map(([l, v]) => <div key={l}><div className="label !text-[9.5px]">{l}</div><div className="num text-lg">{v}</div></div>)}
              </div>
              {night.hypnogram?.length ? <Hypnogram night={night} /> : <Empty>Pas d’hypnogramme pour cette nuit.</Empty>}
            </>
          ) : <Empty>Pas de nuit enregistrée par la bague pour ce jour-là.</Empty>}
        </Panel>
        <Panel title="Ce que dit la bague" accent={COLORS.sleep}><RingInsights day={night} /></Panel>
      </div>

      <Panel title="Phases de sommeil par nuit" accent={COLORS.sleep} right={<div className="flex gap-3 text-[11px] text-muted">{STAGES.map((s) => <span key={s.key} className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.label}</span>)}</div>}>
        <StageBars days={days} onPick={day.goTo} selected={day.selected} />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Score de sommeil & récupération" accent={COLORS.sleep}>
          <Lines dates={dates} format={(v) => fmt(v)} series={[
            { key: 's', label: 'Sommeil', color: 'var(--sleep)', values: series(days, 'sleep_score') },
            { key: 'r', label: 'Récupération', color: 'var(--recovery)', values: series(days, 'recovery_index') },
          ]} />
        </Panel>
        <Panel title="Horaires" accent={COLORS.sleep}>
          <Lines dates={dates} format={formatClock} series={[
            { key: 'e', label: 'Fin des écrans', color: 'var(--screen)', values: series(days, 'screen_off_hour') },
            { key: 'b', label: 'Coucher', color: 'var(--sleep)', values: series(days, 'bedtime_hour') },
          ]} />
          <Lines dates={dates} height={130} format={formatClock} series={[
            { key: 'w', label: 'Lever', color: 'var(--warn)', values: series(days, 'wake_hour') },
          ]} />
        </Panel>
        <Panel title="VFC nocturne (ms)" accent={COLORS.recovery}>
          <Lines dates={dates} format={(v) => fmt(v)} series={[{ key: 'h', label: 'VFC nocturne', color: 'var(--recovery)', values: series(days, 'sleep_hrv') }]} />
        </Panel>
        <Panel title="FC nocturne (bpm)" accent={COLORS.recovery}>
          <Lines dates={dates} format={(v) => fmt(v)} series={[{ key: 'r', label: 'FC nocturne', color: 'var(--body)', values: series(days, 'sleep_rhr') }]} />
        </Panel>
      </div>
    </div>
  );
}

function StageBars({ days, onPick, selected }: { days: Day[]; onPick: (d: string) => void; selected?: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const max = Math.max(480, ...days.map((d) => STAGES.reduce((a, s) => a + ((d[s.key] as number | null) ?? 0), 0)));
  const h = 200, bw = days.length ? width / days.length : 0;
  return (
    <div ref={ref}>
      {width > 0 && (
        <svg width={width} height={h + 18}>
          {[240, 480, 720].filter((m) => m <= max).map((m) => (
            <g key={m}><line x1={0} x2={width} y1={h - (m / max) * h} y2={h - (m / max) * h} stroke="var(--line-soft)" />
              <text x={2} y={h - (m / max) * h - 3} className="num" fill="var(--faint)" fontSize={10}>{m / 60} h</text></g>
          ))}
          {days.map((d, i) => {
            let y = h;
            const w = Math.max(2, bw * 0.7), x = i * bw + (bw - w) / 2;
            return (
              <g key={d.date} onClick={() => d.sleep_score && onPick(d.date)} className={cx(!!d.sleep_score && 'cursor-pointer')} opacity={selected && selected !== d.date ? 0.55 : 1}>
                <title>{`${dayLabel(d.date)} — ${STAGES.map((s) => `${s.label} ${formatDuration(d[s.key] as number | null)}`).join(' · ')}`}</title>
                <rect x={i * bw} y={0} width={bw} height={h} fill="transparent" />
                {STAGES.map((s) => {
                  const v = (d[s.key] as number | null) ?? 0;
                  if (!v) return null;
                  const hh = (v / max) * h;
                  y -= hh;
                  return <rect key={s.key} x={x} y={y + 1} width={w} height={Math.max(0, hh - 1)} fill={s.color} rx={1.5} />;
                })}
              </g>
            );
          })}
          {days.map((d, i) => i % Math.ceil(days.length / Math.max(1, Math.floor(width / 48))) === 0 && (
            <text key={d.date} x={i * bw + bw / 2} y={h + 14} textAnchor="middle" className="num" fill="var(--faint)" fontSize={10}>{d.date.slice(8)}/{d.date.slice(5, 7)}</text>
          ))}
        </svg>
      )}
    </div>
  );
}

function Hypnogram({ night }: { night: Day }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const segs = night.hypnogram!;
  const t0 = segs[0][0], t1 = segs[segs.length - 1][1];
  const padL = 64, h = 140, row = h / 4;
  const X = (t: number) => padL + ((t - t0) / (t1 - t0)) * (width - padL);
  // une étiquette toutes les 1, 2 ou 3 h selon la place (~38 px par étiquette)
  const step = 3600 * Math.max(1, Math.ceil(((t1 - t0) / 3600) * 38 / Math.max(1, width - padL)));
  const hours: number[] = [];
  for (let t = Math.ceil(t0 / step) * step; t < t1; t += step) hours.push(t);
  return (
    <div ref={ref}>
      {width > 0 && (
        <svg width={width} height={h + 18}>
          {Object.values(STAGE_OF).map((s) => (
            <g key={s.label}>
              <line x1={padL} x2={width} y1={s.y * row + row / 2} y2={s.y * row + row / 2} stroke="var(--line-soft)" />
              <text x={0} y={s.y * row + row / 2 + 3} className="label" fill="var(--muted)" style={{ fontSize: 9.5 }}>{s.label}</text>
            </g>
          ))}
          {segs.map(([a, b, type], i) => {
            const s = STAGE_OF[type] ?? STAGE_OF.light_sleep;
            return <rect key={i} x={X(a)} y={s.y * row + 4} width={Math.max(1, X(b) - X(a))} height={row - 8} rx={2} fill={s.color} opacity={0.9} style={{ filter: `drop-shadow(0 0 3px ${s.color})` }} />;
          })}
          {hours.map((t) => (
            <text key={t} x={X(t)} y={h + 14} textAnchor="middle" className="num" fill="var(--faint)" fontSize={10}>
              {`${new Date(t * 1000).getHours()}h`}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
}
