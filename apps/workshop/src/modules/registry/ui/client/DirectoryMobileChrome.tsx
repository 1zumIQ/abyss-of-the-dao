'use client';

import { Check, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { MobileShellChrome } from '@daoyuan/ui/mobile-shell';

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
  }

  function clearFilters(): void {
    router.replace(workshopDirectoryPath({ query: null, type: 'all' }));
  }

  return (
    <MobileShellChrome
      search={{
        label: '搜索公开内容',
        value: searchDraft,
        onValueChange: setSearchDraft,
        placeholder: '搜索标题、简介或作者',
      }}
      menu={{
        title: '目录筛选',
        badgeCount: activeFilterCount,
        content: (
          <div className="c-directory-mobile-menu">
            <div
              className="c-directory-mobile-menu__group"
              role="group"
              aria-label="内容类型"
            >
              {DIRECTORY_TYPE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="c-mobile-menu__action c-directory-mobile-menu__option"
                  aria-pressed={query.type === option.value}
                  onClick={() => selectType(option.value)}
                >
                  <span>{option.label}</span>
                  {query.type === option.value ? <Check aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
            {activeFilterCount > 0 ? (
              <button
                type="button"
                className="c-mobile-menu__action"
                onClick={clearFilters}
              >
                <RotateCcw aria-hidden="true" />
                <span>清除筛选</span>
              </button>
            ) : null}
          </div>
        ),
      }}
    />
  );
}
