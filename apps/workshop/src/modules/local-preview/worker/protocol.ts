import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { z } from 'zod';

import {
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
} from '@/modules/local-preview/domain/limits';
import {
  installedPackageReleaseRecognitionDiagnosticCodes,
} from '@/modules/local-preview/domain/installed-package-recognition';
import {
  localCardManifestBindingDiagnosticCodes,
} from '@/modules/local-preview/domain/card-manifest-binding';
import {
  localPreviewDirectSwitchActionSchemaV1,
} from '@/modules/local-preview/domain/proposal';
import {
  localPreviewPackageContentEntrySelectionSchemaV1,
} from '@/modules/local-preview/domain/package-release-content';
import {
  localPreviewSolverFailureStages,
} from '@/modules/local-preview/domain/resolver/kernel';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';
import {
  createEmptyLocalPreviewProjectionV2,
  localPreviewProjectionSchemaV2,
} from '@/modules/local-preview/ui/view-model';
import {
  localPreviewNoVerdictReasons,
  type LocalPreviewNoVerdictReason,
} from '@/modules/local-preview/domain/verdict';

export const WorkshopPreviewWorkerMessageSchemaVersion = 8 as const;

export function createEmptyWorkshopPreviewWorkerProjection(
  reason: LocalPreviewNoVerdictReason = 'pending-card-context',
) {
  return createEmptyLocalPreviewProjectionV2(reason);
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
  WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes,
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
      kind: z.literal('install-component'),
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
      kind: z.literal('accept-current-state'),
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
 * client and Worker ship as one delivery unit under the current envelope.
 */
export const workshopPreviewWorkerCurrentRequestDataSchema = z.union([
  currentPreviewWorkerRequestDataSchema,
  z.discriminatedUnion('kind', [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('repair'),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('import-tavern-snapshot'),
      snapshotId: z.string()
        .min(8)
        .max(128)
        .regex(/^[A-Za-z0-9_-]+$/u),
      snapshotBytes: tavernSnapshotBytesSchema,
    }),
  ]),
]);

const workerTransitionSchemaV1 = z.enum([
  'registry-ready',
  'first-card-merged',
  'card-replaced',
  'intent-updated',
  'undo-applied',
  'changes-reset',
  'current-state-accepted',
  'release-documents-hydrated',
  'snapshot-expired',
]);

const workerPackageIntentDirectionSchemaV1 = z.enum(['install', 'uninstall']);

const workerCardSummarySchemaV1 = z.object({
  status: z.enum(['generic', 'exact', 'unsupported-card']),
  coverage: z.enum(['partial', 'complete']),
  coreVersion: z.string().nullable(),
  managedEntries: z.object({
    exact: z.number().int().nonnegative().safe(),
    modified: z.number().int().nonnegative().safe(),
    unverified: z.number().int().nonnegative().safe(),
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

const workshopPreviewWorkerViewStateBaseSchema = z.object({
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
  // Direction of the package intent that produced an 'intent-updated'
  // transition; null for every other transition and for idempotent intents.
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
    projection: localPreviewProjectionSchemaV2,
  });

const workshopPreviewWorkerActionErrorCodeSchema = z.enum([
  'CARD_ANALYSIS_INCOMPLETE',
  'PACKAGE_SELECTION_INVALID',
  'UNDO_UNAVAILABLE',
  'RELEASE_DOCUMENT_CLOSURE_INVALID',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
]);

export const workshopPreviewWorkerCurrentFailureSchema = z.discriminatedUnion(
  'category',
  [
    z.object({
      category: z.literal('registry'),
      code: z.enum(['REGISTRY_NOT_READY', 'REGISTRY_INVALID']),
      stage: z.null(),
    }),
    z.object({
      category: z.literal('lifecycle'),
      code: z.enum(['SNAPSHOT_EXPIRED', 'READ_ONLY']),
      stage: z.null(),
    }),
    z.object({
      category: z.literal('input'),
      code: z.literal('CARD_INVALID'),
      stage: z.null(),
    }),
    z.object({
      category: z.literal('action'),
      code: workshopPreviewWorkerActionErrorCodeSchema,
      stage: z.null(),
    }),
    z.object({
      category: z.literal('resolver'),
      code: z.literal('RESOLVER_FAILED'),
      stage: z.enum(localPreviewSolverFailureStages),
    }),
    z.object({
      category: z.literal('internal'),
      code: z.literal('INTERNAL'),
      stage: z.null(),
    }),
  ],
);

export const workshopPreviewWorkerCurrentResponseDataSchema =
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

const requestEnvelopeSchemaV7 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersion,
  workshopPreviewWorkerCurrentRequestDataSchema,
);
const responseEnvelopeSchemaV7 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersion,
  workshopPreviewWorkerCurrentResponseDataSchema,
);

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

const requestCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
  dataSchema: workshopPreviewWorkerCurrentRequestDataSchema,
  persistedSchema: requestEnvelopeSchemaV7,
  migrate: (persisted) => persisted.data,
});

const responseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
  dataSchema: workshopPreviewWorkerCurrentResponseDataSchema,
  persistedSchema: responseEnvelopeSchemaV7,
  migrate: (persisted) => persisted.data,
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
export * from './local-preview-detail-protocol';
export * from './tavern-apply-protocol';
