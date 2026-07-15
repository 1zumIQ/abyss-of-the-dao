'use client';

import type { CharacterLinkEntry, CharacterNavigationEntry, CharacterRecord } from '@/modules/catalog/character/domain';
import type { LoreIndexEntry, LoreRecord } from '@/modules/catalog/lore/domain';
import type { VersionKey } from '@/modules/catalog/versioning';
import { CharacterModalShell, MissingCharacterModalShell } from '../character/CharacterModalShell';
import { LoreModalShell } from '../lore/LoreModalShell';
import type { ModalSurfaceName } from './modal-surface';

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

type ModalLoreRouteViewData = {
  entry: LoreRecord;
  loreEntries: LoreIndexEntry[];
  characterLinks: CharacterLinkEntry[];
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
    <LoreModalShell
      version={version}
      entry={data.entry}
      loreEntries={data.loreEntries}
      characterLinks={data.characterLinks}
      surface={surface}
    />
  );
}
