'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import type {
  WorkshopAuthoringDashboardPackageV1,
  WorkshopAuthoringDashboardStageV1,
  WorkshopAuthoringDashboardV1,
} from '@/modules/authoring/domain';

import { DashboardPackageActions } from './DashboardPackageActions';
import { formatAbsoluteTime, formatRelativeTime } from './format';
import { formatBytes, QuotaMeter } from './QuotaMeter';
import { createDlcPath, createModPath } from '../routes';

const STAGE_COPY: Readonly<Record<WorkshopAuthoringDashboardStageV1, string>> = {
  draft: '草稿',
  validating: '正在校验',
  submitted: '已提交',
  awaiting_review: '等待审核',
  rejected: '已驳回',
  approved: '已批准',
  publishing: '正在发布',
  publish_failed: '发布失败',
  published: '已发布',
  removed: '已移除',
};

const STAGE_OPTIONS = [
  'draft',
  'validating',
  'submitted',
  'awaiting_review',
  'rejected',
  'approved',
  'publishing',
  'publish_failed',
  'published',
  'removed',
] as const satisfies readonly WorkshopAuthoringDashboardStageV1[];

// 审核/发布流水线仍处于瞬态、值得轮询刷新的阶段;等待人工审核不算瞬态。
const TRANSIENT_STAGES: ReadonlySet<WorkshopAuthoringDashboardStageV1> = new Set([
  'validating',
  'submitted',
  'approved',
  'publishing',
]);

type StatFilter = 'owned' | 'dlc' | 'drafts' | 'review' | 'published';

// 统计条与服务端 counts 的口径对应关系:
// - owned / dlc 直接对应 ownedModCount / manageableDlcCount（按类型）。
// - drafts 对应 mutableDraftCount:工作流仍处于草稿阶段的包，含正在校验的草稿。
// - review 对应 pendingReviewCount:已提交且等待人工审核决定;校验中的草稿
//   归入 drafts，已批准/发布中/发布失败已进入流水线第三点，不计入。
// - published 对应 publishedPackageCount:已有正式版本的包;已移除的包默认
//   不出现在列表中，需用状态筛选单独查看。
const STAT_ITEMS: ReadonlyArray<Readonly<{
  key: StatFilter;
  label: string;
  count: (dashboard: WorkshopAuthoringDashboardV1) => number;
  matches: (item: WorkshopAuthoringDashboardPackageV1) => boolean;
}>> = [
  {
    key: 'owned',
    label: '自有 MOD',
    count: (dashboard) => dashboard.counts.ownedModCount,
    matches: (item) => item.packageType === 'mod',
  },
  {
    key: 'dlc',
    label: '可管理 DLC',
    count: (dashboard) => dashboard.counts.manageableDlcCount,
    matches: (item) => item.packageType === 'dlc',
  },
  {
    key: 'drafts',
    label: '草稿中',
    count: (dashboard) => dashboard.counts.mutableDraftCount,
    matches: (item) => item.stage === 'draft' || item.stage === 'validating',
  },
  {
    key: 'review',
    label: '审核中',
    count: (dashboard) => dashboard.counts.pendingReviewCount,
    matches: (item) => item.stage === 'submitted' || item.stage === 'awaiting_review',
  },
  {
    key: 'published',
    label: '已发布',
    count: (dashboard) => dashboard.counts.publishedPackageCount,
    matches: (item) => item.latestRelease !== null,
  },
];

type StepState = 'done' | 'current' | 'failed' | undefined;

// 三点流水线（草稿 → 审核 → 发布）在各 stage 下的呈现。
function pipelineStates(
  stage: WorkshopAuthoringDashboardStageV1,
): readonly [StepState, StepState, StepState] {
  switch (stage) {
    case 'draft':
    case 'validating':
      return ['current', undefined, undefined];
    case 'submitted':
    case 'awaiting_review':
      return ['done', 'current', undefined];
    case 'rejected':
      return ['done', 'failed', undefined];
    case 'approved':
    case 'publishing':
      return ['done', 'done', 'current'];
    case 'publish_failed':
      return ['done', 'done', 'failed'];
    case 'published':
    case 'removed':
      return ['done', 'done', 'done'];
  }
}

function stageBadgeVariant(stage: WorkshopAuthoringDashboardStageV1) {
  if (stage === 'rejected' || stage === 'publish_failed') return 'destructive' as const;
  if (stage === 'published') return 'default' as const;
  if (stage === 'removed') return 'secondary' as const;
  return 'outline' as const;
}

