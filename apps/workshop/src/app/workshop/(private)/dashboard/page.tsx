import type { Metadata } from 'next';

import { AuthoringDashboardData } from '@/modules/authoring/ui';

export const metadata: Metadata = { title: '创作中心 · DaoYuan Workshop' };

export default function AuthoringDashboardPage() {
  return <AuthoringDashboardData />;
}
