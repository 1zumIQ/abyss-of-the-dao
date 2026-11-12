import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { releasePublicationIdSchema } from './release-publication';
import {
  publicationAttemptIdSchema,
  publicationFailureEnvelopeSchemaV1,
  publicationWorkflowRunIdSchema,
} from './shared';

export const publicationExecutionFenceSchemaV1 = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  attemptId: publicationAttemptIdSchema,
  workflowRunId: publicationWorkflowRunIdSchema,
});

export const publicationAttemptReasonSchema = z.enum([
  'initial',
  'manual_retry',
]);

const publicationAttemptIdentityShapeV1 = {
  attemptId: publicationAttemptIdSchema,
  releasePublicationId: releasePublicationIdSchema,
  reason: publicationAttemptReasonSchema,
  initiatedByProfileId: z.uuidv7(),
  createdAt: z.iso.datetime({ offset: true }),
} as const;

export const publicationAttemptDataSchemaV1 = z.discriminatedUnion('status', [
  z.object({
    ...publicationAttemptIdentityShapeV1,
    status: z.literal('pending'),
    workflowRunId: publicationWorkflowRunIdSchema.nullable(),
    startedAt: z.null(),
    finishedAt: z.null(),
    failure: z.null(),
  }),
  z.object({
    ...publicationAttemptIdentityShapeV1,
    status: z.literal('running'),
    workflowRunId: publicationWorkflowRunIdSchema,
    startedAt: z.iso.datetime({ offset: true }),
    finishedAt: z.null(),
    failure: z.null(),
  }),
  z.object({
    ...publicationAttemptIdentityShapeV1,
    status: z.literal('failed'),
    workflowRunId: publicationWorkflowRunIdSchema.nullable(),
    startedAt: z.iso.datetime({ offset: true }).nullable(),
    finishedAt: z.iso.datetime({ offset: true }),
    failure: publicationFailureEnvelopeSchemaV1,
  }),
  z.object({
    ...publicationAttemptIdentityShapeV1,
    status: z.literal('succeeded'),
    workflowRunId: publicationWorkflowRunIdSchema,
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

  if (attempt.startedAt !== null && attempt.workflowRunId === null) {
    context.addIssue({
      code: 'custom',
      path: ['workflowRunId'],
      message: 'A started publication attempt must identify its Workflow run',
    });
  }
});

export const publicationAttemptCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: publicationAttemptDataSchemaV1,
});

export type PublicationExecutionFenceV1 = z.infer<
  typeof publicationExecutionFenceSchemaV1
>;
export type PublicationAttemptDataV1 = z.infer<typeof publicationAttemptDataSchemaV1>;

/** An approval addresses its initial attempt; a retry or redrive names the exact attempt. */
export type PublicationWorkflowStartTarget = Readonly<{
  releasePublicationId: string;
  attemptId: string | null;
}>;

/** Starts the addressed Workflow after its Publication transaction commits. */
export type CommittedPublicationWorkflowStarter = (
  target: PublicationWorkflowStartTarget,
) => Promise<void>;
