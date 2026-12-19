import { WorkshopImageError } from '@daoyuan/domain/assets';
import { CURRENT_WORKSHOP_ENTRY_BODY_VERSION } from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  parseEntryContentResource,
  seedWorkshopEntryResourceMetadata,
  type WorkshopEntryResourceKind,
  type WorkshopEntryResourceMetadata,
} from '@daoyuan/domain/entry-content/resource';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import * as Effect from 'effect/Effect';
import { promiseFunction } from '@daoyuan/effect-kit/ports';

import { parseTavernJsonImportEntry } from './tavern-json-import';

export type PreparedWorkshopEntryContent = Readonly<{
  canonicalBytes: Uint8Array;
  contentVersion: number;
  /** Metadata a newly created entry is seeded with. */
  seed: WorkshopEntryResourceMetadata;
}>;

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
const utf8Encoder = new TextEncoder();

/**
 * Prepares one uploaded native Regex/script object as an immutable resource:
 * the Tavern JSON importer's normalization and checks, then the canonical
 * tagged Draft entry the resource stores. The server runs this; a client
 * preview never decides what is stored.
 */
export const prepareWorkshopEntryContentResource = promiseFunction(Effect.fn('editor.prepare-workshop-entry-content-resource')(function* (input: Readonly<{
  resourceKind: WorkshopEntryResourceKind;
  bytes: Uint8Array;
  scriptAuthoringEnabled: boolean;
}>): Effect.fn.Return<PreparedWorkshopEntryContent, unknown> {
  let text: string;
  try {
    text = utf8Decoder.decode(input.bytes);
  } catch (error) {
    throw new WorkshopImageError('ENTRY_CONTENT_INVALID', 'Entry content is not UTF-8 text', { cause: error });
  }
  const imported = parseTavernJsonImportEntry(text, { scriptEditingEnabled: input.scriptAuthoringEnabled });
  if (imported === 'too-large') {
    throw new WorkshopImageError('ENTRY_CONTENT_SIZE_EXCEEDED', 'Entry content exceeds the authoring limit');
  }
  if (!imported) {
    throw new WorkshopImageError('ENTRY_CONTENT_INVALID', 'Entry content is not one importable native entry');
  }
  if (imported.entry.type !== input.resourceKind) {
    throw new WorkshopImageError('ENTRY_CONTENT_KIND_MISMATCH', 'Entry content is another entry kind');
  }
  // A resource stores a native body, tagged with the body vocabulary.
  const resource = parseEntryContentResource(input.resourceKind, {
    contentVersion: CURRENT_WORKSHOP_ENTRY_BODY_VERSION,
    type: imported.entry.type,
    content: imported.entry.content,
  });
  const canonicalBytes = utf8Encoder.encode(canonicalizeJson(resource));
  if (canonicalBytes.byteLength > WORKSHOP_ENTRY_CONTENT_MAX_BYTES) {
    throw new WorkshopImageError('ENTRY_CONTENT_SIZE_EXCEEDED', 'Entry content exceeds the resource limit');
  }
  return Object.freeze({
    canonicalBytes,
    contentVersion: resource.contentVersion,
    // The native Regex ID is an import value; a missing one gets a managed ID.
    seed: Object.freeze({ ...seedWorkshopEntryResourceMetadata(resource), localId: imported.sourceId }),
  });
}));
