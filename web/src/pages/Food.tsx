// Alimentation : repas planifiés dans Bonap (taille de portion modifiable), encas et boissons, effet sur la nuit suivante.
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronLeft, ChevronRight, Coffee, Cookie, CupSoda, Droplets, Plus, RefreshCw, Trash2, Zap } from 'lucide-react';
import { api, useDays, useFood, useStatus } from '@/lib/api';
import { COLORS, Empty, Notice, PageHeader, Panel, PeriodPicker, rangeFor, usePeriod } from '@/components/ui';
import { Bars, Progress } from '@/components/charts';
import { FoodEffects } from '@/components/FoodEffects';
import { NightVerdict } from '@/components/NightVerdict';
import { nowTime, sleepEffects } from '@/lib/food';
import { ago, cx, fmt, longDate } from '@/lib/format';
import { addDays } from '@shared/time';
import { formatMetric } from '@shared/metrics';
import {
  ENTRY_LABELS, ENTRY_ORDER, INTAKE_KIND, INTAKE_KINDS, PORTION_FACTORS, PORTION_LABELS, PORTIONS,
  estimateIntake, intakeDay, type Meal, type PortionSize,
} from '@shared/food';

const ICONS: Record<string, typeof Cookie> = { sweet: Cookie, salty: Cookie, holy_energy: Zap, coffee: Coffee, holy_hydration: Droplets, cola: CupSoda, cola_zero: CupSoda, soda: CupSoda };
const TARGETS = [
  { key: 'sleep_score', label: 'Score de sommeil' },
  { key: 'sleep_deep_min', label: 'Sommeil profond' },
  { key: 'sleep_total_min', label: 'Durée de sommeil' },
  { key: 'recovery_index', label: 'Récupération' },
  { key: 'sleep_hrv', label: 'VFC nocturne' },
] as const;

