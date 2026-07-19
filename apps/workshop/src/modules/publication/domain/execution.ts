import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { releasePublicationIdSchema } from '@/modules/review/domain';

import type { PublicationExecutionFenceV1 } from './attempt';
import { publicationArtifactIdentitySchemaV1 } from './build';
import {
  packageReleaseIdSchema,
  publicationAttemptIdSchema,
  publicationFailureSchemaV1,
  publicationPreClaimExecutionFailureClassificationSchema,
  publicationWorkflowRunIdSchema,
  PUBLICATION_MAX_ASSET_OBJECTS,
  type PublicationFailureV1,
} from './shared';

export const PublicationWorkflowInputSchemaVersion = 1 as const;

export const publicationWorkflowInputDataSchemaV1 = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  attemptId: publicationAttemptIdSchema,
});

export const publicationWorkflowInputEnvelopeSchemaV1 = createEnvelopeSchema(
  PublicationWorkflowInputSchemaVersion,
  publicationWorkflowInputDataSchemaV1,
).strict();

/**
 * Persisted Workflow inputs are versioned independently from deployment code.
 * Unknown future envelopes fail closed instead of being interpreted as V1.
 */
export const publicationWorkflowInputCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationWorkflowInputSchemaVersion,
  dataSchema: publicationWorkflowInputDataSchemaV1,
  persistedSchema: publicationWorkflowInputEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const publicationWorkflowRunAddressSchemaV1 = z.strictObject({
  ...publicationWorkflowInputDataSchemaV1.shape,
  workflowRunId: publicationWorkflowRunIdSchema,
});

export const publicationWorkflowStartResultSchemaV1 = z.strictObject({
  runId: publicationWorkflowRunIdSchema,
});

export const publicationWorkflowFailureAddressSchemaV1 = z.strictObject({
  ...publicationWorkflowRunAddressSchemaV1.shape,
  generation: z.number().int().positive().safe().nullable(),
});

export const publicationWorkflowFailureRecordSchemaV1 = z.strictObject({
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

export const publicationWorkflowFailurePhaseSchema = z.enum([
  'register_attempt',
  'plan_objects',
  'publish_assets',
  'build_artifact',
  'finalize_publication',
]);

export const PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS = 15 * 60 * 1_000;

export const classifiedPublicationWorkflowFailureSchema = z.strictObject({
  failure: publicationFailureSchemaV1,
  retryAfterMs: z.number()
    .int()
    .positive()
    .max(PUBLICATION_WORKFLOW_RETRY_AFTER_MAX_MILLISECONDS)
    .optional(),
});

export const publicationWorkflowClaimResultSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('acquired'),
    generation: z.number().int().positive().safe(),
  }),
  z.strictObject({
    status: z.literal('terminal'),
    publicationStatus: z.enum(['succeeded', 'terminated']),
  }),
]);

export const publicationWorkflowPlanResultSchema = z.strictObject({
  assetObjectCount: z.number()
    .int()
    .nonnegative()
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .safe(),
});

export const publicationWorkflowAssetResultSchema = z.strictObject({
  verifiedCount: z.number()
    .int()
    .nonnegative()
    .max(PUBLICATION_MAX_ASSET_OBJECTS)
    .safe(),
});

export const publicationWorkflowArtifactResultSchema = z.strictObject({
  artifactSha256: publicationArtifactIdentitySchemaV1.shape.sha256,
  byteLength: publicationArtifactIdentitySchemaV1.shape.byteLength,
});

export const publicationWorkflowFinalizeResultSchema = z.strictObject({
  releaseId: packageReleaseIdSchema,
  changed: z.boolean(),
});

export function publicationWorkflowStepOutcomeSchema<Value extends z.ZodType>(
  valueSchema: Value,
) {
  return z.discriminatedUnion('status', [
    z.strictObject({
      status: z.literal('completed'),
      value: valueSchema,
    }),
    z.strictObject({
      status: z.literal('failed'),
      failure: publicationFailureSchemaV1,
    }),
  ]);
}

