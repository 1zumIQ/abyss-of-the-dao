'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';

import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/dashboard/messages';


import { Button } from '@daoyuan/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@daoyuan/ui/input-group';
import { MobileShellChrome, type MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';
import { animateGridFrames, captureSettledFrames, GRID_REFLOW_DURATION, type GridFrame, type GridMotion } from '@daoyuan/ui/live-grid-reflow';
import { Check, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type {
  WorkshopAuthoringDashboardStageV1,
  WorkshopAuthoringDashboardV1,
} from '@/modules/authoring/domain';
import { PageIntro } from '@/modules/shell/static-ui';
import {
  NavigationLink,
} from '@/modules/shell/ui/NavigationLink';

import {
  CreateAction,
  CreateTopbarAction,
} from './CreateAction';
import { PlusIcon } from './Icons';
import { getDashboardStatItems, Overview, type DashboardStatFilter } from './Overview';
import { getSortCopy, getTypeCopy, FilterMenu, type DashboardSort, type DashboardStageFilter, type DashboardTypeFilter } from './FilterMenu';
import { getDashboardStageCopy, DASHBOARD_STAGE_OPTIONS } from './StatusProgress';
import { PackageRow } from './PackageRow';
import { formatRelativeTime } from './format';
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
const ROW_EXIT_DURATION = 100;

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
  const tableRef = useRef<HTMLDivElement>(null);
  const exitLayerRef = useRef<HTMLDivElement>(null);
  const previousFrames = useRef<Map<string | HTMLElement, GridFrame> | null>(null);
  const motions = useRef(new Map<HTMLElement, GridMotion>());
  const exits = useRef(new Set<Animation>());
  const tableMotion = useRef<Animation | null>(null);

  const visiblePackages = useMemo(() => {
    const statFilter = getDashboardStatItems(locale).find((item) => item.key === activeStat) ?? null;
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
  }, [activeStat, dashboard.packages, locale, search, stageFilter, sort, typeFilter]);

  // Animate live rows so the filter menu and search stay interactive above them.
  useLayoutEffect(() => {
    const table = tableRef.current;
    const exitLayer = exitLayerRef.current;
    const previousHeight = tableMotion.current && table
      ? table.getBoundingClientRect().height
      : Math.max(0, ...Array.from(previousFrames.current?.values() ?? [], (frame) => frame.y + frame.height));
    tableMotion.current?.cancel();
    tableMotion.current = null;
    const departing = exits.current;
    for (const animation of departing) animation.cancel();
    departing.clear();
    if (!table || !exitLayer) {
      previousFrames.current = null;
      return;
    }
    exitLayer.replaceChildren();
    const nextHeight = table.getBoundingClientRect().height;
    const rows = Array.from(
      table.querySelectorAll<HTMLElement>(':scope > .c-dashboard-table__head, :scope > .c-dashboard-row, :scope > .c-empty'),
    ).filter((element) => element.offsetHeight > 0);
    if (previousFrames.current && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
      const origin = table.getBoundingClientRect();
      for (const element of rows) {
        const motion = motions.current.get(element);
        if (!motion) continue;
        const bounds = element.getBoundingClientRect();
        // Offsets already reflect the new order; retain the previous target plus its live displacement.
        previousFrames.current.set(element, {
          x: motion.frame.x + bounds.x - origin.x - element.offsetLeft,
          y: motion.frame.y + bounds.y - origin.y - element.offsetTop,
          width: bounds.width,
          height: bounds.height,
        });
      }
      // React removes actions immediately; only inert pictures remain for the exit.
      for (const [element, frame] of previousFrames.current) {
        if (typeof element === 'string' || rows.includes(element)) continue;
        // An interrupted, detached row no longer has a readable presentation position.
        if (motions.current.has(element)) continue;
        const snapshot = element.cloneNode(true) as HTMLElement;
        snapshot.removeAttribute('id');
        for (const node of snapshot.querySelectorAll('[id]')) node.removeAttribute('id');
        Object.assign(snapshot.style, {
          position: 'absolute',
          left: `${frame.x}px`,
          top: `${frame.y}px`,
          width: `${frame.width}px`,
          height: `${frame.height}px`,
        });
        exitLayer.appendChild(snapshot);
        const animation = snapshot.animate({ opacity: [1, 0] }, { duration: ROW_EXIT_DURATION, fill: 'forwards' });
        departing.add(animation);
        void animation.finished.then(() => {
          snapshot.remove();
          departing.delete(animation);
        }).catch(() => undefined);
      }
      const delay = departing.size > 0 ? ROW_EXIT_DURATION : 0;
      const duration = GRID_REFLOW_DURATION - delay;
      animateGridFrames(table, rows.map((element) => ({
        element,
        x: element.offsetLeft,
        y: element.offsetTop,
        width: element.offsetWidth,
        transformX: 0,
        transformY: 0,
      })), previousFrames.current, motions.current, delay ? { delay, duration } : undefined);
      if (previousHeight !== nextHeight) {
        // Hold the old geometry during exit, then move the rows and table edge together.
        const animation = table.animate([
          { height: `${previousHeight}px` },
          { height: `${nextHeight}px` },
        ], { delay, duration, easing: getComputedStyle(table).getPropertyValue('--ease-standard').trim(), fill: 'both' });
        tableMotion.current = animation;
        void animation.finished.then(() => {
          if (tableMotion.current !== animation) return;
          tableMotion.current = null;
          animation.cancel();
        }).catch(() => undefined);
      }
    }
    previousFrames.current = captureSettledFrames(table, rows, motions.current);
  }, [visiblePackages]);

  useEffect(() => {
    const running = motions.current;
    const departing = exits.current;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stopMotion = () => {
      const elements = Array.from(previousFrames.current?.keys() ?? [])
        .filter((element): element is HTMLElement => typeof element !== 'string');
      // Entry fades are owned by the same rows but are not stored in the FLIP map.
      for (const element of elements) {
        for (const animation of element.getAnimations?.() ?? []) {
          if (!(animation instanceof CSSAnimation) && !(animation instanceof CSSTransition)) animation.cancel();
        }
      }
      for (const motion of running.values()) motion.animation.cancel();
      running.clear();
      for (const animation of departing) animation.cancel();
      departing.clear();
      tableMotion.current?.cancel();
      tableMotion.current = null;
      exitLayerRef.current?.replaceChildren();
      const table = tableRef.current;
      previousFrames.current = table
        ? captureSettledFrames(table, elements.filter((element) => element.offsetHeight > 0), running)
        : null;
    };
    const onPreferenceChange = () => {
      if (preference.matches) stopMotion();
    };
    preference.addEventListener('change', onPreferenceChange);
    onPreferenceChange();
    return () => {
      preference.removeEventListener('change', onPreferenceChange);
      stopMotion();
    };
  }, []);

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
  const { canCreateDlc, canCreateMod } = dashboard.permissions;
  const clearMenuFilters = useCallback(() => {
    setStageFilter('all');
    setTypeFilter('all');
  }, []);
  const toggleStat = useCallback((stat: DashboardStatFilter) => {
    setActiveStat((current) => current === stat ? null : stat);
  }, []);
  const mobileLeadingActions = useMemo(() => (
    <CreateTopbarAction canCreateDlc={canCreateDlc} canCreateMod={canCreateMod} disabled={actionsDisabled} />
  ), [actionsDisabled, canCreateDlc, canCreateMod]);
  const mobileSearch = useMemo(() => hasPackages ? {
    label: translateCopy("authoringdashboard.searchWorks"),
    value: search,
    onValueChange: setSearch,
    placeholder: translateCopy("authoringdashboard.searchWorkNamesPackageIdsOrPackageIdentifiers"),
  } : undefined, [hasPackages, search, translateCopy]);
  const mobileMenu = useMemo(() => hasPackages ? {
    label: translateCopy("authoringdashboard.workFiltersSortingAndSettings"),
    badgeCount: Number(stageFilter !== 'all') + Number(typeFilter !== 'all'),
    items: buildDashboardMenuItems({
      onClearFilters: clearMenuFilters,
      onSortChange: setSort,
      onStageChange: setStageFilter,
      onTypeChange: setTypeFilter,
      sort,
      stage: stageFilter,
      type: typeFilter,
    }, locale),
  } : undefined, [clearMenuFilters, hasPackages, locale, sort, stageFilter, translateCopy, typeFilter]);

  return (
    <div className="c-dashboard l-container l-page" data-workshop-surface="workspace">
      <MobileShellChrome
        title={translateCopy("authoringdashboard.creationCenter")}
        leadingActions={mobileLeadingActions}
        search={mobileSearch}
        menu={mobileMenu}
      />
      <PageIntro
        landing
        mobileHidden
        title={translateCopy("authoringdashboard.creationCenter")}
        description={translateCopy("authoringdashboard.manageYourModsAndDlcEditDraftsTrackReviews")}
        actions={<CreateAction {...dashboard.permissions} disabled={actionsDisabled} />}
      />

      <Overview
        activeStat={activeStat}
        dashboard={dashboard}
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
                <FilterMenu
                  onClearFilters={clearMenuFilters}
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
          <div className="c-dashboard-table" ref={tableRef}>
            {visiblePackages.length === 0 ? (
              <div className="c-empty" key="empty">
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
              <div className="c-dashboard-table__head" aria-hidden="true" key="head">
                <span>{translateCopy("authoringdashboard.workNamePackageIdentifier")}</span>
                <span>{translateCopy("authoringdashboard.currentStatus")}</span>
                <span>{translateCopy("authoringdashboard.publishedVersion")}</span>
                <span>{translateCopy("authoringdashboard.updated")}</span>
                <span>{translateCopy("authoringdashboard.actions")}</span>
              </div>
            )}
            {visiblePackages.map((item) => (
              <PackageRow
                actionsDisabled={actionsDisabled}
                item={item}
                key={item.packageRecordId}
                relativeTime={formatRelativeTime(item.lastChangedAt, undefined, locale)}
              />
            ))}
            <div className="c-dashboard-table__exits" ref={exitLayerRef} aria-hidden="true" inert />
          </div>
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

/** Mobile collapsed-menu items share copy and option contracts with the desktop FilterMenu. */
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
