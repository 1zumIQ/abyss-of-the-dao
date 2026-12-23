'use client';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from './search-messages';

import { useCallback } from 'react';
import { parseAsStringLiteral, useQueryState } from 'nuqs';

const DIRECTORY_SEARCH_MODES = ['brief', 'detailed'] as const;
export type DirectorySearchMode = (typeof DIRECTORY_SEARCH_MODES)[number];

export function getDirectorySearchModes(locale: Locale) {
  return [
    { value: 'brief', label: translate(messages, locale, "directorySearchModes.basic"), description: translate(messages, locale, "directorySearchModes.searchWorkTitlesDescriptionsAndAuthors") },
    { value: 'detailed', label: translate(messages, locale, "directorySearchModes.entries"), description: translate(messages, locale, "directorySearchModes.includeEntriesAsWellAsWorkTitlesDescriptionsAnd") },
  ] as const satisfies readonly Readonly<{ value: DirectorySearchMode; label: string; description: string }>[];
}

export function useDirectorySearchMode() {
  const [searchMode, setMode] = useQueryState('searchMode',
    parseAsStringLiteral(DIRECTORY_SEARCH_MODES).withDefault('brief'));
  const setSearchMode = useCallback((mode: DirectorySearchMode) => { void setMode(mode); }, [setMode]);
  return { searchMode, setSearchMode };
}
