'use client';

import type { CharacterLinkEntry } from '@daoyuan/catalog/character/domain';
import type { LoreIndexEntry, LoreRecord } from '@daoyuan/catalog/lore/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { LoreModalShell } from './LoreModalShell';
import type { ModalSurfaceName } from '../ui/modal-surface';
import { ModalSearchHighlightProvider } from '@/modules/catalog/modal/ui/ModalSearchHighlightProvider';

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
    <ModalSearchHighlightProvider>
      <LoreModalShell
        version={version}
        entry={data.entry}
        loreEntries={data.loreEntries}
        characterLinks={data.characterLinks}
        surface={surface}
      />
    </ModalSearchHighlightProvider>
  );
}
