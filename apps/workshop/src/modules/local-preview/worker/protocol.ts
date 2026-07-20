import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
  installedPackageReleaseRecognitionDiagnosticCodes,
  localCardManifestBindingDiagnosticCodes,
} from '@/modules/local-preview/domain';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';

export const WorkshopPreviewWorkerMessageSchemaVersion = 1 as const;

const actionIdSchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);

const sessionRevisionSchema = z.number().int().nonnegative().safe();
const releaseDocumentRequestIdSchema = actionIdSchema;

function boundedTransferableBytesSchema(maximumBytes: number) {
  return z.custom<Uint8Array>(
    (value) => value instanceof Uint8Array,
    { message: 'Expected Uint8Array bytes' },
  ).refine(
    (value) => value.byteLength <= maximumBytes,
    `Byte sequence cannot exceed ${maximumBytes} bytes`,
  ).transform((value) => Uint8Array.from(value));
}

const descriptorBytesSchema = boundedTransferableBytesSchema(
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
);
const indexBytesSchema = boundedTransferableBytesSchema(
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
);
const cardBytesSchema = boundedTransferableBytesSchema(
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.utf8Bytes,
);
const releaseDocumentBytesValueSchema = boundedTransferableBytesSchema(
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
);

const actionMetadataShape = {
  sessionRevision: sessionRevisionSchema,
  actionId: actionIdSchema,
} as const;

const publicPackageIdSchema = z.string().min(1).max(512);
const publicPackageVersionSchema = z.string().min(1).max(64);

const exactReleaseSelectionSchemaV1 = z.object({
  packageId: publicPackageIdSchema,
  version: publicPackageVersionSchema,
});

const releaseDocumentBytesSchemaV1 = z.object({
  bytes: releaseDocumentBytesValueSchema,
});

const releaseDocumentClosureBytesSchemaV1 = z.unknown().superRefine(
  (input: unknown, context) => {
    if (!Array.isArray(input)) return;
    let totalBytes = 0;
    for (const value of input) {
      if (typeof value !== 'object' || value === null) continue;
      const bytes = (value as Record<PropertyKey, unknown>).bytes;
      if (bytes instanceof Uint8Array) totalBytes += bytes.byteLength;
      if (totalBytes > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES) {
        context.addIssue({
          code: 'custom',
          message: 'ReleaseDocument closure bytes exceed the client profile',
        });
        return;
      }
    }
  },
).pipe(
  z.array(releaseDocumentBytesSchemaV1).max(REGISTRY_PREVIEW_MAX_RELEASES),
);

const packageIntentSchemaV1 = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('add-unlocked') }),
  z.object({
    operation: z.literal('pin'),
    version: publicPackageVersionSchema,
  }),
  z.object({ operation: z.literal('remove') }),
  z.object({ operation: z.literal('clear') }),
]);

export const workshopPreviewWorkerRequestDataSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('bootstrap-registry'),
      descriptorBytes: descriptorBytesSchema,
      indexBytes: indexBytesSchema,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('import-card'),
      cardBytes: cardBytesSchema,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('set-package-intent'),
      packageId: publicPackageIdSchema,
      intent: packageIntentSchemaV1,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('undo'),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('prepare-release-documents'),
      selections: z.array(exactReleaseSelectionSchemaV1)
        .max(REGISTRY_PREVIEW_MAX_RELEASES),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('complete-release-documents'),
      requestId: releaseDocumentRequestIdSchema,
      documents: releaseDocumentClosureBytesSchemaV1,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('expire'),
    }),
  ],
);

const workerAnalysisReasonSchemaV1 = z.enum([
  'initializing',
  'pending-card-context',
  'solver-not-implemented',
  'unsupported-card',
  'snapshot-expired',
  'check-incomplete',
  'ended-reload-required',
]);

const workerTransitionSchemaV1 = z.enum([
  'registry-ready',
  'first-card-merged',
  'card-replaced',
  'intent-updated',
  'undo-applied',
  'release-documents-hydrated',
  'snapshot-expired',
]);

const workerCardSummarySchemaV1 = z.object({
  status: z.enum(['generic', 'exact', 'unsupported-card']),
  coverage: z.literal('partial'),
  coreVersion: z.string().nullable(),
  managedEntries: z.object({
    exact: z.number().int().nonnegative().safe(),
    modified: z.number().int().nonnegative().safe(),
    ambiguous: z.number().int().nonnegative().safe(),
    unmatched: z.number().int().nonnegative().safe(),
  }),
  diagnostics: z.array(z.enum(localCardManifestBindingDiagnosticCodes))
    .max(4_096),
});

const workerInstalledReleaseSummarySchemaV1 = z.object({
  packageId: publicPackageIdSchema,
  version: publicPackageVersionSchema,
  status: z.enum([
    'available',
    'yanked',
    'withdrawn',
    'not-in-snapshot',
    'artifact-mismatch',
  ]),
  diagnostics: z.array(z.enum(installedPackageReleaseRecognitionDiagnosticCodes))
    .max(16),
});

const workerPackageIntentSummarySchemaV1 = z.object({
  packageId: publicPackageIdSchema,
  operation: z.enum(['add-unlocked', 'pin', 'remove']),
  version: publicPackageVersionSchema.nullable(),
});

