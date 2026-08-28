'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import type { Route } from 'next';

import type {
  WorkshopPrivateObjectCleanupItemV1,
  WorkshopPublicationCleanupItemV1,
  WorkshopUploadCleanupItemV1,
} from '@/modules/administration/domain';
import { WorkshopNavigationLink } from '@/modules/shell/ui';

import { CleanupReprocessAction } from './actions/cleanup-reprocess-action';
import { formatAdministrationDateTime } from './format';

type CleanupItem = Omit<
  WorkshopUploadCleanupItemV1,
  'uploadIntentId'
> | Omit<WorkshopPrivateObjectCleanupItemV1, 'privateObjectId'>
  | Omit<WorkshopPublicationCleanupItemV1, 'cleanupBatchId'>;

const uploadStateLabels = Object.freeze({
  reserved: '等待上传',
  processing: '处理中',
  ready: '已就绪',
  attached: '已关联',
  failed: '失败',
  expired: '已过期',
} satisfies Readonly<Record<string, string>>);

const privateObjectStateLabels = Object.freeze({
  planned: '等待写入',
  active: '等待回收',
  pending_delete: '等待删除',
  deleted: '已删除',
} satisfies Readonly<Record<string, string>>);

const publicationStateLabels = Object.freeze({
  waiting_for_workflows: '等待发布流程结束',
  pending: '等待清理',
  running: '清理中',
  failed: '清理失败',
  succeeded: '已完成',
} satisfies Readonly<Record<string, string>>);

function formatDelay(milliseconds: number): string {
  const hours = Math.max(1, Math.floor(milliseconds / (60 * 60 * 1_000)));
  if (hours < 24) return `${hours} 小时`;
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return remainingHours === 0 ? `${days} 天` : `${days} 天 ${remainingHours} 小时`;
}

function CleanupRow({
  actionsDisabled,
  item,
  onReadModelChanged,
  pathname,
  stateLabels,
}: Readonly<{
  actionsDisabled: boolean;
  item: CleanupItem;
  onReadModelChanged?: () => void | Promise<unknown>;
  pathname: string;
  stateLabels: Readonly<Record<string, string>>;
}>) {
  return (
    <div className="c-rowlist__row">
      <div className="c-admin-row__main">
        <div className="c-admin-row__title">
          <h3 className="c-admin-row__name">{item.title}</h3>
          <Badge variant={item.scheduling ? 'secondary' : 'destructive'}>
            {item.scheduling ? '正在安排' : '需要处理'}
          </Badge>
        </div>
        <p className="c-admin-row__id">
          {item.publisherLabel ? `发布者 ${item.publisherLabel}` : '平台内容或发布者信息已不可用'}
        </p>
        <dl className="c-admin-facts">
          <div className="c-admin-facts__item">
            <dt>当前状态</dt>
            <dd>{stateLabels[item.state] ?? '待核查'}</dd>
          </div>
          <div className="c-admin-facts__item">
            <dt>计划处理</dt>
            <dd>{formatAdministrationDateTime(item.plannedAt)}</dd>
          </div>
          <div className="c-admin-facts__item">
            <dt>已延迟</dt>
            <dd>{formatDelay(item.overdueMilliseconds)}</dd>
          </div>
          {'attemptCount' in item ? (
            <>
              <div className="c-admin-facts__item">
                <dt>最近尝试</dt>
                <dd>
                  {item.latestAttemptAt
                    ? formatAdministrationDateTime(item.latestAttemptAt)
                    : '尚无尝试记录'}
                </dd>
              </div>
              <div className="c-admin-facts__item">
                <dt>尝试次数</dt>
                <dd>{item.attemptCount}</dd>
              </div>
              <div className="c-admin-facts__item">
                <dt>最近失败</dt>
                <dd>{item.failureSummary ?? '没有可展示的失败摘要'}</dd>
              </div>
            </>
          ) : null}
        </dl>
      </div>
      <div className="c-admin-row__actions">
        <CleanupReprocessAction
          disabled={actionsDisabled}
          onReadModelChanged={onReadModelChanged}
          pathname={pathname}
          scheduling={item.scheduling}
          targetLabel={item.title}
        />
      </div>
    </div>
  );
}

