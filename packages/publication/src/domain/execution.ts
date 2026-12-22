import {
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES } from '@daoyuan/domain/normalized-image';

import {
  publicationExecutionFenceSchemaV1,
  type PublicationExecutionFenceV1,
} from './attempt';
import { publicationArtifactIdentitySchemaV1 } from './build';
import {
  publicationFailureSchemaV1,
  publicationObjectIdSchema,
  publicationPreClaimExecutionFailureClassificationSchema,
  PUBLICATION_MAX_ASSET_OBJECTS,
  type PublicationFailureV1,
} from './shared';

export const publicationWorkflowInputDataSchemaV1 = z.object({
  releasePublicationId: publicationExecutionFenceSchemaV1.shape.releasePublicationId.toLowerCase(),
  attemptId: publicationExecutionFenceSchemaV1.shape.attemptId.toLowerCase(),
});

export const publicationWorkflowInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: publicationWorkflowInputDataSchemaV1,
});

export const publicationWorkflowAssetWorkStepInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({
    ...publicationWorkflowInputDataSchemaV1.shape,
    objectId: publicationObjectIdSchema,
  }),
});

export const publicationWorkflowOperationPhaseSchema = z.enum([
  'register_attempt',
  'publish_assets',
  'build_artifact',
  'prepare_registry_publication',
]);

const publicationWorkflowFailureStepInputDataSchemaV2 = z.object({
  ...publicationWorkflowInputDataSchemaV1.shape,
  phase: publicationWorkflowOperationPhaseSchema,
  failure: publicationFailureSchemaV1,
});

export const publicationWorkflowFailureStepInputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: publicationWorkflowFailureStepInputDataSchemaV2,
});

export const publicationWorkflowFailureRecordSchema = z.strictObject({
  address: publicationExecutionFenceSchemaV1,
  phase: publicationWorkflowOperationPhaseSchema,
  failure: publicationFailureSchemaV1,
}).superRefine((record, context) => {
  if (
    record.phase === 'register_attempt'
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
  if (record.phase !== 'register_attempt' && record.failure.classification === 'workflow_start') {
    context.addIssue({
      code: 'custom',
      path: ['failure', 'classification'],
      message: 'A Workflow start failure cannot occur after execution is claimed',
    });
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

/**
 * The normalized-image bytes one publication's asset steps may hold at once.
 * Each `publish asset` step buffers its one source image for hashing,
 * provider decode and upload, in an isolate it shares with other Workflow
 * steps, Queue deliveries and pages.
 */
const PUBLICATION_ASSET_WORK_BYTE_BUDGET = 32 * 1024 * 1024;

/** Asset steps run in batches this wide, so a batch stays within the budget. */
export const PUBLICATION_ASSET_WORK_CONCURRENCY = Math.floor(
  PUBLICATION_ASSET_WORK_BYTE_BUDGET / WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
);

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
  registryRequestId: registryPublicationRequestIdSchema,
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
export const publicationWorkflowPrepareRegistryStepOutputCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: publicationWorkflowStepOutcomeSchema(publicationWorkflowPrepareRegistryResultSchema),
});

const publicationWorkflowResultDataSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('terminal'),
    publicationStatus: z.enum(['succeeded', 'terminated']),
  }),
  z.object({
    status: z.literal('handed_off'),
    registryRequestId: registryPublicationRequestIdSchema,
  }),
]);

export const publicationWorkflowResultCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: publicationWorkflowResultDataSchema,
});

export type PublicationWorkflowInputDataV1 = z.infer<
  typeof publicationWorkflowInputDataSchemaV1
>;
type PublicationWorkflowFailureRecord = z.infer<
  typeof publicationWorkflowFailureRecordSchema
>;
export type PublicationWorkflowOperationPhase = z.infer<typeof publicationWorkflowOperationPhaseSchema>;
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
export type PublicationWorkflowResultEnvelope = ReturnType<typeof publicationWorkflowResultCodec.encode>;

export type PublicationWorkflowFence = PublicationExecutionFenceV1;

export type PublicationWorkflowStepOutcome<Value> =
  | Readonly<{ status: 'completed'; value: Value }>
  | Readonly<{
      status: 'failed';
      failure: PublicationFailureV1;
    }>;

export type PublicationWorkflowStepExecution<Value> =
  | PublicationWorkflowStepOutcome<Value>
  | Readonly<{
      status: 'retry';
      failure: PublicationFailureV1;
      /** The attempt's own failure, in process only: no step output carries it. */
      cause: unknown;
      retryAfterMs?: number;
    }>;

/**
 * Pure publication execution port. The Workflow adapter and server composition
 * both depend on this domain contract, so neither layer owns the other's types.
 */
export interface WorkshopPublicationWorkflowStepService {
  registerAndClaimAttempt(
    address: PublicationExecutionFenceV1,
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
    phase: PublicationWorkflowOperationPhase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  recordExecutionFailure(record: PublicationWorkflowFailureRecord): Promise<void>;
}

/** Freezes the release input; only Registry Queue can publish it. */
export interface WorkshopRegistryPublicationWorkflowStepService {
  prepareRegistryPublication(
    input: Readonly<{ fence: PublicationWorkflowFence }>,
  ): Promise<Readonly<{ registryRequestId: string }>>;
  classifyFailure(
    phase: 'prepare_registry_publication',
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
}
