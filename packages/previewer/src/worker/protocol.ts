import { workshopEntryPatchTargetKey } from '@daoyuan/domain/entry-patch';
import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernSnapshotSchemaV4,
} from '@daoyuan/domain/tavern';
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
  type LocalPreviewProjectionV1,
} from '@daoyuan/previewer/view-model';
import {
  localPreviewNoVerdictReasons,
  type LocalPreviewNoVerdictReason,
} from '@daoyuan/previewer/domain/verdict';

import { workshopWorkerExceptionSchema } from './worker-exception';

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

const releaseDocumentBytesSchema = z.object({
  bytes: releaseDocumentBytesValueSchema,
});

const releaseDocumentClosureBytesSchema = z.unknown().superRefine(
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
  z.array(releaseDocumentBytesSchema).max(REGISTRY_PREVIEW_MAX_RELEASES),
);

const packageIntentSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('add-unlocked') }),
  z.object({
    operation: z.literal('pin'),
    version: publicPackageVersionSchema,
  }),
  z.object({ operation: z.literal('remove') }),
  z.object({ operation: z.literal('clear') }),
]);

const workshopPreviewWorkerBaseRequestSchema = z.discriminatedUnion(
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
      intent: packageIntentSchema,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('set-package-intents'),
      intents: z.array(z.object({
        packageId: publicPackageIdSchema,
        intent: packageIntentSchema,
      }))
        .min(1)
        .max(REGISTRY_PREVIEW_MAX_RELEASES)
        .refine((intents) => (
          new Set(intents.map(({ packageId }) => packageId)).size === intents.length
        )),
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
      documents: releaseDocumentClosureBytesSchema,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('expire'),
    }),
  ],
);

const replacementTargetSchema = z.strictObject({
  packageId: z.string().min(1).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier),
  entryId: z.string().min(1).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.identifier),
});

const packageContentActionSchema = z.discriminatedUnion('kind', [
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
const workshopPreviewWorkerLocalActionRequestSchema = z.union([
  workshopPreviewWorkerBaseRequestSchema,
  z.discriminatedUnion('kind', [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('prepare-actual-release-documents'),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('complete-actual-release-documents'),
      requestId: releaseDocumentRequestIdSchema,
      documents: releaseDocumentClosureBytesSchema,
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
      operation: packageContentActionSchema,
    }),
    // Restores entries patched in place to the content their providers
    // expect, overwriting local edits on the next apply. Kept as an undoable
    // intent; only a proposed target whose observed content differs counts.
    z.object({
      ...actionMetadataShape,
      kind: z.literal('restore-replacement-targets'),
      targets: z.array(replacementTargetSchema)
        .min(1)
        .max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries)
        .refine((targets) => (
          new Set(targets.map(workshopEntryPatchTargetKey)).size
            === targets.length
        ), 'Replacement targets must be unique'),
    }),
  ]),
]);

/**
 * Browser-local resolution accepts a bounded Tavern snapshot directly. The
 * snapshot bytes retain their own independently versioned decoder.
 */
