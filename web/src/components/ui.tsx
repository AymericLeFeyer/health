// Briques propres à Health ; tout le reste de l'interface vient de Vibe Design.
import { Link } from 'react-router';
import { Notice } from 'vibe-design';
import type { Status } from '@/lib/api';

/** Bandeau de configuration manquante. */
export function SetupHint({ status, need }: { status?: Status; need: ('ring' | 'presence')[] }) {
  if (!status) return null;
  const missing: string[] = [];
  if (need.includes('ring') && !status.sync.ultrahuman) missing.push('la bague Ultrahuman');
  if (need.includes('presence') && !status.sync.home_assistant) missing.push('Home Assistant');
  if (!missing.length) return null;
  return <Notice action={<Link to="/reglages" className="btn btn-primary">Configurer</Link>}>Connecte {missing.join(' et ')} pour remplir cette page.</Notice>;
}

/** Couleurs des familles de données (définies dans index.css). */
export const COLORS = {
  activity: 'var(--activity)', sleep: 'var(--sleep)', recovery: 'var(--recovery)', outside: 'var(--outside)', body: 'var(--body)', food: 'var(--food)', screen: 'var(--screen)', hud: 'var(--hud)',
};
