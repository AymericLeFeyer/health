// Une phrase claire sur une nuit : était-elle moins bonne, et qu'est-ce qui, dans la journée, peut l'expliquer.
import { useMemo } from 'react';
import { MonitorOff, Moon } from 'lucide-react';
import { useDays, useFood, useStatus } from '@/lib/api';
import { nightVerdict, type NightVerdict as Verdict } from '@/lib/food';
import type { Tone } from '@/lib/insights';
import { intakeDay } from '@shared/food';
import { formatClock, formatDuration } from '@/lib/format';
import { addDays } from '@shared/time';
import { cx, fmt } from 'vibe-design';

const TONE: Record<Verdict['state'], string> = {
  bad: 'var(--bad)', good: 'var(--good)', ok: 'var(--sleep)', pending: 'var(--warn)', unknown: 'var(--faint)',
};

/** Ton du verdict, ramené à l'échelle des résumés (rouge, jaune, vert). */
export const VERDICT_TONE: Record<Verdict['state'], Tone> = { bad: 'bad', pending: 'warn', ok: 'ok', good: 'good', unknown: 'none' };

/** `foodDate` : la journée alimentaire ; la nuit jugée est celle qui la suit. */
export function useNightVerdict(foodDate?: string) {
  const { data: status } = useStatus();
  const nightDate = foodDate ? addDays(foodDate, 1) : undefined;
  const { data: food } = useFood(foodDate, foodDate);
  const { data: history } = useDays(foodDate ? addDays(foodDate, -60) : undefined, nightDate);

  return useMemo(() => {
    if (!foodDate || !nightDate || !status || !food || !history) return null;
    const intakes = food.intakes.map((i) => ({ ...i, ...intakeDay(i, addDays) })).filter((i) => i.date === foodDate)
      .map((i) => ({ ...i, date: foodDate }));
    return nightVerdict({ foodDate, nightDate, today: status.today, intakes, history, hasMeals: food.meals.some((m) => m.date === foodDate),
      goals: { steps: status.profile.steps_goal, outside: status.profile.outside_goal_min } });
  }, [foodDate, nightDate, status, food, history]);
}

/** `foodDate` : la journée alimentaire ; la nuit expliquée est celle qui la suit. */
export function NightVerdict({ foodDate, compact, className, label }: { foodDate?: string; compact?: boolean; className?: string; label?: string }) {
  const v = useNightVerdict(foodDate);
  if (!v) return null;
  const tone = TONE[v.state];
  const shown = compact ? v.suspects.slice(0, 2) : v.suspects;
  return (
    <div className={cx('rounded-md border-l-2 bg-panel-2/50 px-3 py-2.5', className)} style={{ borderColor: tone }}>
      <div className="flex items-start gap-2.5">
        <Moon size={16} className="mt-0.5 shrink-0" style={{ color: tone }} />
        <div className="min-w-0 flex-1">
          {label && <div className="label mb-0.5 !text-[9.5px]">{label}</div>}
          <p className={cx('font-medium leading-snug', compact ? 'text-[13px]' : 'text-sm')}>{v.headline}</p>
          {v.score !== null && (
            <p className="num mt-0.5 text-[11.5px] text-muted">
              Score {fmt(v.score)}
              {v.usual !== null && <> · d’habitude {fmt(v.usual)}{v.delta !== null && v.delta !== 0 && <span style={{ color: tone }}> ({v.delta > 0 ? '+' : '−'}{fmt(Math.abs(v.delta))})</span>}</>}
            </p>
          )}
          <ScreenLine screen={v.screen} />
          {shown.length > 0 && (
            <ul className="mt-1.5 space-y-0.5">
              {shown.map((s) => (
                <li key={s.key} className="text-[12px] leading-snug"><span className="text-text">{s.title}</span> <span className="text-muted">· {s.detail}</span></li>
              ))}
            </ul>
          )}
          {v.evidence && !compact && <p className="mt-1.5 text-[11.5px] text-muted">{v.evidence}</p>}
          {!compact && (v.suspects.length > 0 || v.state === 'pending') && (
            <p className="mt-1 text-[10.5px] text-faint">
              Estimation : demi-vie de la caféine ~5 h, coucher {v.bedtimeMeasured ? 'mesuré par la bague' : 'supposé d’après tes habitudes'}. Une coïncidence reste possible.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** « Écrans coupés à 23:02 → endormi à 00:21 · 1 h 19 sans écran » : le temps qu'il faut pour s'endormir une fois les écrans éteints. */
export function ScreenLine({ screen, className }: { screen: Verdict['screen']; className?: string }) {
  if (screen.off === null) return null;
  const close = screen.gap !== null && screen.gap <= 5;
  const after = screen.gap !== null && screen.gap < -15;
  return (
    <p className={cx('mt-1.5 flex items-center gap-1.5 text-[12px] leading-snug', className)}>
      <MonitorOff size={13} className="shrink-0" style={{ color: 'var(--screen)' }} />
      <span className="text-muted">
        {close ? 'Écran jusqu’à' : 'Écrans coupés à'} <span className="num text-text">{formatClock(screen.off)}</span>
        {screen.onset !== null && <> → endormi à <span className="num text-text">{formatClock(screen.onset)}</span></>}
        {after && <> · <span className="num" style={{ color: 'var(--warn)' }}>{formatDuration(-screen.gap!)}</span> d’écran après l’endormissement (vidéo ou appareil resté allumé ?)</>}
        {screen.gap !== null && !close && <> · <span className="num" style={{ color: screen.gap < 20 ? 'var(--warn)' : 'var(--screen)' }}>{formatDuration(Math.max(0, screen.gap))}</span> sans écran</>}
      </span>
    </p>
  );
}
