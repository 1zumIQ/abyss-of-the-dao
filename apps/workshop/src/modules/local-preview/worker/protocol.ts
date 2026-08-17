import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  encodeWorkshopTavernSnapshotBytesV1,
  workshopTavernSnapshotSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { z } from 'zod';

import {
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
  installedPackageReleaseRecognitionDiagnosticCodes,
  localCardManifestBindingDiagnosticCodes,
  localPreviewDirectSwitchActionSchemaV1,
  localPreviewPackageContentEntrySelectionSchemaV1,
  localPreviewSolverFailureStages,
} from '@/modules/local-preview/domain';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';
import {
  createEmptyLocalPreviewProjectionV1,
  localPreviewProjectionSchemaV1,
} from '@/modules/local-preview/ui/view-model';
import {
  localPreviewNoVerdictReasons,
  type LocalPreviewNoVerdictReason,
} from '@/modules/local-preview/domain';

export const WorkshopPreviewWorkerMessageSchemaVersionV1 = 1 as const;
export const WorkshopPreviewWorkerMessageSchemaVersionV2 = 2 as const;
export const WorkshopPreviewWorkerMessageSchemaVersionV3 = 3 as const;
export const WorkshopPreviewWorkerMessageSchemaVersionV4 = 4 as const;
export const WorkshopPreviewWorkerMessageSchemaVersionV5 = 5 as const;
export const WorkshopPreviewWorkerMessageSchemaVersion = 6 as const;

export function createEmptyWorkshopPreviewWorkerProjectionV2(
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

export const workshopPreviewWorkerRequestDataSchemaV2 =
  workshopPreviewWorkerRequestDataSchemaV1;

const packageContentActionSchemaV1 = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('restore-entry-original'),
    entryId: localPreviewPackageContentEntrySelectionSchemaV1.shape.entryId,
  }),
  z.object({ kind: z.literal('restore-package-original') }),
]);

/**
 * V3 adds the actual-only verification and direct local-edit lane. These
 * actions never invoke a resolver and therefore cannot produce a verdict.
 */
export const workshopPreviewWorkerRequestDataSchemaV3 = z.union([
  workshopPreviewWorkerRequestDataSchemaV2,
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
 * V4 activates browser-local resolution and accepts the bounded Tavern
 * snapshot directly. Client and Worker ship as one delivery unit, so the
 * additive request kind remains compatible with persisted V4 envelopes.
 */
export const workshopPreviewWorkerRequestDataSchemaV4 = z.union([
  workshopPreviewWorkerRequestDataSchemaV3,
  z.discriminatedUnion('kind', [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('repair'),
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('import-tavern-snapshot'),
      snapshot: workshopTavernSnapshotSchemaV1,
    }),
  ]),
]);

/**
 * V5 moves Tavern snapshots to canonical transferable bytes. Historical V4
 * object messages remain reader-only and are normalized during decode.
 */
export const workshopPreviewWorkerRequestDataSchemaV5 = z.union([
  workshopPreviewWorkerRequestDataSchemaV3,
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

export const workshopPreviewWorkerViewStateSchemaV2 =
  workshopPreviewWorkerViewStateSchemaV1.extend({
    projection: localPreviewProjectionSchemaV1,
  });

const workerAnalysisReasonSchemaV4 = z.enum([
  ...localPreviewNoVerdictReasons,
  'initializing',
  'check-incomplete',
  'ended-reload-required',
]).exclude(['checking']);

const workerAnalysisSchemaV4 = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('checking'),
    verdict: z.null(),
    reason: z.literal('checking'),
  }),
  z.object({
    status: z.literal('no-verdict'),
    verdict: z.null(),
    reason: workerAnalysisReasonSchemaV4,
  }),
  z.object({
    status: z.literal('verdict'),
    verdict: z.enum(['valid', 'valid-with-warnings', 'invalid']),
    reason: z.null(),
  }),
]);

export const workshopPreviewWorkerViewStateSchemaV4 =
  workshopPreviewWorkerViewStateSchemaV2.omit({ analysis: true }).extend({
    analysis: workerAnalysisSchemaV4,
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

const workshopPreviewWorkerActionErrorCodeSchemaV1 = z.enum([
  'CARD_ANALYSIS_INCOMPLETE',
  'PACKAGE_SELECTION_INVALID',
  'UNDO_UNAVAILABLE',
  'RELEASE_DOCUMENT_CLOSURE_INVALID',
  'CLIENT_PROFILE_LIMIT_EXCEEDED',
]);

export const workshopPreviewWorkerFailureSchemaV1 = z.discriminatedUnion(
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
      code: workshopPreviewWorkerActionErrorCodeSchemaV1,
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

export const workshopPreviewWorkerResponseDataSchemaV2 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('progress'),
      state: workshopPreviewWorkerViewStateSchemaV2,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('state'),
      state: workshopPreviewWorkerViewStateSchemaV2,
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
      ...actionMetadataShape,
      kind: z.literal('snapshot-expired'),
      state: workshopPreviewWorkerViewStateSchemaV2,
    }),
  ],
);

