import type { VersionKey } from '@daoyuan/content/versioning';

export type ModalCharacterSequenceEntry = {
  version: VersionKey;
  name: string;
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

  if (!canNavigate) return { currentIndex, canNavigate: false };

  return {
    currentIndex,
    canNavigate: true,
    previousEntry: resolvePreviousCharacterSequenceEntry(characterSequenceEntries, currentIndex),
    nextEntry: resolveNextCharacterSequenceEntry(characterSequenceEntries, currentIndex),
  };
}

function findCurrentCharacterSequenceIndex(
  entries: readonly ModalCharacterSequenceEntry[],
  currentName: string,
  currentVersion: VersionKey,
): number {
  const exactIndex = entries.findIndex((entry) => (
    entry.name === currentName && entry.version === currentVersion
  ));
  // A builtin character keeps its canonical name with its permanent ID in every
  // version, so the name alone finds the same character listed under another one.
  return exactIndex !== -1 ? exactIndex : entries.findIndex((entry) => entry.name === currentName);
}

function resolvePreviousCharacterSequenceEntry(
  entries: readonly ModalCharacterSequenceEntry[],
  currentIndex: number,
): ModalCharacterSequenceEntry | undefined {
  if (entries.length === 0) return undefined;
  if (currentIndex === -1) return entries[entries.length - 1];
  return entries[(currentIndex - 1 + entries.length) % entries.length];
}

function resolveNextCharacterSequenceEntry(
  entries: readonly ModalCharacterSequenceEntry[],
  currentIndex: number,
): ModalCharacterSequenceEntry | undefined {
  if (entries.length === 0) return undefined;
  if (currentIndex === -1) return entries[0];
  return entries[(currentIndex + 1) % entries.length];
}
