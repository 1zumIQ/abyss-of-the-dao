import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { workshopConfigurationIdSchema } from '@/modules/configuration/domain';
import {
  ConfigurationDeleteButton,
  ConfigurationEditor,
} from '@/modules/configuration/ui';
import { PageIntro } from '@/modules/shell/ui';

import {
  isConfigurationAuthenticationRequired,
  isConfigurationNotFound,
  loadWorkshopConfiguration,
} from '../../_lib/configuration-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: '配置详情 · DaoYuan Workshop',
  robots: { index: false, follow: false, noarchive: true },
};

interface ConfigurationDetailPageProps {
  params: Promise<{ configurationId: string }>;
}

function ConfigurationSignIn() {
  return (
    <section className="c-configuration-auth-state">
      <p>Controlled configurations</p>
      <h1>登录后打开配置</h1>
      <span>配置按 Discord 主会话隔离，其他用户无法读取。</span>
      <Button asChild size="lg">
        <a href="/api/auth/discord/start?surface=prompt&mode=redirect&returnTo=%2Fworkshop%2Fconfigurations">
          使用 Discord 登录
        </a>
      </Button>
    </section>
  );
}

export default async function WorkshopConfigurationDetailPage({
  params,
}: ConfigurationDetailPageProps) {
  const parsedConfigurationId = workshopConfigurationIdSchema.safeParse(
    (await params).configurationId,
  );
  if (!parsedConfigurationId.success) notFound();

  let readModel;
  try {
    readModel = await loadWorkshopConfiguration(parsedConfigurationId.data);
  } catch (error) {
    if (isConfigurationAuthenticationRequired(error)) return <ConfigurationSignIn />;
    if (isConfigurationNotFound(error)) notFound();
    throw error;
  }
  const configuration = readModel.configuration;

  return (
    <div className="c-configuration-detail-page">
      <PageIntro
        eyebrow={`Core v${configuration.coreVersion} · revision ${configuration.revision}`}
        title="受控配置"
        description="先维护有效依赖图，再配置图内 ManagedEntry。所有 mutation 都使用 CAS；冲突或求解失败时旧有效配置保持不变。"
        actions={(
          <div className="c-configuration-page-actions">
            <Button asChild variant="outline">
              <a href="/workshop/configurations">返回配置列表</a>
            </Button>
            <ConfigurationDeleteButton
              configurationId={configuration.configurationId}
              revision={configuration.revision}
            />
          </div>
        )}
      />

      <section className="c-configuration-identity" aria-label="配置身份">
        <div>
          <Badge variant="secondary">Core v{configuration.coreVersion}</Badge>
          <Badge variant="outline">revision {configuration.revision}</Badge>
          <Badge variant="outline">{configuration.activePackageCount} packages</Badge>
        </div>
        <code>{configuration.configurationId}</code>
        <p>
          Core 改变必须建立独立配置。本页不会执行 Regex、MVU、CSS、HTML 或 JavaScript，
          也不会安装或应用任何内容。
        </p>
      </section>

      <ConfigurationEditor readModel={readModel} />
    </div>
  );
}
