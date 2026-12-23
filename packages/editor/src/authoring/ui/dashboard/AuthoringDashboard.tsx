'use client';

import { publicPageRoute } from '@daoyuan/workshop-client/navigation';

import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { MobileShellChrome, MobileShellFilterMenuActions } from '@daoyuan/ui/mobile-shell';
import { useAppRouterWindowVirtualizer } from '@daoyuan/ui/window-virtualizer';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';

import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';

import type {
  WorkshopAuthoringDashboardPackageV1,
  WorkshopAuthoringDashboardStageV1,
  WorkshopAuthoringDashboardV1,
} from '@daoyuan/editor/authoring/domain';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type {
  AuthoringDashboardStat,
  WorkshopAuthoringDashboardPageV1,
  WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';
import { PageIntro } from '@daoyuan/workshop-client/static-ui';
import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';

import {
  CreateAction,
  CreateDockAction,
} from './CreateAction';
import { PlusIcon } from './Icons';
import { Overview } from './Overview';
import { FilterMenu } from './FilterMenu';
import { MobileFilterDrawer } from './MobileFilterDrawer';
import { PackageRow } from './PackageRow';
import { formatRelativeTime } from '@daoyuan/release-presentation/domain/format-time';
import { activeDashboardFilterCount, CLEARED_DASHBOARD_FILTERS, updateDashboardQuery } from './query-update';
import { createModPath } from '../routes';

// Poll only transient validation, submission persistence, approval handoff, and publication stages, matching the read model.
const TRANSIENT_STAGES: ReadonlySet<WorkshopAuthoringDashboardStageV1> = new Set([
  'validating',
  'approved',
  'publishing',
]);

/**
 * Transient stages are observed through the current server page. Validation,
 * review handoff, and publication each take tens of seconds, so a 5-second
 * cadence would refetch the same page repeatedly without observing much new.
 */
const TRANSIENT_STAGE_REFRESH_INTERVAL_MILLISECONDS = 30_000;
const SEARCH_DEBOUNCE = '250 millis';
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
  /** The session's creation permissions and usage. */
  dashboard: Pick<WorkshopAuthoringDashboardV1, 'permissions' | 'usage'>;
  /** The ownership scope's counts, or null while another scope loads. */
  counts: WorkshopAuthoringDashboardPageV1['counts'] | null;
  /** The query's rows and filtered total, or null while they load. */
  list: Readonly<{
    packages: readonly WorkshopAuthoringDashboardPackageV1[];
    totalCount: number;
  }> | null;
  actionsDisabled?: boolean;
  query: WorkshopAuthoringDashboardQueryV1;
  onQueryChange: (next: WorkshopAuthoringDashboardQueryV1) => void;
}

const NO_PACKAGES: readonly WorkshopAuthoringDashboardPackageV1[] = [];

