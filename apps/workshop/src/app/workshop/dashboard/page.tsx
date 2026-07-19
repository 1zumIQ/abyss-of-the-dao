import { Button } from '@daoyuan/ui/button';
import type { Metadata } from 'next';

import { AuthoringDashboard } from '@/modules/authoring/ui';
import { createUnprovisionedAuthoringDashboard } from '@/modules/authoring/domain';

import {
  loadAuthoringDashboard,
  loadAuthoringSessionPresence,
} from '../_lib/authoring-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '作者工作台 · DaoYuan Workshop' };

export default async function AuthoringDashboardPage() {
  const [dashboard, hasPrimarySession] = await Promise.all([
    loadAuthoringDashboard(),
    loadAuthoringSessionPresence(),
  ]);
  if (!dashboard) {
    if (hasPrimarySession) {
      return <AuthoringDashboard dashboard={createUnprovisionedAuthoringDashboard()} />;
    }
    return (
      <section className="c-authoring-auth-state">
        <p>作者工作台</p>
        <h1>登录后继续创作</h1>
        <span>Workshop 复用 DaoYuan 的 Discord 主会话，不会建立第二套账号。</span>
        <Button asChild size="lg">
          <a href="/api/auth/discord/start?surface=prompt&mode=redirect&returnTo=%2Fworkshop%2Fdashboard">使用 Discord 登录</a>
        </Button>
      </section>
    );
  }
  return <AuthoringDashboard dashboard={dashboard} />;
}
