// Avis de la bague pour un jour : états des contributeurs du sommeil, tendances, badges.
import { CheckCircle2, AlertTriangle, MinusCircle, XCircle } from 'lucide-react';
import type { Day, RingInsight } from '@shared/metrics';

import { dayLabel, Empty } from 'vibe-design';

const TONE: Record<RingInsight['tone'], { color: string; Icon: typeof CheckCircle2 }> = {
  good: { color: 'var(--good)', Icon: CheckCircle2 },
  neutral: { color: 'var(--muted)', Icon: MinusCircle },
  warning: { color: 'var(--warn)', Icon: AlertTriangle },
  bad: { color: 'var(--bad)', Icon: XCircle },
};
const AREA: Record<RingInsight['area'], string> = { sleep: 'Sommeil', recovery: 'Récupération', activity: 'Activité' };

export function RingInsights({ day }: { day?: Day }) {
  const list = day?.insights ?? [];
  if (!list.length) return <Empty>Pas encore d’avis de la bague pour ce jour.</Empty>;
  const groups = (['sleep', 'recovery', 'activity'] as const).map((a) => [a, list.filter((i) => i.area === a)] as const).filter(([, l]) => l.length);
  return (
    <div className="space-y-3">
      <div className="label !text-[9.5px]">{dayLabel(day!.date)}</div>
      {groups.map(([area, items]) => (
        <div key={area}>
          <div className="label mb-1 !text-[9.5px] !text-faint">{AREA[area]}</div>
          <ul className="space-y-1">
            {items.map((i, k) => {
              const { color, Icon } = TONE[i.tone];
              return (
                <li key={k} className="flex items-start gap-2 text-[13px]">
                  <Icon size={14} className="mt-0.5 shrink-0" style={{ color }} aria-label={i.tone} />
                  <span className="text-muted">{i.title}</span>
                  <span className="ml-auto text-right text-text/90">{i.text}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
