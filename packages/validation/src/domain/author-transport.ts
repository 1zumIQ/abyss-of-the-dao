import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';

import {
  WorkshopValidationProtocolSchemaVersion,
  validationFindingSummarySchemaV1,
  validationInfrastructureFailureSchemaV1,
  validationRulesetVersionSchema,
  validationRunIdSchema,
  validationRunStaleReasonSchemaV1,
} from './contracts';

const authorValidationIdentityShapeV1 = {
  purpose: z.enum(['draft_gate', 'submission_evidence']),
  validationRunId: validationRunIdSchema,
  revision: z.number().int().nonnegative().safe(),
  rulesetVersion: validationRulesetVersionSchema,
  matchesDraftRevision: z.boolean(),
  staleReasons: z.array(validationRunStaleReasonSchemaV1).max(4),
  isStale: z.boolean(),
} as const;

/**
 * Browser-safe validation fact. Snapshot identities and integrity hashes remain
 * in the validation service and persistence layer; authors receive only the
 * state needed to render progress, finding summaries, and submission eligibility.
 */
export const workshopAuthorValidationRunTransportSchemaV1 =
  z.discriminatedUnion('status', [
    z.object({
      ...authorValidationIdentityShapeV1,
      status: z.literal('queued'),
      canSubmit: z.literal(false),
    }),
    z.object({
      ...authorValidationIdentityShapeV1,
      status: z.literal('running'),
      canSubmit: z.literal(false),
    }),
    z.object({
      ...authorValidationIdentityShapeV1,
      status: z.literal('completed'),
      summary: validationFindingSummarySchemaV1,
      canSubmit: z.boolean(),
    }),
    z.object({
      ...authorValidationIdentityShapeV1,
      status: z.literal('failed'),
      failure: validationInfrastructureFailureSchemaV1,
      canSubmit: z.literal(false),
    }),
  ]).superRefine((validation, context) => {
    if (new Set(validation.staleReasons).size !== validation.staleReasons.length) {
      context.addIssue({
        code: 'custom',
        path: ['staleReasons'],
        message: 'Author validation stale reasons must be unique',
      });
    }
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
        || (validation.status === 'completed' && validation.summary.gate !== 'passed')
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
  });

export const workshopAuthorValidationRunTransportResponseSchemaV1 =
  createEnvelopeSchema(
    WorkshopValidationProtocolSchemaVersion,
    workshopAuthorValidationRunTransportSchemaV1,
  );

const workshopAuthorSubmittedVersionTransportSchemaV1 = z.object({
  submissionId: z.uuidv7(),
  version: packageVersionSchema,
  workItemStatus: z.literal('awaiting_review'),
  submittedAt: z.iso.datetime({ offset: true }),
  changed: z.boolean(),
});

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

export type WorkshopAuthorValidationRunTransportV1 = z.infer<
  typeof workshopAuthorValidationRunTransportSchemaV1
>;
export type WorkshopAuthorSubmitDraftOutcomeTransportV1 = z.infer<
  typeof workshopAuthorSubmitDraftOutcomeTransportSchemaV1
>;
