import { packageIntentCommandSchema } from '@daoyuan/previewer/domain/package-intent';
import { workshopEntryPatchTargetKey } from '@daoyuan/domain/entry-patch';
import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernSnapshotSchemaV4,
} from '@daoyuan/domain/tavern';
import { WORKSHOP_TAVERN_READ_LIMITS } from '@daoyuan/domain/tavern/read-limits';
import * as z from 'zod';
import {
  localSnapshotDecodeErrorCodes,
  workshopPreviewFailureStageCodes,
  type WorkshopPreviewImportStage,
  packageSelectionFailureReasons,
  releaseDocumentLoadFailureReasons,
  type LocalSnapshotDecodeError,
} from '@daoyuan/previewer/domain/errors';

import {
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
  localSnapshotResourceViolationSchema,
} from '@daoyuan/previewer/domain/limits';
import {
  actionIdSchema,
  localPreviewDirectSwitchActionSchemaV1,
  localPreviewBundleSchema,
  localPreviewProposalInvariantCodes,
  poolFallbackSchema,
  poolPlanSchema,
  sessionRevisionSchema,
} from '@daoyuan/previewer/domain/proposal';
import {
  localPreviewPackageContentEntrySelectionSchemaV1,
  localPreviewPackageContentInvariantCodes,
  packageContentOperationSchema,
} from '@daoyuan/previewer/domain/package-release-content';
import { releaseDocumentClosureHydrationFailureReasons } from '@daoyuan/previewer/domain/release-document-closure';
import {
  localPreviewIncompleteCheckReasons,
  localPreviewSolverFailureStages,
} from '@daoyuan/previewer/domain/resolver/kernel';
import {
  REGISTRY_PREVIEW_MAX_RELEASES,
  registryDocumentBudgetViolation,
} from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/authority';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import { localPreviewProfileViolationSchemaV1, type LocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import {
  localPreviewNoVerdictReasons,
  localPreviewSessionReasons,
  localPreviewVerdicts,
} from '@daoyuan/previewer/domain/verdict';

import type { CardOriginalsLoadFailureReason } from '@daoyuan/card-data/card-originals';
import { directoryInjectionReasons, directoryInjectionRecoveries } from '@daoyuan/card-data/directory-injection/contract';
import { workshopWorkerExceptionSchema } from './worker-exception';

// Listed here because the owner's module loads the verifier, which the page does not need.
const cardOriginalsLoadFailureReasons = Object.keys({
  network: true, timeout: true, http: true, invalid: true, mismatch: true,
} satisfies Record<CardOriginalsLoadFailureReason, true>) as CardOriginalsLoadFailureReason[];

export { createEmptyLocalPreviewProjectionV1 as createEmptyWorkshopPreviewWorkerProjection } from '@daoyuan/previewer/view-model/empty-projection';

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

const releaseDocumentBytesSchema = z.object({
  bytes: releaseDocumentBytesValueSchema,
});

const releaseDocumentClosureBytesSchema = z.array(releaseDocumentBytesSchema).superRefine((documents, context) => {
  const bytes = documents.reduce((total, document) => total + document.bytes.byteLength, 0);
  if (registryDocumentBudgetViolation(documents.length, bytes)) {
    context.addIssue({ code: 'custom', message: 'ReleaseDocument closure exceeds the client profile' });
  }
});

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
      ...packageIntentCommandSchema.shape,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('set-package-intents'),
      intents: z.array(packageIntentCommandSchema)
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
      kind: z.literal('release-document-load-failed'),
      requestId: releaseDocumentRequestIdSchema,
      reason: z.enum(releaseDocumentLoadFailureReasons),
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

// A direct switch can trigger one optional pool solve on a supported card.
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
      operation: packageContentOperationSchema,
    }),
    // Restores entries patched in place to the content their providers
    // expect, and unpatched built-in entries to their original, overwriting
    // local edits on the next apply. Kept as an undoable intent; only a
    // target whose observed content differs counts.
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

const workerSkippedIntentSchema = z.object({
  packageId: packageIntentCommandSchema.shape.packageId,
  reason: z.enum(packageSelectionFailureReasons),
});

/** Workshop Injection of the captured character. What works in chat now and what a save changes are separate facts. */
const workerInjectionSchema = z.object({
  // The assessment chat uses; null when the card reads its own directories.
  live: z.object({
    reason: z.enum(directoryInjectionReasons).nullable(),
    recovery: z.enum(directoryInjectionRecoveries).nullable(),
  }).nullable(),
  // What saving the current plan does; empty while the plan cannot be saved.
  pending: z.array(z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('record') }),
    z.object({ kind: z.literal('sync'), from: z.string(), to: z.string() }),
    z.object({ kind: z.literal('restore'), entries: z.number().int().positive() }),
  ])),
  // Entries a reimport reset that the plan does not restore yet.
  resets: z.array(z.object({ target: replacementTargetSchema, title: z.string() })).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.entries),
});

const workerCardSummarySchema = z.object({
  status: z.enum(['generic', 'exact', 'unsupported-card']),
  coreVersion: z.string().nullable(),
  injection: workerInjectionSchema.optional(),
  // The card's published originals could not be read, so an entry reported as
  // changed or without an original may be neither. The ID is the Worker record's.
  originalsUnavailable: z.object({
    reason: z.enum(cardOriginalsLoadFailureReasons),
    failureId: z.uuid(),
  }).optional(),
  bundleControls: z.object({
    directoryChanged: z.boolean(),
    directDirectory: z.boolean(),
    bundles: z.array(localPreviewBundleSchema).max(WORKSHOP_TAVERN_PROTOCOL_LIMITS.packages),
  }).optional(),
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
  poolPlan: poolPlanSchema.optional(),
  poolFallback: poolFallbackSchema.optional(),
  // Direction of the committed package intent; null for non-package actions
  // and idempotent intents.
  packageIntentDirection: workerPackageIntentDirectionSchema.nullable(),
  // The members of the committed batch it left out; absent for other actions.
  skippedIntents: z.array(workerSkippedIntentSchema).max(REGISTRY_PREVIEW_MAX_RELEASES).optional(),
});

