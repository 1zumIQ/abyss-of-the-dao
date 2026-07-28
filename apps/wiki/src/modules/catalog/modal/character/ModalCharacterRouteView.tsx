'use client';

import type {
  CharacterNavigationEntry,
  CharacterRecord,
} from '@daoyuan/catalog/character/domain';
import type { LoreIndexEntry } from '@daoyuan/catalog/lore/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import {
  CharacterModalShell,
  MissingCharacterModalShell,
} from './CharacterModalShell';
import type { ModalSurfaceName } from '../ui/modal-surface';

type ModalCharacterRouteViewData =
  | {
    kind: 'missing-in-version';
    canonicalName: string;
    versionsWithCharacter: VersionKey[];
  }
  | {
    kind: 'found';
    character: CharacterRecord;
    charactersForNavigation: CharacterNavigationEntry[];
    loreEntriesForLinks: Array<Pick<LoreIndexEntry, 'id' | 'category' | 'title' | 'keys'>>;
    versionsWithCharacter: VersionKey[];
  };

export function ModalCharacterRouteView({
  version,
  data,
  surface = 'default',
}: {
  version: VersionKey;
  data: ModalCharacterRouteViewData;
  surface?: ModalSurfaceName;
}) {
  if (data.kind === 'missing-in-version') {
    return (
      <MissingCharacterModalShell
        name={data.canonicalName}
        version={version}
        availableVersions={data.versionsWithCharacter}
        surface={surface}
      />
    );
  }

  return (
    <CharacterModalShell
      character={data.character}
      version={version}
      linkableCharacters={data.charactersForNavigation}
      loreEntriesForLinks={data.loreEntriesForLinks}
      availableVersions={data.versionsWithCharacter}
      initialImageSize={data.character.imageSize}
      surface={surface}
    />
  );
}
