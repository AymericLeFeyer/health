// Activité : pas, indice de mouvement, minutes actives, inactivité, profil horaire.
import { useMemo } from 'react';
import { useDays, useStatus } from '@/lib/api';
import { DayBar, Empty, PageHeader, Panel, PeriodPicker, Stat, SetupHint, useDay, usePeriod, rangeFor, COLORS } from '@/components/ui';
import { Bars, Lines, Progress } from '@/components/charts';
import { fmt, formatDuration } from '@/lib/format';
import { avgOf, series, streaks } from '@/lib/derive';
import { rolling } from '@shared/stats';
import { ActivityInsight } from '@/components/Insight';

export function ActivityPage() {
  const { data: status } = useStatus();
  const [period, setPeriod] = usePeriod('activity', 30);
  const day = useDay(status?.today);
  const { from, to } = rangeFor(day.selected, period);
  const { data: days = [] } = useDays(from, to);
  const ring = days.filter((d) => d.has_ring);
  const goal = status?.profile.steps_goal ?? 7000;
  const complete = ring.filter((d) => d.date !== status?.today);
  const reached = complete.filter((d) => (d.steps ?? 0) >= goal).length;
  const streak = streaks(complete, (d) => (d.steps === null || d.steps === undefined ? null : d.steps >= goal));

  const hourly = useMemo(() => {
    const sums = new Array(24).fill(0);
    let n = 0;
    for (const d of complete) if (d.steps_hourly) { n++; d.steps_hourly.forEach((v, h) => (sums[h] += v)); }
    return n ? sums.map((s) => s / n) : null;
  }, [complete]);
  const dates = days.map((d) => d.date);
  const steps = series(days, 'steps');
  const td = days.find((d) => d.date === day.selected);

  return (
    <div className="space-y-4">
      <PageHeader kicker="Module" title="Activité" />
      <SetupHint status={status} need={['ring']} />
      <DayBar day={day} right={<PeriodPicker value={period} onChange={setPeriod} />} />
      <ActivityInsight date={day.selected} />

      <Panel title={day.isToday ? 'Journée en cours' : 'Ce jour-là'} accent={COLORS.activity}>
        {td?.has_ring ? (
          <div className="grid gap-4 lg:grid-cols-[1fr_1.6fr] [&>*]:min-w-0">
            <div>
              <div className="flex items-end gap-2">
                <span className="num text-4xl font-semibold" style={{ color: 'var(--activity)' }}>{fmt(td.steps)}</span>
                <span className="pb-1 text-sm text-muted">pas · objectif {fmt(goal)}</span>
              </div>
              <Progress value={td.steps ?? null} max={goal} color="var(--activity)" className="mt-2" />
              <div className="mt-4 grid grid-cols-3 gap-3">
                <Mini label="Minutes actives" value={fmt(td.active_minutes)} />
                <Mini label="Inactivité" value={formatDuration(td.inactive_minutes)} />
                <Mini label="Mouvement" value={fmt(td.movement_index)} />
              </div>
            </div>
            <div>
              <div className="label mb-1 !text-[9.5px]">Pas par heure</div>
              {td.steps_hourly ? (
                <Bars data={td.steps_hourly.map((v, h) => ({ date: String(h), value: v }))} xLabel={(h) => `${h}h`} tipLabel={(h) => `${h}h – ${Number(h) + 1}h`}
                  color="var(--activity)" height={150} format={(v) => fmt(v)} />
              ) : <Empty>Pas de détail heure par heure.</Empty>}
            </div>
          </div>
        ) : <Empty>Pas de données de la bague ce jour-là.</Empty>}
      </Panel>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Moyenne de pas" value={fmt(avgOf(complete, 'steps'))} color={COLORS.activity} sub={`objectif ${fmt(goal)}`} />
        <Stat label="Objectif atteint" value={complete.length ? `${reached}/${complete.length}` : '—'} unit="jours" color={COLORS.activity} sub={`meilleure série : ${streak.best} j`} />
        <Stat label="Minutes actives / j" value={fmt(avgOf(complete, 'active_minutes'))} color={COLORS.activity} sub="recommandé : ~21 min (150/sem.)" />
        <Stat label="Inactivité / j" value={formatDuration(avgOf(complete, 'inactive_minutes'))} color={COLORS.activity} />
      </div>

      <Panel title="Pas par jour" accent={COLORS.activity}>
        <Bars data={days.map((d) => ({ date: d.date, value: d.steps ?? null }))} color="var(--activity)" goal={goal} format={(v) => fmt(v)} height={220} selected={day.selected} onPick={day.goTo} />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Indice de mouvement" accent={COLORS.activity}>
          <Lines dates={dates} height={200} format={(v) => fmt(v)} domain={[0, 100]} series={[
            { key: 'm', label: 'Indice de mouvement', color: 'var(--activity)', values: series(days, 'movement_index') },
            { key: 'r', label: 'Moyenne 7 j', color: 'var(--activity)', values: rolling(series(days, 'movement_index'), 7), dashed: true },
          ]} />
        </Panel>
        <Panel title="Profil horaire moyen (pas / heure)" accent={COLORS.activity}>
          {hourly ? (
            <Bars data={hourly.map((v, h) => ({ date: String(h), value: v }))} xLabel={(h) => `${h}h`} tipLabel={(h) => `${h}h – ${Number(h) + 1}h`}
              color="var(--activity)" height={200} format={(v) => fmt(v)} />
          ) : <div className="text-sm text-muted">Pas encore de données.</div>}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Minutes actives" accent={COLORS.activity}>
          <Bars data={days.map((d) => ({ date: d.date, value: d.active_minutes ?? null }))} color="var(--activity)" goal={21} goalLabel="21 min" format={(v) => fmt(v)} />
        </Panel>
        <Panel title="Pas : tendance (moyenne 7 jours)" accent={COLORS.activity}>
          <Lines dates={dates} format={(v) => fmt(v)} series={[
            { key: 's', label: 'Pas', color: 'var(--activity)', values: steps },
            { key: 'r', label: 'Moyenne 7 j', color: 'var(--hud)', values: rolling(steps, 7) },
          ]} />
        </Panel>
      </div>
    </div>
  );
}

const Mini = ({ label, value }: { label: string; value: string }) => (
  <div><div className="label !text-[9.5px]">{label}</div><div className="num text-lg font-medium">{value}</div></div>
);
