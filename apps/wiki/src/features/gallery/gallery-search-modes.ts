import { useMemo } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './gallery-client-messages';

export const GALLERY_SEARCH_MODE_VALUES = ['keywords', 'fulltext'] as const;

export const GALLERY_SEARCH_MODES = [
  { value: GALLERY_SEARCH_MODE_VALUES[0], label: 'keywordSearch', description: 'keywordSearchDescription' },
  { value: GALLERY_SEARCH_MODE_VALUES[1], label: 'fullTextSearch', description: 'fullTextSearchDescription' },
] as const;

/** The search modes in the reader's language, for a SearchModeSwitch. */
export function useGallerySearchModes() {
  const t = useTranslations(messages);
  return useMemo(() => [
    { ...GALLERY_SEARCH_MODES[0], label: t(GALLERY_SEARCH_MODES[0].label), description: t(GALLERY_SEARCH_MODES[0].description) },
    { ...GALLERY_SEARCH_MODES[1], label: t(GALLERY_SEARCH_MODES[1].label), description: t(GALLERY_SEARCH_MODES[1].description) },
  ] as const, [t]);
}
