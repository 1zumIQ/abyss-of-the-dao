'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';

import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/dashboard/messages';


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
import { getDashboardStatItems, DashboardOverview, type DashboardStatFilter } from './DashboardOverview';
import { getSortCopy, getTypeCopy, DashboardFilterMenu, type DashboardSort, type DashboardStageFilter, type DashboardTypeFilter } from './DashboardFilterMenu';
import { getDashboardStageCopy, DASHBOARD_STAGE_OPTIONS } from './DashboardStatusProgress';
import { DashboardPackageRow } from './DashboardPackageRow';
import { createModPath } from '../routes';

// Poll only transient validation, submission persistence, approval handoff, and publication stages, matching the read model.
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
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const [activeStat, setActiveStat] = useState<DashboardStatFilter | null>(null);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<DashboardStageFilter>('all');
  const [typeFilter, setTypeFilter] = useState<DashboardTypeFilter>('all');
  const [sort, setSort] = useState<DashboardSort>('updated');

  const statFilter = getDashboardStatItems(locale).find((item) => item.key === activeStat) ?? null;
  const visiblePackages = useMemo(() => {
    const query = search.normalize('NFC').trim().toLowerCase();
    let rows = dashboard.packages;
    // Hide removed packages by default; show them only when the Removed filter is selected.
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
        title={translateCopy("authoringdashboard.creationCenter")}
        leadingActions={(
          <DashboardCreateTopbarAction {...dashboard.permissions} disabled={actionsDisabled} />
        )}
        search={hasPackages ? {
          label: translateCopy("authoringdashboard.searchWorks"),
          value: search,
          onValueChange: setSearch,
          placeholder: translateCopy("authoringdashboard.searchWorkNamesPackageIdsOrPackageIdentifiers"),
        } : undefined}
        menu={hasPackages ? {
          label: translateCopy("authoringdashboard.workFiltersSortingAndSettings"),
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
          }, locale),
        } : undefined}
      />
      <header className="c-page-head c-page-head--landing c-page-head--mobile-hidden c-dashboard__page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">{translateCopy("authoringdashboard.creationCenter")}</h1>
          <p className="c-page-head__description">
            {translateCopy("authoringdashboard.manageYourModsAndDlcEditDraftsTrackReviews")}</p>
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
        <section className="c-dashboard-workspace" aria-label={translateCopy("authoringdashboard.works")}>
          <div className="c-empty">
            <p className="c-empty__title">{translateCopy("authoringdashboard.noWorksYet")}</p>
            <p className="c-empty__description">
              {translateCopy("authoringdashboard.yourModsAndDlcWillAppearHereEditDrafts")}</p>
            <div className="c-empty__action">
              {dashboard.permissions.canCreateMod ? (
                <Button asChild>
                  <WorkshopNavigationLink href={createModPath}>
                    {translateCopy("authoringdashboard.createYourFirstMod")}<PlusIcon data-icon="inline-end" />
                  </WorkshopNavigationLink>
                </Button>
              ) : null}
              <Button asChild variant="outline">
                <WorkshopNavigationLink href={publicPageRoute('/workshop')}>
                  {translateCopy("authoringdashboard.browsePublicDirectory")}</WorkshopNavigationLink>
              </Button>
            </div>
          </div>
        </section>
      ) : (
        <section className="c-dashboard-workspace" aria-label={translateCopy("authoringdashboard.works")}>
          <div className="c-toolbar c-dashboard-toolbar">
            <InputGroup className="c-dashboard-search">
              <InputGroupInput
                type="search"
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
                placeholder={translateCopy("authoringdashboard.searchWorkNamesPackageIdsOrPackageIdentifiers")}
                aria-label={translateCopy("authoringdashboard.searchWorks")}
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
                  <p className="c-empty__title">{translateCopy("authoringdashboard.noMatchingWorks")}</p>
                  <p className="c-empty__description">
                    {translateCopy("authoringdashboard.adjustYourSearchOrFiltersOrClearAllConditions")}</p>
                  <div className="c-empty__action">
                    <Button type="button" variant="outline" onClick={clearFilters}>
                      {translateCopy("authoringdashboard.clearFilters")}</Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="c-empty__title">{translateCopy("authoringdashboard.noVisibleWorks")}</p>
                  <p className="c-empty__description">
                    {translateCopy("authoringdashboard.allYourWorksHaveBeenRemovedSelectRemovedIn")}</p>
                </>
              )}
            </div>
          ) : (
            <div className="c-dashboard-table">
              <div className="c-dashboard-table__head" aria-hidden="true">
                <span>{translateCopy("authoringdashboard.workNamePackageIdentifier")}</span>
                <span>{translateCopy("authoringdashboard.currentStatus")}</span>
                <span>{translateCopy("authoringdashboard.publishedVersion")}</span>
                <span>{translateCopy("authoringdashboard.updated")}</span>
                <span>{translateCopy("authoringdashboard.actions")}</span>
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

/** Mobile collapsed-menu items share copy and option contracts with the desktop DashboardFilterMenu. */
function buildDashboardMenuItems({
  onClearFilters,
  onSortChange,
  onStageChange,
  onTypeChange,
  sort,
  stage,
  type,
}: DashboardMenuItemsOptions, locale: Locale = DEFAULT_LOCALE): readonly MobileShellMenuItem[] {
  const activeFilterCount = Number(stage !== 'all') + Number(type !== 'all');

  return [
    { kind: 'label', key: 'type-label', label: translate(messages, locale, "dashboardfiltermenu.packageType") },
    ...(['all', 'mod', 'dlc'] as const).map((value): MobileShellMenuItem => ({
      kind: 'action',
      key: `type-${value}`,
      label: getTypeCopy(locale)[value],
      trailing: selectedTrailing(type === value),
      onSelect: () => onTypeChange(value),
    })),
    { kind: 'label', key: 'stage-label', label: translate(messages, locale, "dashboardfiltermenu.publicationStatus") },
    {
      kind: 'action',
      key: 'stage-all',
      label: translate(messages, locale, "dashboardfiltermenu.allStatuses"),
      trailing: selectedTrailing(stage === 'all'),
      onSelect: () => onStageChange('all'),
    },
    ...DASHBOARD_STAGE_OPTIONS.map((value): MobileShellMenuItem => ({
      kind: 'action',
      key: `stage-${value}`,
      label: getDashboardStageCopy(locale)[value],
      trailing: selectedTrailing(stage === value),
      onSelect: () => onStageChange(value),
    })),
    { kind: 'label', key: 'sort-label', label: translate(messages, locale, "dashboardfiltermenu.sortBy") },
    ...(['updated', 'name'] as const).map((value): MobileShellMenuItem => ({
      kind: 'action',
      key: `sort-${value}`,
      label: getSortCopy(locale)[value],
      trailing: selectedTrailing(sort === value),
      onSelect: () => onSortChange(value),
    })),
    { kind: 'separator', key: 'reset-separator' },
    {
      kind: 'action',
      key: 'reset-filters',
      label: translate(messages, locale, "dashboardfiltermenu.resetConditions"),
      icon: RotateCcw,
      disabled: activeFilterCount === 0,
      onSelect: onClearFilters,
    },
  ];
}
