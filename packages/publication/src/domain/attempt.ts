import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { releasePublicationIdSchema } from './release-publication';
import {
  publicationAttemptIdSchema,
  publicationFailureEnvelopeSchemaV1,
  publicationFailureDataSchemaV1,
} from './shared';

export const publicationExecutionFenceSchemaV1 = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  attemptId: publicationAttemptIdSchema,
});

/** The Workflow instance that executes an attempt; each attempt has exactly one. */
export function publicationWorkflowRunId(attemptId: string): string {
  return `publication-${attemptId}`;
}

export const publicationAttemptReasonSchema = z.enum([
  'initial',
  'manual_retry',
]);

const timestamp = z.iso.datetime({ offset: true });
const attemptIdentity = {
  attemptId: publicationAttemptIdSchema,
  reason: publicationAttemptReasonSchema,
  createdAt: timestamp,
};

/** Storage records and public summaries obey the same state transitions. */
function publicationAttemptSchema<Identity extends z.ZodRawShape, Failure extends z.ZodType>(
  identity: Identity,
  failure: Failure,
) {
  const fields = { ...attemptIdentity, ...identity };
  return z.discriminatedUnion('status', [
    z.object({ ...fields, status: z.literal('pending'), startedAt: z.null(), finishedAt: z.null(), failure: z.null() }),
    z.object({ ...fields, status: z.literal('running'), startedAt: timestamp, finishedAt: z.null(), failure: z.null() }),
    z.object({ ...fields, status: z.literal('failed'), startedAt: timestamp.nullable(), finishedAt: timestamp, failure }),
    z.object({ ...fields, status: z.literal('succeeded'), startedAt: timestamp, finishedAt: timestamp, failure: z.null() }),
  ]);
}

function checkAttemptTimes(
  attempt: { createdAt: string; startedAt: string | null; finishedAt: string | null },
  context: z.RefinementCtx,
) {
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
}

export const publicationAttemptDataSchemaV1 = publicationAttemptSchema({
  releasePublicationId: releasePublicationIdSchema,
  initiatedByProfileId: z.uuidv7(),
}, publicationFailureEnvelopeSchemaV1).superRefine(checkAttemptTimes);

// The browser gets an unwrapped public failure and no private attempt identity.
export const publicationAttemptSummarySchemaV1 =
  publicationAttemptSchema({}, publicationFailureDataSchemaV1).superRefine(checkAttemptTimes);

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