export interface AuthoringDashboardProps {
  dashboard: WorkshopAuthoringDashboardV1;
}

export function AuthoringDashboard({ dashboard }: AuthoringDashboardProps) {
  const router = useRouter();
  const [activeStat, setActiveStat] = useState<StatFilter | null>(null);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | WorkshopAuthoringDashboardStageV1>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'mod' | 'dlc'>('all');
  const [sort, setSort] = useState<'updated' | 'name'>('updated');

  const hasTransient = dashboard.packages.some((item) => TRANSIENT_STAGES.has(item.stage));
  useEffect(() => {
    if (!hasTransient) return undefined;
    const timer = window.setInterval(() => router.refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [hasTransient, router]);

  const statFilter = STAT_ITEMS.find((item) => item.key === activeStat) ?? null;
  const visiblePackages = useMemo(() => {
    const query = search.normalize('NFC').trim().toLowerCase();
    let rows = dashboard.packages;
    // 已移除的包默认隐藏，仅当状态筛选明确选择「已移除」时单独列出。
    if (stageFilter === 'removed') {
      rows = rows.filter((item) => item.stage === 'removed');
    } else {
      rows = rows.filter((item) => item.stage !== 'removed');
      if (stageFilter !== 'all') rows = rows.filter((item) => item.stage === stageFilter);
    }
    if (typeFilter !== 'all') rows = rows.filter((item) => item.packageType === typeFilter);
    if (statFilter) rows = rows.filter(statFilter.matches);
    if (query.length > 0) {
      rows = rows.filter((item) => [item.displayName, item.packageId, item.slug]
        .some((value) => value.toLowerCase().includes(query)));
    }
    const sorted = [...rows];
    if (sort === 'name') {
      sorted.sort((left, right) => (
        (left.displayName || left.slug).localeCompare(right.displayName || right.slug, 'zh-CN')
        || left.packageId.localeCompare(right.packageId)
      ));
    } else {
      sorted.sort((left, right) => (
        right.lastChangedAt.localeCompare(left.lastChangedAt)
        || left.packageId.localeCompare(right.packageId)
      ));
    }
    return sorted;
  }, [dashboard.packages, search, stageFilter, statFilter, sort, typeFilter]);

  const hasActiveFilter = activeStat !== null
    || search.trim().length > 0
    || stageFilter !== 'all'
    || typeFilter !== 'all';

  function clearFilters() {
    setActiveStat(null);
    setSearch('');
    setStageFilter('all');
    setTypeFilter('all');
  }

  return (
    <div className="l-container l-stack l-stack--lg">
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">创作中心</h1>
          <p className="c-page-head__description">
            管理你的 MOD 与 DLC：编辑草稿、跟踪审核进度、发布新版本。
          </p>
        </div>
        <div className="c-page-head__actions">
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

      <div className="c-stats" role="group" aria-label="点击统计卡片过滤下方列表">
        {STAT_ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className="c-stat"
            aria-pressed={activeStat === item.key}
            onClick={() => setActiveStat((current) => (current === item.key ? null : item.key))}
          >
            <span className="c-stat__value">{item.count(dashboard)}</span>
            <span className="c-stat__label">{item.label}</span>
          </button>
        ))}
      </div>

      <section className="c-panel" aria-labelledby="dashboard-quota-title">
        <div className="c-panel__head">
          <h2 className="c-panel__title" id="dashboard-quota-title">创作用量</h2>
        </div>
        <div className="c-panel__body c-dashboard-quota__meters">
          <QuotaMeter
            label="草稿内容"
            usedBytes={dashboard.usage.mutableDraftBytes}
            quotaBytes={dashboard.usage.mutableDraftQuotaBytes}
            detail="所有未发布草稿的内容大小总和。"
          />
          <QuotaMeter
            label="图片空间"
            usedBytes={dashboard.usage.privateBlobUsedBytes}
            quotaBytes={dashboard.usage.privateBlobQuotaBytes}
            detail={`草稿引用的图片总大小，含正在上传的 ${formatBytes(dashboard.usage.privateBlobReservedBytes)}。`}
          />
        </div>
      </section>

      {dashboard.packages.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">还没有作品</p>
          <p className="c-empty__description">
            创建的 MOD 或 DLC 会显示在这里，你可以随时编辑草稿并提交审核。
          </p>
          <div className="c-empty__action">
            {dashboard.permissions.canCreateMod ? (
              <Button asChild>
                <Link href={createModPath}>创建第一个 MOD</Link>
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link href="/workshop">浏览公开目录</Link>
            </Button>
          </div>
        </div>
      ) : (
        <section className="l-stack" aria-label="作品列表">
          <div className="c-toolbar">
            <Input
              className="c-dashboard-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              placeholder="搜索名称或 ID"
              aria-label="搜索作品"
            />
            <NativeSelect
              value={stageFilter}
              onChange={(event) => setStageFilter(
                event.currentTarget.value as 'all' | WorkshopAuthoringDashboardStageV1,
              )}
              aria-label="按状态筛选"
            >
              <NativeSelectOption value="all">全部状态</NativeSelectOption>
              {STAGE_OPTIONS.map((stage) => (
                <NativeSelectOption key={stage} value={stage}>
                  {STAGE_COPY[stage]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <NativeSelect
              value={typeFilter}
              onChange={(event) => setTypeFilter(
                event.currentTarget.value as 'all' | 'mod' | 'dlc',
              )}
              aria-label="按类型筛选"
            >
              <NativeSelectOption value="all">全部类型</NativeSelectOption>
              <NativeSelectOption value="mod">MOD</NativeSelectOption>
              <NativeSelectOption value="dlc">官方 DLC</NativeSelectOption>
            </NativeSelect>
            <div className="c-toolbar__spacer" />
            <NativeSelect
              value={sort}
              onChange={(event) => setSort(event.currentTarget.value as 'updated' | 'name')}
              aria-label="排序方式"
            >
              <NativeSelectOption value="updated">最近更新</NativeSelectOption>
              <NativeSelectOption value="name">名称</NativeSelectOption>
            </NativeSelect>
          </div>
          {visiblePackages.length === 0 ? (
            <div className="c-empty">
              {hasActiveFilter ? (
                <>
                  <p className="c-empty__title">没有符合条件的作品</p>
                  <p className="c-empty__description">
                    调整搜索或筛选条件试试，也可以一键清除全部条件。
                  </p>
                  <div className="c-empty__action">
                    <Button type="button" variant="outline" onClick={clearFilters}>
                      清除筛选
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="c-empty__title">没有可见的作品</p>
                  <p className="c-empty__description">
                    你的作品均已被移除。在状态筛选中选择「已移除」可以查看它们。
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="c-rowlist">
              {visiblePackages.map((item) => {
                const steps = pipelineStates(item.stage);
                return (
                  <div
                    className={item.stage === 'rejected'
                      ? 'c-rowlist__row c-dashboard-row--rejected'
                      : 'c-rowlist__row'}
                    key={item.packageRecordId}
                  >
                    <div className="c-dashboard-row__main">
                      <div className="c-dashboard-row__title">
                        <Badge variant={item.packageType === 'dlc' ? 'default' : 'secondary'}>
                          {item.packageType === 'dlc' ? '官方 DLC' : 'MOD'}
                        </Badge>
                        <h3 className="c-dashboard-row__name">{item.displayName || item.slug}</h3>
                        {item.isReadOnly ? <Badge variant="outline">只读</Badge> : null}
                      </div>
                      <p className="c-dashboard-row__id c-mono c-truncate" title={item.packageId}>
                        {item.packageId}
                      </p>
                    </div>
                    <div className="c-dashboard-row__pipeline">
                      <span className="c-steps" aria-hidden="true">
                        {steps.map((state, index) => (
                          <span
                            className="c-steps__dot"
                            data-state={state}
                            key={['draft', 'review', 'publish'][index]}
                          />
                        ))}
                      </span>
                      <Badge variant={stageBadgeVariant(item.stage)}>
                        {STAGE_COPY[item.stage]}
                      </Badge>
                    </div>
                    <div className="c-dashboard-row__meta">
                      <span>
                        草稿 v{item.version ?? '—'} · 正式 {item.latestRelease?.version ?? '未发布'}
                      </span>
                      <time
                        dateTime={item.lastChangedAt}
                        title={formatAbsoluteTime(item.lastChangedAt)}
                      >
                        {formatRelativeTime(item.lastChangedAt)}
                      </time>
                    </div>
                    <DashboardPackageActions item={item} />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
