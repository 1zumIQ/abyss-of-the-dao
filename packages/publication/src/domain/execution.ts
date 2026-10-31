import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  publicationExecutionFenceSchemaV1,
  type PublicationExecutionFenceV1,
} from './attempt';
import { publicationArtifactIdentitySchemaV1 } from './build';
import { releasePublicationIdSchema } from './release-publication';
import {
  packageReleaseIdSchema,
  publicationAttemptIdSchema,
  publicationFailureSchemaV1,
  publicationObjectIdSchema,
  publicationPreClaimExecutionFailureClassificationSchema,
  publicationWorkflowRunIdSchema,
  PUBLICATION_MAX_ASSET_OBJECTS,
  type PublicationFailureV1,
} from './shared';

export const publicationWorkflowInputDataSchemaV1 = z.object({
  releasePublicationId: releasePublicationIdSchema,
  attemptId: publicationAttemptIdSchema,
});

export const publicationWorkflowInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: publicationWorkflowInputDataSchemaV1,
});

const publicationWorkflowGenerationSchema = z.number()
  .int()
  .positive()
  .safe();

const publicationWorkflowClaimedStepInputDataSchemaV1 = z.object({
  ...publicationWorkflowInputDataSchemaV1.shape,
  generation: publicationWorkflowGenerationSchema,
});

export const publicationWorkflowClaimedStepInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: publicationWorkflowClaimedStepInputDataSchemaV1,
});

export const publicationWorkflowAssetWorkStepInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    ...publicationWorkflowClaimedStepInputDataSchemaV1.shape,
    objectId: publicationObjectIdSchema,
  }),
});

/**
 * Core owns the publication steps before Registry publication.
 */
const publicationWorkflowFailurePhaseSchema = z.enum([
  'register_attempt',
  'publish_assets',
  'build_artifact',
]);

const publicationWorkflowRegistryFailurePhaseSchema = z.enum([
  'prepare_registry_publication',
  'publish_registry_snapshot',
]);

export const publicationWorkflowOperationPhaseSchema = z.union([
  publicationWorkflowFailurePhaseSchema,
  publicationWorkflowRegistryFailurePhaseSchema,
]);

const publicationWorkflowFailurePhaseContextSchemaV1 =
  z.discriminatedUnion('owner', [
    z.strictObject({
      owner: z.literal('core'),
      phase: publicationWorkflowFailurePhaseSchema,
    }),
    z.strictObject({
      owner: z.literal('registry'),
      phase: publicationWorkflowRegistryFailurePhaseSchema,
      registryRequestId: z.uuidv7().nullable(),
    }),
  ]).superRefine((phase, refinement) => {
    if (
      phase.owner === 'registry'
      && phase.phase === 'publish_registry_snapshot'
      && phase.registryRequestId === null
    ) {
      refinement.addIssue({
        code: 'custom',
        path: ['registryRequestId'],
        message: 'Registry publication requires its frozen request identity',
      });
    }
    if (
      phase.owner === 'registry'
      && phase.phase === 'prepare_registry_publication'
      && phase.registryRequestId !== null
    ) {
      refinement.addIssue({
        code: 'custom',
        path: ['registryRequestId'],
        message: 'Registry preparation has not produced a durable request identity',
      });
    }
  });

const publicationWorkflowFailureStepInputDataSchemaV1 = z.object({
  ...publicationWorkflowInputDataSchemaV1.shape,
  generation: publicationWorkflowGenerationSchema.nullable(),
  phase: publicationWorkflowFailurePhaseContextSchemaV1,
  failure: publicationFailureSchemaV1,
}).superRefine((record, context) => {
  if (
    record.phase.owner === 'core'
    && record.phase.phase === 'register_attempt'
    && record.generation !== null
  ) {
    context.addIssue({
      code: 'custom',
      path: ['generation'],
      message: 'Attempt registration failure must precede the execution claim',
    });
  }
  if (
    (
      record.phase.owner === 'registry'
      || record.phase.owner === 'core'
        && record.phase.phase !== 'register_attempt'
    )
    && record.generation === null
  ) {
    context.addIssue({
      code: 'custom',
      path: ['generation'],
      message: 'Post-claim publication failure requires its execution generation',
    });
  }
});

export const publicationWorkflowFailureStepInputCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: publicationWorkflowFailureStepInputDataSchemaV1,
});

export const publicationWorkflowRunAddressSchemaV1 = z.strictObject({
  ...publicationWorkflowInputDataSchemaV1.shape,
  workflowRunId: publicationWorkflowRunIdSchema,
});

export const publicationWorkflowFailureAddressSchemaV1 = z.strictObject({
  ...publicationWorkflowRunAddressSchemaV1.shape,
  generation: publicationWorkflowGenerationSchema.nullable(),
});

export const publicationWorkflowCoreFailureRecordSchema = z.strictObject({
  address: publicationWorkflowFailureAddressSchemaV1,
  failure: publicationFailureSchemaV1,
}).superRefine((record, context) => {
  if (
    record.address.generation === null
    && !publicationPreClaimExecutionFailureClassificationSchema.safeParse(
      record.failure.classification,
    ).success
  ) {
    context.addIssue({
      code: 'custom',
      path: ['failure', 'classification'],
      message: 'A pre-claim failure may only describe claim preconditions or infrastructure',
    });
  }
  if (
    record.address.generation !== null
    && record.failure.classification === 'workflow_start'
  ) {
    context.addIssue({
      code: 'custom',
      path: ['failure', 'classification'],
      message: 'A Workflow start failure cannot occur after execution is claimed',
    });
  }
});

export const publicationWorkflowFailureRecordSchemaV1 = z.strictObject({
  address: publicationWorkflowFailureAddressSchemaV1,
  phase: publicationWorkflowFailurePhaseContextSchemaV1,
  failure: publicationFailureSchemaV1,
}).superRefine((record, context) => {
  const durable = publicationWorkflowFailureStepInputDataSchemaV1.safeParse({
    releasePublicationId: record.address.releasePublicationId,
    attemptId: record.address.attemptId,
    generation: record.address.generation,
    phase: record.phase,
    failure: record.failure,
  });
  if (!durable.success) {
    for (const issue of durable.error.issues) {
      context.addIssue({
        code: 'custom',
        path: issue.path[0] === 'generation'
          ? ['address', ...issue.path]
          : issue.path,
        message: issue.message,
      });
    }
  }
  const base = publicationWorkflowCoreFailureRecordSchema.safeParse({
    address: record.address,
    failure: record.failure,
  });
  if (!base.success) {
    for (const issue of base.error.issues) {
      context.addIssue({
        code: 'custom',
        path: issue.path,
        message: issue.message,
      });
    }
  }
});

export const PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS = 15 * 60 * 1_000;

const publicationWorkflowRetryAfterMillisecondsSchema = z.number()
  .int()
  .positive()
  .max(PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS);

export const classifiedPublicationWorkflowFailureSchema = z.strictObject({
  failure: publicationFailureSchemaV1,
  retryAfterMs: publicationWorkflowRetryAfterMillisecondsSchema.optional(),
});

export const publicationWorkflowClaimResultSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('acquired'),
    generation: publicationWorkflowGenerationSchema,
  }),
  z.strictObject({
    status: z.literal('terminal'),
    publicationStatus: z.enum(['succeeded', 'terminated']),
  }),
]);

export const publicationWorkflowAssetResultSchema = z.strictObject({
  verifiedCount: z.number()
    .int()
    .nonnegative()
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .safe(),
});

export const PUBLICATION_ASSET_WORK_CONCURRENCY = 2;

export const publicationWorkflowAssetWorkResultSchema = z.strictObject({
  objectIds: z.array(publicationObjectIdSchema)
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .superRefine((objectIds, context) => {
      if (new Set(objectIds).size !== objectIds.length) {
        context.addIssue({
          code: 'custom',
          message: 'Publication asset work identities must be unique',
        });
      }
    }),
});

