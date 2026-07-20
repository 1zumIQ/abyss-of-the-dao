import { Button } from '@daoyuan/ui/button';
import type { Metadata } from 'next';

import { AuthoringDashboard } from '@/modules/authoring/ui';
import { createUnprovisionedAuthoringDashboard } from '@/modules/authoring/domain';

import {
  loadAuthoringDashboard,
  loadAuthoringSessionPresence,
} from '../_lib/authoring-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '创作中心 · DaoYuan Workshop' };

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
      <section className="c-empty c-empty--full">
        <h1 className="c-empty__title">登录后管理你的作品</h1>
        <p className="c-empty__description">
          Workshop 使用道渊 Discord 账号登录，登录后即可创建 MOD、编辑草稿并跟踪审核与发布进度。
        </p>
        <div className="c-empty__action">
          <Button asChild size="lg">
            <a href="/api/auth/discord/start?surface=prompt&mode=redirect&returnTo=%2Fworkshop%2Fdashboard">使用 Discord 登录</a>
          </Button>
        </div>
      </section>
    );
  }
  return <AuthoringDashboard dashboard={dashboard} />;
}
