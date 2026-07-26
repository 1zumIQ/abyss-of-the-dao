'use client';

import { Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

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
} from '@/modules/shell/ui';

import {
  workshopDirectoryPath,
  type PublicDirectoryQuery,
} from '@/modules/registry/domain';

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
  const lastPushedQueryRef = useRef(query.query ?? '');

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

  function selectType(type: (typeof DIRECTORY_TYPE_OPTIONS)[number]['value']): void {
    router.replace(workshopDirectoryPath({ query: query.query, type }));
    setFilterSheetOpen(false);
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
        onOpenFilters={() => setFilterSheetOpen(true)}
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
            {DIRECTORY_TYPE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={query.type === option.value}
                className="c-pub-filter-sheet__option"
                onClick={() => selectType(option.value)}
              >
                <span>{option.label}</span>
                {query.type === option.value ? <Check aria-hidden="true" /> : null}
              </button>
            ))}
          </WorkshopOverlayBody>
        </WorkshopDrawerContent>
      </WorkshopDrawer>
    </>
  );
}
