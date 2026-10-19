'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from '@/modules/shell/ui/messages';

import { useCallback } from 'react';
import { parseAsStringLiteral, useQueryState } from 'nuqs';

export function getDirectorySearchModes(locale: Locale = DEFAULT_LOCALE) {
  return [
  { value: 'brief', label: translate(messages, locale, "directorySearchModes.basic"), description: translate(messages, locale, "directorySearchModes.searchWorkTitlesDescriptionsAndAuthors") },
  { value: 'detailed', label: translate(messages, locale, "directorySearchModes.entries"), description: translate(messages, locale, "directorySearchModes.includeEntriesAsWellAsWorkTitlesDescriptionsAnd") },
] as const;
}

export const DIRECTORY_SEARCH_MODES = getDirectorySearchModes();

export type DirectorySearchMode = (typeof DIRECTORY_SEARCH_MODES)[number]['value'];

export function useDirectorySearchMode() {
  const [searchMode, setMode] = useQueryState('searchMode',
    parseAsStringLiteral(['brief', 'detailed'] as const).withDefault('brief'));
  const setSearchMode = useCallback((mode: DirectorySearchMode) => { void setMode(mode); }, [setMode]);
  return { searchMode, setSearchMode };
}
