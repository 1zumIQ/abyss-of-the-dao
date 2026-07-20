import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  builtinEntryIdSchema,
  cardCoreVersionSchema,
  sourceBindingSchemaV1,
  sourceContentHashSchema,
  type SourceBindingV1,
} from './contracts';

export const CARD_MANIFEST_PRESENTATION_SCHEMA_VERSION = 1 as const;
export const CARD_MANIFEST_SAFE_PREVIEW_LENGTH = 280 as const;

export const builtinEntryPresentationSchemaV1 = z.strictObject({
  entryId: builtinEntryIdSchema,
  sourceBinding: sourceBindingSchemaV1,
  managementPath: z.string().min(1).max(512),
  safePreview: z.string().max(CARD_MANIFEST_SAFE_PREVIEW_LENGTH).nullable(),
});

export const cardManifestPresentationDataSchemaV1 = z.object({
  coreVersion: cardCoreVersionSchema,
  sourceContentHash: sourceContentHashSchema,
  entries: z.array(builtinEntryPresentationSchemaV1),
}).superRefine(({ entries }, context) => {
  const entryIds = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (entryIds.has(entry.entryId)) {
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'entryId'],
        message: `Duplicate built-in presentation entry: ${entry.entryId}`,
      });
    }
    entryIds.add(entry.entryId);
  }
});

export const cardManifestPresentationEnvelopeSchemaV1 = createEnvelopeSchema(
  CARD_MANIFEST_PRESENTATION_SCHEMA_VERSION,
  cardManifestPresentationDataSchemaV1,
);

export const cardManifestPresentationCodec = createVersionedEnvelopeCodec({
  schemaVersion: CARD_MANIFEST_PRESENTATION_SCHEMA_VERSION,
  dataSchema: cardManifestPresentationDataSchemaV1,
  persistedSchema: cardManifestPresentationEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

/**
 * Returns the stable source locator shown to configuration authors.
 *
 * Array position and mutable source names are intentionally absent: the path
 * is derived only from the binding kind and its exact SillyTavern source ID.
 */
export function deriveBuiltinEntryManagementPath(binding: SourceBindingV1): string {
  if (binding.sourceType === 'worldbook') {
    return `source.json#data.character_book.entries[id=${binding.sourceId}]`;
  }
  return `source.json#data.extensions.regex_scripts[id=${binding.sourceId}]`;
}

/**
 * Produces display-only text. React and other consumers must continue to
 * render the returned value as text; source markup is never interpreted.
 */
export function createSafeEntryPreview(value: string): string | null {
  const normalized = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (normalized.length === 0) return null;

  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let preview = '';
  for (const { segment } of segmenter.segment(normalized)) {
    if (preview.length + segment.length > CARD_MANIFEST_SAFE_PREVIEW_LENGTH) break;
    preview += segment;
  }
  return preview;
}

export type BuiltinEntryPresentationV1 = z.infer<
  typeof builtinEntryPresentationSchemaV1
>;
export type CardManifestPresentationDataV1 = z.infer<
  typeof cardManifestPresentationDataSchemaV1
>;
export type CardManifestPresentationEnvelopeV1 = SchemaEnvelope<
  typeof CARD_MANIFEST_PRESENTATION_SCHEMA_VERSION,
  CardManifestPresentationDataV1
>;
