import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';

import type { LocalCardManifestBindingV1 } from './card-manifest-binding';
import { previewerEntryKind, type PreviewerBuiltinCapture } from './kinds';
import type { LocalSnapshotV1 } from './local-snapshot';
import type { LocalPreviewCoreReplacementSource } from './replacements';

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
 * The single seam for registered card originals: the exact published Entry
 * Content of one built-in entry, or null when it cannot be read. The default
 * restores it per kind from the CardManifest and the exact capture; the
 * Worker puts the verified card originals document ahead of it
 * (`createLocalPreviewDocumentCoreOriginals`) without changing the analysis.
 */
export type LocalPreviewCoreOriginalsPort = (input: Readonly<{
  entry: CardBuiltinEntry;
  /** The located record while it still equals the published hash. */
  exactCapture: PreviewerBuiltinCapture | null;
}>) => WorkshopEntryPatchJson | null;

/** Each kind restores its original as the Tavern host does; a kind without built-in originals has none. */
export const localPreviewKindCoreOriginals: LocalPreviewCoreOriginalsPort = ({ entry, exactCapture }) => (
  previewerEntryKind(entry.kind).core?.original(entry, exactCapture) ?? null
);

/**
 * The originals a card originals document proved against the card's
 * manifest, by stable entry ID, ahead of the given port: the document's
 * original is the exact published one whatever the capture now holds, so a
 * target whose record a patch already changed keeps its original. An entry
 * the document does not prove falls back to the port.
 */
export function createLocalPreviewDocumentCoreOriginals(
  verified: ReadonlyMap<string, WorkshopEntryPatchJson>,
  fallback: LocalPreviewCoreOriginalsPort = localPreviewKindCoreOriginals,
): LocalPreviewCoreOriginalsPort {
  return (input) => verified.get(input.entry.entryId) ?? fallback(input);
}

/**
 * The exact card as the owner of built-in replacement targets. Each kind
 * reads its published original from registered card source exactly as the
 * Tavern host does; a kind without built-in originals, or a record that no
 * longer equals its published behavior, reads as unavailable, which blocks
 * every change that needs it.
 */
export function createLocalPreviewCoreReplacementSource(
  binding: LocalCardManifestBindingV1,
  snapshot: LocalSnapshotV1,
  originals: LocalPreviewCoreOriginalsPort = localPreviewKindCoreOriginals,
): LocalPreviewCoreReplacementSource | null {
  if (binding.status !== 'exact') return null;
  const definitions = new Map(binding.manifest.entries.map((entry) => [entry.entryId, entry] as const));
  const bindings = new Map(binding.entries.map((entry) => [entry.entryId, entry] as const));
  const restored = new Map<string, WorkshopEntryPatchJson | null>();
  return Object.freeze({
    version: binding.coreVersion,
    entries: binding.manifest.entries,
    original(entryId: string): WorkshopEntryPatchJson | null {
      if (restored.has(entryId)) return restored.get(entryId)!;
      const definition = definitions.get(entryId);
      const located = bindings.get(entryId);
      // The captured record stands for the published original only while it
      // still equals the published hash.
      const exactCapture = definition !== undefined && located?.status === 'exact' && located.sourceIndex !== null
        ? capturedRecord(definition, snapshot, located.sourceIndex)
        : null;
      const original = definition === undefined
        ? null
        : originals({ entry: definition, exactCapture });
      restored.set(entryId, original);
      return original;
    },
  });
}

/**
 * Whether a captured built-in record holds an installed replacement's
 * expected content, judged on controlled content only: the native switch and
 * unmanaged host metadata never count. Null when its kind cannot compare.
 */
export function localPreviewCoreObservedContentMatches(
  entry: CardBuiltinEntry,
  snapshot: LocalSnapshotV1,
  sourceIndex: number,
  expected: WorkshopEntryPatchJson,
): boolean | null {
  const capture = capturedRecord(entry, snapshot, sourceIndex);
  return capture === null ? null : previewerEntryKind(entry.kind).core?.matches(capture.identity, expected) ?? null;
}
