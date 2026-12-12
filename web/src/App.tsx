import { Route, Routes } from 'react-router';
import { Layout } from '@/components/Layout';
import { Dashboard } from '@/pages/Dashboard';
import { ActivityPage } from '@/pages/Activity';
import { OutingsPage } from '@/pages/Outings';
import { SleepPage } from '@/pages/Sleep';
import { WeightPage } from '@/pages/Weight';
import { FoodPage } from '@/pages/Food';
import { CorrelationsPage } from '@/pages/Correlations';
import { AnalysisPage } from '@/pages/Analysis';
import { SettingsPage } from '@/pages/Settings';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="activite" element={<ActivityPage />} />
        <Route path="sorties" element={<OutingsPage />} />
        <Route path="sommeil" element={<SleepPage />} />
        <Route path="alimentation" element={<FoodPage />} />
        <Route path="poids" element={<WeightPage />} />
        <Route path="correlations" element={<CorrelationsPage />} />
        <Route path="analyse" element={<AnalysisPage />} />
        <Route path="reglages" element={<SettingsPage />} />
        <Route path="*" element={<div className="label">Page introuvable</div>} />
      </Route>
    </Routes>
  );
}