export function FoodPage() {
  const qc = useQueryClient();
  const { data: status } = useStatus();
  const today = status?.today;
  const [params, setParams] = useSearchParams();
  const asked = params.get('jour');
  const selected = today && asked && asked < today ? asked : today;
  const isToday = selected === today;
  const goTo = (date: string) => setParams(date === today ? {} : { jour: date }, { replace: true });

  const { data: food } = useFood(selected, selected);
  const { data: dayData } = useDays(selected, selected);
  const fd = dayData?.[0];
  const goal = status?.profile.kcal_goal ?? null;

  const meals = useMemo(() => [...(food?.meals ?? [])].filter((m) => m.date === selected)
    .sort((a, b) => ENTRY_ORDER.indexOf(a.entry_type) - ENTRY_ORDER.indexOf(b.entry_type) || a.id - b.id), [food, selected]);
  const intakes = useMemo(() => (food?.intakes ?? []).filter((i) => intakeDay(i, addDays).date === selected), [food, selected]);

  const refresh = () => ['food', 'days', 'status'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const err = (e: unknown) => toast.error((e as Error).message);

  const sync = useMutation({
    mutationFn: () => api<{ meals: number }>('/api/sync/mealie', 'POST', {}),
    onSuccess: (r) => { toast.success(`${r.meals} repas relus dans Bonap`); refresh(); },
    onError: err,
  });
  const portion = useMutation({
    mutationFn: ({ id, size }: { id: number; size: PortionSize }) => api(`/api/meals/${id}/portion`, 'PUT', { portion: size }),
    onSuccess: refresh,
    onError: err,
  });
  const del = useMutation({ mutationFn: (id: number) => api(`/api/intakes/${id}`, 'DELETE'), onSuccess: refresh, onError: err });

  // période pour le graphe et les comparaisons
  const [period, setPeriod] = usePeriod('food', 30);
  const range = rangeFor(today, period);
  const { data: periodDays = [] } = useDays(range.from, range.to);
  const [target, setTarget] = useState<(typeof TARGETS)[number]['key']>('sleep_score');
  const effects = useMemo(() => sleepEffects(periodDays, target, goal), [periodDays, target, goal]);
  const known = periodDays.filter((d) => d.kcal_total !== null && d.kcal_total !== undefined && d.date !== today);
  const avgKcal = known.length ? known.reduce((a, d) => a + (d.kcal_total ?? 0), 0) / known.length : null;

  return (
    <div className="space-y-4">
      <PageHeader kicker="Module" title="Alimentation" right={
        <button className="btn" onClick={() => sync.mutate()} disabled={sync.isPending || !status?.mealie} title="Relire les repas planifiés dans Bonap">
          <RefreshCw size={14} className={sync.isPending ? 'animate-spin' : ''} />Bonap
          {status?.sync.mealie && <span className="text-[11px] text-faint">{ago(status.sync.mealie.at)}</span>}
        </button>
      } />

      {status && !status.mealie && (
        <Notice action={<Link to="/reglages" className="btn btn-primary">Configurer</Link>}>
          Connecte Mealie (la base de Bonap) pour récupérer tes repas planifiés et leurs calories. Les encas et boissons fonctionnent déjà sans.
        </Notice>
      )}

      <div className="flex items-center gap-1">
        <DayButton label="Jour précédent" disabled={!selected} onClick={() => selected && goTo(addDays(selected, -1))}><ChevronLeft size={20} /></DayButton>
        <h2 className="text-xl font-semibold capitalize md:text-2xl">{selected ? longDate(selected) : '…'}</h2>
        <DayButton label="Jour suivant" disabled={!selected || isToday} onClick={() => selected && goTo(addDays(selected, 1))}><ChevronRight size={20} /></DayButton>
        {!isToday && <button className="label ml-2 hover:text-hud" onClick={() => today && goTo(today)}>aujourd’hui</button>}
      </div>

      <div>
        <div className="label mb-1.5">{isToday ? 'La nuit à venir' : 'La nuit suivante'}</div>
        <NightVerdict foodDate={selected} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr] [&>*]:min-w-0">
        <Panel title="Ce que j’ai mangé" accent={COLORS.food}>
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <div>
              <div className="label">Total estimé</div>
              <div className="num text-4xl font-semibold" style={{ color: 'var(--food)' }}>{fmt(fd?.kcal_total)}<span className="ml-1 text-sm text-muted">kcal</span></div>
              {fd?.kcal_total == null && !!fd?.kcal_extra && <div className="text-[11px] text-faint">aucun repas planifié : total inconnu</div>}
            </div>
            <div className="grid min-w-56 flex-1 grid-cols-3 gap-3 text-sm">
              <Mini label="Repas" value={fd?.kcal_meals != null ? `${fmt(fd.kcal_meals)}` : '—'} />
              <Mini label="Hors repas" value={fmt(fd?.kcal_extra)} />
              <Mini label="Caféine" value={fd?.caffeine_mg != null ? `${fmt(fd.caffeine_mg)} mg` : '—'} />
            </div>
          </div>
          {goal && <><Progress value={fd?.kcal_total ?? null} max={goal} color="var(--food)" className="mt-3" /><div className="num mt-1 text-[11px] text-muted">objectif {fmt(goal)} kcal</div></>}
          {!!fd?.meals_missing_kcal && <p className="mt-2 text-[12px] text-warn">{fd.meals_missing_kcal} repas sans calories dans Bonap : le total est sous-estimé.</p>}

          <div className="label mt-5 mb-2">Repas planifiés</div>
          {meals.length ? (
            <ul className="divide-y divide-line-soft">
              {meals.map((m) => <MealRow key={m.id} meal={m} busy={portion.isPending && portion.variables?.id === m.id} onPortion={(size) => portion.mutate({ id: m.id, size })} />)}
            </ul>
          ) : <Empty>{status?.mealie ? 'Rien de planifié dans Bonap ce jour-là.' : 'Mealie n’est pas connecté.'}</Empty>}

          <div className="label mt-5 mb-2">Encas et boissons</div>
          {intakes.length ? (
            <ul className="divide-y divide-line-soft">
              {intakes.map((i) => {
                const k = INTAKE_KIND[i.kind];
                const Icon = ICONS[i.kind] ?? Coffee;
                return (
                  <li key={i.id} className="flex items-center gap-3 py-2">
                    <span className="num w-11 text-[12px] text-muted">{i.time}</span>
                    <Icon size={15} className="shrink-0" style={{ color: k?.group === 'drink' ? 'var(--outside)' : 'var(--food)' }} />
                    <div className="min-w-0 flex-1 truncate text-sm">{k?.label ?? i.kind} <span className="text-faint">· {k?.sizeLabels[i.size] ?? i.size}</span></div>
                    {i.caffeine > 0 && <span className="chip hidden border-warn/40 text-warn num sm:inline-flex">{fmt(i.caffeine)} mg</span>}
                    <span className="num w-20 shrink-0 whitespace-nowrap text-right text-sm">{fmt(i.kcal)} kcal</span>
                    <button className="text-faint hover:text-bad" aria-label="Supprimer" onClick={() => del.mutate(i.id)}><Trash2 size={14} /></button>
                  </li>
                );
              })}
            </ul>
          ) : <Empty>Aucun encas ni boisson noté.</Empty>}
        </Panel>

        <QuickAdd date={selected} isToday={isToday} onAdded={refresh} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        <Panel title="Calories par jour" accent={COLORS.food} right={<PeriodPicker value={period} onChange={setPeriod} />}>
          {known.length ? (
            <>
              <Bars data={periodDays.map((d) => ({ date: d.date, value: d.kcal_total ?? null }))} color="var(--food)" goal={goal ?? undefined} goalLabel="objectif" format={(v) => fmt(v)} />
              <div className="mt-2 text-[12px] text-muted">Moyenne <span className="num text-text">{fmt(avgKcal)} kcal</span> sur {known.length} jour(s) avec des repas planifiés.</div>
            </>
          ) : <Empty>Le graphe apparaîtra quand des repas avec calories seront planifiés dans Bonap.</Empty>}
        </Panel>
        <Panel title="Effet sur la nuit suivante" accent={COLORS.sleep} right={
          <select value={target} onChange={(e) => setTarget(e.target.value as typeof target)} className="!py-1 text-[12px]">
            {TARGETS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        }>
          <FoodEffects effects={effects} format={(v) => formatMetric(target, v, false)} />
          <p className="mt-3 text-[11px] text-faint">Moyenne de la nuit qui suit les jours « avec », contre les jours « sans ». Les jours sans rien de noté sont ignorés ; les chiffres sont des estimations et une différence n’est pas une preuve.</p>
        </Panel>
      </div>
    </div>
  );
}

function MealRow({ meal, busy, onPortion }: { meal: Meal; busy: boolean; onPortion: (s: PortionSize) => void }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="label !text-[9.5px]">{ENTRY_LABELS[meal.entry_type] ?? meal.entry_type}{meal.course !== 'plat' && <span className="!text-faint"> · {meal.course === 'entree' ? 'entrée' : 'dessert'}</span>}</div>
        <div className="truncate text-sm" title={meal.title}>{meal.title}</div>
      </div>
      <div role="radiogroup" aria-label="Taille de portion" className={cx('flex shrink-0 overflow-hidden rounded-md border border-line', busy && 'opacity-50')}>
        {PORTIONS.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={meal.portion === p} disabled={busy}
            title={`${PORTION_LABELS[p]} portion${p === 'normal' ? '' : ` (${p === 'small' ? '−' : '+'}${Math.round(Math.abs(PORTION_FACTORS[p] - 1) * 100)} %)`}`}
            onClick={() => meal.portion !== p && onPortion(p)}
            className={cx('px-2 py-1 font-mono text-[11px] font-semibold transition',
              meal.portion === p ? (p === 'normal' ? 'bg-panel-2 text-text' : 'bg-food/20 text-food') : 'text-faint hover:text-text')}>
            {p === 'small' ? 'P' : p === 'normal' ? 'N' : 'G'}
          </button>
        ))}
      </div>
      <span className="num w-20 shrink-0 whitespace-nowrap text-right text-sm">{meal.kcal === null ? <span className="text-faint" title="Recette sans calories dans Bonap">? kcal</span> : `${fmt(meal.kcal)} kcal`}</span>
    </li>
  );
}

