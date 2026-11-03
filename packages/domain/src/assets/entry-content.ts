import { createCurrentVersionedEnvelopeCodec, createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  WORKSHOP_ENTRY_RESOURCE_KINDS,
  regexLocalIdSchema,
} from '@daoyuan/domain/entry-content/resource';
import { blobIdSchema, entryIdSchema } from '@daoyuan/domain/mod-content';
import { entryTextSchema } from '@daoyuan/domain/mod-content/primitives';

import {
  workshopImageUploadClientRequestIdSchema,
  workshopImageUploadIntentIdSchema,
} from './contracts';

/**
 * Browser protocol for Regex/script entry-content resources. It reuses the
 * image upload lifecycle (intent, exact-length body, attach in the Draft CAS)
 * as its own v1 lineage; JSON preparation replaces image normalization.
 */
const WorkshopEntryContentProtocolSchemaVersion = 1 as const;

/** Server-owned canonical JSON profile of a stored entry-content resource. */
export const WORKSHOP_ENTRY_CONTENT_PROFILE = 'entry-content-canonical-json-v1' as const;

export const workshopEntryContentResourceKindSchema = z.enum(WORKSHOP_ENTRY_RESOURCE_KINDS);

const entryContentByteLengthSchema = z.number()
  .int()
  .positive()
  .max(WORKSHOP_ENTRY_CONTENT_MAX_BYTES)
  .safe();

const beginEntryContentUploadCommandDataSchemaV1 = z.object({
  draftId: z.uuidv7(),
  clientRequestId: workshopImageUploadClientRequestIdSchema,
  resourceKind: workshopEntryContentResourceKindSchema,
  declaredByteLength: entryContentByteLengthSchema,
});

export const beginEntryContentUploadCommandCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopEntryContentProtocolSchemaVersion,
  dataSchema: beginEntryContentUploadCommandDataSchemaV1,
});

export const begunEntryContentUploadSchemaV1 = createEnvelopeSchema(
  WorkshopEntryContentProtocolSchemaVersion,
  z.object({
    uploadIntentId: workshopImageUploadIntentIdSchema,
    status: z.literal('reserved'),
    uploadDeadlineAt: z.iso.datetime({ offset: true }),
    maximumSizeInBytes: entryContentByteLengthSchema,
    mediaType: z.literal(WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE),
  }),
);

export const uploadEntryContentCommandSchemaV1 = createEnvelopeSchema(
  WorkshopEntryContentProtocolSchemaVersion,
  z.object({ uploadIntentId: workshopImageUploadIntentIdSchema }),
);

/** Metadata seeded from the uploaded native object for a newly created entry. */
const entryContentSeedSchemaV1 = z.object({
  name: entryTextSchema,
  enabled: z.boolean(),
  localId: regexLocalIdSchema.nullable(),
});

export const uploadedEntryContentSchemaV1 = createEnvelopeSchema(
  WorkshopEntryContentProtocolSchemaVersion,
  z.object({
    uploadIntentId: workshopImageUploadIntentIdSchema,
    status: z.literal('ready'),
    resourceKind: workshopEntryContentResourceKindSchema,
    blobId: blobIdSchema,
    byteLength: entryContentByteLengthSchema,
    /** True when equal canonical bytes already existed in the package. */
    reused: z.boolean(),
    seed: entryContentSeedSchemaV1,
  }),
);

const attachEntryContentOperationSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('create'),
    name: entryTextSchema,
    enabled: z.boolean(),
    localId: regexLocalIdSchema.nullable(),
  }),
  z.object({
    kind: z.literal('replace'),
    entryId: entryIdSchema,
  }),
]);

const attachEntryContentBodyDataSchemaV1 = z.object({
  draftId: z.uuidv7(),
  expectedRevision: z.number().int().nonnegative().safe(),
  operation: attachEntryContentOperationSchemaV1,
});

export const attachEntryContentBodySchemaV1 = createEnvelopeSchema(
  WorkshopEntryContentProtocolSchemaVersion,
  attachEntryContentBodyDataSchemaV1,
);

export const attachEntryContentCommandSchemaV1 = createEnvelopeSchema(
  WorkshopEntryContentProtocolSchemaVersion,
  attachEntryContentBodyDataSchemaV1.extend({
    uploadIntentId: workshopImageUploadIntentIdSchema,
  }),
);

export const attachedEntryContentSchemaV1 = createEnvelopeSchema(
  WorkshopEntryContentProtocolSchemaVersion,
  z.object({
    draftId: z.uuidv7(),
    entryId: entryIdSchema,
    revision: z.number().int().positive().safe(),
    /** `unchanged` when a replacement resolved to the entry's current resource. */
    status: z.enum(['attached', 'unchanged']),
  }),
);

export type WorkshopEntryContentResourceKind = z.infer<typeof workshopEntryContentResourceKindSchema>;
export type BeginEntryContentUploadCommandV1 = z.infer<typeof beginEntryContentUploadCommandCodec.decodedSchema>;
export type BegunEntryContentUploadV1 = z.infer<typeof begunEntryContentUploadSchemaV1>;
export type UploadEntryContentCommandV1 = z.infer<typeof uploadEntryContentCommandSchemaV1>;
export type UploadedEntryContentV1 = z.infer<typeof uploadedEntryContentSchemaV1>;
export type AttachEntryContentCommandV1 = z.infer<typeof attachEntryContentCommandSchemaV1>;
export type AttachedEntryContentV1 = z.infer<typeof attachedEntryContentSchemaV1>;
