'use client';

import { Button } from '@daoyuan/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { MobileShellChrome, type MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';
import { Check, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';

import type {
  WorkshopAuthoringDashboardStageV1,
  WorkshopAuthoringDashboardV1,
} from '@/modules/authoring/domain';
import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';

import {
  DashboardCreateAction,
  DashboardCreateTopbarAction,
} from './DashboardCreateAction';
import { PlusIcon } from './DashboardIcons';
import {
  DashboardOverview,
  DASHBOARD_STAT_ITEMS,
  type DashboardStatFilter,
} from './DashboardOverview';
import {
  DashboardFilterMenu,
  SORT_COPY,
  TYPE_COPY,
  type DashboardSort,
  type DashboardStageFilter,
  type DashboardTypeFilter,
} from './DashboardFilterMenu';
import {
  DASHBOARD_STAGE_COPY,
  DASHBOARD_STAGE_OPTIONS,
} from './DashboardStatusProgress';
import { DashboardPackageRow } from './DashboardPackageRow';
import { createModPath } from '../routes';

// 与数据面契约一致，只轮询校验、提交落库、批准交接与发布中的瞬态阶段。
const TRANSIENT_STAGES: ReadonlySet<WorkshopAuthoringDashboardStageV1> = new Set([
  'validating',
  'approved',
  'publishing',
]);

/**
 * Transient stages are observed through the full dashboard read model, which
 * reloads every draft and pending Submission payload. Validation, review
 * handoff, and publication each take tens of seconds, so a 5-second cadence
 * re-fetched megabytes per stage transition without observing anything new.
 */
const TRANSIENT_STAGE_REFRESH_INTERVAL_MILLISECONDS = 30_000;

export function hasTransientDashboardStage(
  dashboard: WorkshopAuthoringDashboardV1,
): boolean {
  return dashboard.packages.some((item) => TRANSIENT_STAGES.has(item.stage));
}

export function authoringDashboardRefreshInterval(
  dashboard: WorkshopAuthoringDashboardV1 | undefined,
): number {
  return dashboard && hasTransientDashboardStage(dashboard)
    ? TRANSIENT_STAGE_REFRESH_INTERVAL_MILLISECONDS
    : 0;
}

export interface AuthoringDashboardProps {
  dashboard: WorkshopAuthoringDashboardV1;
  actionsDisabled?: boolean;
}

export function AuthoringDashboard({ dashboard, actionsDisabled = false }: AuthoringDashboardProps) {
  const [activeStat, setActiveStat] = useState<DashboardStatFilter | null>(null);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<DashboardStageFilter>('all');
  const [typeFilter, setTypeFilter] = useState<DashboardTypeFilter>('all');
  const [sort, setSort] = useState<DashboardSort>('updated');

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

  const hasPackages = dashboard.packages.length > 0;

  return (
    <div className="c-dashboard l-container l-stack" data-workshop-surface="workspace">
      <MobileShellChrome
        title="创作中心"
        leadingActions={(
          <DashboardCreateTopbarAction {...dashboard.permissions} disabled={actionsDisabled} />
        )}
        search={hasPackages ? {
          label: '搜索作品',
          value: search,
          onValueChange: setSearch,
          placeholder: '搜索作品名称、作品ID或作品编号',
        } : undefined}
        menu={hasPackages ? {
          label: '作品筛选、排序与设置',
          badgeCount: Number(stageFilter !== 'all') + Number(typeFilter !== 'all'),
          items: buildDashboardMenuItems({
            onClearFilters: () => {
              setStageFilter('all');
              setTypeFilter('all');
            },
            onSortChange: setSort,
            onStageChange: setStageFilter,
            onTypeChange: setTypeFilter,
            sort,
            stage: stageFilter,
            type: typeFilter,
          }),
        } : undefined}
      />
      <header className="c-page-head c-page-head--landing c-page-head--mobile-hidden c-dashboard__page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">创作中心</h1>
          <p className="c-page-head__description">
            管理你的 MOD 与 DLC：编辑草稿、跟踪审核进度、发布新版本。
          </p>
        </div>
        <div className="c-page-head__actions">
          <DashboardCreateAction {...dashboard.permissions} disabled={actionsDisabled} />
        </div>
      </header>

      <DashboardOverview
        activeStat={activeStat}
        dashboard={dashboard}
        onToggleStat={(stat) => setActiveStat((current) => (current === stat ? null : stat))}
      />

      {!hasPackages ? (
        <section className="c-dashboard-workspace" aria-label="作品列表">
          <div className="c-empty">
            <p className="c-empty__title">还没有作品</p>
            <p className="c-empty__description">
              创建的 MOD 或 DLC 会显示在这里，你可以随时编辑草稿并提交审核。
            </p>
            <div className="c-empty__action">
              {dashboard.permissions.canCreateMod ? (
                <Button asChild>
                  <WorkshopNavigationLink href={createModPath}>
                    创建第一个 MOD
                    <PlusIcon data-icon="inline-end" />
                  </WorkshopNavigationLink>
                </Button>
              ) : null}
              <Button asChild variant="outline">
                <WorkshopNavigationLink href="/workshop">
                  浏览公开目录
                </WorkshopNavigationLink>
              </Button>
            </div>
          </div>
        </section>
      ) : (
        <section className="c-dashboard-workspace" aria-label="作品列表">
          <div className="c-toolbar c-dashboard-toolbar">
            <InputGroup className="c-dashboard-search">
              <InputGroupInput
                type="search"
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
                placeholder="搜索作品名称、作品ID或作品编号"
                aria-label="搜索作品"
              />
              <InputGroupAddon align="inline-end">
                <DashboardFilterMenu
                  onClearFilters={() => {
                    setStageFilter('all');
                    setTypeFilter('all');
                  }}
                  onSortChange={setSort}
                  onStageChange={setStageFilter}
                  onTypeChange={setTypeFilter}
                  sort={sort}
                  stage={stageFilter}
                  type={typeFilter}
                />
              </InputGroupAddon>
            </InputGroup>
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
                <span>作品名称 / 作品编号</span>
                <span>当前状态</span>
                <span>正式版本</span>
                <span>更新时间</span>
                <span>操作</span>
              </div>
              {visiblePackages.map((item) => (
                <DashboardPackageRow actionsDisabled={actionsDisabled} item={item} key={item.packageRecordId} />
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

interface DashboardMenuItemsOptions {
  onClearFilters: () => void;
  onSortChange: (value: DashboardSort) => void;
  onStageChange: (value: DashboardStageFilter) => void;
  onTypeChange: (value: DashboardTypeFilter) => void;
  sort: DashboardSort;
  stage: DashboardStageFilter;
  type: DashboardTypeFilter;
}

function selectedTrailing(selected: boolean) {
  return selected ? <Check aria-hidden="true" /> : undefined;
}

/** 移动端折叠菜单条目:与桌面 DashboardFilterMenu 共享同一套文案与选项契约。 */
function buildDashboardMenuItems({
  onClearFilters,
  onSortChange,
  onStageChange,
  onTypeChange,
  sort,
  stage,
  type,
}: DashboardMenuItemsOptions): readonly MobileShellMenuItem[] {
  const activeFilterCount = Number(stage !== 'all') + Number(type !== 'all');

  return [
    { kind: 'label', key: 'type-label', label: '作品类型' },
    ...(['all', 'mod', 'dlc'] as const).map((value): MobileShellMenuItem => ({
      kind: 'action',
      key: `type-${value}`,
      label: TYPE_COPY[value],
      trailing: selectedTrailing(type === value),
      onSelect: () => onTypeChange(value),
    })),
    { kind: 'label', key: 'stage-label', label: '发布状态' },
    {
      kind: 'action',
      key: 'stage-all',
      label: '全部状态',
      trailing: selectedTrailing(stage === 'all'),
      onSelect: () => onStageChange('all'),
    },
    ...DASHBOARD_STAGE_OPTIONS.map((value): MobileShellMenuItem => ({
      kind: 'action',
      key: `stage-${value}`,
      label: DASHBOARD_STAGE_COPY[value],
      trailing: selectedTrailing(stage === value),
      onSelect: () => onStageChange(value),
    })),
    { kind: 'label', key: 'sort-label', label: '排序方式' },
    ...(['updated', 'name'] as const).map((value): MobileShellMenuItem => ({
      kind: 'action',
      key: `sort-${value}`,
      label: SORT_COPY[value],
      trailing: selectedTrailing(sort === value),
      onSelect: () => onSortChange(value),
    })),
    { kind: 'separator', key: 'reset-separator' },
    {
      kind: 'action',
      key: 'reset-filters',
      label: '重置条件',
      icon: RotateCcw,
      disabled: activeFilterCount === 0,
      onSelect: onClearFilters,
    },
  ];
}