export const workshopPreviewWorkerResponseDataSchemaV3 =
  workshopPreviewWorkerResponseDataSchemaV2;

export const workshopPreviewWorkerResponseDataSchemaV4 = z.discriminatedUnion(
  'kind',
  [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('progress'),
      state: workshopPreviewWorkerViewStateSchemaV4,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('state'),
      state: workshopPreviewWorkerViewStateSchemaV4,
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
      ...actionMetadataShape,
      kind: z.literal('snapshot-expired'),
      state: workshopPreviewWorkerViewStateSchemaV4,
    }),
  ],
);

export const workshopPreviewWorkerResponseDataSchemaV5 =
  z.discriminatedUnion('kind', [
    z.object({
      ...actionMetadataShape,
      kind: z.literal('progress'),
      state: workshopPreviewWorkerViewStateSchemaV4,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('state'),
      state: workshopPreviewWorkerViewStateSchemaV4,
    }),
    z.object({
      ...actionMetadataShape,
      kind: z.literal('error'),
      failure: workshopPreviewWorkerFailureSchemaV1,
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
      state: workshopPreviewWorkerViewStateSchemaV4,
    }),
  ]);

const requestEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV1,
  workshopPreviewWorkerRequestDataSchemaV1,
);

const responseEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV1,
  workshopPreviewWorkerResponseDataSchemaV1,
);

const requestEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV2,
  workshopPreviewWorkerRequestDataSchemaV2,
);

const responseEnvelopeSchemaV2 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV2,
  workshopPreviewWorkerResponseDataSchemaV2,
);

const requestEnvelopeSchemaV3 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV3,
  workshopPreviewWorkerRequestDataSchemaV3,
);

const responseEnvelopeSchemaV3 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV3,
  workshopPreviewWorkerResponseDataSchemaV3,
);

const requestEnvelopeSchemaV4 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV4,
  workshopPreviewWorkerRequestDataSchemaV4,
);

