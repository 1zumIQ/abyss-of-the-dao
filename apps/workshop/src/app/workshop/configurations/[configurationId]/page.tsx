import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { workshopConfigurationIdSchema } from '@/modules/configuration/domain';
import {
  ConfigurationDeleteButton,
  ConfigurationEditor,
} from '@/modules/configuration/ui';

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
    <section className="c-empty c-empty--full">
      <h1 className="c-empty__title">登录后打开配置</h1>
      <p className="c-empty__description">
        配置按 Discord 主会话隔离，其他用户无法读取。
      </p>
      <div className="c-empty__action">
        <Button asChild size="lg">
          <a href="/api/auth/discord/start?surface=prompt&mode=redirect&returnTo=%2Fworkshop%2Fconfigurations">
            使用 Discord 登录
          </a>
        </Button>
      </div>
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
    <div className="l-container l-stack l-stack--lg">
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">Core v{configuration.coreVersion} · 配置</h1>
          <p className="c-page-head__description">
            按顺序完成三步：确认依赖图、配置条目开关、按需升级版本。
            保存失败时，已生效的配置不会被覆盖。
          </p>
          <div className="c-config-head-meta">
            <Badge variant="secondary">Core v{configuration.coreVersion}</Badge>
            <Badge variant="outline">revision {configuration.revision}</Badge>
            <Badge variant="outline">{configuration.activePackageCount} 个 package</Badge>
            <code className="c-config-head-meta__id c-mono">
              {configuration.configurationId}
            </code>
          </div>
        </div>
        <div className="c-page-head__actions">
          <Button asChild variant="outline">
            <a href="/workshop/configurations">返回列表</a>
          </Button>
          <ConfigurationDeleteButton
            configurationId={configuration.configurationId}
            revision={configuration.revision}
          />
        </div>
      </header>

      <p className="c-config-note">
        配置只保存在服务端，用于记录你的目标状态；不会连接或修改本地 SillyTavern。
        Core 版本变化需要新建配置；本页不会执行任何脚本内容。
      </p>

      <ConfigurationEditor readModel={readModel} />
    </div>
  );
}
