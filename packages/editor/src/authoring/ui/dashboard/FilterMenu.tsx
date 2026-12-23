'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { InputGroupButton } from '@daoyuan/ui/input-group';
import { SlidersHorizontal } from 'lucide-react';

import { workshopAuthoringDashboardStageSchemaV1 } from '@daoyuan/editor/authoring/domain';
import {
  AUTHORING_DASHBOARD_SORTS,
  AUTHORING_DASHBOARD_TYPE_FILTERS,
  type WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';

import { getDashboardStageCopy } from './StatusProgress';

export type DashboardStageFilter = WorkshopAuthoringDashboardQueryV1['stage'];
export type DashboardTypeFilter = WorkshopAuthoringDashboardQueryV1['type'];
export type DashboardSort = WorkshopAuthoringDashboardQueryV1['sort'];

export interface DashboardFilterMenuProps {
  /** Selected filters, the overview stat included; Reset clears them all. */
  activeFilterCount: number;
  onClearFilters: () => void;
  onSortChange: (value: DashboardSort) => void;
  onStageChange: (value: DashboardStageFilter) => void;
  onTypeChange: (value: DashboardTypeFilter) => void;
  sort: DashboardSort;
  stage: DashboardStageFilter;
  type: DashboardTypeFilter;
}

export function getTypeCopy(locale: Locale = DEFAULT_LOCALE): Readonly<Record<DashboardTypeFilter, string>> {
  return {
  all: translate(messages, locale, "typeCopy.allTypes"),
  mod: 'MOD',
  dlc: translate(messages, locale, "dashboardpackagerow.officialDlc"),
};
}

export function getSortCopy(locale: Locale = DEFAULT_LOCALE): Readonly<Record<DashboardSort, string>> {
  return {
  updated: translate(messages, locale, "sortCopy.recentlyUpdated"),
  name: translate(messages, locale, "sortCopy.byName"),
};
}

function keepMenuOpen(event: Event) {
  event.preventDefault();
}

export function FilterMenu({
  activeFilterCount,
  onClearFilters,
  onSortChange,
  onStageChange,
  onTypeChange,
  sort,
  stage,
  type,
}: DashboardFilterMenuProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const summary = [
    getTypeCopy(locale)[type],
    stage === 'all' ? translateCopy("dashboardfiltermenu.allStatuses") : getDashboardStageCopy(locale)[stage],
    getSortCopy(locale)[sort],
  ].join(' / ');

  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger asChild>
        <InputGroupButton
          aria-label={translateCopy("dashboardfiltermenu.filtersAndSorting", { value1: String(summary) })}
          className="c-dashboard-filter-trigger"
          size="icon-sm"
          title={translateCopy("dashboardfiltermenu.filtersAndSorting", { value1: String(summary) })}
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
          aria-label={translateCopy("filtersAndSorting2")}
          className="c-dashboard-filter-panel"
          collisionPadding={12}
          sideOffset={6}
        >
          <DropdownMenuPrimitive.Group className="c-dashboard-filter-panel__section">
            <DropdownMenuPrimitive.Label className="c-dashboard-filter-panel__label">
              {translateCopy("dashboardfiltermenu.packageType")}</DropdownMenuPrimitive.Label>
            <DropdownMenuPrimitive.RadioGroup
              className="c-dashboard-filter-panel__options c-dashboard-filter-panel__options--type"
              onValueChange={(value) => onTypeChange(value as DashboardTypeFilter)}
              value={type}
            >
              {AUTHORING_DASHBOARD_TYPE_FILTERS.map((value) => (
                <DropdownMenuPrimitive.RadioItem
                  className="c-dashboard-filter-option"
                  key={value}
                  onSelect={keepMenuOpen}
                  value={value}
                >
                  {getTypeCopy(locale)[value]}
                </DropdownMenuPrimitive.RadioItem>
              ))}
            </DropdownMenuPrimitive.RadioGroup>
          </DropdownMenuPrimitive.Group>

          <DropdownMenuPrimitive.Group className="c-dashboard-filter-panel__section">
            <DropdownMenuPrimitive.Label className="c-dashboard-filter-panel__label">
              {translateCopy("dashboardfiltermenu.publicationStatus")}</DropdownMenuPrimitive.Label>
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
                {translateCopy("dashboardfiltermenu.allStatuses")}</DropdownMenuPrimitive.RadioItem>
              {workshopAuthoringDashboardStageSchemaV1.options.map((value) => (
                <DropdownMenuPrimitive.RadioItem
                  className="c-dashboard-filter-option"
                  key={value}
                  onSelect={keepMenuOpen}
                  value={value}
                >
                  {getDashboardStageCopy(locale)[value]}
                </DropdownMenuPrimitive.RadioItem>
              ))}
            </DropdownMenuPrimitive.RadioGroup>
          </DropdownMenuPrimitive.Group>

          <DropdownMenuPrimitive.Group className="c-dashboard-filter-panel__section">
            <DropdownMenuPrimitive.Label className="c-dashboard-filter-panel__label">
              {translateCopy("dashboardfiltermenu.sortBy")}</DropdownMenuPrimitive.Label>
            <DropdownMenuPrimitive.RadioGroup
              className="c-dashboard-filter-panel__options c-dashboard-filter-panel__options--sort"
              onValueChange={(value) => onSortChange(value as DashboardSort)}
              value={sort}
            >
              {AUTHORING_DASHBOARD_SORTS.map((value) => (
                <DropdownMenuPrimitive.RadioItem
                  className="c-dashboard-filter-option"
                  key={value}
                  onSelect={keepMenuOpen}
                  value={value}
                >
                  {getSortCopy(locale)[value]}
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
              {translateCopy("dashboardfiltermenu.resetConditions")}</DropdownMenuPrimitive.Item>
            <DropdownMenuPrimitive.Item className="c-dashboard-filter-panel__action c-dashboard-filter-panel__action--done">
              {translateCopy("dashboardfiltermenu.done")}</DropdownMenuPrimitive.Item>
          </div>
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
