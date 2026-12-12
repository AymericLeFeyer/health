// Résumé d'un module en une phrase, avec le détail et ce que disent tes autres jours.
import { useMemo } from 'react';
import { Activity, HeartPulse, Scale, Trees, Utensils } from 'lucide-react';
import { useDays, useFood, useStatus, useWeights } from '@/lib/api';
import { activityInsight, foodInsight, outingsInsight, recoveryInsight, usualBedtime, weightInsight, type Insight, type Tone } from '@/lib/insights';
import { NightVerdict } from '@/components/NightVerdict';
import { cx } from '@/lib/format';
import { intakeDay } from '@shared/food';
import { addDays } from '@shared/time';
import type { Day } from '@shared/metrics';

export const TONE: Record<Tone, string> = { good: 'var(--good)', ok: 'var(--hud)', warn: 'var(--warn)', bad: 'var(--bad)', none: 'var(--faint)' };
export const ICON = { activity: Activity, outings: Trees, recovery: HeartPulse, food: Utensils, weight: Scale } as Record<string, typeof Activity>;

export function InsightCard({ insight, compact, className }: { insight: Insight; compact?: boolean; className?: string }) {
  const tone = TONE[insight.tone];
  const Icon = ICON[insight.key] ?? Activity;
  const details = compact ? insight.details.slice(0, 1) : insight.details;
  return (
    <div className={cx('rounded-md border-l-2 bg-panel-2/50 px-3 py-2.5', className)} style={{ borderColor: tone }}>
      <div className="flex items-start gap-2.5">
        <Icon size={16} className="mt-0.5 shrink-0" style={{ color: tone }} />
        <div className="min-w-0 flex-1">
          {compact && <div className="label mb-0.5 !text-[9.5px]">{insight.label}</div>}
          <p className={cx('font-medium leading-snug', compact ? 'text-[13px]' : 'text-sm')}>{insight.headline}</p>
          {details.map((d) => <p key={d} className="mt-0.5 text-[12px] leading-snug text-muted">{d}</p>)}
          {insight.evidence && !compact && <p className="mt-1.5 text-[11.5px] text-muted">{insight.evidence}</p>}
        </div>
      </div>
    </div>
  );
}

/** Données communes : le jour choisi et ~60 jours avant, pour comparer aux habitudes. */
function useHistory(date: string | undefined) {
  const { data: days } = useDays(date ? addDays(date, -60) : undefined, date);
  return days;
}

export function useActivityInsight(date?: string) {
  const { data: status } = useStatus();
  const days = useHistory(date);
  return useMemo(() => (status && days ? activityInsight(days.find((d) => d.date === date), days, status.profile.steps_goal || 7000, status.today) : null), [status, days, date]);
}

export function useOutingsInsight(date?: string) {
  const { data: status } = useStatus();
  const days = useHistory(date);
  return useMemo(() => (status && days ? outingsInsight(days.find((d) => d.date === date), days, status.profile.outside_goal_min || 60, status.today) : null), [status, days, date]);
}

export function useRecoveryInsight(date?: string) {
  const days = useHistory(date);
  return useMemo(() => (days ? recoveryInsight(days.find((d) => d.date === date), days) : null), [days, date]);
}

export function useFoodInsight(date?: string) {
  const { data: status } = useStatus();
  const days = useHistory(date);
  const { data: food } = useFood(date, date);
  return useMemo(() => {
    if (!status || !days || !food || !date) return null;
    const intakes = food.intakes.map((x) => ({ ...x, ...intakeDay(x, addDays) })).filter((x) => x.date === date);
    return foodInsight(days.find((d) => d.date === date), status.profile.kcal_goal, status.today, intakes, usualBedtime(days as Day[]));
  }, [status, days, food, date]);
}

export function useWeightInsight(date?: string) {
  const { data: status } = useStatus();
  const { data: list } = useWeights();
  return useMemo(() => (list && date ? weightInsight(list, date, status?.profile.weight_goal_kg) : null), [list, date, status]);
}

type Props = { date?: string; compact?: boolean };
const card = (i: Insight | null, compact?: boolean) => (i ? <InsightCard insight={i} compact={compact} /> : null);
export const ActivityInsight = ({ date, compact }: Props) => card(useActivityInsight(date), compact);
export const OutingsInsight = ({ date, compact }: Props) => card(useOutingsInsight(date), compact);
export const RecoveryInsight = ({ date, compact }: Props) => card(useRecoveryInsight(date), compact);
export const FoodInsight = ({ date, compact }: Props) => card(useFoodInsight(date), compact);
export const WeightInsight = ({ date, compact }: Props) => card(useWeightInsight(date), compact);

/** Récap du Contrôle : la nuit, puis chaque module en une phrase. */
export function DayRecap({ date }: { date?: string }) {
  return (
    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
      <NightVerdict foodDate={date ? addDays(date, -1) : undefined} compact label="Nuit" />
      <RecoveryInsight date={date} compact />
      <ActivityInsight date={date} compact />
      <OutingsInsight date={date} compact />
      <FoodInsight date={date} compact />
    </div>
  );
}