function CleanupSection({
  actionsDisabled = false,
  description,
  emptyDescription,
  items,
  nextHref,
  onReadModelChanged,
  pathnameFor,
  resourceKey,
  stateLabels,
  title,
}: Readonly<{
  actionsDisabled?: boolean;
  description: string;
  emptyDescription: string;
  items: readonly CleanupItem[];
  nextHref: Route | null;
  onReadModelChanged?: () => void | Promise<unknown>;
  pathnameFor: (item: CleanupItem) => string;
  resourceKey: (item: CleanupItem) => string;
  stateLabels: Readonly<Record<string, string>>;
  title: string;
}>) {
  return (
    <section aria-label={title} className="l-stack">
      <div className="l-stack l-stack--sm">
        <h2>{title}</h2>
        <p className="c-muted">{description}</p>
      </div>
      {items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">当前没有异常任务</p>
          <p className="c-empty__description">{emptyDescription}</p>
        </div>
      ) : (
        <div className="c-rowlist">
          {items.map((item) => (
            <CleanupRow
              actionsDisabled={actionsDisabled}
              item={item}
              key={resourceKey(item)}
              onReadModelChanged={onReadModelChanged}
              pathname={pathnameFor(item)}
              stateLabels={stateLabels}
            />
          ))}
        </div>
      )}
      {nextHref ? (
        <div className="c-admin-pagination">
          <Button asChild variant="outline">
            <WorkshopNavigationLink href={nextHref}>下一页</WorkshopNavigationLink>
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export function UploadCleanupSection({
  actionsDisabled,
  items,
  nextHref,
  onReadModelChanged,
}: Readonly<{
  actionsDisabled?: boolean;
  items: readonly WorkshopUploadCleanupItemV1[];
  nextHref: Route | null;
  onReadModelChanged?: () => void | Promise<unknown>;
}>) {
  return (
    <CleanupSection
      actionsDisabled={actionsDisabled}
      description="只显示已超过服务端截止时间，且没有有效处理租约的短期上传。"
      emptyDescription="短期上传均已结算，或尚未到服务端截止时间。"
      items={items}
      nextHref={nextHref}
      onReadModelChanged={onReadModelChanged}
      pathnameFor={(item) => (
        `/workshop/api/admin/uploads/${encodeURIComponent(
          (item as WorkshopUploadCleanupItemV1).uploadIntentId,
        )}/reprocess`
      )}
      resourceKey={(item) => (item as WorkshopUploadCleanupItemV1).uploadIntentId}
      stateLabels={uploadStateLabels}
      title="上传过期清理"
    />
  );
}

export function PrivateObjectCleanupSection({
  actionsDisabled,
  items,
  nextHref,
  onReadModelChanged,
}: Readonly<{
  actionsDisabled?: boolean;
  items: readonly WorkshopPrivateObjectCleanupItemV1[];
  nextHref: Route | null;
  onReadModelChanged?: () => void | Promise<unknown>;
}>) {
  return (
    <CleanupSection
      actionsDisabled={actionsDisabled}
      description="只显示已到回收或重试时间，且当前没有任务在运行的私有资源。"
      emptyDescription="私有资源回收均已完成，或正在正常等待或重试。"
      items={items}
      nextHref={nextHref}
      onReadModelChanged={onReadModelChanged}
      pathnameFor={(item) => (
        `/workshop/api/admin/private-objects/${encodeURIComponent(
          (item as WorkshopPrivateObjectCleanupItemV1).privateObjectId,
        )}/reprocess`
      )}
      resourceKey={(item) => (
        (item as WorkshopPrivateObjectCleanupItemV1).privateObjectId
      )}
      stateLabels={privateObjectStateLabels}
      title="私有资源回收"
    />
  );
}

export function PublicationCleanupSection({
  actionsDisabled,
  items,
  nextHref,
  onReadModelChanged,
}: Readonly<{
  actionsDisabled?: boolean;
  items: readonly WorkshopPublicationCleanupItemV1[];
  nextHref: Route | null;
  onReadModelChanged?: () => void | Promise<unknown>;
}>) {
  return (
    <CleanupSection
      actionsDisabled={actionsDisabled}
      description="只显示超过两个小时仍未推进，且当前没有任务在运行的发布资源清理。"
      emptyDescription="发布资源清理均已完成，或正在正常等待或重试。"
      items={items}
      nextHref={nextHref}
      onReadModelChanged={onReadModelChanged}
      pathnameFor={(item) => (
        `/workshop/api/admin/publication-cleanups/${encodeURIComponent(
          (item as WorkshopPublicationCleanupItemV1).cleanupBatchId,
        )}/reprocess`
      )}
      resourceKey={(item) => (
        (item as WorkshopPublicationCleanupItemV1).cleanupBatchId
      )}
      stateLabels={publicationStateLabels}
      title="发布资源清理"
    />
  );
}
