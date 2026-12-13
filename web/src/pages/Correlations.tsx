// Corrélations : matrice de Pearson entre mesures, avec décalage d'un jour possible, et nuage de points.
import { useMemo, useState } from 'react';
import { useDays, useStatus } from '@/lib/api';
import { COLORS } from '@/components/ui';
import { Scatter } from '@/components/charts';
import { formatMetric, METRIC } from '@shared/metrics';
import { pairs, pearson, strength } from '@shared/stats';
import { series } from '@/lib/derive';
import { cx, Notice, PageHeader, Panel, PeriodPicker, rangeFor, usePeriod } from 'vibe-design';

const KEYS = ['steps', 'outside_min', 'active_minutes', 'movement_index', 'inactive_minutes', 'sleep_score', 'sleep_total_min', 'sleep_deep_min', 'bedtime_hour', 'screen_off_hour', 'screen_to_sleep_min', 'screen_min', 'recovery_index', 'hrv_avg', 'rhr', 'weight', 'kcal_total', 'kcal_extra', 'kcal_late', 'caffeine_late_mg'];

/** Couleur divergente bleu ↔ rouge, gris au centre. */
function cellColor(r: number | null): string {
  if (r === null) return 'transparent';
  const a = Math.min(1, Math.abs(r));
  return r > 0 ? `color-mix(in srgb, var(--outside) ${Math.round(10 + a * 75)}%, transparent)` : `color-mix(in srgb, var(--bad) ${Math.round(10 + a * 75)}%, transparent)`;
}

