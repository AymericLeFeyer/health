// Cadre de l'app : celui de Vibe Design, avec la navigation, la position et l'état des sources de Health.
import { BedDouble, BrainCircuit, Footprints, Gauge, MapPinned, Scale, Settings, Utensils, Waypoints } from 'lucide-react';
import { AppShell, RefreshButton, SidebarSection, SourceRow, StatusRow, type NavItem } from 'vibe-design';
import { api, useStatus } from '@/lib/api';

export const NAV: NavItem[] = [
  { to: '/', label: 'Contrôle', icon: Gauge, end: true },
  { to: '/activite', label: 'Activité', icon: Footprints },
  { to: '/sorties', label: 'Sorties', icon: MapPinned },
  { to: '/sommeil', label: 'Sommeil', icon: BedDouble },
  { to: '/alimentation', label: 'Alimentation', short: 'Repas', icon: Utensils },
  { to: '/poids', label: 'Poids', icon: Scale, mobile: 'header' },
  { to: '/correlations', label: 'Corrélations', icon: Waypoints, mobile: 'header' },
  { to: '/analyse', label: 'Analyse IA', icon: BrainCircuit, mobile: 'header' },
  { to: '/reglages', label: 'Réglages', icon: Settings, mobile: 'header', bottom: true },
];

/** Synchro immédiate de la bague, de la présence, des repas et du temps d'écran ; seule la bague fait échouer le rafraîchissement. */
const refresh = async () => {
  const [ring] = await Promise.allSettled([api('/api/sync/ultrahuman', 'POST', {}), api('/api/sync/presence', 'POST', {}), api('/api/sync/mealie', 'POST', {}), api('/api/sync/screentime', 'POST', {})]);
  if (ring.status === 'rejected') throw ring.reason;
};

export function Layout() {
  const { data: status } = useStatus();
  const src = status?.sources;
  const home = status?.home_state;
  return (
    <AppShell
      brand={{ name: 'Health', tagline: 'système de suivi', icon: '/health.svg' }}
      nav={NAV}
      actions={<RefreshButton run={refresh} size={18} />}
      sidebar={<>
        <StatusRow label="Position" tone={home && home !== 'home' ? 'good' : home ? 'info' : 'off'} pulse={!!home && home !== 'home'}
          value={home === 'home' ? 'maison' : home === 'not_home' ? 'dehors' : home ?? '—'} />
        <SidebarSection title="Sources" action={<RefreshButton run={refresh} />}>
          {/* bague relue toutes les 5 min, Home Assistant toutes les 10 min, Screen Time toutes les 10 min, Bonap toutes les 30 min */}
          <SourceRow label="Ultrahuman" at={src?.ultrahuman?.at} error={src?.ultrahuman?.error} configured={src?.ultrahuman?.configured} stale={20 * 60_000} />
          <SourceRow label="Home Assistant" at={src?.home_assistant?.at} error={src?.home_assistant?.error} configured={src?.home_assistant?.configured} stale={30 * 60_000} />
          <SourceRow label="Bonap" at={src?.mealie?.at} error={src?.mealie?.error} configured={src?.mealie?.configured} stale={90 * 60_000} />
          <SourceRow label="Screen Time" at={src?.screentime?.at} error={src?.screentime?.error} configured={src?.screentime?.configured} stale={30 * 60_000} />
        </SidebarSection>
      </>}
    />
  );
}