const workshopPreviewWorkerRequestSchema = z.union([
  workshopPreviewWorkerLocalActionRequestSchema,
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

const workerPackageIntentDirectionSchema = z.enum(['install', 'uninstall']);

const workerCardSummarySchema = z.object({
  status: z.enum(['generic', 'exact', 'unsupported-card']),
  coreVersion: z.string().nullable(),
});

const workerReleaseDocumentFetchResourceSchema = z.object({
  url: z.url().max(2_560),
  byteLength: z.number().int().positive().safe()
    .max(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES),
});

const workshopPreviewWorkerViewStateBaseSchema = z.object({
  readOnly: z.boolean(),
  card: workerCardSummarySchema.nullable(),
  // Counts the replacement cards the Worker accepted. Each one discards the
  // previous card's plan, so a command made against an earlier baseline no
  // longer applies.
  baseline: z.number().int().nonnegative().safe(),
  undoDepth: z.number().int().nonnegative().safe(),
  // Direction of the committed package intent; null for non-package actions
  // and idempotent intents.
  packageIntentDirection: workerPackageIntentDirectionSchema.nullable(),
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

const workshopPreviewWorkerViewStateHeaderSchema =
  workshopPreviewWorkerViewStateBaseSchema.extend({
    analysis: workerAnalysisSchema,
  });

export const workshopPreviewWorkerViewStateSchema =
  workshopPreviewWorkerViewStateHeaderSchema.extend({
    projection: localPreviewProjectionSchemaV1,
  });

/**
 * Validates the view state's own fields around a projection that the
 * projection schema already produced, so the projection is not parsed again.
 * The result equals parsing the whole view state.
 */
export function createWorkshopPreviewWorkerViewState(
  header: Readonly<Record<
    Exclude<keyof WorkshopPreviewWorkerViewState, 'projection'>,
    unknown
  >>,
  validatedProjection: LocalPreviewProjectionV1,
): WorkshopPreviewWorkerViewState {
  return {
    ...workshopPreviewWorkerViewStateHeaderSchema.parse(header),
    projection: validatedProjection,
  };
}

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
  exception: workshopWorkerExceptionSchema.optional(),
  // Own properties do not cross with the exception text, and this one selects the page's copy.
  crypto: z.object({
    reason: z.enum(['CRYPTO_UNAVAILABLE', 'CRYPTO_ALGORITHM_UNSUPPORTED', 'CRYPTO_OPERATION_FAILED']),
    algorithm: z.enum(['Ed25519', 'P-256', 'SHA-256']),
    operation: z.enum(['digest', 'export-key', 'generate-key', 'import-key', 'sign', 'verify']),
  }).optional(),
};

const workshopPreviewWorkerFailureSchema = z.discriminatedUnion(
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
  return workshopPreviewWorkerFailureSchema.parse({
    category: 'input', code: 'CARD_INVALID', stage: null,
    reason: error.code,
    ...(error.resourceViolation ? { resourceViolation: error.resourceViolation } : {}),
  });
}

const workshopPreviewWorkerStateResponseHeaderSchema =
  z.discriminatedUnion('kind', [
    z.object({ ...actionMetadataShape, kind: z.literal('progress') }),
    z.object({ ...actionMetadataShape, kind: z.literal('state') }),
    z.object({ ...actionMetadataShape, kind: z.literal('snapshot-expired') }),
  ]);

const workshopPreviewWorkerResponseSchema =
  z.discriminatedUnion('kind', [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('progress'),
      state: workshopPreviewWorkerViewStateSchema,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('state'),
      state: workshopPreviewWorkerViewStateSchema,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('error'),
      failure: workshopPreviewWorkerFailureSchema,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('stale'),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('release-document-fetch-plan'),
      requestId: releaseDocumentRequestIdSchema,
      resources: z.array(workerReleaseDocumentFetchResourceSchema)
        .max(REGISTRY_PREVIEW_MAX_RELEASES),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('snapshot-expired'),
      state: workshopPreviewWorkerViewStateSchema,
    }),
  ]);

export type WorkshopPreviewWorkerRequest = z.infer<
  typeof workshopPreviewWorkerRequestSchema
>;
export type WorkshopPreviewWorkerResponse = z.infer<
  typeof workshopPreviewWorkerResponseSchema
>;
export type WorkshopPreviewWorkerViewState = z.infer<
  typeof workshopPreviewWorkerViewStateSchema
>;
type WorkshopPreviewWorkerStateResponse = Extract<
  WorkshopPreviewWorkerResponse,
  { state: WorkshopPreviewWorkerViewState }
>;
export type WorkshopPreviewPackageIntentDirection = z.infer<
  typeof workerPackageIntentDirectionSchema
>;
export type WorkshopPreviewWorkerFailure = z.infer<
  typeof workshopPreviewWorkerFailureSchema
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

// Each session owns its dedicated Worker, which comes from the page's own
// build, so messages carry no Envelope. The lifecycle and reference closure
// are documented in docs/architecture/workshop-local-configuration-preview.md.

export function encodeWorkshopPreviewWorkerRequest(
  input: WorkshopPreviewWorkerRequest,
): WorkshopPreviewWorkerRequest {
  return workshopPreviewWorkerRequestSchema.parse(input);
}

export function decodeWorkshopPreviewWorkerRequest(
  input: unknown,
): WorkshopPreviewWorkerRequest {
  return workshopPreviewWorkerRequestSchema.parse(input);
}

export function encodeWorkshopPreviewWorkerResponse(
  input: WorkshopPreviewWorkerResponse,
): WorkshopPreviewWorkerResponse {
  return workshopPreviewWorkerResponseSchema.parse(input);
}

/**
 * Encodes a response that carries a view state from
 * createWorkshopPreviewWorkerViewState: its header is checked here and the
 * state, already validated when it was built, is not parsed again.
 */
export function encodeWorkshopPreviewWorkerStateResponse(
  input: WorkshopPreviewWorkerStateResponse,
): WorkshopPreviewWorkerResponse {
  const { state, ...header } = input;
  return {
    ...workshopPreviewWorkerStateResponseHeaderSchema.parse(header),
    state,
  };
}

export function decodeWorkshopPreviewWorkerResponse(
  input: unknown,
): WorkshopPreviewWorkerResponse {
  return workshopPreviewWorkerResponseSchema.parse(input);
}
export {
  projectWorkshopWorkerException,
  readWorkshopWorkerErrorEvent,
  restoreWorkshopWorkerException,
  WorkshopWorkerUncaughtError,
  type WorkshopWorkerException,
} from './worker-exception';
