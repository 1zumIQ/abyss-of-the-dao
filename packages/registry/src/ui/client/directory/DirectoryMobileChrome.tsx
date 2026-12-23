'use client';

import * as Effect from 'effect/Effect';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { MAX_REGISTRY_SEARCH_QUERY_CHARS } from '@daoyuan/registry/domain/search-limits';
import { registryMessages } from '@daoyuan/registry/messages';
import { DIRECTORY_TYPE_OPTIONS } from '@daoyuan/registry/ui/DirectoryFilters';

import { Layers3, Tags, RotateCcw } from 'lucide-react';
import { Button } from '@daoyuan/ui/button';
import { FilterSheet, FilterSheetSection, FilterChoiceGroup } from '@daoyuan/ui/filter-sheet';
import { SearchModeSwitch } from '@daoyuan/ui/search-mode';
import {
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
} from '@daoyuan/release-presentation/domain/package-tags';
import {
  type WorkshopPackageTagId,
} from '@daoyuan/domain/dymod/package-tags';
import { useDirectorySortMenuTarget } from './DirectorySortMenuSlot';
import { useDirectoryQueryState } from './use-directory-query-state';
import { clearDirectoryFilters } from './DirectoryFilterChips';
import { DirectoryScopeFilters, type DirectoryScopeControls } from './DirectoryScopeFilters';
import { getDirectorySearchModes, useDirectorySearchMode } from './use-directory-search-mode';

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
  const tagOptions = [{ value: "all", label: t("all_themes") }, ...getWorkshopPackageTagDefinitions(locale).map(({ id, label }) => ({ value: id, label }))];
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
  const lastPushedQueryRef = useRef(query.query ?? '');
  const filterReturnFocusRef = useRef<(() => void) | null>(null);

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

  // Typing pauses for 300 ms before the search reaches the URL; another key
  // restarts the wait.
  useScopedEffect(() => {
    const trimmed = searchDraft.trim();
    if (trimmed === lastPushedQueryRef.current) return undefined;
    return Effect.sleep(300).pipe(Effect.andThen(Effect.sync(() => {
      lastPushedQueryRef.current = trimmed;
      setQuery(trimmed === '' ? null : trimmed);
    })));
  }, [searchDraft, setQuery]);

  const activeFilterCount = (query.query ? 1 : 0)
    + (query.type !== 'all' ? 1 : 0)
    + (query.tag !== null ? 1 : 0)
    + (scope !== 'all' ? 1 : 0);

  function clearFilters(): void {
    lastPushedQueryRef.current = '';
    setSearchDraft('');
    clearDirectoryFilters({ setQuery, setType, setTag });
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
          prefix: <SearchModeSwitch value={searchMode} onValueChange={setSearchMode} options={getDirectorySearchModes(locale)} />,
          label: t("search_public_content"),
          value: searchDraft,
          maximumCodePoints: MAX_REGISTRY_SEARCH_QUERY_CHARS,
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
      <FilterSheet
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        title={t('public_directory_filters')}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          filterReturnFocusRef.current?.();
          filterReturnFocusRef.current = null;
        }}
        footer={<>
          <Button type="button" variant="outline" disabled={activeFilterCount === 0} onClick={clearFilters}><RotateCcw aria-hidden="true" />{t('clear_filters')}</Button>
          <Button type="button" onClick={() => setFilterSheetOpen(false)}>{t('view_results')}</Button>
        </>}
      >
        <FilterSheetSection label={t('content_type')} icon={<Layers3 aria-hidden="true" />}>
          <FilterChoiceGroup layout="segments" label={t('content_type')} value={query.type} options={typeOptions} onValueChange={(value) => setType(value as typeof query.type)} />
        </FilterSheetSection>
        <FilterSheetSection label={t('theme_tags')} icon={<Tags aria-hidden="true" />}>
          <FilterChoiceGroup label={t('theme_tags')} value={query.tag ?? 'all'} options={tagOptions} onValueChange={(value) => setTag(value === 'all' ? null : value as WorkshopPackageTagId)} />
        </FilterSheetSection>
      </FilterSheet>
    </>
  );
}