export function AuthoringDashboard({
  dashboard,
  counts,
  list,
  actionsDisabled = false,
  query,
  onQueryChange,
}: AuthoringDashboardProps) {
  const packages = list?.packages ?? NO_PACKAGES;
  const totalCount = list?.totalCount ?? 0;
  const isLoading = list === null;
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  // Each render reads the clock once, so a retained row's relative time stays current.
  const now = new Date(useEffectRunner().runSync(Clock.currentTimeMillis));
  const [searchInput, setSearchInput] = useState(query.query);
  const updateQuery = useCallback((update: Partial<WorkshopAuthoringDashboardQueryV1>) => {
    onQueryChange(updateDashboardQuery(query, update));
  }, [onQueryChange, query]);
  useEffect(() => setSearchInput(query.query), [query.query]);
  // Typing restarts the wait; the query follows once the text has been quiet.
  useScopedEffect(() => {
    if (searchInput === query.query) return Effect.void;
    return Effect.sleep(SEARCH_DEBOUNCE).pipe(Effect.andThen(Effect.sync(() => updateQuery({ query: searchInput }))));
  }, [query.query, searchInput, updateQuery]);
  const activeStat = query.stat === 'all' ? null : query.stat;
  const search = query.query;
  const stageFilter = query.stage;
  const typeFilter = query.type;
  const sort = query.sort;
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const filterReturnFocusRef = useRef<(() => void) | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const rowVirtualizer = useAppRouterWindowVirtualizer<HTMLDivElement>({
    count: packages.length,
    estimateSize: () => 112,
    getItemKey: (index) => packages[index]?.packageRecordId ?? index,
    overscan: 6,
    scrollMargin,
  });
  const virtualRows = rowVirtualizer.virtualItems;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const next = list.getBoundingClientRect().top + window.scrollY;
      setScrollMargin(next);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(list);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [packages.length]);

  const activeFilterCount = activeDashboardFilterCount(query);
  const hasActiveFilter = activeFilterCount > 0
    || search.trim().length > 0
    || query.ownership !== 'mine';

  function clearFilters() {
    setSearchInput('');
    updateQuery({ ownership: 'mine', query: '', ...CLEARED_DASHBOARD_FILTERS });
  }

  const { canCreateDlc, canCreateMod } = dashboard.permissions;
  const adminDashboard = canCreateDlc;
  // As the server allows it: an author deletes their own works while they may still edit them.
  // Creating and editing MODs share one role set, and DLC management covers both.
  const canDeleteOwn = (type: WorkshopPackageType) => (
    query.ownership === 'mine' && (type === 'dlc' ? canCreateDlc : canCreateMod)
  );
  const hasPackages = packages.length > 0 || totalCount > 0 || adminDashboard || hasActiveFilter || isLoading;
  const clearMenuFilters = useCallback(() => updateQuery(CLEARED_DASHBOARD_FILTERS), [updateQuery]);
  const toggleStat = useCallback((stat: AuthoringDashboardStat) => {
    updateQuery({ stat: query.stat === stat ? 'all' : stat });
  }, [query.stat, updateQuery]);
  const mobileSearch = useMemo(() => hasPackages ? {
    label: translateCopy("authoringdashboard.searchWorks"),
    value: searchInput,
    onValueChange: setSearchInput,
    placeholder: translateCopy("authoringdashboard.searchWorkNamesPackageIdsOrPackageIdentifiers"),
  } : undefined, [hasPackages, searchInput, translateCopy]);
  const mobileMenu = useMemo(() => hasPackages ? {
    label: translateCopy("authoringdashboard.workFiltersSortingAndSettings"),
    badgeCount: activeFilterCount,
    items: [{
      kind: 'custom' as const,
      key: 'filters',
      content: (
        <MobileShellFilterMenuActions
          activeFilterCount={activeFilterCount}
          ariaLabel={translateCopy("filtersAndSorting2")}
          resetLabel={translateCopy("dashboardfiltermenu.resetConditions")}
          resetDisabled={activeFilterCount === 0}
          onOpenFilters={(restoreMenuTriggerFocus) => {
            filterReturnFocusRef.current = restoreMenuTriggerFocus;
            setMobileFiltersOpen(true);
          }}
          onResetFilters={clearMenuFilters}
        />
      ),
    }],
  } : undefined, [activeFilterCount, clearMenuFilters, hasPackages, translateCopy]);

  return (
    <div className="c-dashboard l-container l-page" data-workshop-surface="workspace">
      <MobileShellChrome
        title={translateCopy("authoringdashboard.creationCenter")}
        search={mobileSearch}
        menu={mobileMenu}
      />
      <CreateDockAction canCreateDlc={canCreateDlc} canCreateMod={canCreateMod} disabled={actionsDisabled} />
      <MobileFilterDrawer
        open={mobileFiltersOpen}
        onOpenChange={setMobileFiltersOpen}
        onReturnFocus={() => {
          filterReturnFocusRef.current?.();
          filterReturnFocusRef.current = null;
        }}
        activeFilterCount={activeFilterCount}
        onClearFilters={clearMenuFilters}
        onSortChange={(value) => updateQuery({ sort: value })}
        onStageChange={(value) => updateQuery({ stage: value })}
        onTypeChange={(value) => updateQuery({ type: value })}
        sort={sort}
        stage={stageFilter}
        type={typeFilter}
        resultCount={list?.totalCount ?? null}
      />
      <PageIntro
        landing
        mobileHidden
        title={translateCopy("authoringdashboard.creationCenter")}
        description={translateCopy(adminDashboard
          ? "authoringdashboard.manageAllModsAndDlcAsAdministrator"
          : "authoringdashboard.manageYourModsAndDlcEditDraftsTrackReviews")}
        actions={<>
          <CreateAction {...dashboard.permissions} disabled={actionsDisabled} />
          {adminDashboard ? <Button asChild variant="outline">
            <NavigationLink href="/workshop/admin/packages">
              {translateCopy("authoringdashboard.contentManagement")}
            </NavigationLink>
          </Button> : null}
        </>}
      />

      <Overview
        activeStat={activeStat}
        counts={counts}
        usage={dashboard.usage}
        onToggleStat={toggleStat}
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
                  <NavigationLink href={createModPath}>
                    {translateCopy("authoringdashboard.createYourFirstMod")}<PlusIcon data-icon="inline-end" />
                  </NavigationLink>
                </Button>
              ) : null}
              <Button asChild variant="outline">
                <NavigationLink href={publicPageRoute('/workshop')}>
                  {translateCopy("authoringdashboard.browsePublicDirectory")}</NavigationLink>
              </Button>
            </div>
          </div>
        </section>
      ) : (
        <section className="c-dashboard-workspace" aria-label={translateCopy("authoringdashboard.works")}>
          <div className={`c-toolbar c-dashboard-toolbar${adminDashboard ? ' c-dashboard-toolbar--scope' : ''}`}>
            {adminDashboard ? (
              <div className="c-segmented c-dashboard-scope" role="group" aria-label={translateCopy("authoringdashboard.contentScope")}>
                <button type="button" className="c-segmented__item"
                  aria-pressed={query.ownership === 'mine'} onClick={() => updateQuery({ ownership: 'mine' })}>
                  {translateCopy("authoringdashboard.myWorks")}
                </button>
                <button type="button" className="c-segmented__item"
                  aria-pressed={query.ownership === 'others'} onClick={() => updateQuery({ ownership: 'others' })}>
                  {translateCopy("authoringdashboard.otherAuthors")}
                </button>
              </div>
            ) : null}
            <InputGroup className="c-dashboard-search">
              <InputGroupInput
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.currentTarget.value)}
                placeholder={translateCopy("authoringdashboard.searchWorkNamesPackageIdsOrPackageIdentifiers")}
                aria-label={translateCopy("authoringdashboard.searchWorks")}
              />
              <InputGroupAddon align="inline-end">
                <FilterMenu
                  activeFilterCount={activeFilterCount}
                  onClearFilters={clearMenuFilters}
                  onSortChange={(value) => updateQuery({ sort: value })}
                  onStageChange={(value) => updateQuery({ stage: value })}
                  onTypeChange={(value) => updateQuery({ type: value })}
                  sort={sort}
                  stage={stageFilter}
                  type={typeFilter}
                />
              </InputGroupAddon>
            </InputGroup>
          </div>
          <div className="c-dashboard-table" aria-busy={isLoading}>
            {packages.length === 0 ? (
              <div className="c-empty" key="empty">
                {isLoading ? (
                  <p role="status">{translateCopy("authoringdashboarddata.loadingYourWorks")}</p>
                ) : hasActiveFilter ? (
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
              <div className="c-dashboard-table__head" aria-hidden="true" key="head">
                <span>{translateCopy("authoringdashboard.workNamePackageIdentifier")}</span>
                <span>{translateCopy("authoringdashboard.currentStatus")}</span>
                <span>{translateCopy("authoringdashboard.publishedVersion")}</span>
                <span>{translateCopy("authoringdashboard.updated")}</span>
                <span>{translateCopy("authoringdashboard.actions")}</span>
              </div>
            )}
            <div
              ref={listRef}
              className={rowVirtualizer.isActive
                ? 'c-dashboard-virtual'
                : 'c-dashboard-virtual c-dashboard-virtual--static'}
              style={rowVirtualizer.isActive ? { height: rowVirtualizer.totalSize } : undefined}
            >
              {rowVirtualizer.isActive ? virtualRows.map((entry) => {
                const item = packages[entry.index];
                if (!item) return null;
                return <div key={entry.key} ref={rowVirtualizer.virtualizer.measureElement}
                  data-index={entry.index} className="c-dashboard-virtual__row"
                  style={{ transform: `translateY(${entry.start - scrollMargin}px)` }}>
                  <PackageRow
                    actionsDisabled={actionsDisabled}
                    item={item}
                    relativeTime={formatRelativeTime(item.lastChangedAt, now, locale)}
                    canDelete={canDeleteOwn(item.packageType)}
                  />
                </div>;
              }) : packages.map((item) => (
              <PackageRow actionsDisabled={actionsDisabled} item={item} key={item.packageRecordId}
                relativeTime={formatRelativeTime(item.lastChangedAt, now, locale)}
                canDelete={canDeleteOwn(item.packageType)} />
            ))}
            </div>
            {totalCount > 0 ? <nav className="c-dashboard-pagination" aria-label={translateCopy("authoringdashboard.workPages")}>
              <Button type="button" variant="outline" disabled={query.offset === 0}
                onClick={() => {
                  listRef.current?.scrollIntoView({ block: 'start' });
                  onQueryChange({ ...query, offset: Math.max(0, query.offset - query.limit) });
                }}>
                {translateCopy("authoringdashboard.previousPage")}
              </Button>
              <span aria-live="polite">{translateCopy("authoringdashboard.pageCount", {
                value1: String(Math.floor(query.offset / query.limit) + 1),
                value2: String(Math.max(1, Math.ceil(totalCount / query.limit))),
              })}</span>
              <Button type="button" variant="outline"
                disabled={query.offset + query.limit >= totalCount}
                onClick={() => {
                  listRef.current?.scrollIntoView({ block: 'start' });
                  onQueryChange({ ...query, offset: query.offset + query.limit });
                }}>
                {translateCopy("authoringdashboard.nextPage")}
              </Button>
            </nav> : null}
          </div>
        </section>
      )}
    </div>
  );
}
