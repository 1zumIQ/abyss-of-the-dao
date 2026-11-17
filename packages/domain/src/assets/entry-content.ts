import { createCurrentVersionedEnvelopeCodec, createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
  WORKSHOP_ENTRY_RESOURCE_KINDS,
  draftEntryResourceReferenceMembers,
  entryContentByteLengthSchema,
  regexLocalIdSchema,
} from '@daoyuan/domain/entry-content/resource';
import { blobIdSchema, entryIdSchema } from '@daoyuan/domain/mod-content/primitives';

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

/**
 * How long an entry-content upload stays attachable. One import attaches all
 * its uploads in a single command, so the first must outlive the last: at the
 * entry limit, uploading takes tens of minutes. Each body is still read within
 * the image upload deadline. `workshop_upload_intents_deadline` admits this value.
 */
export const WORKSHOP_ENTRY_CONTENT_UPLOAD_DEADLINE_MS = 60 * 60 * 1000;

export const workshopEntryContentResourceKindSchema = z.enum(WORKSHOP_ENTRY_RESOURCE_KINDS);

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

/**
 * Metadata of a newly created entry: seeded from the uploaded native object
 * and sent back when the entry is created. The name is the Draft reference
 * name of either resource kind (the intent, not the body, names the kind), so
 * an imported Tavern body's empty name stays admissible.
 */
export const entryContentSeedSchemaV1 = z.object({
  name: z.union([
    draftEntryResourceReferenceMembers.regex.shape.name,
    draftEntryResourceReferenceMembers.script.shape.name,
  ]),
  enabled: z.boolean(),
  localId: regexLocalIdSchema.nullable(),
});

/**
 * One ready upload a structural Draft command creates as a new entry, with
 * its seeded metadata. Every attachment of one command commits with it or
 * not at all.
 */
export const entryContentCreateAttachmentSchemaV1 = entryContentSeedSchemaV1.extend({
  uploadIntentId: workshopImageUploadIntentIdSchema,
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
  entryContentSeedSchemaV1.extend({ kind: z.literal('create') }),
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
    /**
     * The Draft revision after the operation. An `unchanged` replacement in an
     * untouched new-version or rejected-revision Draft stays at revision 0.
     */
    revision: z.number().int().nonnegative().safe(),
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
export type EntryContentCreateAttachmentV1 = z.infer<typeof entryContentCreateAttachmentSchemaV1>;
