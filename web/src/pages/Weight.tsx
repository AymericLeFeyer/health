// Poids : saisie manuelle, courbe, IMC, rappel.
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { api, useStatus, useWeights } from '@/lib/api';
import { DayBar, PageHeader, Panel, PeriodPicker, Stat, Notice, Empty, useDay, usePeriod, rangeFor, COLORS } from '@/components/ui';
import { Lines } from '@/components/charts';
import { cx, dayLabel, fmt } from '@/lib/format';
import { bmi, bmiLabel } from '@/lib/derive';
import { dateRange } from '@shared/time';
import { WeightInsight } from '@/components/Insight';

export function WeightPage() {
  const qc = useQueryClient();
  const { data: status } = useStatus();
  const { data: list = [] } = useWeights();
  const [date, setDate] = useState('');
  const [kg, setKg] = useState('');
  const [note, setNote] = useState('');
  const today = status?.today ?? '';
  const day = useDay(status?.today);
  const [period, setPeriod] = usePeriod('weight', 90);
  const range = rangeFor(day.selected, period);
  const onDay = list.find((w) => w.date === day.selected);
  const height = status?.profile.height_cm;
  const goal = status?.profile.weight_goal_kg;

  const refresh = () => ['weights', 'status', 'days'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const save = useMutation({
    mutationFn: () => api('/api/weights', 'POST', { date: date || day.selected || today, kg: Number(kg.replace(',', '.')), note }),
    onSuccess: () => { toast.success('Poids enregistré'); setKg(''); setNote(''); refresh(); },
    onError: (e) => toast.error((e as Error).message),
  });
  const del = useMutation({ mutationFn: (id: number) => api(`/api/weights/${id}`, 'DELETE'), onSuccess: refresh });

  const last = list[list.length - 1];
  const first = list[0];
  const b = bmi(last?.kg, height);
  const bl = bmiLabel(b);
  const inRange = list.filter((w) => range.from && w.date >= range.from && w.date <= range.to!);
  const dates = range.from && inRange.length ? dateRange(range.from, range.to!) : [];
  const byDate = new Map(list.map((w) => [w.date, w.kg]));
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };

  return (
    <div className="space-y-4">
      <PageHeader kicker="Module" title="Poids" />
      <DayBar day={day} right={<PeriodPicker value={period} onChange={setPeriod} />} />
      <WeightInsight date={day.selected} />
      {status?.weight.due && <Notice tone="warn">{status.weight.days_since === null ? 'Aucune pesée pour l’instant : commence aujourd’hui.' : `Dernière pesée il y a ${status.weight.days_since} jours.`}</Notice>}
      {!height && <Notice action={<Link to="/reglages" className="btn">Réglages</Link>}>Indique ta taille dans les réglages pour calculer ton IMC.</Notice>}

      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <Panel title="Nouvelle pesée" accent={COLORS.body}>
          <form onSubmit={submit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1"><span className="label">Date</span>
                <input type="date" value={date || day.selected || today} max={today} onChange={(e) => setDate(e.target.value)} className="w-full num" /></label>
              <label className="space-y-1"><span className="label">Poids (kg)</span>
                <input inputMode="decimal" placeholder="72,4" value={kg} onChange={(e) => setKg(e.target.value)} className="w-full num text-lg" autoFocus /></label>
            </div>
            <label className="block space-y-1"><span className="label">Note (facultatif)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="à jeun, après le sport…" className="w-full" maxLength={200} /></label>
            {onDay && !date && <p className="text-xs text-muted">Déjà pesé ce jour-là : <span className="num text-text">{fmt(onDay.kg, 1)} kg</span>. Une nouvelle saisie la remplacera.</p>}
            <button className="btn btn-primary w-full" disabled={!kg || save.isPending}>Enregistrer</button>
            <p className="text-xs text-muted">Une pesée par jour : en saisir une autre le même jour la remplace. Idéalement le matin, à jeun, même balance.</p>
          </form>
        </Panel>
        <div className="grid grid-cols-2 gap-3 self-start">
          <Stat label="Poids actuel" value={last ? fmt(last.kg, 1) : '—'} unit="kg" color={COLORS.body} sub={last ? dayLabel(last.date) : undefined} />
          <Stat label="IMC" value={b ? fmt(b, 1) : '—'} color={bl.tone} sub={height ? bl.text : 'taille manquante'} />
          <Stat label="Évolution" value={last && first && last !== first ? `${last.kg - first.kg > 0 ? '+' : ''}${fmt(last.kg - first.kg, 1)}` : '—'} unit="kg" color={COLORS.body} sub={first && last !== first ? `depuis le ${dayLabel(first.date)}` : undefined} />
          <Stat label="Objectif" value={goal ? fmt(goal, 1) : '—'} unit="kg" color={COLORS.body} sub={goal && last ? `reste ${fmt(Math.abs(last.kg - goal), 1)} kg` : 'à définir dans les réglages'} />
        </div>
      </div>

      <Panel title="Courbe de poids" accent={COLORS.body}>
        {inRange.length >= 2 ? (
          <Lines dates={dates} height={240} format={(v) => `${fmt(v, 1)}`} series={[
            { key: 'w', label: 'Poids', color: 'var(--body)', values: dates.map((d) => byDate.get(d) ?? null) },
            ...(goal ? [{ key: 'g', label: 'Objectif', color: 'var(--hud)', values: dates.map(() => goal), dashed: true }] : []),
          ]} />
        ) : <Empty>{list.length >= 2 ? 'Moins de deux pesées sur cette période : élargis-la.' : 'La courbe apparaîtra à partir de deux pesées.'}</Empty>}
      </Panel>

      <Panel title="Historique" accent={COLORS.body}>
        {list.length ? (
          <table className="w-full text-sm">
            <thead><tr className="label text-left"><th className="pb-2 font-normal">Date</th><th className="pb-2 font-normal">Poids</th><th className="pb-2 font-normal">IMC</th><th className="pb-2 font-normal">Note</th><th /></tr></thead>
            <tbody>
              {[...list].reverse().map((w) => (
                <tr key={w.id} className={cx('border-t border-line-soft', w.date === day.selected && 'bg-hud/10')}>
                  <td className="py-1.5 capitalize text-muted">{dayLabel(w.date)}</td>
                  <td className="num">{fmt(w.kg, 1)} kg</td>
                  <td className="num text-muted">{height ? fmt(bmi(w.kg, height), 1) : '—'}</td>
                  <td className="text-muted">{w.note}</td>
                  <td className="text-right"><button className="text-faint hover:text-bad" aria-label="Supprimer" onClick={() => del.mutate(w.id)}><Trash2 size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>Aucune pesée.</Empty>}
      </Panel>
    </div>
  );
}
