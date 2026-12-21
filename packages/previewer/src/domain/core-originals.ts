import { matchesBuiltinBinding, type CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT, workshopCharacterPoolLegacyReplaceStrings,
  workshopCharacterPoolFindRegex, isWorkshopCharacterPoolLegacyBody,
} from '@daoyuan/domain/tavern/character-regex-contract';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import { previewerEntryKind } from './kinds';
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
export function capturedBuiltinRecord(
  entry: CardBuiltinEntry,
  snapshot: LocalSnapshotV1,
  sourceIndex: number | null | undefined,
) {
  if (sourceIndex == null) return null;
  const source = previewerEntryKind(entry.kind).source;
  const projection = source.projections(snapshot)[sourceIndex];
  if (!projection?.locator || projection.enabled === null) return null;
  return {
    ...projection.locator,
    enabled: projection.enabled,
    identity: projection.contentIdentity,
    managed: entry.kind === 'script' && source.managed(snapshot, sourceIndex) !== null,
  };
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
    preinstalledDlcs: binding.manifest.preinstalledDlcs,
    definitions,
    verified,
    history,
    canReplace(entryId: string) {
      const entry = definitions.get(entryId);
      const record = entry && capturedBuiltinRecord(entry, snapshot, bindings.get(entryId)?.sourceIndex);
      return !!record && matchesBuiltinBinding(entry.sourceBinding, record);
    },
    observed(entryId: string) {
      const entry = definitions.get(entryId);
      const capture = entry && capturedBuiltinRecord(entry, snapshot, bindings.get(entryId)?.sourceIndex);
      if (!capture || !entry || entry.kind === 'script') return;
      const { identity, sourceName } = capture;
      if (identity.kind === 'tavern-observable') return { sourceName, observable: identity.value };
      try {
        const observable = previewerEntryKind(entry.kind).tavern!.observable(identity.value);
        return { sourceName, observable };
      } catch {
        // A malformed file record cannot prove a usable injection body.
        return;
      }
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
      const capture = located?.status === 'exact' ? capturedBuiltinRecord(entry, snapshot, located.sourceIndex) : null;
      const exact = capture && matchesBuiltinBinding(entry.sourceBinding, capture) ? capture : null;
      const original = previewerEntryKind(entry.kind).core?.original(entry, exact) ?? null;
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
  const capture = capturedBuiltinRecord(entry, snapshot, sourceIndex);
  return capture === null ? null : previewerEntryKind(entry.kind).core?.compare(capture.identity, expected) ?? null;
}
