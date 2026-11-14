import {
  createCurrentVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { workshopTavernSnapshotSchemaV4 } from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import { z } from 'zod';
import {
  localSnapshotDecodeErrorCodes,
  type LocalSnapshotDecodeError,
} from '@daoyuan/previewer/domain/errors';

import {
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
  localSnapshotResourceNames,
} from '@daoyuan/previewer/domain/limits';
import {
  localPreviewDirectSwitchActionSchemaV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  localPreviewPackageContentEntrySelectionSchemaV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  localPreviewSolverFailureStages,
} from '@daoyuan/previewer/domain/resolver/kernel';
import {
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
} from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/authority';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import {
  createEmptyLocalPreviewProjectionV1,
  localPreviewProfileViolationSchemaV1,
  localPreviewProjectionSchemaV1,
} from '@daoyuan/previewer/view-model';
import {
  localPreviewNoVerdictReasons,
  type LocalPreviewNoVerdictReason,
} from '@daoyuan/previewer/domain/verdict';

import { workshopWorkerExceptionSchemaV1 } from './worker-exception';

/** v4 carries a failure's exception as bounded text instead of a cloned Error. */
export const WorkshopPreviewWorkerMessageSchemaVersion = 4 as const;

export function createEmptyWorkshopPreviewWorkerProjection(
  reason: LocalPreviewNoVerdictReason = 'pending-card-context',
) {
  return createEmptyLocalPreviewProjectionV1(reason);
}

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
  );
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
const tavernSnapshotBytesSchema = boundedTransferableBytesSchema(
  WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes,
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

const workshopPreviewWorkerBaseRequestDataSchema = z.discriminatedUnion(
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
      kind: z.literal('set-package-intents'),
      intents: z.array(z.object({
        packageId: publicPackageIdSchema,
        intent: packageIntentSchemaV1,
      }))
        .min(1)
        .max(REGISTRY_PREVIEW_MAX_RELEASES)
        .refine((intents) => (
          new Set(intents.map(({ packageId }) => packageId)).size === intents.length
        )),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('select-component'),
      componentId: z.string().min(1).max(160).regex(/^daoyuan\.[^\s:]+$/u),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('undo'),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('reset-changes'),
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

const packageContentActionSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('restore-entry-original'),
    entryId: localPreviewPackageContentEntrySelectionSchemaV1.shape.entryId,
  }),
  z.object({ kind: z.literal('restore-package-original') }),
]);

/**
 * Actual-only verification and direct local-edit actions never invoke a
 * resolver and therefore cannot produce a verdict.
 */
const currentPreviewWorkerRequestDataSchema = z.union([
  workshopPreviewWorkerBaseRequestDataSchema,
  z.discriminatedUnion('kind', [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('prepare-actual-release-documents'),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('complete-actual-release-documents'),
      requestId: releaseDocumentRequestIdSchema,
      documents: releaseDocumentClosureBytesSchemaV1,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('apply-direct-switch'),
      action: localPreviewDirectSwitchActionSchemaV1,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('apply-package-content'),
      packageId: localPreviewPackageContentEntrySelectionSchemaV1.shape.packageId,
      version: localPreviewPackageContentEntrySelectionSchemaV1.shape.version,
      operation: packageContentActionSchemaV1,
    }),
  ]),
]);

/**
 * Browser-local resolution accepts a bounded Tavern snapshot directly. The
 * snapshot bytes retain their own independently versioned decoder.
 */
const workshopPreviewWorkerCurrentRequestDataSchema = z.union([
  currentPreviewWorkerRequestDataSchema,
  z.discriminatedUnion('kind', [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('repair'),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('import-tavern-snapshot'),
      snapshotId: workshopTavernSnapshotSchemaV4.shape.snapshotId,
      snapshotBytes: tavernSnapshotBytesSchema,
    }),
  ]),
]);

const workerPackageIntentDirectionSchemaV1 = z.enum(['install', 'uninstall']);

const workerCardSummarySchemaV1 = z.object({
  status: z.enum(['generic', 'exact', 'unsupported-card']),
  coreVersion: z.string().nullable(),
});

const workerReleaseDocumentFetchResourceSchemaV1 = z.object({
  url: z.url().max(2_560),
  byteLength: z.number().int().positive().safe()
    .max(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES),
});