export const publicationWorkflowArtifactResultSchema = z.strictObject({
  assetObjectCount: z.number()
    .int()
    .nonnegative()
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .safe(),
  artifactSha256: publicationArtifactIdentitySchemaV1.shape.sha256,
  byteLength: publicationArtifactIdentitySchemaV1.shape.byteLength,
});

const registryPublicationRequestIdSchema = z.uuidv7();

export const publicationWorkflowPrepareRegistryResultSchema = z.strictObject({
  fence: publicationExecutionFenceSchemaV1,
  registryRequestId: registryPublicationRequestIdSchema,
});

export const publicationWorkflowPublishRegistryStepInputCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: 1,
    dataSchema: z.object({
      fence: publicationExecutionFenceSchemaV1,
      registryRequestId: registryPublicationRequestIdSchema,
    }),
  });

export const publicationWorkflowPublishRegistryResultSchema = z.strictObject({
  releaseId: packageReleaseIdSchema,
  changed: z.boolean(),
  recovery: z.enum(['committed', 'recovered']),
});

export const publicationWorkflowRecoveredRegistryResultSchema = z.strictObject({
  releaseId: publicationWorkflowPublishRegistryResultSchema.shape.releaseId,
  changed: publicationWorkflowPublishRegistryResultSchema.shape.changed,
  recovery: z.literal('recovered'),
});

const publicationWorkflowRegistryWaitResultSchema = z.object({
  status: z.literal('waiting'),
  retryAfterMs: publicationWorkflowRetryAfterMillisecondsSchema,
});

/** Current V1 step data is additive at its root; nested identities stay strict. */
export function publicationWorkflowStepOutcomeSchema<Value extends z.ZodType>(
  valueSchema: Value,
) {
  return z.discriminatedUnion('status', [
    z.object({
      status: z.literal('completed'),
      value: valueSchema,
    }),
    z.object({
      status: z.literal('failed'),
      failure: publicationFailureSchemaV1,
    }),
  ]);
}

function createStepOutputCodec<Value extends z.ZodType>(valueSchema: Value) {
  return createSingleVersionEnvelopeCodec({
    schemaVersion: 1,
    dataSchema: publicationWorkflowStepOutcomeSchema(valueSchema),
  });
}

export const publicationWorkflowClaimStepOutputCodec =
  createStepOutputCodec(publicationWorkflowClaimResultSchema);
export const publicationWorkflowAssetStepOutputCodec =
  createStepOutputCodec(publicationWorkflowAssetResultSchema);
export const publicationWorkflowAssetWorkStepOutputCodec =
  createStepOutputCodec(publicationWorkflowAssetWorkResultSchema);
export const publicationWorkflowArtifactStepOutputCodec =
  createStepOutputCodec(publicationWorkflowArtifactResultSchema);
export const publicationWorkflowPrepareRegistryStepOutputCodec =
  createStepOutputCodec(publicationWorkflowPrepareRegistryResultSchema);
export const publicationWorkflowSealRegistryStepOutputCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: 1,
    dataSchema: z.union([
      publicationWorkflowStepOutcomeSchema(z.null()),
      publicationWorkflowRegistryWaitResultSchema,
    ]),
  });

const publicationWorkflowPublishRegistryStepOutputDataSchemaV1 =
  publicationWorkflowStepOutcomeSchema(
    publicationWorkflowPublishRegistryResultSchema,
  );
const publicationWorkflowPublishRegistryStepOutputDataSchemaV2 = z.union([
  publicationWorkflowPublishRegistryStepOutputDataSchemaV1,
  publicationWorkflowRegistryWaitResultSchema,
]);
export const publicationWorkflowPublishRegistryStepOutputCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: 2,
    dataSchema: publicationWorkflowPublishRegistryStepOutputDataSchemaV2,
    persistedSchema: z.discriminatedUnion('schemaVersion', [
      createEnvelopeSchema(1, publicationWorkflowPublishRegistryStepOutputDataSchemaV1),
      createEnvelopeSchema(2, publicationWorkflowPublishRegistryStepOutputDataSchemaV2),
    ]),
    migrate: (persisted) => persisted.data,
  });

