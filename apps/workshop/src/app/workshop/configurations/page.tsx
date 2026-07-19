import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { Metadata } from 'next';

import {
  opaqueWorkshopConfigurationCursorSchemaV1,
  workshopConfigurationPagePath,
  workshopConfigurationsPagePath,
  type WorkshopConfigurationSummaryV1,
} from '@/modules/configuration/domain';
import { ConfigurationCreateForm } from '@/modules/configuration/ui';
import { PageIntro } from '@/modules/shell/ui';

import {
  isConfigurationAuthenticationRequired,
  isConfigurationListCursorInvalid,
  loadWorkshopConfigurations,
} from '../_lib/configuration-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: '我的配置 · DaoYuan Workshop',
  robots: { index: false, follow: false, noarchive: true },
};

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
});

function ConfigurationCard({ configuration }: Readonly<{
  configuration: WorkshopConfigurationSummaryV1;
}>) {
  return (
    <article className="c-configuration-card">
      <div className="c-configuration-card__heading">
        <Badge variant="secondary">Core v{configuration.coreVersion}</Badge>
        <span>revision {configuration.revision}</span>
      </div>
      <h2>受控配置</h2>
      <code>{configuration.configurationId}</code>
      <dl>
        <div>
          <dt>启用组件</dt>
          <dd>{configuration.enabledComponentCount}</dd>
        </div>
        <div>
          <dt>活动 package</dt>
          <dd>{configuration.activePackageCount}</dd>
        </div>
        <div>
          <dt>最后更新</dt>
          <dd>
            <time dateTime={configuration.updatedAt}>
              {dateFormatter.format(new Date(configuration.updatedAt))}
            </time>
          </dd>
        </div>
      </dl>
      <Button asChild variant="outline">
        <a href={workshopConfigurationPagePath(configuration.configurationId)}>
          打开配置
        </a>
      </Button>
    </article>
  );
}

function ConfigurationSignIn() {
  return (
    <section className="c-configuration-auth-state">
      <p>Controlled configurations</p>
      <h1>登录后管理你的配置</h1>
      <span>
        Workshop 复用 DaoYuan 的 Discord 主会话；配置仅保存在服务端，
        不连接或修改本地 SillyTavern。
      </span>
      <Button asChild size="lg">
        <a href="/api/auth/discord/start?surface=prompt&mode=redirect&returnTo=%2Fworkshop%2Fconfigurations">
          使用 Discord 登录
        </a>
      </Button>
    </section>
  );
}

function InvalidCursorState() {
  return (
    <div className="c-configurations-page">
      <PageIntro
        eyebrow="Controlled snapshots"
        title="分页游标无效"
        description="该配置列表链接已经失效，请从第一页重新打开。"
        actions={(
          <Button asChild variant="outline">
            <a href={workshopConfigurationsPagePath()}>返回第一页</a>
          </Button>
        )}
      />
    </div>
  );
}

interface WorkshopConfigurationsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function formatMebibytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export default async function WorkshopConfigurationsPage({
  searchParams,
}: WorkshopConfigurationsPageProps) {
  const rawCursor = (await searchParams).cursor;
  const cursor = typeof rawCursor === 'string'
    ? opaqueWorkshopConfigurationCursorSchemaV1.safeParse(rawCursor)
    : null;
  if (rawCursor !== undefined && (!cursor || !cursor.success)) {
    return <InvalidCursorState />;
  }
  let page;
  try {
    page = await loadWorkshopConfigurations(cursor?.success ? cursor.data : null);
  } catch (error) {
    if (isConfigurationAuthenticationRequired(error)) return <ConfigurationSignIn />;
    if (isConfigurationListCursorInvalid(error)) return <InvalidCursorState />;
    throw error;
  }
  const configurations = page.configurations;

  return (
    <div className="c-configurations-page">
      <PageIntro
        eyebrow="Controlled snapshots"
        title="我的 Workshop 配置"
        description="每份配置固定精确 core、PackageRelease 与条目开关。它代表你确认的实际目标状态，但 V1 不安装、同步或应用到 SillyTavern。"
      />

      <ConfigurationCreateForm disabled={
        page.quota.activeConfigurationCount >= page.quota.maxActiveConfigurations
        || page.quota.persistedEnvelopeBytes >= page.quota.maxPersistedEnvelopeBytes
      } />

      <section className="c-configuration-quota" aria-label="配置持久化配额">
        <div>
          <span>活动配置</span>
          <strong>
            {page.quota.activeConfigurationCount} / {page.quota.maxActiveConfigurations}
          </strong>
        </div>
        <div>
          <span>持久化 envelope</span>
          <strong>
            {formatMebibytes(page.quota.persistedEnvelopeBytes)} /{' '}
            {formatMebibytes(page.quota.maxPersistedEnvelopeBytes)}
          </strong>
        </div>
        <p>
          删除不再需要的配置会立即释放数量与服务端 envelope 容量。
          {page.quota.exceeded ? ' 当前用量已超过 V1 上限，请先删除配置。' : ''}
        </p>
      </section>

      <section className="c-configuration-list" aria-labelledby="configuration-list-title">
        <div className="c-configuration-section-heading">
          <div>
            <p>Saved revisions</p>
            <h2 id="configuration-list-title">已保存配置</h2>
          </div>
          <span>
            本页 {configurations.length} 份 · 共 {page.quota.activeConfigurationCount} 份
          </span>
        </div>
        {configurations.length > 0 ? (
          <div className="c-configuration-grid">
            {configurations.map((configuration) => (
              <ConfigurationCard
                key={configuration.configurationId}
                configuration={configuration}
              />
            ))}
          </div>
        ) : (
          <div className="c-configuration-empty-stage">
            还没有配置。复制角色卡的完整 data.name，先预览权威基线。
          </div>
        )}
        {page.nextCursor ? (
          <div className="c-configuration-pagination">
            <Button asChild variant="outline">
              <a href={workshopConfigurationsPagePath(page.nextCursor)}>查看更早的配置</a>
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
