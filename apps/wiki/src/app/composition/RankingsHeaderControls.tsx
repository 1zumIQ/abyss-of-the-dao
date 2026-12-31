'use client';

import { useState } from 'react';
import { SearchModeSwitch } from '@daoyuan/ui/search-mode';
import { VersionControl } from '@/features/gallery/components/VersionControl';
import { GALLERY_SEARCH_MODES, useGallerySearchModes } from '@/features/gallery/gallery-search-modes';
import { useUserPreferencesContext } from '@/features/preferences/UserPreferencesProvider';

type RankingsSearchMode = (typeof GALLERY_SEARCH_MODES)[number]['value'];

/** Rankings are a view of the gallery: they show, and can change, the reader's gallery version. */
export function RankingsVersionControl() {
  const preferences = useUserPreferencesContext();
  return preferences ? (
    <div className="c-gallery-topbar__version">
      <VersionControl version={preferences.defaultVersion} onVersionChange={preferences.setDefaultVersion} />
    </div>
  ) : null;
}

/** The gallery's search mode, which the header's search form submits with the query. */
export function RankingsSearchMode() {
  const searchModes = useGallerySearchModes();
  const [searchMode, setSearchMode] = useState<RankingsSearchMode>(GALLERY_SEARCH_MODES[0].value);
  return (
    <>
      <SearchModeSwitch<RankingsSearchMode> value={searchMode} onValueChange={setSearchMode} options={searchModes} />
      {searchMode === GALLERY_SEARCH_MODES[0].value ? null : <input type="hidden" name="searchMode" value={searchMode} />}
    </>
  );
}
