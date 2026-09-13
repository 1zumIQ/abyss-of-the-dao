'use client';

import { useCallback } from 'react';
import { parseAsStringLiteral, useQueryState } from 'nuqs';

export const DIRECTORY_SEARCH_MODES = [
  { value: 'brief', label: '简要', description: '搜索作品标题、简介和作者' },
  { value: 'detailed', label: '＋条目', description: '在简要搜索基础上增加条目，仍包含作品标题、简介和作者' },
] as const;

export type DirectorySearchMode = (typeof DIRECTORY_SEARCH_MODES)[number]['value'];

export function useDirectorySearchMode() {
  const [searchMode, setMode] = useQueryState('searchMode',
    parseAsStringLiteral(['brief', 'detailed'] as const).withDefault('detailed'));
  const setSearchMode = useCallback((mode: DirectorySearchMode) => { void setMode(mode); }, [setMode]);
  return { searchMode, setSearchMode };
}
