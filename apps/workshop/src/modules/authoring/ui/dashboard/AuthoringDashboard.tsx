import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';

import type {
  WorkshopAuthoringDashboardStageV1,
  WorkshopAuthoringDashboardV1,
} from '@/modules/authoring/domain';

import { DashboardPackageActions } from './DashboardPackageActions';
import { DlcCreatorAudit } from './DlcCreatorAudit';
import { QuotaMeter } from './QuotaMeter';
import { createDlcPath, createModPath } from '../routes';

const STAGE_COPY: Readonly<Record<WorkshopAuthoringDashboardStageV1, string>> = {
  draft: '草稿',
  validating: '正在校验',
  submitted: '已提交',
  awaiting_review: '等待审核',
  rejected: '已驳回',
  approved: '已批准',
  publishing: '正在发布',
  publish_failed: '发布故障',
  published: '已发布',
  removed: '已移除',
};

const COUNT_ITEMS = [
  ['ownedModCount', '自有 MOD'],
  ['manageableDlcCount', '可管理 DLC'],
  ['mutableDraftCount', '可变草稿'],
  ['pendingReviewCount', '待审版本'],
  ['publishedPackageCount', '已发布 package'],
] as const;

function formatChangedAt(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Shanghai',
  }).format(new Date(value));
}

export interface AuthoringDashboardProps {
  dashboard: WorkshopAuthoringDashboardV1;
}

export function AuthoringDashboard({ dashboard }: AuthoringDashboardProps) {
  return (
    <div className="l-authoring-page">
      <header className="c-authoring-page-heading">
        <div>
          <p className="c-authoring-page-heading__eyebrow">作者工作台</p>
          <h1>你的创作</h1>
          <p>继续编辑草稿、跟踪审核与发布，并从最新正式版本开始下一次创作。</p>
        </div>
        <div className="c-authoring-page-heading__actions">
          {dashboard.permissions.canCreateMod ? (
            <Button asChild>
              <Link href={createModPath}>创建 MOD</Link>
            </Button>
          ) : null}
          {dashboard.permissions.canCreateDlc ? (
            <Button asChild variant="outline">
              <Link href={createDlcPath}>创建官方 DLC</Link>
            </Button>
          ) : null}
        </div>
      </header>

      <section className="c-authoring-usage-card" aria-labelledby="authoring-usage-title">
        <div className="c-authoring-card-heading">
          <div>
            <p className="c-authoring-card-heading__eyebrow">创作用量</p>
            <h2 id="authoring-usage-title">两个独立边界</h2>
          </div>
          <span>服务端聚合</span>
        </div>
        <div className="c-authoring-usage-card__meters">
          <QuotaMeter
            label="可变草稿文本"
            usedBytes={dashboard.usage.mutableDraftBytes}
            quotaBytes={dashboard.usage.mutableDraftQuotaBytes}
            detail="PostgreSQL 中所有自有可变 MOD 草稿的规范 UTF-8 payload。"
          />
          <QuotaMeter
            label="私有图片"
            usedBytes={dashboard.usage.privateBlobUsedBytes}
            quotaBytes={dashboard.usage.privateBlobQuotaBytes}
            detail={`包含待处理上传；其中已保留 ${dashboard.usage.privateBlobReservedBytes.toLocaleString('zh-CN')} 字节。`}
          />
        </div>
        <dl className="c-authoring-counts">
          {COUNT_ITEMS.map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{dashboard.counts[key]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="authoring-packages-title">
        <div className="c-authoring-section-heading">
          <div>
            <h2 id="authoring-packages-title">Package</h2>
            <p>每个 package 只出现一次，卡片跟随当前工作流变化。</p>
          </div>
          <span>{dashboard.packages.length} 项</span>
        </div>
        {dashboard.packages.length === 0 ? (
          <div className="c-authoring-empty-state">
            <p>还没有创作。</p>
            {dashboard.permissions.canCreateMod ? (
              <Button asChild><Link href={createModPath}>创建第一个 MOD</Link></Button>
            ) : <span>当前账户没有创建 Workshop package 的权限。</span>}
          </div>
        ) : (
          <div className="l-authoring-package-grid">
            {dashboard.packages.map((item) => (
              <article className="c-authoring-package-card" key={item.packageRecordId}>
                <div className="c-authoring-package-card__topline">
                  <Badge variant={item.packageType === 'dlc' ? 'default' : 'secondary'}>
                    {item.packageType === 'dlc' ? '官方 DLC' : '社区 MOD'}
                  </Badge>
                  <Badge variant={item.stage === 'publish_failed' || item.stage === 'rejected'
                    ? 'destructive'
                    : 'outline'}>
                    {STAGE_COPY[item.stage]}
                  </Badge>
                </div>
                <div className="c-authoring-package-card__body">
                  <h3>{item.displayName || item.slug}</h3>
                  <p className="c-authoring-package-card__id">{item.packageId}</p>
                  <dl>
                    <div>
                      <dt>处理版本</dt>
                      <dd>{item.version ?? '尚未选择'}</dd>
                    </div>
                    <div>
                      <dt>最新正式版本</dt>
                      <dd>{item.latestRelease?.version ?? '尚未发布'}</dd>
                    </div>
                    {item.createdByProfileId ? (
                      <DlcCreatorAudit profileId={item.createdByProfileId} />
                    ) : null}
                  </dl>
                </div>
                {item.stage === 'removed' ? (
                  <p className="c-authoring-package-card__notice">此 package 已被管理员移除，仅供查看。</p>
                ) : null}
                <DashboardPackageActions item={item} />
                <p className="c-authoring-package-card__updated">
                  最后变更 {formatChangedAt(item.lastChangedAt)}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
