'use client';

import { Check, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { MobileShellChrome, type MobileShellMenuItem } from '@daoyuan/ui/mobile-shell';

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

  const menuItems: readonly MobileShellMenuItem[] = [
    ...DIRECTORY_TYPE_OPTIONS.map(
      (option): MobileShellMenuItem => ({
        kind: 'action',
        key: `type-${option.value}`,
        label: option.label,
        trailing: query.type === option.value ? <Check aria-hidden="true" /> : undefined,
        onSelect: () => selectType(option.value),
      }),
    ),
    { kind: 'separator', key: 'reset-separator' },
    {
      kind: 'action',
      key: 'clear-filters',
      label: '清除筛选',
      icon: RotateCcw,
      disabled: activeFilterCount === 0,
      onSelect: clearFilters,
    },
  ];

  return (
    <MobileShellChrome
      title="公开目录"
      subtitle="官方 DLC 与社区 MOD"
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
  );
}