export function CorrelationsPage() {
  const { data: status } = useStatus();
  const [period, setPeriod] = usePeriod('corr', 90);
  const { from, to } = rangeFor(status?.today, period);
  const { data: raw = [] } = useDays(from, to);
  const days = raw.filter((d) => d.date !== status?.today); // la journée en cours fausserait les totaux
  const [lag, setLag] = useState(true);
  const [pick, setPick] = useState<[string, string]>(['outside_min', 'sleep_score']);

  // une mesure constante (ex. toujours 0) ne peut être corrélée à rien
  const keys = KEYS.filter((k) => { const v = series(days, k).filter((x) => x !== null); return v.length >= 3 && new Set(v).size > 1; });
  /** Avec décalage : la mesure en ligne (jour J) est comparée à la mesure en colonne du lendemain (J+1) si celle-ci est du sommeil/récupération. */
  const NEXT = new Set(['sleep_score', 'sleep_total_min', 'sleep_deep_min', 'recovery_index', 'hrv_avg', 'rhr', 'bedtime_hour']);
  const NEXT_DAY_TARGETS = new Set(['sleep_score', 'sleep_total_min', 'sleep_deep_min', 'recovery_index']);
  const shifted = (k: string, other: string) => lag && NEXT_DAY_TARGETS.has(k) && !NEXT.has(other);
  const colFor = (x: string, y: string) => {
    const ys = series(days, y);
    return shifted(y, x) ? [...ys.slice(1), null] : ys;
  };

  const matrix = useMemo(() => keys.map((a) => keys.map((b) => {
    if (a === b) return { r: 1, n: 0 };
    const ps = pairs(series(days, a), colFor(a, b));
    return { r: pearson(ps), n: ps.length };
  })), [days, keys.join(), lag]); // eslint-disable-line react-hooks/exhaustive-deps

  const top = useMemo(() => {
    const out: { a: string; b: string; r: number; n: number }[] = [];
    keys.forEach((a, i) => keys.forEach((b, j) => { if (j > i && matrix[i][j].r !== null && matrix[i][j].n >= 7) out.push({ a, b, r: matrix[i][j].r!, n: matrix[i][j].n }); }));
    return out.sort((x, y) => Math.abs(y.r) - Math.abs(x.r)).slice(0, 6);
  }, [matrix, keys]);

  const [xk, yk] = pick;
  const ys = colFor(xk, yk);
  const pts = days.map((d, i) => ({ x: series(days, xk)[i], y: ys[i], date: d.date })).filter((p): p is { x: number; y: number; date: string } => p.x !== null && p.y !== null);
  const r = pearson(pts.map((p) => [p.x, p.y]));
  const label = (k: string) => METRIC[k]?.short ?? METRIC[k]?.label ?? k;

  return (
    <div className="space-y-4">
      <PageHeader kicker="Analyse" title="Corrélations" right={<PeriodPicker value={period} onChange={setPeriod} />} />
      {days.length < 14 && <Notice>Avec peu de jours, les corrélations sont fragiles : elles s’affineront avec le temps.</Notice>}
      <label className="flex items-center gap-2 text-sm text-muted">
        <input type="checkbox" checked={lag} onChange={(e) => setLag(e.target.checked)} className="!p-0 h-4 w-4 accent-[var(--hud)]" />
        Comparer l’activité d’un jour avec le sommeil et la récupération <strong className="text-text">de la nuit suivante</strong>
      </label>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,auto)_minmax(0,1fr)]">
        <Panel title="Matrice (Pearson r)" accent={COLORS.hud}>
          <div className="overflow-x-auto">
            <table className="border-separate border-spacing-[2px] text-[11px]">
              <thead>
                <tr><th />{keys.map((k) => <th key={k} className="relative h-24 w-9 min-w-9 font-normal"><div className="label absolute bottom-1 left-1/2 origin-bottom-left -rotate-45 whitespace-nowrap !text-[9px]">{label(k)}</div></th>)}</tr>
              </thead>
              <tbody>
                {keys.map((a, i) => (
                  <tr key={a}>
                    <th className="label !text-[9px] whitespace-nowrap pr-2 text-right font-normal">{label(a)}</th>
                    {keys.map((b, j) => {
                      const c = matrix[i][j];
                      const active = (xk === a && yk === b);
                      return (
                        <td key={b}>
                          <button disabled={i === j || c.r === null} onClick={() => setPick([a, b])}
                            title={i === j ? '' : `${label(a)} × ${label(b)}${shifted(b, a) ? ' (nuit suivante)' : ''} : r = ${c.r?.toFixed(2) ?? '—'} (${c.n} jours)`}
                            className={cx('num flex h-8 w-9 items-center justify-center rounded-[3px] text-[10px] transition', active ? 'ring-2 ring-hud' : 'hover:ring-1 hover:ring-hud/50')}
                            style={{ background: i === j ? 'var(--line-soft)' : cellColor(c.r), color: c.r !== null && Math.abs(c.r) > 0.5 ? '#fff' : 'var(--muted)' }}>
                            {i === j ? '' : c.r === null ? '·' : c.r.toFixed(1).replace('0.', '.')}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center gap-2 text-[11px] text-muted">
            <span className="h-2.5 w-6 rounded-sm" style={{ background: cellColor(-0.9) }} />négative
            <span className="h-2.5 w-6 rounded-sm bg-line-soft" />nulle
            <span className="h-2.5 w-6 rounded-sm" style={{ background: cellColor(0.9) }} />positive · clique une case
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel title={`${label(xk)} × ${label(yk)}${shifted(yk, xk) ? ' (nuit suivante)' : ''}`} accent={COLORS.hud}
            right={<span className="num text-xs text-muted">r = {r?.toFixed(2) ?? '—'} · {pts.length} j</span>}>
            <Scatter points={pts} xLabel={label(xk)} yLabel={label(yk)} color="var(--hud)" fx={(v) => formatMetric(xk, v, false)} fy={(v) => formatMetric(yk, v, false)} />
            <p className="mt-2 text-sm text-muted">Corrélation <strong className="text-text">{strength(r)}</strong>. Une corrélation montre que deux mesures varient ensemble, pas que l’une cause l’autre.</p>
          </Panel>
          <Panel title="Liens les plus marqués" accent={COLORS.hud}>
            {top.length ? (
              <ul className="space-y-1.5 text-sm">
                {top.map((t) => (
                  <li key={t.a + t.b}>
                    <button onClick={() => setPick([t.a, t.b])} className="flex w-full items-center gap-2 text-left hover:text-hud">
                      <span className="num w-12 text-right" style={{ color: t.r > 0 ? 'var(--outside)' : 'var(--bad)' }}>{t.r > 0 ? '+' : ''}{t.r.toFixed(2)}</span>
                      <span>{label(t.a)} × {label(t.b)}{shifted(t.b, t.a) ? <span className="text-faint"> (nuit suiv.)</span> : null}</span>
                      <span className="ml-auto text-[11px] text-faint">{t.n} j</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : <div className="text-sm text-muted">Pas encore assez de jours en commun (7 minimum).</div>}
          </Panel>
        </div>
      </div>
    </div>
  );
}
