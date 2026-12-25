import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  WorkshopValidationProtocolSchemaVersion,
  validationFindingSummarySchemaV1,
  validationInfrastructureFailureSchemaV1,
  validationRulesetVersionSchema,
  validationRunIdSchema,
  validationRunStaleReasonsSchemaV1,
  submittedVersionSchemaV1,
} from './contracts';

const authorValidationIdentityShapeV1 = {
  purpose: z.enum(['draft_gate', 'submission_evidence']),
  validationRunId: validationRunIdSchema,
  revision: z.number().int().nonnegative().safe(),
  rulesetVersion: validationRulesetVersionSchema,
  matchesDraftRevision: z.boolean(),
  staleReasons: validationRunStaleReasonsSchemaV1,
  isStale: z.boolean(),
} as const;

/** The states of an author-visible run. A reader that also shows times extends each one. */
export const authorValidationRunShapesV1 = {
  queued: {
    ...authorValidationIdentityShapeV1,
    status: z.literal('queued'),
    canSubmit: z.literal(false),
  },
  running: {
    ...authorValidationIdentityShapeV1,
    status: z.literal('running'),
    canSubmit: z.literal(false),
  },
  completed: {
    ...authorValidationIdentityShapeV1,
    status: z.literal('completed'),
    summary: validationFindingSummarySchemaV1,
    canSubmit: z.boolean(),
  },
  failed: {
    ...authorValidationIdentityShapeV1,
    status: z.literal('failed'),
    failure: validationInfrastructureFailureSchemaV1,
    canSubmit: z.literal(false),
  },
} as const;

/** What the freshness, purpose and gate of an author-visible run must say about each other. */
export function refineAuthorValidationRun(
  validation: WorkshopAuthorValidationRunTransportV1,
  context: z.RefinementCtx,
): void {
  if (validation.isStale !== (validation.staleReasons.length > 0)) {
    context.addIssue({
      code: 'custom',
      path: ['isStale'],
      message: 'Author validation staleness must match its reasons',
    });
  }
  if (
    validation.matchesDraftRevision
    === validation.staleReasons.includes('revision_changed')
  ) {
    context.addIssue({
      code: 'custom',
      path: ['matchesDraftRevision'],
      message: 'Author validation revision freshness must match its stale reason',
    });
  }
  if (validation.purpose === 'submission_evidence') {
    if (
      validation.status !== 'completed'
      || validation.summary.gate !== 'passed'
      || !validation.matchesDraftRevision
      || validation.isStale
      || validation.canSubmit
    ) {
      context.addIssue({
        code: 'custom',
        path: ['purpose'],
        message: 'Submission evidence must be an immutable passing validation fact',
      });
    }
    return;
  }
  if (
    validation.status === 'completed'
    && validation.canSubmit
    !== (validation.summary.gate === 'passed' && !validation.isStale)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['canSubmit'],
      message: 'Author submission eligibility must match the current validation gate',
    });
  }
}

const authorValidationRunStatesV1 = z.discriminatedUnion('status', [
  z.object(authorValidationRunShapesV1.queued),
  z.object(authorValidationRunShapesV1.running),
  z.object(authorValidationRunShapesV1.completed),
  z.object(authorValidationRunShapesV1.failed),
]);

/**
 * Browser-safe validation fact. Snapshot identities and integrity hashes remain
 * in the validation service and persistence layer; authors receive only the
 * state needed to render progress, finding summaries, and submission eligibility.
 */
export const workshopAuthorValidationRunTransportSchemaV1 =
  authorValidationRunStatesV1.superRefine(refineAuthorValidationRun);

export const workshopAuthorValidationRunTransportResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopValidationProtocolSchemaVersion,
    workshopAuthorValidationRunTransportSchemaV1,
  );

// Explicit public allowlist. Internal identities and hashes never reach the browser.
const workshopAuthorSubmittedVersionTransportSchemaV1 = submittedVersionSchemaV1.pick({
  submissionId: true,
  version: true,
  workItemStatus: true,
  submittedAt: true,
  changed: true,
}).strip();

export const workshopAuthorSubmitDraftOutcomeTransportSchemaV1 =
  z.discriminatedUnion('outcome', [
    z.object({
      outcome: z.literal('submitted'),
      submission: workshopAuthorSubmittedVersionTransportSchemaV1,
      validation: workshopAuthorValidationRunTransportSchemaV1,
    }),
    z.object({
      outcome: z.literal('validation_blocked'),
      validation: workshopAuthorValidationRunTransportSchemaV1,
    }),
    z.object({
      outcome: z.literal('validation_failed'),
      validation: workshopAuthorValidationRunTransportSchemaV1,
    }),
    z.object({
      outcome: z.literal('validation_pending'),
      validation: workshopAuthorValidationRunTransportSchemaV1,
    }),
  ]).superRefine((outcome, context) => {
    const validation = outcome.validation;
    const valid = outcome.outcome === 'submitted'
      ? validation.purpose === 'submission_evidence'
        && validation.status === 'completed'
        && validation.summary.gate === 'passed'
      : outcome.outcome === 'validation_blocked'
        ? validation.purpose === 'draft_gate'
          && validation.status === 'completed'
          && validation.summary.gate === 'blocked'
        : outcome.outcome === 'validation_failed'
          ? validation.purpose === 'draft_gate' && validation.status === 'failed'
          : validation.purpose === 'draft_gate'
            && (validation.status === 'queued' || validation.status === 'running');
    if (!valid) {
      context.addIssue({
        code: 'custom',
        path: ['validation'],
        message: 'Author validation state must match the submission outcome',
      });
    }
  });

export const workshopAuthorSubmitDraftTransportResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopValidationProtocolSchemaVersion,
    workshopAuthorSubmitDraftOutcomeTransportSchemaV1,
  );

export type WorkshopAuthorValidationRunTransportV1 = z.infer<typeof authorValidationRunStatesV1>;
export type WorkshopAuthorSubmitDraftOutcomeTransportV1 = z.infer<
  typeof workshopAuthorSubmitDraftOutcomeTransportSchemaV1
>;
