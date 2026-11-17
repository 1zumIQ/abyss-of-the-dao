import type { PortraitVariant } from '@daoyuan/content/character/domain';
import { characterPathWithPortrait } from '@daoyuan/content/character/routes';
import type { VersionKey } from '@daoyuan/content/versioning';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';

/**
 * A character the Modal steps to: a builtin character of a version by its
 * name, or a Workshop character by its entry ID.
 */
export type ModalCharacterSequenceEntry =
  | Readonly<{ version: VersionKey; name: string }>
  | Readonly<{ workshopEntryId: string }>;

type ResolvedModalCharacterSequence = {
  currentIndex: number;
  canNavigate: boolean;
  previousEntry?: ModalCharacterSequenceEntry;
  nextEntry?: ModalCharacterSequenceEntry;
};

type ResolveModalCharacterSequenceInput = {
  current: ModalCharacterSequenceEntry;
  characterSequenceEntries: readonly ModalCharacterSequenceEntry[];
  modalNavigationDepth: number;
  supportsSequentialCharacterNavigation: boolean;
};

/** The route an entry opens, with the portrait variant a builtin character's route names. */
export function modalCharacterSequencePath(
  entry: ModalCharacterSequenceEntry,
  portrait: PortraitVariant | undefined,
): string {
  return 'workshopEntryId' in entry
    ? workshopEntryPath('character', entry.workshopEntryId)
    : characterPathWithPortrait(entry.version, entry.name, portrait);
}

export function resolveModalCharacterSequence({
  current,
  characterSequenceEntries,
  modalNavigationDepth,
  supportsSequentialCharacterNavigation,
}: ResolveModalCharacterSequenceInput): ResolvedModalCharacterSequence {
  const currentIndex = findCurrentCharacterSequenceIndex(characterSequenceEntries, current);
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
  current: ModalCharacterSequenceEntry,
): number {
  if ('workshopEntryId' in current) {
    return entries.findIndex((entry) => 'workshopEntryId' in entry && entry.workshopEntryId === current.workshopEntryId);
  }
  const exactIndex = entries.findIndex((entry) => (
    'name' in entry && entry.name === current.name && entry.version === current.version
  ));
  // A builtin character keeps its canonical name with its permanent ID in every
  // version, so the name alone finds the same character listed under another one.
  return exactIndex !== -1
    ? exactIndex
    : entries.findIndex((entry) => 'name' in entry && entry.name === current.name);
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
