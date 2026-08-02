'use client';

import { Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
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
  WorkshopDrawer,
  WorkshopDrawerContent,
  WorkshopDrawerDescription,
  WorkshopDrawerTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';

import {
  workshopDirectoryPath,
  type PublicDirectoryQuery,
} from '@/modules/registry/domain/presentation';
import { resolveRovingFocusIndex } from '@/modules/shell/ui/roving-focus';

const DIRECTORY_TYPE_OPTIONS = [
  { value: 'all', label: '全部类型' },
  { value: 'dlc', label: '官方 DLC' },
  { value: 'mod', label: '社区 MOD' },
] as const;

/**
 * 公开目录的移动端 chrome:搜索迁移到顶栏搜索按钮(防抖写回 URL),
 * 类型筛选迁移到折叠菜单;URL 仍是筛选状态的唯一数据源。
 */
export function DirectoryMobileChrome({ query }: { query: PublicDirectoryQuery }) {
  const router = useRouter();
  const [searchDraft, setSearchDraft] = useState(query.query ?? '');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [filterTypeDraft, setFilterTypeDraft] = useState(query.type);
  const lastPushedQueryRef = useRef(query.query ?? '');
  const filterReturnFocusRef = useRef<(() => void) | null>(null);
  const filterRadioRefs = useRef(new Map<
    (typeof DIRECTORY_TYPE_OPTIONS)[number]['value'],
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
      router.replace(workshopDirectoryPath({ query: trimmed || null, type: query.type }));
    }, 300);
    return () => window.clearTimeout(timeout);
  }, [searchDraft, query.type, router]);

  const activeFilterCount = (query.query ? 1 : 0) + (query.type !== 'all' ? 1 : 0);

  function selectType(
    type: (typeof DIRECTORY_TYPE_OPTIONS)[number]['value'],
    close = true,
  ): void {
    setFilterTypeDraft(type);
    router.replace(workshopDirectoryPath({ query: query.query, type }));
    if (close) setFilterSheetOpen(false);
  }

  function clearFilters(): void {
    lastPushedQueryRef.current = '';
    setSearchDraft('');
    router.replace(workshopDirectoryPath({ query: null, type: 'all' }));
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
          setFilterSheetOpen(true);
        }}
        onResetFilters={clearFilters}
      />
    ),
  }];

  return (
    <>
      <MobileShellChrome
        title="公开目录"
        search={{
          label: '搜索公开内容',
          value: searchDraft,
          onValueChange: setSearchDraft,
          placeholder: '搜索标题、简介或作者',
        }}
        menu={{
          label: '目录筛选与设置',
          badgeCount: activeFilterCount,
          items: menuItems,
        }}
      />
      <WorkshopDrawer open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <WorkshopDrawerContent
          side="bottom"
          className="c-pub-filter-sheet"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            filterRadioRefs.current.get(filterTypeDraft)?.focus({ preventScroll: true });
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
              选择要浏览的公开内容类型。
            </WorkshopDrawerDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody
            className="c-pub-filter-sheet__options"
            role="radiogroup"
            aria-label="内容类型"
          >
            {DIRECTORY_TYPE_OPTIONS.map((option, index) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={filterTypeDraft === option.value}
                className="c-pub-filter-sheet__option"
                ref={(node) => {
                  if (node) filterRadioRefs.current.set(option.value, node);
                  else filterRadioRefs.current.delete(option.value);
                }}
                tabIndex={filterTypeDraft === option.value ? 0 : -1}
                onClick={() => selectType(option.value)}
                onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
                  const nextIndex = resolveRovingFocusIndex(
                    event.key,
                    index,
                    DIRECTORY_TYPE_OPTIONS.length,
                    'both',
                  );
                  if (nextIndex === null) return;
                  event.preventDefault();
                  const next = DIRECTORY_TYPE_OPTIONS[nextIndex];
                  if (!next) return;
                  selectType(next.value, false);
                  filterRadioRefs.current.get(next.value)?.focus({ preventScroll: true });
                }}
              >
                <span>{option.label}</span>
                {filterTypeDraft === option.value ? <Check aria-hidden="true" /> : null}
              </button>
            ))}
          </WorkshopOverlayBody>
        </WorkshopDrawerContent>
      </WorkshopDrawer>
    </>
  );
}