const workerClosureSummarySchemaV1 = z.object({
  status: z.enum(['complete', 'unverified-withdrawn']),
  releases: z.number().int().nonnegative().safe(),
  releaseDocumentBytes: z.number().int().nonnegative().safe(),
  entries: z.number().int().nonnegative().safe(),
  withdrawn: z.number().int().nonnegative().safe(),
});

const workerReleaseDocumentFetchResourceSchemaV1 = z.object({
  url: z.url().max(2_560),
  byteLength: z.number().int().positive().safe()
    .max(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES),
});

export const workshopPreviewWorkerViewStateSchemaV1 = z.object({
  analysis: z.object({
    status: z.enum(['checking', 'no-verdict']),
    verdict: z.null(),
    reason: workerAnalysisReasonSchemaV1,
  }),
  readOnly: z.boolean(),
  card: workerCardSummarySchemaV1.nullable(),
  installedReleases: z.array(workerInstalledReleaseSummarySchemaV1)
    .max(10_000),
  packageIntents: z.array(workerPackageIntentSummarySchemaV1).max(10_000),
  locks: z.number().int().nonnegative().safe(),
  exclusions: z.number().int().nonnegative().safe(),
  undoDepth: z.number().int().nonnegative().safe(),
  closure: workerClosureSummarySchemaV1.nullable(),
  transition: workerTransitionSchemaV1.nullable(),
});

export const workshopPreviewWorkerErrorCodeSchemaV1 = z.enum([
  'REGISTRY_NOT_READY',
  'REGISTRY_INVALID',
  'SNAPSHOT_EXPIRED',
  'READ_ONLY',
  'CARD_INVALID',
  'CARD_ANALYSIS_INCOMPLETE',
  'PACKAGE_SELECTION_INVALID',
  'UNDO_UNAVAILABLE',
  'RELEASE_DOCUMENT_CLOSURE_INVALID',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
  'INTERNAL',
]);

export const workshopPreviewWorkerResponseDataSchemaV1 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('progress'),
      state: workshopPreviewWorkerViewStateSchemaV1,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('state'),
      state: workshopPreviewWorkerViewStateSchemaV1,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('error'),
      code: workshopPreviewWorkerErrorCodeSchemaV1,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('stale'),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('release-document-fetch-plan'),
      requestId: releaseDocumentRequestIdSchema,
      resources: z.array(workerReleaseDocumentFetchResourceSchemaV1)
        .max(REGISTRY_PREVIEW_MAX_RELEASES),
    }),
    z.object({
      kind: z.literal('snapshot-expired'),
      state: workshopPreviewWorkerViewStateSchemaV1,
    }),
  ],
);

const requestEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersion,
  workshopPreviewWorkerRequestDataSchemaV1,
);

const responseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersion,
  workshopPreviewWorkerResponseDataSchemaV1,
);

export type WorkshopPreviewWorkerRequestV1 = z.infer<
  typeof workshopPreviewWorkerRequestDataSchemaV1
>;
export type WorkshopPreviewWorkerResponseV1 = z.infer<
  typeof workshopPreviewWorkerResponseDataSchemaV1
>;
export type WorkshopPreviewWorkerViewStateV1 = z.infer<
  typeof workshopPreviewWorkerViewStateSchemaV1
>;
export type WorkshopPreviewWorkerErrorCodeV1 = z.infer<
  typeof workshopPreviewWorkerErrorCodeSchemaV1
>;
/** V1 is the first message lineage; this explicit identity migration is kept for V2. */
export function migrateWorkshopPreviewWorkerRequestV1ToCurrent(
  input: WorkshopPreviewWorkerRequestV1,
): WorkshopPreviewWorkerRequestV1 {
  return workshopPreviewWorkerRequestDataSchemaV1.parse(input);
}

/** V1 is the first message lineage; this explicit identity migration is kept for V2. */
export function migrateWorkshopPreviewWorkerResponseV1ToCurrent(
  input: WorkshopPreviewWorkerResponseV1,
): WorkshopPreviewWorkerResponseV1 {
  return workshopPreviewWorkerResponseDataSchemaV1.parse(input);
}

const requestCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
  dataSchema: workshopPreviewWorkerRequestDataSchemaV1,
  persistedSchema: requestEnvelopeSchemaV1,
  migrate: (persisted) => migrateWorkshopPreviewWorkerRequestV1ToCurrent(
    persisted.data,
  ),
});

const responseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
  dataSchema: workshopPreviewWorkerResponseDataSchemaV1,
  persistedSchema: responseEnvelopeSchemaV1,
  migrate: (persisted) => migrateWorkshopPreviewWorkerResponseV1ToCurrent(
    persisted.data,
  ),
});

export function encodeWorkshopPreviewWorkerRequest(
  input: WorkshopPreviewWorkerRequestV1,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopPreviewWorkerRequest(
  input: unknown,
): WorkshopPreviewWorkerRequestV1 {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopPreviewWorkerResponse(
  input: WorkshopPreviewWorkerResponseV1,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopPreviewWorkerResponse(
  input: unknown,
): WorkshopPreviewWorkerResponseV1 {
  return responseCodec.decode(input).data;
}
