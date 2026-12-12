// Liste « habitude → nuit suivante » : moyenne de la mesure après les jours avec et sans.
import type { Effect } from '@/lib/food';
import { cx, fmt } from '@/lib/format';

export function FoodEffects({ effects, format = (v) => fmt(v), better = 1, compact = false }: {
  effects: Effect[]; format?: (v: number) => string; better?: 1 | -1; compact?: boolean;
}) {
  const shown = compact ? effects.filter((e) => e.delta !== null) : effects;
  if (!shown.length) {
    return <div className="text-sm text-muted">Pas encore assez de jours notés : il faut au moins deux nuits « avec » et deux « sans » pour comparer.</div>;
  }
  return (
    <ul className="space-y-2.5">
      {shown.map((e) => {
        const good = e.delta === null ? null : e.delta * better >= 0;
        const big = e.delta !== null && Math.abs(e.delta) >= 3;
        return (
          <li key={e.key} className="flex items-center gap-3" title={`${e.withN} nuit(s) après des jours « avec », ${e.withoutN} après des jours « sans »`}>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{e.label}</div>
              {!compact && <div className="truncate text-[11px] text-faint">{e.hint}</div>}
            </div>
            {e.delta === null ? (
              <span className="text-[11px] text-faint">{e.withN + e.withoutN ? `${e.withN} / ${e.withoutN} nuits` : 'aucune donnée'}</span>
            ) : (
              <>
                <span className="num text-[11px] text-muted">{format(e.with!)} <span className="text-faint">vs</span> {format(e.without!)}</span>
                <span className={cx('chip num min-w-12 justify-center', !big ? 'border-line text-muted' : good ? 'border-good/40 text-good' : 'border-bad/40 text-bad')}>
                  {format(Math.abs(e.delta)) === format(0) ? '=' : `${e.delta > 0 ? '+' : '−'}${format(Math.abs(e.delta))}`}
                </span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
