'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { Check } from 'lucide-react';
import { SearchModeSwitch } from '@daoyuan/ui/search-mode';
import {
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  MobileShellChrome,
  MobileShellFilterMenuActions,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';
import {
  getWorkshopPackageTagDefinitions,
} from '@/modules/content/domain/package-tags';
import {
  type WorkshopPackageTagId,
} from '@daoyuan/domain/dymod/package-tags';
import {
  WorkshopBottomDrawer,
  WorkshopBottomDrawerContent,
  WorkshopDrawerDescription,
  WorkshopDrawerTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';

import { resolveRovingFocusIndex } from '@daoyuan/workshop-client/shell/roving-focus';
import { useDirectorySortMenuTarget } from './DirectorySortMenuSlot';
import { useDirectoryQueryState } from './use-directory-query-state';
import { DirectoryScopeFilters, type DirectoryScopeControls } from './DirectoryScopeFilters';
import { DIRECTORY_SEARCH_MODES, useDirectorySearchMode } from './use-directory-search-mode';

const DIRECTORY_TYPE_OPTIONS = [
  { value: 'all', label: "all_types" },
  { value: 'dlc', label: "official_dlc" },
  { value: 'mod', label: "community_mod" },
] as const;

type DirectoryFilterOption<Value extends string> = Readonly<{
  value: Value;
  label: string;
}>;

function tagFilterValue(tag: WorkshopPackageTagId | null): WorkshopPackageTagId | 'all' {
  return tag ?? 'all';
}

function DirectoryFilterRadioGroup<Value extends string>({
  ariaLabel,
  buttonRefs,
  onSelect,
  options,
  value,
}: Readonly<{
  ariaLabel: string;
  buttonRefs: Readonly<{ current: Map<Value, HTMLButtonElement> }>;
  onSelect: (value: Value, close?: boolean) => void;
  options: readonly DirectoryFilterOption<Value>[];
  value: Value;
}>) {
  return (
    <div className="c-pub-filter-sheet__group" role="radiogroup" aria-label={ariaLabel}>
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className="c-pub-filter-sheet__option"
          ref={(node) => {
            if (node) buttonRefs.current.set(option.value, node);
            else buttonRefs.current.delete(option.value);
          }}
          tabIndex={value === option.value ? 0 : -1}
          onClick={() => onSelect(option.value)}
          onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
            const nextIndex = resolveRovingFocusIndex(
              event.key,
              index,
              options.length,
              'both',
            );
            if (nextIndex === null) return;
            event.preventDefault();
            const next = options[nextIndex];
            if (!next) return;
            onSelect(next.value, false);
            buttonRefs.current.get(next.value)?.focus({ preventScroll: true });
          }}
        >
          <span>{option.label}</span>
          {value === option.value ? <Check aria-hidden="true" /> : null}
        </button>
      ))}
    </div>
  );
}

/**
 * Mobile directory chrome moves debounced search into the topbar and type/theme filters into a sheet. The URL
 * remains the only source of filter state.
 */
