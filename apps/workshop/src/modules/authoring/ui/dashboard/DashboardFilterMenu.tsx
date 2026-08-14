'use client';

import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { InputGroupButton } from '@daoyuan/ui/input-group';
import { SlidersHorizontal } from 'lucide-react';

import type { WorkshopAuthoringDashboardStageV1 } from '@/modules/authoring/domain';

import {
  DASHBOARD_STAGE_COPY,
  DASHBOARD_STAGE_OPTIONS,
} from './DashboardStatusProgress';

export type DashboardStageFilter = 'all' | WorkshopAuthoringDashboardStageV1;
export type DashboardTypeFilter = 'all' | 'mod' | 'dlc';
export type DashboardSort = 'updated' | 'name';

interface DashboardFilterMenuProps {
  onClearFilters: () => void;
  onSortChange: (value: DashboardSort) => void;
  onStageChange: (value: DashboardStageFilter) => void;
  onTypeChange: (value: DashboardTypeFilter) => void;
  sort: DashboardSort;
  stage: DashboardStageFilter;
  type: DashboardTypeFilter;
}

export const TYPE_COPY: Readonly<Record<DashboardTypeFilter, string>> = {
  all: '全部类型',
  mod: 'MOD',
  dlc: '官方 DLC',
};

export const SORT_COPY: Readonly<Record<DashboardSort, string>> = {
  updated: '最近更新',
  name: '按名称',
};

function keepMenuOpen(event: Event) {
  event.preventDefault();
}

export function DashboardFilterMenu({
  onClearFilters,
  onSortChange,
  onStageChange,
  onTypeChange,
  sort,
  stage,
  type,
}: DashboardFilterMenuProps) {
  const activeFilterCount = Number(stage !== 'all') + Number(type !== 'all');
  const summary = [
    TYPE_COPY[type],
    stage === 'all' ? '全部状态' : DASHBOARD_STAGE_COPY[stage],
    SORT_COPY[sort],
  ].join(' / ');

  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger asChild>
        <InputGroupButton
          aria-label={`筛选与排序，${summary}`}
          className="c-dashboard-filter-trigger"
          size="icon-sm"
          title={`筛选与排序，${summary}`}
        >
          <SlidersHorizontal aria-hidden="true" />
          {activeFilterCount > 0 ? (
            <span className="c-dashboard-filter-trigger__count" aria-hidden="true">
              {activeFilterCount}
            </span>
          ) : null}
        </InputGroupButton>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align="end"
          aria-label="筛选与排序"
          className="c-dashboard-filter-panel"
          collisionPadding={12}
          sideOffset={6}
        >
          <DropdownMenuPrimitive.Group className="c-dashboard-filter-panel__section">
            <DropdownMenuPrimitive.Label className="c-dashboard-filter-panel__label">
              作品类型
            </DropdownMenuPrimitive.Label>
            <DropdownMenuPrimitive.RadioGroup
              className="c-dashboard-filter-panel__options c-dashboard-filter-panel__options--type"
              onValueChange={(value) => onTypeChange(value as DashboardTypeFilter)}
              value={type}
            >
              {(['all', 'mod', 'dlc'] as const).map((value) => (
                <DropdownMenuPrimitive.RadioItem
                  className="c-dashboard-filter-option"
                  key={value}
                  onSelect={keepMenuOpen}
                  value={value}
                >
                  {TYPE_COPY[value]}
                </DropdownMenuPrimitive.RadioItem>
              ))}
            </DropdownMenuPrimitive.RadioGroup>
          </DropdownMenuPrimitive.Group>

          <DropdownMenuPrimitive.Group className="c-dashboard-filter-panel__section">
            <DropdownMenuPrimitive.Label className="c-dashboard-filter-panel__label">
              发布状态
            </DropdownMenuPrimitive.Label>
            <DropdownMenuPrimitive.RadioGroup
              className="c-dashboard-filter-panel__options c-dashboard-filter-panel__options--stage"
              onValueChange={(value) => onStageChange(value as DashboardStageFilter)}
              value={stage}
            >
              <DropdownMenuPrimitive.RadioItem
                className="c-dashboard-filter-option"
                onSelect={keepMenuOpen}
                value="all"
              >
                全部状态
              </DropdownMenuPrimitive.RadioItem>
              {DASHBOARD_STAGE_OPTIONS.map((value) => (
                <DropdownMenuPrimitive.RadioItem
                  className="c-dashboard-filter-option"
                  key={value}
                  onSelect={keepMenuOpen}
                  value={value}
                >
                  {DASHBOARD_STAGE_COPY[value]}
                </DropdownMenuPrimitive.RadioItem>
              ))}
            </DropdownMenuPrimitive.RadioGroup>
          </DropdownMenuPrimitive.Group>

          <DropdownMenuPrimitive.Group className="c-dashboard-filter-panel__section">
            <DropdownMenuPrimitive.Label className="c-dashboard-filter-panel__label">
              排序方式
            </DropdownMenuPrimitive.Label>
            <DropdownMenuPrimitive.RadioGroup
              className="c-dashboard-filter-panel__options c-dashboard-filter-panel__options--sort"
              onValueChange={(value) => onSortChange(value as DashboardSort)}
              value={sort}
            >
              {(['updated', 'name'] as const).map((value) => (
                <DropdownMenuPrimitive.RadioItem
                  className="c-dashboard-filter-option"
                  key={value}
                  onSelect={keepMenuOpen}
                  value={value}
                >
                  {SORT_COPY[value]}
                </DropdownMenuPrimitive.RadioItem>
              ))}
            </DropdownMenuPrimitive.RadioGroup>
          </DropdownMenuPrimitive.Group>

          <DropdownMenuPrimitive.Separator className="c-dashboard-filter-panel__separator" />
          <div className="c-dashboard-filter-panel__footer">
            <DropdownMenuPrimitive.Item
              className="c-dashboard-filter-panel__action"
              disabled={activeFilterCount === 0}
              onSelect={(event) => {
                event.preventDefault();
                onClearFilters();
              }}
            >
              重置条件
            </DropdownMenuPrimitive.Item>
            <DropdownMenuPrimitive.Item className="c-dashboard-filter-panel__action c-dashboard-filter-panel__action--done">
              完成
            </DropdownMenuPrimitive.Item>
          </div>
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
