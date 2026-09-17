'use client';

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
  WORKSHOP_PACKAGE_TAG_DEFINITIONS,
  type WorkshopPackageTagId,
} from '@/modules/content/domain/package-tags';
import {
  WorkshopDrawer,
  WorkshopDrawerContent,
  WorkshopDrawerDescription,
  WorkshopDrawerTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';

import { resolveRovingFocusIndex } from '@/modules/shell/ui/roving-focus';
import { useDirectorySortMenuTarget } from './DirectorySortMenuSlot';
import { useDirectoryQueryState } from './use-directory-query-state';
import { DirectoryScopeFilters, type DirectoryScopeControls } from './DirectoryScopeFilters';
import { DIRECTORY_SEARCH_MODES, useDirectorySearchMode } from '@/modules/shell/ui/use-directory-search-mode';

const DIRECTORY_TYPE_OPTIONS = [
  { value: 'all', label: '全部类型' },
  { value: 'dlc', label: '官方 DLC' },
  { value: 'mod', label: '社区 MOD' },
] as const;

type DirectoryFilterOption<Value extends string> = Readonly<{
  value: Value;
  label: string;
}>;

const DIRECTORY_TAG_OPTIONS = [
  { value: 'all', label: '全部主题' },
  ...WORKSHOP_PACKAGE_TAG_DEFINITIONS.map(({ id, label }) => ({ value: id, label })),
] satisfies readonly DirectoryFilterOption<WorkshopPackageTagId | 'all'>[];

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
 * 公开目录的移动端 chrome:搜索迁移到顶栏搜索按钮(防抖写回 URL),
 * 类型和主题筛选迁移到折叠菜单;URL 仍是筛选状态的唯一数据源。
 */
export function DirectoryMobileChrome({
  title = '公开目录',
  scope = 'all',
  installedScope = 'all',
  onScopeChange,
  onInstalledScopeChange,
}: { title?: string } & Partial<DirectoryScopeControls>) {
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
        ariaLabel="公开目录筛选操作"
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
          label: '搜索公开内容',
          value: searchDraft,
          onValueChange: setSearchDraft,
          placeholder: searchMode === 'brief' ? '搜索标题、简介或作者' : '搜索标题、简介、作者及条目',
        }}
        menu={{
          label: '目录筛选与设置',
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
      <WorkshopDrawer open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <WorkshopDrawerContent
          side="bottom"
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
            <WorkshopDrawerTitle>公开目录筛选</WorkshopDrawerTitle>
            <WorkshopDrawerDescription>
              选择要浏览的内容类型和主题。
            </WorkshopDrawerDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody
            className="c-pub-filter-sheet__options"
          >
            <DirectoryFilterRadioGroup
              ariaLabel="内容类型"
              buttonRefs={filterTypeRadioRefs}
              onSelect={selectType}
              options={DIRECTORY_TYPE_OPTIONS}
              value={filterTypeDraft}
            />
            <DirectoryFilterRadioGroup
              ariaLabel="主题标签"
              buttonRefs={filterTagRadioRefs}
              onSelect={selectTagFilter}
              options={DIRECTORY_TAG_OPTIONS}
              value={tagFilterValue(filterTagDraft)}
            />
          </WorkshopOverlayBody>
        </WorkshopDrawerContent>
      </WorkshopDrawer>
    </>
  );
}
