import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { releasePublicationIdSchema } from '@/modules/review/domain';

import {
  publicationAttemptIdSchema,
  publicationFailureDataSchemaV1,
  publicationFailureEnvelopeSchemaV1,
  publicationPreClaimExecutionFailureClassificationSchema,
  publicationWorkflowRunIdSchema,
} from './shared';

export const PublicationExecutionLeaseSchemaVersion = 1 as const;
export const PublicationAttemptSchemaVersion = 1 as const;
export const PUBLICATION_EXECUTION_LEASE_MAX_MILLISECONDS = 15 * 60 * 1_000;

export const publicationExecutionFenceSchemaV1 = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  attemptId: publicationAttemptIdSchema,
  generation: z.number().int().positive().safe(),
  workflowRunId: publicationWorkflowRunIdSchema,
});

/**
 * A short database lease over one generation and real Workflow run. No random
 * token crosses Workflow steps or enters Workflow's durable event history.
 */
export const publicationExecutionLeaseDataSchemaV1 = z.strictObject({
  ...publicationExecutionFenceSchemaV1.shape,
  acquiredAt: z.iso.datetime({ offset: true }),
  renewedAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
}).superRefine((lease, context) => {
  const acquiredAt = Date.parse(lease.acquiredAt);
  const renewedAt = Date.parse(lease.renewedAt);
  const expiresAt = Date.parse(lease.expiresAt);
  if (renewedAt < acquiredAt) {
    context.addIssue({
      code: 'custom',
      path: ['renewedAt'],
      message: 'Publication lease renewal cannot precede acquisition',
    });
  }
  if (
    expiresAt <= renewedAt
    || expiresAt - renewedAt > PUBLICATION_EXECUTION_LEASE_MAX_MILLISECONDS
  ) {
    context.addIssue({
      code: 'custom',
      path: ['expiresAt'],
      message: 'Publication lease expiry must be within the fixed lease window',
    });
  }
});

export const publicationExecutionLeaseEnvelopeSchemaV1 = createEnvelopeSchema(
  PublicationExecutionLeaseSchemaVersion,
  publicationExecutionLeaseDataSchemaV1,
).strict();

export const publicationExecutionLeaseCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationExecutionLeaseSchemaVersion,
  dataSchema: publicationExecutionLeaseDataSchemaV1,
  persistedSchema: publicationExecutionLeaseEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const publicationAttemptReasonSchema = z.enum([
  'initial',
  'manual_retry',
]);

/**
 * An operator retry may fence out a registered run that never acquired a
 * generation. Keeping the old run ID makes every late first step fail closed.
 */
export const publicationAttemptSupersededFailureV1 = Object.freeze(
  publicationFailureDataSchemaV1.parse({
    code: 'PUBLICATION_ATTEMPT_SUPERSEDED',
    classification: 'publication_terminated',
    retryable: false,
    safeMessage: 'The unclaimed publication run was superseded by a manual retry',
  }),
);

/**
 * A claimed run that stops renewing its database lease has lost execution
 * authority, but its provider-level terminal cause is not a domain fact. Keep
 * the audit record neutral and retryable instead of describing it as an
 * unclaimed run supersession.
 */
export const publicationAttemptLeaseExpiredFailureV1 = Object.freeze(
  publicationFailureDataSchemaV1.parse({
    code: 'PUBLICATION_EXECUTION_LEASE_EXPIRED',
    classification: 'infrastructure',
    retryable: true,
    safeMessage: 'The publication execution lease expired before completion',
  }),
);

function isPublicationAttemptSupersededFailure(
  failure: typeof publicationAttemptSupersededFailureV1,
): boolean {
  return failure.code === publicationAttemptSupersededFailureV1.code
    && failure.classification === publicationAttemptSupersededFailureV1.classification
    && failure.retryable === publicationAttemptSupersededFailureV1.retryable
    && failure.safeMessage === publicationAttemptSupersededFailureV1.safeMessage;
}

const publicationAttemptIdentityShapeV1 = {
  attemptId: publicationAttemptIdSchema,
  releasePublicationId: releasePublicationIdSchema,
  reason: publicationAttemptReasonSchema,
  initiatedByProfileId: z.uuidv7(),
  createdAt: z.iso.datetime({ offset: true }),
} as const;

/**
 * Generation is intentionally absent until the first Workflow step atomically
 * claims execution. The dispatcher may register the run returned by start()
 * while the attempt is still pending, but registration alone never grants
 * execution authority. A start failure therefore does not consume a
 * generation, and a manual retry may legitimately become generation 1.
 */