export function DirectoryMobileChrome({
  title: suppliedTitle,
  scope = 'all',
  installedScope = 'all',
  onScopeChange,
  onInstalledScopeChange,
}: { title?: string } & Partial<DirectoryScopeControls>) {
  const t = useTranslations(registryMessages);
  const { locale } = useLocale();
  const typeOptions = DIRECTORY_TYPE_OPTIONS.map((option) => ({ ...option, label: t(option.label) }));
  const tagOptions: readonly DirectoryFilterOption<WorkshopPackageTagId | "all">[] = [{ value: "all", label: t("all_themes") }, ...getWorkshopPackageTagDefinitions(locale).map(({ id, label }) => ({ value: id, label }))];
  const title = suppliedTitle ?? t("public_directory");
  const { searchMode, setSearchMode } = useDirectorySearchMode();
  const setSortMenuTarget = useDirectorySortMenuTarget();
  const {
    query,
    setQuery,
    setTag,
    setType,
  } = useDirectoryQueryState();
  const [searchDraft, setSearchDraft] = useState(query.query ?? '');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [filterTypeDraft, setFilterTypeDraft] = useState(query.type);
  const [filterTagDraft, setFilterTagDraft] = useState(query.tag);
  const lastPushedQueryRef = useRef(query.query ?? '');
  const filterReturnFocusRef = useRef<(() => void) | null>(null);
  const filterTypeRadioRefs = useRef(new Map<
    (typeof DIRECTORY_TYPE_OPTIONS)[number]['value'],
    HTMLButtonElement
  >());
  const filterTagRadioRefs = useRef(new Map<
    WorkshopPackageTagId | 'all',
    HTMLButtonElement
  >());

  useEffect(() => {
    document.documentElement.dataset.workshopDirectoryEnhanced = 'true';
    return () => {
      delete document.documentElement.dataset.workshopDirectoryEnhanced;
    };
  }, []);

  useEffect(() => {
    const urlQuery = query.query ?? '';
    if (urlQuery !== lastPushedQueryRef.current) {
      lastPushedQueryRef.current = urlQuery;
      setSearchDraft(urlQuery);
    }
  }, [query.query]);

  useEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === lastPushedQueryRef.current) return;
    const timeout = window.setTimeout(() => {
      lastPushedQueryRef.current = trimmed;
      setQuery(trimmed === '' ? null : trimmed);
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [searchDraft, setQuery]);

  const activeFilterCount = (query.query ? 1 : 0)
    + (query.type !== 'all' ? 1 : 0)
    + (query.tag !== null ? 1 : 0)
    + (scope !== 'all' ? 1 : 0);

  function selectType(
    type: (typeof DIRECTORY_TYPE_OPTIONS)[number]['value'],
    close = true,
  ): void {
    setFilterTypeDraft(type);
    setType(type);
    if (close) setFilterSheetOpen(false);
  }

  function selectTag(tag: WorkshopPackageTagId | null, close = true): void {
    setFilterTagDraft(tag);
    setTag(tag);
    if (close) setFilterSheetOpen(false);
  }

  function selectTagFilter(
    tag: WorkshopPackageTagId | 'all',
    close = true,
  ): void {
    selectTag(tag === 'all' ? null : tag, close);
  }

  function clearFilters(): void {
    lastPushedQueryRef.current = '';
    setSearchDraft('');
    setQuery(null);
    setType('all');
    setTag(null);
    onScopeChange?.('all');
  }

  const menuItems: readonly MobileShellMenuItem[] = [{
    kind: 'custom',
    key: 'filter-actions',
    content: (
      <MobileShellFilterMenuActions
        activeFilterCount={activeFilterCount}
        ariaLabel={t("public_directory_filter_actions")}
        resetDisabled={activeFilterCount === 0}
        onOpenFilters={(restoreMenuTriggerFocus) => {
          filterReturnFocusRef.current = restoreMenuTriggerFocus;
          setFilterTypeDraft(query.type);
          setFilterTagDraft(query.tag);
          setFilterSheetOpen(true);
        }}
        onResetFilters={clearFilters}
      />
    ),
  }];

  return (
    <>
      <MobileShellChrome
        title={title}
        search={{
          prefix: <SearchModeSwitch value={searchMode} onValueChange={setSearchMode} options={DIRECTORY_SEARCH_MODES} />,
          label: t("search_public_content"),
          value: searchDraft,
          onValueChange: setSearchDraft,
          placeholder: searchMode === 'brief' ? t("search_titles_descriptions_or_publishers") : t("search_titles_descriptions_publishers_and_entries"),
        }}
        menu={{
          label: t("directory_filters_and_settings"),
          badgeCount: activeFilterCount,
          items: [
            ...(onScopeChange ? [{
              kind: 'custom' as const,
              key: 'directory-scope',
              content: <DirectoryScopeFilters
                compact
                scope={scope}
                installedScope={installedScope}
                onScopeChange={onScopeChange}
                onInstalledScopeChange={onInstalledScopeChange}
              />,
            }] : []),
            { kind: 'custom', key: 'directory-sort', content: <div ref={setSortMenuTarget} /> },
            ...menuItems,
          ],
        }}
      />
      <WorkshopBottomDrawer open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <WorkshopBottomDrawerContent
          className="c-pub-filter-sheet"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            filterTypeRadioRefs.current.get(filterTypeDraft)?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            filterReturnFocusRef.current?.();
            filterReturnFocusRef.current = null;
          }}
        >
          <WorkshopOverlayHeader>
            <WorkshopDrawerTitle>{t("public_directory_filters")}</WorkshopDrawerTitle>
            <WorkshopDrawerDescription>
              {t("choose_the_content_types_and_themes_to_browse")}</WorkshopDrawerDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody
            className="c-pub-filter-sheet__options"
          >
            <DirectoryFilterRadioGroup
              ariaLabel={t("content_type")}
              buttonRefs={filterTypeRadioRefs}
              onSelect={selectType}
              options={typeOptions}
              value={filterTypeDraft}
            />
            <DirectoryFilterRadioGroup
              ariaLabel={t("theme_tags")}
              buttonRefs={filterTagRadioRefs}
              onSelect={selectTagFilter}
              options={tagOptions}
              value={tagFilterValue(filterTagDraft)}
            />
          </WorkshopOverlayBody>
        </WorkshopBottomDrawerContent>
      </WorkshopBottomDrawer>
    </>
  );
}