/** Ajout en deux gestes : quoi, quelle taille ; l'heure et les kcal sont pré-remplies. */
function QuickAdd({ date, isToday, onAdded }: { date?: string; isToday: boolean; onAdded: () => void }) {
  const [kind, setKind] = useState('sweet');
  const [size, setSize] = useState<PortionSize>('normal');
  const [time, setTime] = useState('');
  const [kcal, setKcal] = useState('');
  const k = INTAKE_KIND[kind];
  const est = estimateIntake(kind, size);
  const when = time || (isToday ? nowTime() : '16:00');

  const add = useMutation({
    mutationFn: () => api('/api/intakes', 'POST', { date, time: when, kind, size, ...(kcal ? { kcal: Number(kcal.replace(',', '.')) } : {}) }),
    onSuccess: () => { toast.success(`${k.label} ajouté à ${when}`); setKcal(''); setTime(''); onAdded(); },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Panel title="Ajout rapide" accent={COLORS.food} className="order-first self-start lg:order-none">
      <Group label="Encas">
        {INTAKE_KINDS.filter((x) => x.group === 'snack').map((x) => <Choice key={x.key} on={kind === x.key} onClick={() => setKind(x.key)} icon={ICONS[x.key]}>{x.key === 'sweet' ? 'Sucré' : 'Salé'}</Choice>)}
      </Group>
      <Group label="Boissons">
        {INTAKE_KINDS.filter((x) => x.group === 'drink').map((x) => <Choice key={x.key} on={kind === x.key} onClick={() => setKind(x.key)} icon={ICONS[x.key]}>{x.label}</Choice>)}
      </Group>
      <Group label="Taille">
        {PORTIONS.map((p) => <Choice key={p} on={size === p} onClick={() => setSize(p)}>{k.sizeLabels[p]}</Choice>)}
      </Group>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="space-y-1"><span className="label">Heure</span>
          <input type="time" value={when} onChange={(e) => setTime(e.target.value)} className="w-full num" /></label>
        <label className="space-y-1"><span className="label">Kcal</span>
          <input inputMode="numeric" value={kcal} onChange={(e) => setKcal(e.target.value)} placeholder={String(est.kcal)} className="w-full num" /></label>
      </div>
      <button className="btn btn-primary mt-3 w-full" disabled={!date || add.isPending} onClick={() => add.mutate()}>
        <Plus size={15} />Ajouter · {kcal || est.kcal} kcal{est.caffeine ? ` · ${est.caffeine} mg de caféine` : ''}
      </button>
      <p className="mt-2 text-[11px] text-faint">Valeurs génériques, modifiables avant l’ajout. Une prise avant 5 h compte pour la veille (on n’est pas encore couché).</p>
    </Panel>
  );
}

const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="mb-3"><div className="label mb-1.5">{label}</div><div className="flex flex-wrap gap-1.5">{children}</div></div>
);
function Choice({ on, onClick, icon: Icon, children }: { on: boolean; onClick: () => void; icon?: typeof Cookie; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cx('inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12.5px] transition',
        on ? 'border-food/60 bg-food/15 text-food' : 'border-line text-muted hover:border-food/40 hover:text-text')}>
      {Icon && <Icon size={13} />}{children}
    </button>
  );
}

function DayButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className="grid h-8 w-8 place-items-center rounded-md text-muted transition hover:bg-panel-2 hover:text-hud disabled:pointer-events-none disabled:opacity-25">
      {children}
    </button>
  );
}

const Mini = ({ label, value }: { label: string; value: string }) => (
  <div><div className="label !text-[9.5px]">{label}</div><div className="num text-lg font-medium">{value}</div></div>
);