const workerAnalysisReasonSchema = z.enum([
  ...localPreviewNoVerdictReasons,
  ...localPreviewSessionReasons,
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
    verdict: z.enum(localPreviewVerdicts),
    reason: z.null(),
  }),
]);

/** A view state's own fields, around its projection. */
export const workshopPreviewWorkerViewStateHeaderSchema =
  workshopPreviewWorkerViewStateBaseSchema.extend({
    analysis: workerAnalysisSchema,
  });

// The Worker parses each projection once, when it builds it. The projection schema strips what React may not read
// there, and importing it here would put it in every page bundle that starts a session.
const workshopPreviewWorkerViewStateSchema =
  workshopPreviewWorkerViewStateHeaderSchema.extend({
    projection: z.custom<LocalPreviewProjectionV1>((value) => typeof value === 'object' && value !== null),
  });

const workshopPreviewWorkerActionErrorCodeSchema = z.enum([
  'CARD_ANALYSIS_INCOMPLETE',
  'PACKAGE_SELECTION_INVALID',
  'UNDO_UNAVAILABLE',
  'RELEASE_DOCUMENT_CLOSURE_INVALID',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
]);

const workshopPreviewFailureDiagnosticSchema = z.object({
  stage: z.enum(Object.keys(workshopPreviewFailureStageCodes) as WorkshopPreviewImportStage[]),
  code: z.enum([...Object.values(workshopPreviewFailureStageCodes), 'LOCAL_PREVIEW_PROJECTION_INVALID']).optional(),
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
      reason: z.enum([
        ...packageSelectionFailureReasons,
        ...releaseDocumentLoadFailureReasons,
        ...releaseDocumentClosureHydrationFailureReasons,
        ...localPreviewProposalInvariantCodes,
        ...localPreviewPackageContentInvariantCodes,
      ]).optional(),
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

/** A check the code could not finish. The state stands; the page reports the Worker's record under its ID. */
const workshopPreviewIncompleteCheckSchema = z.object({
  failureId: z.uuid(),
  reason: z.enum(localPreviewIncompleteCheckReasons),
  exception: workshopWorkerExceptionSchema,
});
export type WorkshopPreviewIncompleteCheck = z.infer<typeof workshopPreviewIncompleteCheckSchema>;

const stateMetadata = {
  ...actionMetadataShape,
  incompleteCheck: workshopPreviewIncompleteCheckSchema.optional(),
};

const workshopPreviewWorkerResponseSchema =
  z.discriminatedUnion('kind', [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('progress'),
      // The page keeps the last projection it was sent, so a check that starts sends no copy of it.
      state: workshopPreviewWorkerViewStateHeaderSchema,
    }),
    z.object({
      ...stateMetadata,
      kind: z.literal('state'),
      state: workshopPreviewWorkerViewStateSchema,
    }),
    z.object({
      ...stateMetadata,
      kind: z.literal('same-projection'),
      state: workshopPreviewWorkerViewStateHeaderSchema,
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
      optionalPool: z.literal(true).optional(),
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
type WorkerReply = z.infer<typeof workshopPreviewWorkerResponseSchema>;
export type WorkshopPreviewWorkerResponse = Exclude<WorkerReply, { kind: 'same-projection' }>;
export type ReleaseDocumentFetchPlan = Extract<WorkshopPreviewWorkerResponse, {
  kind: 'release-document-fetch-plan';
}>;
export type WorkshopPreviewWorkerViewState = z.infer<
  typeof workshopPreviewWorkerViewStateSchema
>;
export type WorkshopPreviewWorkerViewStateHeader = z.infer<
  typeof workshopPreviewWorkerViewStateHeaderSchema
>;
export type WorkshopPreviewPackageIntentDirection = z.infer<
  typeof workerPackageIntentDirectionSchema
>;
export type WorkshopPreviewSkippedIntent = z.infer<typeof workerSkippedIntentSchema>;
export type WorkshopPreviewWorkerFailure = z.infer<
  typeof workshopPreviewWorkerFailureSchema
>;
type WorkshopPreviewWorkerErrorCode = Exclude<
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
  previous?: LocalPreviewProjectionV1,
): WorkerReply {
  // The header schema drops the projection before structured clone.
  return workshopPreviewWorkerResponseSchema.parse(input.kind === 'state' && input.state.projection === previous
    ? { ...input, kind: 'same-projection' }
    : input);
}

export function decodeWorkshopPreviewWorkerResponse(
  input: unknown,
  previous?: LocalPreviewProjectionV1,
): WorkshopPreviewWorkerResponse {
  const reply = workshopPreviewWorkerResponseSchema.parse(input);
  if (reply.kind !== 'same-projection') return reply;
  if (!previous) throw new TypeError('Preview has no previous projection');
  return { ...reply, kind: 'state', state: { ...reply.state, projection: previous } };
}
export {
  projectWorkshopWorkerException,
  readWorkshopWorkerErrorEvent,
  restoreWorkshopWorkerException,
  WorkshopWorkerUncaughtError,
  type WorkshopWorkerException,
} from './worker-exception';
