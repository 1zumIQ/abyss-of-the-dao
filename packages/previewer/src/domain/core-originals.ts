import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT, workshopCharacterPoolLegacyReplaceStrings,
  workshopCharacterPoolFindRegex, isWorkshopCharacterPoolLegacyBody,
} from '@daoyuan/domain/tavern/character-regex-contract';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import { previewerEntryKind, type PreviewerBuiltinCapture } from './kinds';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import type { LocalSnapshotV1 } from './local-snapshot';

/** Import and removal recognize the same complete controlled Regex, including its original find expression. */
export function matchesLegacyPoolSlot(
  version: string,
  slot: number,
  original: WorkshopEntryPatchJson | null | undefined,
  matches: (candidate: WorkshopEntryPatchJson) => boolean,
) {
  if (!original || typeof original !== 'object' || Array.isArray(original)) return false;
  const originalFind = 'findRegex' in original && typeof original.findRegex === 'string' ? original.findRegex : undefined;
  const reviewed = workshopCharacterPoolFindRegex(WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[slot]!.slot);
  return workshopCharacterPoolLegacyReplaceStrings(version, slot).some(replaceString =>
    [reviewed, originalFind].some(findRegex => {
      if (findRegex === undefined) return false;
      const body = { ...original, findRegex, replaceString };
      return isWorkshopCharacterPoolLegacyBody(version, slot, body, originalFind) && matches(body);
    }));
}

/** The captured record of a located built-in entry, by its kind's source. */
function capturedRecord(
  entry: CardBuiltinEntry,
  snapshot: LocalSnapshotV1,
  sourceIndex: number,
): PreviewerBuiltinCapture | null {
  const projection = previewerEntryKind(entry.kind).source.projections(snapshot)
    .find((candidate) => candidate.sourceIndex === sourceIndex);
  if (projection?.locator === null || projection?.locator === undefined) return null;
  return Object.freeze({
    identity: projection.contentIdentity,
    sourceId: projection.locator.sourceId,
    sourceName: projection.locator.sourceName,
  });
}

/**
 * One source per capture. Verified document originals take precedence, even
 * after a local edit. A capture can supply only an exact original.
 */
export function createLocalPreviewCoreReplacementSource(
  binding: LocalCardManifestBindingV1 | null,
  snapshot: LocalSnapshotV1 | null,
  verified: ReadonlyMap<string, WorkshopEntryPatchJson> = new Map(),
  history: ReadonlyMap<string, ReadonlyMap<string, WorkshopEntryPatchJson>> = new Map(),
) {
  if (binding?.status !== 'exact' || !snapshot) return null;
  const definitions = workshopEntriesById(binding.manifest.entries);
  const bindings = workshopEntriesById(binding.entries);
  const restored = new Map<string, WorkshopEntryPatchJson | null>();
  return Object.freeze({
    version: binding.coreVersion,
    definitions,
    verified,
    history,
    observedWorldbookBody(entryId: string) {
      const entry = definitions.get(entryId);
      const index = bindings.get(entryId)?.sourceIndex;
      const identity = entry && index != null ? capturedRecord(entry, snapshot, index)?.identity : null;
      return identity?.kind === 'tavern-observable' && identity.value.kind === 'worldbook'
        ? identity.value.content.content : undefined;
    },
    compare(entryId: string, expected: WorkshopEntryPatchJson) {
      const entry = definitions.get(entryId);
      const index = bindings.get(entryId)?.sourceIndex;
      return entry && index != null ? compareLocalPreviewCoreContent(entry, snapshot, index, expected) : null;
    },
    original(entryId: string): WorkshopEntryPatchJson | null {
      const entry = definitions.get(entryId);
      if (!entry) return null;
      const published = verified.get(entryId);
      if (published !== undefined) return published;
      if (restored.has(entryId)) return restored.get(entryId)!;
      const located = bindings.get(entryId);
      const capture = located?.status === 'exact' ? capturedRecord(entry, snapshot, located.sourceIndex) : null;
      const original = previewerEntryKind(entry.kind).core?.original(entry, capture) ?? null;
      restored.set(entryId, original);
      return original;
    },
  });
}

/**
 * How a captured built-in record compares to an installed replacement's
 * expected content, judged on controlled content only: the native switch and
 * unmanaged host metadata never count. Null when its kind cannot compare.
 */
export function compareLocalPreviewCoreContent(
  entry: CardBuiltinEntry,
  snapshot: LocalSnapshotV1,
  sourceIndex: number,
  expected: WorkshopEntryPatchJson,
) {
  const capture = capturedRecord(entry, snapshot, sourceIndex);
  return capture === null ? null : previewerEntryKind(entry.kind).core?.compare(capture.identity, expected) ?? null;
}
