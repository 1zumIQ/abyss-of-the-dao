'use client';

import { Button } from '@daoyuan/ui/button';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

import type {
  WorkshopAuthoringDashboardStageV1,
  WorkshopAuthoringDashboardV1,
} from '@/modules/authoring/domain';

import {
  PlusIcon,
} from './DashboardIcons';
import {
  DashboardOverview,
  DASHBOARD_STAT_ITEMS,
  type DashboardStatFilter,
} from './DashboardOverview';
import { DashboardPackageRow } from './DashboardPackageRow';
import {
  DASHBOARD_STAGE_COPY,
  DASHBOARD_STAGE_OPTIONS,
} from './DashboardStatusProgress';
import { createDlcPath, createModPath } from '../routes';

// 审核/发布流水线仍处于瞬态、值得轮询刷新的阶段;等待人工审核不算瞬态。
const TRANSIENT_STAGES: ReadonlySet<WorkshopAuthoringDashboardStageV1> = new Set([
  'validating',
  'submitted',
  'approved',
  'publishing',
]);

export interface AuthoringDashboardProps {
  dashboard: WorkshopAuthoringDashboardV1;
}

export function AuthoringDashboard({ dashboard }: AuthoringDashboardProps) {
  const router = useRouter();
  const [activeStat, setActiveStat] = useState<DashboardStatFilter | null>(null);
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

  const statFilter = DASHBOARD_STAT_ITEMS.find((item) => item.key === activeStat) ?? null;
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
    <div className="c-dashboard l-container l-stack" data-workshop-surface="workspace">
      <header className="c-page-head c-dashboard__page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">创作中心</h1>
          <p className="c-page-head__description">
            管理你的 MOD 与 DLC：编辑草稿、跟踪审核进度、发布新版本。
          </p>
        </div>
        <div className="c-page-head__actions">
          {dashboard.permissions.canCreateMod ? (
            <Button asChild>
              <Link href={createModPath}>
                创建 MOD
                <PlusIcon data-icon="inline-end" />
              </Link>
            </Button>
          ) : null}
          {dashboard.permissions.canCreateDlc ? (
            <Button asChild variant="outline">
              <Link href={createDlcPath}>创建官方 DLC</Link>
            </Button>
          ) : null}
        </div>
      </header>

      <DashboardOverview
        activeStat={activeStat}
        dashboard={dashboard}
        onToggleStat={(stat) => setActiveStat((current) => (current === stat ? null : stat))}
      />

      {dashboard.packages.length === 0 ? (
        <section className="c-dashboard-workspace" aria-label="作品列表">
          <div className="c-empty">
            <p className="c-empty__title">还没有作品</p>
            <p className="c-empty__description">
              创建的 MOD 或 DLC 会显示在这里，你可以随时编辑草稿并提交审核。
            </p>
            <div className="c-empty__action">
              {dashboard.permissions.canCreateMod ? (
                <Button asChild>
                  <Link href={createModPath}>
                    创建第一个 MOD
                    <PlusIcon data-icon="inline-end" />
                  </Link>
                </Button>
              ) : null}
              <Button asChild variant="outline">
                <Link href="/workshop">浏览公开目录</Link>
              </Button>
            </div>
          </div>
        </section>
      ) : (
        <section className="c-dashboard-workspace" aria-label="作品列表">
          <div className="c-toolbar c-dashboard-toolbar">
            <Input
              className="c-dashboard-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              placeholder="搜索名称或 ID"
              aria-label="搜索作品"
            />
            <NativeSelect
              size="sm"
              value={stageFilter}
              onChange={(event) => setStageFilter(
                event.currentTarget.value as 'all' | WorkshopAuthoringDashboardStageV1,
              )}
              aria-label="按状态筛选"
            >
              <NativeSelectOption value="all">全部状态</NativeSelectOption>
              {DASHBOARD_STAGE_OPTIONS.map((stage) => (
                <NativeSelectOption key={stage} value={stage}>
                  {DASHBOARD_STAGE_COPY[stage]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <NativeSelect
              size="sm"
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
              size="sm"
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
            <div className="c-dashboard-table">
              <div className="c-dashboard-table__head" aria-hidden="true">
                <span>作品 / ID</span>
                <span>状态进度</span>
                <span>版本 / 发布</span>
                <span>最近更新</span>
                <span>操作</span>
              </div>
              {visiblePackages.map((item) => (
                <DashboardPackageRow item={item} key={item.packageRecordId} />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