const publicationWorkflowFailureRecordStepResultDataSchemaV1 =
  z.discriminatedUnion('status', [
    z.object({ status: z.literal('recorded') }),
    z.object({
      status: z.literal('recovered_succeeded'),
      value: publicationWorkflowRecoveredRegistryResultSchema,
    }),
  ]);

const publicationWorkflowFailureRecordStepResultDataSchemaV2 =
  z.union([
    publicationWorkflowFailureRecordStepResultDataSchemaV1,
    publicationWorkflowRegistryWaitResultSchema,
  ]);

export const publicationWorkflowFailureRecordStepResultCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: 2,
    dataSchema: publicationWorkflowFailureRecordStepResultDataSchemaV2,
    persistedSchema: z.discriminatedUnion('schemaVersion', [
      createEnvelopeSchema(1, publicationWorkflowFailureRecordStepResultDataSchemaV1),
      createEnvelopeSchema(2, publicationWorkflowFailureRecordStepResultDataSchemaV2),
    ]),
    migrate: (persisted) => persisted.data,
  });

export const publicationWorkflowResultDataSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('terminal'),
    publicationStatus: z.enum(['succeeded', 'terminated']),
  }),
  z.object({
    status: z.literal('succeeded'),
    releaseId: packageReleaseIdSchema,
    changed: z.boolean(),
    assetObjectCount: publicationWorkflowArtifactResultSchema.shape.assetObjectCount,
    verifiedAssetCount: publicationWorkflowAssetResultSchema.shape.verifiedCount,
    artifactSha256: publicationArtifactIdentitySchemaV1.shape.sha256,
    artifactByteLength: publicationArtifactIdentitySchemaV1.shape.byteLength,
  }),
]);

export const publicationWorkflowResultCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: publicationWorkflowResultDataSchemaV1,
});

export type PublicationWorkflowInputDataV1 = z.infer<
  typeof publicationWorkflowInputDataSchemaV1
>;
export type PublicationWorkflowClaimedStepInputDataV1 = z.infer<
  typeof publicationWorkflowClaimedStepInputDataSchemaV1
>;
type PublicationWorkflowRunAddressV1 = z.infer<
  typeof publicationWorkflowRunAddressSchemaV1
>;
export type PublicationWorkflowFailureAddress = z.infer<
  typeof publicationWorkflowFailureAddressSchemaV1
>;
export type PublicationWorkflowFailureRecordV1 = z.infer<
  typeof publicationWorkflowFailureRecordSchemaV1
>;
type PublicationWorkflowCoreFailureRecord = z.infer<
  typeof publicationWorkflowCoreFailureRecordSchema
>;
export type PublicationWorkflowFailurePhase = z.infer<
  typeof publicationWorkflowFailurePhaseSchema
>;
type PublicationWorkflowRegistryFailurePhase = z.infer<
  typeof publicationWorkflowRegistryFailurePhaseSchema
>;
export type PublicationWorkflowOperationPhase = z.infer<
  typeof publicationWorkflowOperationPhaseSchema
>;
export type PublicationWorkflowFailurePhaseContextV1 = z.infer<
  typeof publicationWorkflowFailurePhaseContextSchemaV1
>;
export type ClassifiedPublicationWorkflowFailure = z.infer<
  typeof classifiedPublicationWorkflowFailureSchema
>;
export type PublicationWorkflowClaimResult = z.infer<
  typeof publicationWorkflowClaimResultSchema
>;
type PublicationWorkflowAssetResult = z.infer<
  typeof publicationWorkflowAssetResultSchema
>;
type PublicationWorkflowAssetWorkResult = z.infer<
  typeof publicationWorkflowAssetWorkResultSchema
>;
type PublicationWorkflowArtifactResult = z.infer<
  typeof publicationWorkflowArtifactResultSchema
>;
export type PublicationWorkflowPublishRegistryResult = z.infer<
  typeof publicationWorkflowPublishRegistryResultSchema
>;
export type PublicationWorkflowRegistryWaitResult = z.infer<
  typeof publicationWorkflowRegistryWaitResultSchema
