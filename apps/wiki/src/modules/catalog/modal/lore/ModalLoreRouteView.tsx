'use client';

import type { CharacterLinkEntry } from '@daoyuan/catalog/character/domain';
import type { LoreIndexEntry, LoreRecord } from '@daoyuan/catalog/lore/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { LoreModalShell } from './LoreModalShell';
import type { ModalSurfaceName } from '../ui/modal-surface';
import { SearchHighlightLocationProvider } from '@/shared/ui/SearchHighlight';

type ModalLoreRouteViewData = {
  entry: LoreRecord;
  loreEntries: LoreIndexEntry[];
  characterLinks: CharacterLinkEntry[];
};

export function ModalLoreRouteView({
  version,
  data,
  surface = 'default',
}: {
  version: VersionKey;
  data: ModalLoreRouteViewData;
  surface?: ModalSurfaceName;
}) {
  return (
    <SearchHighlightLocationProvider>
      <LoreModalShell
        version={version}
        entry={data.entry}
        loreEntries={data.loreEntries}
        characterLinks={data.characterLinks}
        surface={surface}
      />
    </SearchHighlightLocationProvider>
  );
}
