import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';

import { defineOperation } from '../../../kernel/operation';
import { operatorClient } from '../../auth/operator-client';
import { approvedPublication, describeSubmission } from '../stages';
import { readSubmission, submitReviewDecision } from '../client';
import { workshopSubmissionApproveContract } from '../review-contract';
import { step } from '../../../kernel/step';

export default defineOperation(workshopSubmissionApproveContract, Effect.fn('ops-cli.workshop.submission.approve')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const detail = yield* step(context, 'read-submission', readSubmission(client, input.submissionId));
  if (detail.mutationToken !== input.mutationToken) return yield* Effect.fail(failed('The submission changed since review; read its current status and use the current mutation token'));
  const existing = approvedPublication(detail);
  // Applied replays must let the server compare the complete review payload.
  if (existing !== null && !input.apply) return { status: 'passed', data: { target: input.target, ...describeSubmission(detail), applied: false, changed: false, releasePublicationId: existing } };
  const report = { target: input.target, ...describeSubmission(detail) };
  if (!input.apply) {
    context.steps.skip('approve-submission', 'Plan only: rerun with --apply to approve the submission');
    return { status: 'passed', data: { ...report, applied: false, releasePublicationId: null } };
  }
  const result = yield* step(context, 'approve-submission', submitReviewDecision(client, {
    submissionId: input.submissionId, mutationToken: input.mutationToken, action: 'approve', note: input.note ?? null,
    analysisViewToken: input.analysisViewToken,
  }));
  if (result.decision.outcome !== 'approved') return yield* Effect.fail(failed(`Submission ${input.submissionId} is ${result.decision.outcome}, not approved`));
  const readback = yield* step(context, 'read-back-submission', readSubmission(client, input.submissionId));
  if (readback.decision?.outcome !== 'approved') return yield* Effect.fail(failed(`Approval of submission ${input.submissionId} was not confirmed by readback`));
  return { status: 'passed', data: { target: input.target, ...describeSubmission(readback), applied: true, changed: result.changed, releasePublicationId: readback.decision.releasePublication.releasePublicationId } };
}));
