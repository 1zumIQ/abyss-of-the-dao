import { Button } from '@daoyuan/ui/button';
import type { Metadata } from 'next';

import {
  opaqueWorkshopConfigurationCursorSchemaV1,
  workshopConfigurationPagePath,
  workshopConfigurationsPagePath,
  type WorkshopConfigurationSummaryV1,
} from '@/modules/configuration/domain';
import {
  ConfigurationCreateForm,
  formatAbsoluteTime,
  formatRelativeTime,
} from '@/modules/configuration/ui';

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

function formatMebibytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function meterState(used: number, max: number): 'warning' | 'critical' | undefined {
  if (max <= 0) return undefined;
  const percentage = (used / max) * 100;
  if (percentage >= 95) return 'critical';
  if (percentage >= 80) return 'warning';
  return undefined;
}

function UsageMeter({ label, max, used, value }: Readonly<{
  label: string;
  max: number;
  used: number;
  value: string;
}>) {
  const percentage = max <= 0 ? 0 : Math.min(100, Math.max(0, (used / max) * 100));
  return (
    <div className="c-meter" data-state={meterState(used, max)}>
      <div className="c-meter__head">
        <span className="c-meter__label">{label}</span>
        <span className="c-meter__value">{value}</span>
      </div>
      <div
        className="c-meter__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(used, max)}
      >
        <div className="c-meter__fill" style={{ inlineSize: `${percentage}%` }} />
      </div>
    </div>
  );
}

function ConfigurationCard({ configuration }: Readonly<{
  configuration: WorkshopConfigurationSummaryV1;
}>) {
  return (
    <article className="c-config-card">
      <div>
        <h3 className="c-config-card__title">
          Core v{configuration.coreVersion} · {configuration.enabledComponentCount} 项组件
        </h3>
        <code className="c-config-card__id c-mono" title={configuration.configurationId}>
          {configuration.configurationId}
        </code>
      </div>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>启用组件</dt>
          <dd>{configuration.enabledComponentCount}</dd>
        </div>
        <div className="c-facts__row">
          <dt>活动 package</dt>
          <dd>{configuration.activePackageCount}</dd>
        </div>
        <div className="c-facts__row">
          <dt>更新于</dt>
          <dd>
            <time
              dateTime={configuration.updatedAt}
              title={formatAbsoluteTime(configuration.updatedAt)}
            >
              {formatRelativeTime(configuration.updatedAt)}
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
    <section className="c-empty c-empty--full">
      <h1 className="c-empty__title">登录后管理你的配置</h1>
      <p className="c-empty__description">
        Workshop 复用 DaoYuan 的 Discord 主会话。配置只保存在服务端，
        用于记录你的目标状态；不会连接或修改本地 SillyTavern。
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

function InvalidCursorState() {
  return (
    <section className="c-empty c-empty--full">
      <h1 className="c-empty__title">分页游标无效</h1>
      <p className="c-empty__description">该配置列表链接已经失效，请从第一页重新打开。</p>
      <div className="c-empty__action">
        <Button asChild variant="outline">
          <a href={workshopConfigurationsPagePath()}>返回第一页</a>
        </Button>
      </div>
    </section>
  );
}

interface WorkshopConfigurationsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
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
  const quotaExceeded = page.quota.exceeded;

  return (
    <div className="l-container l-stack l-stack--lg">
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">我的配置</h1>
          <p className="c-page-head__description">
            配置记录你选定的一组内容与开关状态。配置只保存在服务端，
            用于记录你的目标状态；不会连接或修改本地 SillyTavern。
          </p>
        </div>
      </header>

      <ConfigurationCreateForm disabled={
        page.quota.activeConfigurationCount >= page.quota.maxActiveConfigurations
        || page.quota.persistedEnvelopeBytes >= page.quota.maxPersistedEnvelopeBytes
      } />

      <section className="c-panel" aria-label="配置配额">
        <div className="c-panel__head">
          <h2 className="c-panel__title">配额用量</h2>
          {quotaExceeded ? (
            <span className="c-status c-status--warning">
              <span className="c-status__dot" aria-hidden="true" />
              已超出上限
            </span>
          ) : null}
        </div>
        <div className="c-panel__body">
          <div className="c-config-quota">
            <UsageMeter
              label="活动配置"
              used={page.quota.activeConfigurationCount}
              max={page.quota.maxActiveConfigurations}
              value={`${page.quota.activeConfigurationCount} / ${page.quota.maxActiveConfigurations}`}
            />
            <UsageMeter
              label="配置数据空间"
              used={page.quota.persistedEnvelopeBytes}
              max={page.quota.maxPersistedEnvelopeBytes}
              value={`${formatMebibytes(page.quota.persistedEnvelopeBytes)} / ${formatMebibytes(page.quota.maxPersistedEnvelopeBytes)}`}
            />
            <p className={quotaExceeded
              ? 'c-config-quota__note c-config-quota__note--warning'
              : 'c-config-quota__note'}
            >
              删除不再需要的配置会立即释放空间。
              {quotaExceeded ? ' 当前用量已超过上限，请先删除不再需要的配置。' : ''}
            </p>
          </div>
        </div>
      </section>

      <section className="l-stack" aria-labelledby="configuration-list-title">
        <div className="c-config-section-head">
          <h2 className="c-config-section-head__title" id="configuration-list-title">
            已保存配置
          </h2>
          <span className="c-config-section-head__meta">
            本页 {configurations.length} 份 · 共 {page.quota.activeConfigurationCount} 份
          </span>
        </div>
        {configurations.length > 0 ? (
          <div className="c-config-grid">
            {configurations.map((configuration) => (
              <ConfigurationCard
                key={configuration.configurationId}
                configuration={configuration}
              />
            ))}
          </div>
        ) : (
          <div className="c-empty">
            <p className="c-empty__title">还没有配置</p>
            <p className="c-empty__description">
              先从角色卡复制 data.name 创建第一份配置。
            </p>
          </div>
        )}
        {page.nextCursor ? (
          <div className="c-config-pagination">
            <Button asChild variant="outline">
              <a href={workshopConfigurationsPagePath(page.nextCursor)}>查看更早的配置</a>
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
