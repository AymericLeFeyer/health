// Cadre de l'app : barre latérale (ordinateur) ou barre du bas (téléphone).
import { NavLink, Outlet } from 'react-router';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BedDouble, BrainCircuit, Footprints, Utensils, Gauge, MapPinned, RefreshCw, Scale, Settings, Waypoints } from 'lucide-react';
import { api, useStatus } from '@/lib/api';
import { ago, cx } from '@/lib/format';
import { ThemeToggle } from '@/components/ui';

export const NAV: { to: string; label: string; short?: string; icon: typeof Gauge; end?: boolean }[] = [
  { to: '/', label: 'Contrôle', icon: Gauge, end: true },
  { to: '/activite', label: 'Activité', icon: Footprints },
  { to: '/sorties', label: 'Sorties', icon: MapPinned },
  { to: '/sommeil', label: 'Sommeil', icon: BedDouble },
  { to: '/alimentation', label: 'Alimentation', short: 'Repas', icon: Utensils },
  { to: '/poids', label: 'Poids', icon: Scale },
  { to: '/correlations', label: 'Corrélations', icon: Waypoints },
  { to: '/analyse', label: 'Analyse IA', icon: BrainCircuit },
  { to: '/reglages', label: 'Réglages', icon: Settings },
];
const MOBILE = ['/', '/activite', '/sorties', '/alimentation', '/sommeil'];

/** Force une synchro immédiate de la bague et de la présence, puis recharge l'affichage. */
function RefreshButton({ className }: { className?: string }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    const [ring] = await Promise.allSettled([api('/api/sync/ultrahuman', 'POST', {}), api('/api/sync/presence', 'POST', {}), api('/api/sync/mealie', 'POST', {})]);
    await qc.invalidateQueries();
    setBusy(false);
    if (ring.status === 'fulfilled') toast.success('Données à jour');
    else toast.error((ring.reason as Error).message);
  };
  return (
    <button type="button" onClick={run} disabled={busy} aria-label="Rafraîchir les données" title="Rafraîchir les données"
      className={cx('text-muted transition hover:text-hud disabled:opacity-60', className)}>
      <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
    </button>
  );
}

export function Layout() {
  const { data: status } = useStatus();
  const last = status?.sync.ultrahuman?.at;
  const home = status?.home_state;
  return (
    <div className="min-h-dvh md:pl-56">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-line bg-overlay/90 pt-[env(safe-area-inset-top)] backdrop-blur md:flex">
        <div className="flex items-center gap-2.5 px-5 pb-6 pt-6">
          <img src="/health.svg" alt="" className="h-8 w-8" />
          <div>
            <div className="font-display text-lg font-semibold leading-none tracking-tight glow">HEALTH</div>
            <div className="label mt-1 !text-[9px]">système de suivi</div>
          </div>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 px-3">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => cx('group flex items-center gap-3 rounded-md px-3 py-2 text-sm transition',
                isActive ? 'bg-hud/10 text-hud shadow-[inset_2px_0_0_var(--hud)]' : 'text-muted hover:bg-panel-2 hover:text-text')}>
              <Icon size={16} strokeWidth={1.8} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-2 border-t border-line px-5 py-4 text-[11px] text-muted">
          <div className="flex items-center gap-2">
            <span className={cx('h-1.5 w-1.5 rounded-full pulse', last ? 'bg-good' : 'bg-faint')} />
            <span className="label !text-[9.5px]">Bague</span>
            <span className="ml-auto num">{last ? ago(last) : '—'}</span>
            <RefreshButton className="[&_svg]:h-[13px] [&_svg]:w-[13px]" />
          </div>
          <div className="flex items-center gap-2">
            <span className={cx('h-1.5 w-1.5 rounded-full', home === 'home' ? 'bg-outside' : home ? 'bg-good pulse' : 'bg-faint')} />
            <span className="label !text-[9.5px]">Position</span>
            <span className="ml-auto num">{home === 'home' ? 'maison' : home === 'not_home' ? 'dehors' : home ?? '—'}</span>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <span className="label !text-[9.5px]">Thème</span>
            <ThemeToggle className="ml-auto [&_svg]:h-[15px] [&_svg]:w-[15px]" />
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-bg/85 px-4 pb-3 pt-[calc(1.25rem+env(safe-area-inset-top))] backdrop-blur md:hidden">
        <img src="/health.svg" alt="" className="h-7 w-7" />
        <span className="font-display text-base font-semibold tracking-tight glow">HEALTH</span>
        <RefreshButton className="ml-auto [&_svg]:h-[18px] [&_svg]:w-[18px]" />
        <ThemeToggle />
        <NavLink to="/poids" className="text-muted" aria-label="Poids"><Scale size={18} /></NavLink>
        <NavLink to="/correlations" className="text-muted" aria-label="Corrélations"><Waypoints size={18} /></NavLink>
        <NavLink to="/analyse" className="text-muted" aria-label="Analyse IA"><BrainCircuit size={18} /></NavLink>
        <NavLink to="/reglages" className="text-muted" aria-label="Réglages"><Settings size={18} /></NavLink>
      </header>

      <main className="mx-auto max-w-[1400px] px-3 pb-28 pt-5 md:px-8 md:pb-10 md:pt-8">
        <Outlet />
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-overlay/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        {NAV.filter((n) => MOBILE.includes(n.to)).map(({ to, label, short, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) => cx('flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px]', isActive ? 'text-hud' : 'text-muted')}>
            <Icon size={19} strokeWidth={1.8} />
            {short ?? label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

