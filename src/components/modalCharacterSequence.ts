import type { VersionKey } from '@/modules/catalog/versioning';

export type ModalCharacterSequenceEntry = {
  version: VersionKey;
  name: string;
  imageThumb?: string;
};

export type ResolvedModalCharacterSequence = {
  currentIndex: number;
  canNavigate: boolean;
  previousEntry?: ModalCharacterSequenceEntry;
  nextEntry?: ModalCharacterSequenceEntry;
};

type ResolveModalCharacterSequenceInput = {
  currentName: string;
  currentVersion: VersionKey;
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[];
  modalNavigationDepth: number;
  supportsSequentialCharacterNavigation: boolean;
};

export function resolveModalCharacterSequence({
  currentName,
  currentVersion,
  characterSequenceEntries,
  modalNavigationDepth,
  supportsSequentialCharacterNavigation,
}: ResolveModalCharacterSequenceInput): ResolvedModalCharacterSequence {
  const currentIndex = findCurrentCharacterSequenceIndex(
    characterSequenceEntries,
    currentName,
    currentVersion,
  );
  const canNavigate = supportsSequentialCharacterNavigation
    && modalNavigationDepth === 0
    && characterSequenceEntries.length > 1;

  if (!canNavigate) {
    return {
      currentIndex,
      canNavigate: false,
    };
  }

  return {
    currentIndex,
    canNavigate: true,
    previousEntry: resolvePreviousCharacterSequenceEntry(characterSequenceEntries, currentIndex),
    nextEntry: resolveNextCharacterSequenceEntry(characterSequenceEntries, currentIndex),
  };
}

function findCurrentCharacterSequenceIndex(
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[],
  currentName: string,
  currentVersion: VersionKey,
): number {
  const exactIndex = characterSequenceEntries.findIndex((entry) => (
    entry.name === currentName && entry.version === currentVersion
  ));
  if (exactIndex !== -1) return exactIndex;
  return characterSequenceEntries.findIndex((entry) => entry.name === currentName);
}

function resolvePreviousCharacterSequenceEntry(
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[],
  currentIndex: number,
): ModalCharacterSequenceEntry | undefined {
  if (characterSequenceEntries.length === 0) return undefined;
  if (currentIndex === -1) {
    return characterSequenceEntries[characterSequenceEntries.length - 1];
  }
  return characterSequenceEntries[
    (currentIndex - 1 + characterSequenceEntries.length) % characterSequenceEntries.length
  ];
}

function resolveNextCharacterSequenceEntry(
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[],
  currentIndex: number,
): ModalCharacterSequenceEntry | undefined {
  if (characterSequenceEntries.length === 0) return undefined;
  if (currentIndex === -1) {
    return characterSequenceEntries[0];
  }
  return characterSequenceEntries[
    (currentIndex + 1) % characterSequenceEntries.length
  ];
}