const responseEnvelopeSchemaV4 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV4,
  workshopPreviewWorkerResponseDataSchemaV4,
);
const requestEnvelopeSchemaV5 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV5,
  workshopPreviewWorkerRequestDataSchemaV5,
);
const responseEnvelopeSchemaV5 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersionV5,
  workshopPreviewWorkerResponseDataSchemaV4,
);
const requestEnvelopeSchemaV6 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersion,
  workshopPreviewWorkerRequestDataSchemaV5,
);
const responseEnvelopeSchemaV6 = createEnvelopeSchema(
  WorkshopPreviewWorkerMessageSchemaVersion,
  workshopPreviewWorkerResponseDataSchemaV5,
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
export type WorkshopPreviewWorkerRequestV2 = z.infer<
  typeof workshopPreviewWorkerRequestDataSchemaV2
>;
export type WorkshopPreviewWorkerRequestV3 = z.infer<
  typeof workshopPreviewWorkerRequestDataSchemaV3
>;
export type WorkshopPreviewWorkerRequestV4 = z.infer<
  typeof workshopPreviewWorkerRequestDataSchemaV4
>;
export type WorkshopPreviewWorkerRequestV5 = z.infer<
  typeof workshopPreviewWorkerRequestDataSchemaV5
>;
export type WorkshopPreviewWorkerRequestV6 = WorkshopPreviewWorkerRequestV5;
export type WorkshopPreviewWorkerResponseV2 = z.infer<
  typeof workshopPreviewWorkerResponseDataSchemaV2
>;
export type WorkshopPreviewWorkerResponseV3 = z.infer<
  typeof workshopPreviewWorkerResponseDataSchemaV3
>;
export type WorkshopPreviewWorkerResponseV4 = z.infer<
  typeof workshopPreviewWorkerResponseDataSchemaV4
>;
export type WorkshopPreviewWorkerResponseV5 = z.infer<
  typeof workshopPreviewWorkerResponseDataSchemaV5
>;
export type WorkshopPreviewWorkerViewStateV2 = z.infer<
  typeof workshopPreviewWorkerViewStateSchemaV2
>;
export type WorkshopPreviewWorkerViewStateV4 = z.infer<
  typeof workshopPreviewWorkerViewStateSchemaV4
>;
export type WorkshopPreviewWorkerErrorCodeV2 = WorkshopPreviewWorkerErrorCodeV1;
export type WorkshopPreviewWorkerFailureV1 = z.infer<
  typeof workshopPreviewWorkerFailureSchemaV1
>;

export function migrateWorkshopPreviewWorkerRequestV1ToCurrent(
  input: WorkshopPreviewWorkerRequestV1,
): WorkshopPreviewWorkerRequestV5 {
  return workshopPreviewWorkerRequestDataSchemaV5.parse(input);
}

export function migrateWorkshopPreviewWorkerRequestV2ToCurrent(
  input: WorkshopPreviewWorkerRequestV2,
): WorkshopPreviewWorkerRequestV5 {
  return workshopPreviewWorkerRequestDataSchemaV5.parse(input);
}

export function migrateWorkshopPreviewWorkerRequestV3ToCurrent(
  input: WorkshopPreviewWorkerRequestV3,
): WorkshopPreviewWorkerRequestV5 {
  return workshopPreviewWorkerRequestDataSchemaV5.parse(input);
}

export function migrateWorkshopPreviewWorkerRequestV4ToCurrent(
  input: WorkshopPreviewWorkerRequestV4,
): WorkshopPreviewWorkerRequestV5 {
  if (input.kind !== 'import-tavern-snapshot') {
    return workshopPreviewWorkerRequestDataSchemaV5.parse(input);
  }
  return workshopPreviewWorkerRequestDataSchemaV5.parse({
    ...input,
    snapshotId: input.snapshot.snapshotId,
    snapshotBytes: encodeWorkshopTavernSnapshotBytesV1(input.snapshot),
    snapshot: undefined,
  });
}

function migratedProjectionReason(
  state: WorkshopPreviewWorkerViewStateV1,
) {
  if (state.analysis.status === 'checking') return 'checking' as const;
  if (
    state.analysis.reason === 'snapshot-expired'
    || state.analysis.reason === 'ended-reload-required'
  ) {
    return 'snapshot-expired' as const;
  }
  if (state.analysis.reason === 'unsupported-card') return 'unsupported-card' as const;
  return 'pending-card-context' as const;
}

function migrateWorkshopPreviewWorkerViewStateV1ToCurrent(
  state: WorkshopPreviewWorkerViewStateV1,
): WorkshopPreviewWorkerViewStateV2 {
  return workshopPreviewWorkerViewStateSchemaV2.parse({
    ...state,
    projection: createEmptyLocalPreviewProjectionV1(
      migratedProjectionReason(state),
    ),
  });
}

function migrateWorkshopPreviewWorkerViewStateV2ToCurrent(
  state: WorkshopPreviewWorkerViewStateV2,
): WorkshopPreviewWorkerViewStateV4 {
  const verdict = state.projection.graph.verdict;
  const analysis = state.analysis.status === 'checking'
    ? { status: 'checking' as const, verdict: null, reason: 'checking' as const }
    : verdict.status === 'verdict'
      ? {
          status: 'verdict' as const,
          verdict: verdict.verdict,
          reason: null,
        }
      : {
          status: 'no-verdict' as const,
          verdict: null,
          reason: state.analysis.reason === 'initializing'
            || state.analysis.reason === 'check-incomplete'
            || state.analysis.reason === 'ended-reload-required'
            ? state.analysis.reason
            : verdict.reason,
        };
  return workshopPreviewWorkerViewStateSchemaV4.parse({
    ...state,
    analysis,
  });
}

export function migrateWorkshopPreviewWorkerResponseV1ToCurrent(
  input: WorkshopPreviewWorkerResponseV1,
): WorkshopPreviewWorkerResponseV4 {
  if (input.kind === 'progress' || input.kind === 'state') {
    return workshopPreviewWorkerResponseDataSchemaV4.parse({
      ...input,
      state: migrateWorkshopPreviewWorkerViewStateV2ToCurrent(
        migrateWorkshopPreviewWorkerViewStateV1ToCurrent(input.state),
      ),
    });
  }
  if (input.kind === 'snapshot-expired') {
    return workshopPreviewWorkerResponseDataSchemaV4.parse({
      ...input,
      sessionRevision: 0,
      actionId: 'legacy_snapshot_expired',
      state: migrateWorkshopPreviewWorkerViewStateV2ToCurrent(
        migrateWorkshopPreviewWorkerViewStateV1ToCurrent(input.state),
      ),
    });
  }
  return workshopPreviewWorkerResponseDataSchemaV4.parse(input);
}

export function migrateWorkshopPreviewWorkerResponseV2ToCurrent(
  input: WorkshopPreviewWorkerResponseV2,
): WorkshopPreviewWorkerResponseV4 {
  if (
    input.kind === 'progress'
    || input.kind === 'state'
    || input.kind === 'snapshot-expired'
  ) {
    return workshopPreviewWorkerResponseDataSchemaV4.parse({
      ...input,
      state: migrateWorkshopPreviewWorkerViewStateV2ToCurrent(input.state),
    });
  }
  return workshopPreviewWorkerResponseDataSchemaV4.parse(input);
}

export function migrateWorkshopPreviewWorkerResponseV3ToCurrent(
  input: WorkshopPreviewWorkerResponseV3,
): WorkshopPreviewWorkerResponseV4 {
  return migrateWorkshopPreviewWorkerResponseV2ToCurrent(input);
}

export function migrateWorkshopPreviewWorkerErrorCodeV1ToFailureV1(
  code: WorkshopPreviewWorkerErrorCodeV1,
): WorkshopPreviewWorkerFailureV1 {
  if (code === 'REGISTRY_NOT_READY' || code === 'REGISTRY_INVALID') {
    return { category: 'registry', code, stage: null };
  }
  if (code === 'SNAPSHOT_EXPIRED' || code === 'READ_ONLY') {
    return { category: 'lifecycle', code, stage: null };
  }
  if (code === 'CARD_INVALID') {
    return { category: 'input', code, stage: null };
  }
  if (code === 'INTERNAL') {
    return { category: 'internal', code, stage: null };
  }
  return { category: 'action', code, stage: null };
}

export function migrateWorkshopPreviewWorkerResponseV4ToCurrent(
  input: WorkshopPreviewWorkerResponseV4,
): WorkshopPreviewWorkerResponseV5 {
  if (input.kind !== 'error') {
    return workshopPreviewWorkerResponseDataSchemaV5.parse(input);
  }
  const { code, ...response } = input;
  return workshopPreviewWorkerResponseDataSchemaV5.parse({
    ...response,
    failure: migrateWorkshopPreviewWorkerErrorCodeV1ToFailureV1(code),
  });
}

const requestCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
  dataSchema: workshopPreviewWorkerRequestDataSchemaV5,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    requestEnvelopeSchemaV1,
    requestEnvelopeSchemaV2,
    requestEnvelopeSchemaV3,
    requestEnvelopeSchemaV4,
    requestEnvelopeSchemaV5,
    requestEnvelopeSchemaV6,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === 1) {
      return migrateWorkshopPreviewWorkerRequestV1ToCurrent(persisted.data);
    }
    if (persisted.schemaVersion === 2) {
      return migrateWorkshopPreviewWorkerRequestV2ToCurrent(persisted.data);
    }
    if (persisted.schemaVersion === 3) {
      return migrateWorkshopPreviewWorkerRequestV3ToCurrent(persisted.data);
    }
    if (persisted.schemaVersion === 4) {
      return migrateWorkshopPreviewWorkerRequestV4ToCurrent(persisted.data);
    }
    return persisted.data;
  },
});

const responseCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopPreviewWorkerMessageSchemaVersion,
  dataSchema: workshopPreviewWorkerResponseDataSchemaV5,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    responseEnvelopeSchemaV1,
    responseEnvelopeSchemaV2,
    responseEnvelopeSchemaV3,
    responseEnvelopeSchemaV4,
    responseEnvelopeSchemaV5,
    responseEnvelopeSchemaV6,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === 1) {
      return migrateWorkshopPreviewWorkerResponseV4ToCurrent(
        migrateWorkshopPreviewWorkerResponseV1ToCurrent(persisted.data),
      );
    }
    if (persisted.schemaVersion === 2) {
      return migrateWorkshopPreviewWorkerResponseV4ToCurrent(
        migrateWorkshopPreviewWorkerResponseV2ToCurrent(persisted.data),
      );
    }
    if (persisted.schemaVersion === 3) {
      return migrateWorkshopPreviewWorkerResponseV4ToCurrent(
        migrateWorkshopPreviewWorkerResponseV3ToCurrent(persisted.data),
      );
    }
    if (persisted.schemaVersion === 4 || persisted.schemaVersion === 5) {
      return migrateWorkshopPreviewWorkerResponseV4ToCurrent(persisted.data);
    }
    return persisted.data;
  },
});

export function encodeWorkshopPreviewWorkerRequest(
  input: WorkshopPreviewWorkerRequestV6,
) {
  return requestCodec.encode(input);
}

export function decodeWorkshopPreviewWorkerRequest(
  input: unknown,
): WorkshopPreviewWorkerRequestV6 {
  return requestCodec.decode(input).data;
}

export function encodeWorkshopPreviewWorkerResponse(
  input: WorkshopPreviewWorkerResponseV5,
) {
  return responseCodec.encode(input);
}

export function decodeWorkshopPreviewWorkerResponse(
  input: unknown,
): WorkshopPreviewWorkerResponseV5 {
  return responseCodec.decode(input).data;
}
export * from './local-preview-detail-protocol';
export * from './tavern-apply-protocol';