export const publicationWorkflowResultSchemaV1 = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('terminal'),
    publicationStatus: z.enum(['succeeded', 'terminated']),
  }),
  z.strictObject({
    status: z.literal('succeeded'),
    releaseId: packageReleaseIdSchema,
    changed: z.boolean(),
    assetObjectCount: publicationWorkflowPlanResultSchema.shape.assetObjectCount,
    verifiedAssetCount: publicationWorkflowAssetResultSchema.shape.verifiedCount,
    artifactSha256: publicationArtifactIdentitySchemaV1.shape.sha256,
    artifactByteLength: publicationArtifactIdentitySchemaV1.shape.byteLength,
  }),
]);

export const publicationWorkflowDispatchPreparationSchema = z.discriminatedUnion(
  'status',
  [
    z.strictObject({
      status: z.literal('ready'),
      input: publicationWorkflowInputDataSchemaV1,
    }),
    z.strictObject({ status: z.literal('terminal') }),
  ],
);

export type PublicationWorkflowInputDataV1 = z.infer<
  typeof publicationWorkflowInputDataSchemaV1
>;
export type PublicationWorkflowInputEnvelopeV1 = z.infer<
  typeof publicationWorkflowInputEnvelopeSchemaV1
>;
export type PublicationWorkflowRunAddressV1 = z.infer<
  typeof publicationWorkflowRunAddressSchemaV1
>;
export type PublicationWorkflowStartResultV1 = z.infer<
  typeof publicationWorkflowStartResultSchemaV1
>;
export type PublicationWorkflowFailureAddress = z.infer<
  typeof publicationWorkflowFailureAddressSchemaV1
>;
export type PublicationWorkflowFailureRecordV1 = z.infer<
  typeof publicationWorkflowFailureRecordSchemaV1
>;
export type PublicationWorkflowFailurePhase = z.infer<
  typeof publicationWorkflowFailurePhaseSchema
>;
export type ClassifiedPublicationWorkflowFailure = z.infer<
  typeof classifiedPublicationWorkflowFailureSchema
>;
export type PublicationWorkflowClaimResult = z.infer<
  typeof publicationWorkflowClaimResultSchema
>;
export type PublicationWorkflowPlanResult = z.infer<
  typeof publicationWorkflowPlanResultSchema
>;
export type PublicationWorkflowAssetResult = z.infer<
  typeof publicationWorkflowAssetResultSchema
>;
export type PublicationWorkflowArtifactResult = z.infer<
  typeof publicationWorkflowArtifactResultSchema
>;
export type PublicationWorkflowFinalizeResult = z.infer<
  typeof publicationWorkflowFinalizeResultSchema
>;
export type PublicationWorkflowResultV1 = z.infer<
  typeof publicationWorkflowResultSchemaV1
>;
export type PublicationWorkflowDispatchPreparation = z.infer<
  typeof publicationWorkflowDispatchPreparationSchema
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
  planObjects(fence: PublicationWorkflowFence): Promise<PublicationWorkflowPlanResult>;
  publishAssets(fence: PublicationWorkflowFence): Promise<PublicationWorkflowAssetResult>;
  buildAndPublishArtifact(
    fence: PublicationWorkflowFence,
  ): Promise<PublicationWorkflowArtifactResult>;
  finalizePublication(
    fence: PublicationWorkflowFence,
  ): Promise<PublicationWorkflowFinalizeResult>;
  classifyFailure(
    phase: PublicationWorkflowFailurePhase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
  /**
   * Persist an attempt failure only. A null generation is valid solely for the
   * exact registered run before claim and never grants ledger, Blob, build, or
   * release mutation authority.
   */
  recordExecutionFailure(record: PublicationWorkflowFailureRecordV1): Promise<void>;
}

export interface WorkshopPublicationWorkflowDispatchService {
  prepareWorkflowDispatch(
    releasePublicationId: string,
  ): Promise<PublicationWorkflowDispatchPreparation>;
  /**
   * Register the real run returned by start(). This is idempotent when the
   * same run already claimed in its first step and rejects every different
   * run identity.
   */
  recordWorkflowStarted(record: PublicationWorkflowRunAddressV1): Promise<void>;
  /**
   * Finish only an unregistered, unclaimed attempt after start() throws. A
   * queued or claimed run must win this race and remain executable.
   */
  recordWorkflowStartFailure(record: Readonly<{
    releasePublicationId: string;
    attemptId: string;
    error: unknown;
  }>): Promise<void>;
}