export const publicationAttemptDataSchemaV1 = z.discriminatedUnion('status', [
  z.strictObject({
    ...publicationAttemptIdentityShapeV1,
    status: z.literal('pending'),
    generation: z.null(),
    workflowRunId: publicationWorkflowRunIdSchema.nullable(),
    lease: z.null(),
    startedAt: z.null(),
    finishedAt: z.null(),
    failure: z.null(),
  }),
  z.strictObject({
    ...publicationAttemptIdentityShapeV1,
    status: z.literal('running'),
    generation: z.number().int().positive().safe(),
    workflowRunId: publicationWorkflowRunIdSchema,
    lease: publicationExecutionLeaseEnvelopeSchemaV1,
    startedAt: z.iso.datetime({ offset: true }),
    finishedAt: z.null(),
    failure: z.null(),
  }),
  z.strictObject({
    ...publicationAttemptIdentityShapeV1,
    status: z.literal('failed'),
    generation: z.number().int().positive().safe().nullable(),
    workflowRunId: publicationWorkflowRunIdSchema.nullable(),
    lease: publicationExecutionLeaseEnvelopeSchemaV1.nullable(),
    startedAt: z.iso.datetime({ offset: true }).nullable(),
    finishedAt: z.iso.datetime({ offset: true }),
    failure: publicationFailureEnvelopeSchemaV1,
  }),
  z.strictObject({
    ...publicationAttemptIdentityShapeV1,
    status: z.literal('succeeded'),
    generation: z.number().int().positive().safe(),
    workflowRunId: publicationWorkflowRunIdSchema,
    lease: publicationExecutionLeaseEnvelopeSchemaV1,
    startedAt: z.iso.datetime({ offset: true }),
    finishedAt: z.iso.datetime({ offset: true }),
    failure: z.null(),
  }),
]).superRefine((attempt, context) => {
  const createdAt = Date.parse(attempt.createdAt);
  const startedAt = attempt.startedAt === null ? null : Date.parse(attempt.startedAt);
  const finishedAt = attempt.finishedAt === null ? null : Date.parse(attempt.finishedAt);
  if (startedAt !== null && startedAt < createdAt) {
    context.addIssue({
      code: 'custom',
      path: ['startedAt'],
      message: 'Publication attempt cannot start before it is created',
    });
  }
  if (finishedAt !== null && finishedAt < (startedAt ?? createdAt)) {
    context.addIssue({
      code: 'custom',
      path: ['finishedAt'],
      message: 'Publication attempt cannot finish before it starts',
    });
  }

  if (attempt.status === 'failed') {
    const hasClaim = attempt.generation !== null
      && attempt.workflowRunId !== null
      && attempt.lease !== null
      && attempt.startedAt !== null;
    const hasNoClaim = attempt.generation === null
      && attempt.lease === null
      && attempt.startedAt === null;
    if (!hasClaim && !hasNoClaim) {
      context.addIssue({
        code: 'custom',
        path: ['generation'],
        message: 'A failed attempt must preserve either its complete claim or no claim',
      });
    }
    if (
      hasNoClaim
      && attempt.workflowRunId === null
      && attempt.failure.data.classification !== 'workflow_start'
      && !isPublicationAttemptSupersededFailure(attempt.failure.data)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['failure', 'data', 'classification'],
        message: 'An unregistered attempt may only fail at start or by control-plane supersession',
      });
    }
    if (
      hasNoClaim
      && attempt.workflowRunId !== null
      && !publicationPreClaimExecutionFailureClassificationSchema.safeParse(
        attempt.failure.data.classification,
      ).success
    ) {
      context.addIssue({
        code: 'custom',
        path: ['failure', 'data', 'classification'],
        message: 'A registered unclaimed attempt may only record a claim-safe failure',
      });
    }
  }

  if (attempt.lease !== null) {
    const lease = attempt.lease.data;
    if (
      lease.releasePublicationId !== attempt.releasePublicationId
      || lease.attemptId !== attempt.attemptId
      || lease.workflowRunId !== attempt.workflowRunId
      || lease.generation !== attempt.generation
    ) {
      context.addIssue({
        code: 'custom',
        path: ['lease'],
        message: 'Publication lease must fence the exact attempt and Workflow run',
      });
    }
    if (attempt.startedAt !== lease.acquiredAt) {
      context.addIssue({
        code: 'custom',
        path: ['startedAt'],
        message: 'Claimed attempt start time must equal lease acquisition time',
      });
    }
  }
});

export const publicationAttemptEnvelopeSchemaV1 = createEnvelopeSchema(
  PublicationAttemptSchemaVersion,
  publicationAttemptDataSchemaV1,
).strict();

export const publicationAttemptCodec = createVersionedEnvelopeCodec({
  schemaVersion: PublicationAttemptSchemaVersion,
  dataSchema: publicationAttemptDataSchemaV1,
  persistedSchema: publicationAttemptEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type PublicationExecutionFenceV1 = z.infer<
  typeof publicationExecutionFenceSchemaV1
>;
export type PublicationExecutionLeaseDataV1 = z.infer<
  typeof publicationExecutionLeaseDataSchemaV1
>;
export type PublicationAttemptDataV1 = z.infer<typeof publicationAttemptDataSchemaV1>;