const workshopPreviewWorkerViewStateBaseSchema = z.object({
  readOnly: z.boolean(),
  card: workerCardSummarySchemaV1.nullable(),
  undoDepth: z.number().int().nonnegative().safe(),
  // Direction of the committed package intent; null for non-package actions
  // and idempotent intents.
  packageIntentDirection: workerPackageIntentDirectionSchemaV1.nullable(),
});

const workerAnalysisReasonSchema = z.enum([
  ...localPreviewNoVerdictReasons,
  'initializing',
  'check-incomplete',
  'ended-reload-required',
]).exclude(['checking']);

const workerAnalysisSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('checking'),
    verdict: z.null(),
    reason: z.literal('checking'),
  }),
  z.object({
    status: z.literal('no-verdict'),
    verdict: z.null(),
    reason: workerAnalysisReasonSchema,
  }),
  z.object({
    status: z.literal('verdict'),
    verdict: z.enum(['valid', 'valid-with-warnings', 'invalid']),
    reason: z.null(),
  }),
]);

export const workshopPreviewWorkerCurrentViewStateSchema =
  workshopPreviewWorkerViewStateBaseSchema.extend({
    analysis: workerAnalysisSchema,
    projection: localPreviewProjectionSchemaV1,
  });

const workshopPreviewWorkerActionErrorCodeSchema = z.enum([
  'CARD_ANALYSIS_INCOMPLETE',
  'PACKAGE_SELECTION_INVALID',
  'UNDO_UNAVAILABLE',
  'RELEASE_DOCUMENT_CLOSURE_INVALID',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
]);

const localSnapshotResourceViolationSchema = z.object({
  resource: z.enum(localSnapshotResourceNames),
  limit: z.number().int().nonnegative().safe(),
  actual: z.number().int().nonnegative().safe(),
  stage: z.enum(['file-preflight', 'decoded-input', 'json-structure']),
});

const workshopPreviewFailureDiagnosticSchema = z.object({
  stage: z.enum(['snapshot-decode', 'snapshot-import', 'release-document-load', 'automatic-check']),
  code: z.enum([
    'TAVERN_SNAPSHOT_DECODE_FAILED', 'TAVERN_SNAPSHOT_IMPORT_FAILED',
    'RELEASE_DOCUMENT_LOAD_FAILED', 'AUTOMATIC_CHECK_FAILED',
    'LOCAL_PREVIEW_PROJECTION_INVALID',
  ]).optional(),
  /** Present when a client profile limit actually stopped the check. */
  profileViolation: localPreviewProfileViolationSchemaV1.optional(),
});

const failureCorrelationShape = {
  failureId: z.uuid().nullable().optional(),
  diagnostic: workshopPreviewFailureDiagnosticSchema.optional(),
  // Structured clone keeps neither an Error's name nor, in WebKit, its cause.
  exception: workshopWorkerExceptionSchemaV1.optional(),
  // Own properties do not cross with the exception text, and this one selects the page's copy.
  crypto: z.object({
    reason: z.enum(['CRYPTO_UNAVAILABLE', 'CRYPTO_ALGORITHM_UNSUPPORTED', 'CRYPTO_OPERATION_FAILED']),
    algorithm: z.enum(['Ed25519', 'P-256', 'SHA-256']),
    operation: z.enum(['digest', 'export-key', 'generate-key', 'import-key', 'sign', 'verify']),
  }).optional(),
};

const workshopPreviewWorkerCurrentFailureSchema = z.discriminatedUnion(
  'category',
  [
    z.object({
      ...failureCorrelationShape,
      category: z.literal('registry'),
      code: z.enum(['REGISTRY_NOT_READY', 'REGISTRY_INVALID']),
      stage: z.null(),
    }),
    z.object({
      ...failureCorrelationShape,
      category: z.literal('lifecycle'),
      code: z.enum(['SNAPSHOT_EXPIRED', 'READ_ONLY']),
      stage: z.null(),
    }),
    z.object({
      ...failureCorrelationShape,
      category: z.literal('input'),
      code: z.literal('CARD_INVALID'),
      stage: z.null(),
      reason: z.enum(localSnapshotDecodeErrorCodes).optional(),
      resourceViolation: localSnapshotResourceViolationSchema.optional(),
    }),
    z.object({
      ...failureCorrelationShape,
      category: z.literal('action'),
      code: workshopPreviewWorkerActionErrorCodeSchema,
      stage: z.null(),
      reason: z.literal('preset-only-package').optional(),
    }),
    z.object({
      ...failureCorrelationShape,
      category: z.literal('resolver'),
      code: z.literal('RESOLVER_FAILED'),
      stage: z.enum(localPreviewSolverFailureStages),
    }),
    z.object({
      ...failureCorrelationShape,
      category: z.literal('internal'),
      code: z.literal('INTERNAL'),
      stage: z.null(),
    }),
  ],
);

