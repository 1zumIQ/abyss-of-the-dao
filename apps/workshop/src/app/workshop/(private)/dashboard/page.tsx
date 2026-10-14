import type { Metadata } from 'next';

import {
  AuthoringDashboardData,
} from '@/modules/authoring/ui/dashboard/AuthoringDashboardData';

import { assertWorkshopBrowserJsonSize } from '@/platform/browser-json';
import {
  loadAuthoringDashboardInitialState,
} from '../../_lib/authoring-dashboard-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: "Creation center · DaoYuan Workshop" };

export default async function AuthoringDashboardPage() {
  const initial = assertWorkshopBrowserJsonSize(
    await loadAuthoringDashboardInitialState(),
  );
  return <AuthoringDashboardData initial={initial} />;
}