>;
export type PublicationWorkflowFailureRecordStepResultDataV2 = z.infer<
  typeof publicationWorkflowFailureRecordStepResultDataSchemaV2
>;
export type PublicationWorkflowResultEnvelopeV1 = ReturnType<
  typeof publicationWorkflowResultCodec.encode
>;

export type PublicationWorkflowFence = PublicationExecutionFenceV1;

export type PublicationWorkflowStepOutcome<Value> =
  | Readonly<{ status: 'completed'; value: Value }>
  | Readonly<{
      status: 'failed';
      failure: PublicationFailureV1;
    }>;

export type PublicationWorkflowStepExecution<Value> =
  | PublicationWorkflowStepOutcome<Value>
  | PublicationWorkflowRegistryWaitResult
  | Readonly<{
      status: 'retry';
      failure: PublicationFailureV1;
      retryAfterMs?: number;
    }>;

/**
 * Pure publication execution port. The Workflow adapter and server composition
 * both depend on this domain contract, so neither layer owns the other's types.
 */
export interface WorkshopPublicationWorkflowStepService {
  registerAndClaimAttempt(
    address: PublicationWorkflowRunAddressV1,
  ): Promise<PublicationWorkflowClaimResult>;
  listUnverifiedAssetObjectIds(
    fence: PublicationWorkflowFence,
  ): Promise<PublicationWorkflowAssetWorkResult>;
  publishAsset(
    fence: PublicationWorkflowFence,
    objectId: string,
  ): Promise<PublicationWorkflowAssetResult>;
  buildAndPublishArtifact(
    fence: PublicationWorkflowFence,
  ): Promise<PublicationWorkflowArtifactResult>;
  classifyFailure(
    phase: PublicationWorkflowFailurePhase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  /**
   * Persist an attempt failure only. A null generation is valid solely for the
   * exact registered run before claim and never grants ledger, Blob, build, or
   * release mutation authority.
   */
  recordExecutionFailure(record: PublicationWorkflowCoreFailureRecord): Promise<void>;
}

type PrepareRegistryPublicationWorkflowStepInput = Readonly<{
  fence: PublicationWorkflowFence;
}>;

type PublishRegistrySnapshotWorkflowStepInput = Readonly<{
  fence: PublicationWorkflowFence;
  registryRequestId: string;
}>;

/**
 * Registry owns the only steps that can cross the mutable current-pointer CAS.
 * Its failure recorder must reconcile the private origin pointer before it may
 * persist failure, and reports a recovered success when CAS already committed.
 */
export interface WorkshopRegistryPublicationWorkflowStepService {
  prepareRegistryPublication(
    input: PrepareRegistryPublicationWorkflowStepInput,
  ): Promise<Readonly<{ registryRequestId: string }>>;
  sealRegistrySnapshot(
    input: PublishRegistrySnapshotWorkflowStepInput,
  ): Promise<void>;
  commitRegistrySnapshot(
    input: PublishRegistrySnapshotWorkflowStepInput,
  ): Promise<PublicationWorkflowPublishRegistryResult>;
  classifyFailure(
    phase: PublicationWorkflowRegistryFailurePhase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  recordExecutionFailure(
    record: PublicationWorkflowFailureRecordV1,
  ): Promise<Exclude<
    PublicationWorkflowFailureRecordStepResultDataV2,
    PublicationWorkflowRegistryWaitResult
  >>;
}

export type PublicationExhaustedRegistryHeadSettlement =
  | Readonly<{ status: 'failed' }>
  | Readonly<{ status: 'published'; value: PublicationWorkflowPublishRegistryResult }>;

/**
 * Registry owner for a release head whose provider-terminal Workflow exhausted
 * its bounded restarts. It settles under the exact recorded fences from durable
 * state and never recomposes the frozen input that stopped the Workflow.
 */
export interface WorkshopRegistryPublicationRecoveryService {
  settleExhaustedReleaseExecution(
    record: PublicationWorkflowFailureRecordV1,
  ): Promise<PublicationExhaustedRegistryHeadSettlement>;
}
