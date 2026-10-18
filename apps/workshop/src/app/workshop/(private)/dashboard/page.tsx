import type { Metadata } from 'next';

import {
  AuthoringDashboardData,
} from '@/modules/authoring/ui/dashboard/AuthoringDashboardData';

import {
  assertAuthoringBrowserProps,
  loadAuthoringDashboardInitialState,
} from '../../_lib/authoring-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '创作中心 · DaoYuan Workshop' };

export default async function AuthoringDashboardPage() {
  const initial = assertAuthoringBrowserProps(
    await loadAuthoringDashboardInitialState(),
  );
  return <AuthoringDashboardData initial={initial} />;
}