export function mapLocalSnapshotDecodeErrorToWorkerFailure(
  error: LocalSnapshotDecodeError,
): WorkshopPreviewWorkerFailure {
  return workshopPreviewWorkerCurrentFailureSchema.parse({
    category: 'input', code: 'CARD_INVALID', stage: null,
    reason: error.code,
    ...(error.resourceViolation ? { resourceViolation: error.resourceViolation } : {}),
  });
}

const workshopPreviewWorkerCurrentResponseDataSchema =
  z.discriminatedUnion('kind', [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('progress'),
      state: workshopPreviewWorkerCurrentViewStateSchema,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('state'),
      state: workshopPreviewWorkerCurrentViewStateSchema,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('error'),
      failure: workshopPreviewWorkerCurrentFailureSchema,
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
      ...actionMetadataShape,
      kind: z.literal('snapshot-expired'),
      state: workshopPreviewWorkerCurrentViewStateSchema,
    }),
  ]);

export type WorkshopPreviewWorkerRequest = z.infer<
  typeof workshopPreviewWorkerCurrentRequestDataSchema
>;
export type WorkshopPreviewWorkerResponse = z.infer<
  typeof workshopPreviewWorkerCurrentResponseDataSchema
>;
export type WorkshopPreviewWorkerViewState = z.infer<
  typeof workshopPreviewWorkerCurrentViewStateSchema
>;
export type WorkshopPreviewPackageIntentDirection = z.infer<
  typeof workerPackageIntentDirectionSchemaV1
>;
export type WorkshopPreviewWorkerFailure = z.infer<
  typeof workshopPreviewWorkerCurrentFailureSchema
>;
export type WorkshopPreviewWorkerErrorCode = Exclude<
  WorkshopPreviewWorkerFailure['code'],
  'RESOLVER_FAILED'
>;

export function mapWorkshopPreviewWorkerErrorCodeToFailure(
  code: WorkshopPreviewWorkerErrorCode,
): WorkshopPreviewWorkerFailure {
  switch (code) {
    case 'REGISTRY_NOT_READY':
    case 'REGISTRY_INVALID':
      return { category: 'registry', code, stage: null };
    case 'SNAPSHOT_EXPIRED':
    case 'READ_ONLY':
      return { category: 'lifecycle', code, stage: null };
    case 'CARD_INVALID':
      return { category: 'input', code, stage: null };
    case 'CARD_ANALYSIS_INCOMPLETE':
    case 'PACKAGE_SELECTION_INVALID':
    case 'UNDO_UNAVAILABLE':
    case 'RELEASE_DOCUMENT_CLOSURE_INVALID':
    case 'CLIENT_PROFILE_LIMIT_EXCEEDED':
      return { category: 'action', code, stage: null };
    case 'INTERNAL':
      return { category: 'internal', code, stage: null };
  }
}

// Each session owns its dedicated Worker and same-build decoder. The lifecycle
// and reference closure are documented in docs/architecture/schema-evolution.md.
const requestCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
  dataSchema: workshopPreviewWorkerCurrentRequestDataSchema,
});

const responseCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
  dataSchema: workshopPreviewWorkerCurrentResponseDataSchema,
});

export function encodeWorkshopPreviewWorkerRequest(
  input: WorkshopPreviewWorkerRequest,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopPreviewWorkerRequest(
  input: unknown,
): WorkshopPreviewWorkerRequest {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopPreviewWorkerResponse(
  input: WorkshopPreviewWorkerResponse,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopPreviewWorkerResponse(
  input: unknown,
): WorkshopPreviewWorkerResponse {
  return responseCodec.decode(input).data;
}
export {
  projectWorkshopWorkerException,
  readWorkshopWorkerErrorEvent,
  restoreWorkshopWorkerException,
  WorkshopWorkerUncaughtError,
  type WorkshopWorkerExceptionV1,
} from './worker-exception';
