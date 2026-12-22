import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';

import { defineOperation } from '../../../kernel/operation';
import { operatorClient } from '../../auth/operator-client';
import { describeSubmission } from '../stages';
import { readSubmission, submitReviewDecision } from '../client';
import { workshopSubmissionRejectContract } from '../review-contract';
import { step } from '../../../kernel/step';

export default defineOperation(workshopSubmissionRejectContract, Effect.fn('ops-cli.workshop.submission.reject')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const detail = yield* step(context, 'read-submission', readSubmission(client, input.submissionId));
  if (detail.mutationToken !== input.mutationToken) return yield* Effect.fail(failed('The submission changed since review; read its current status and use the current mutation token'));
  if (detail.decision !== null) {
    if (detail.decision.outcome !== 'rejected') return yield* Effect.fail(failed(`Submission ${input.submissionId} is already approved`));
    // Applied replays must let the server compare the complete review payload.
    if (!input.apply) return { status: 'passed', data: { target: input.target, ...describeSubmission(detail), applied: false, changed: false } };
  }
  const report = { target: input.target, ...describeSubmission(detail) };
  if (!input.apply) {
    context.steps.skip('reject-submission', 'Plan only: rerun with --apply to reject the submission');
    return { status: 'passed', data: { ...report, applied: false } };
  }
  const result = yield* step(context, 'reject-submission', submitReviewDecision(client, {
    submissionId: input.submissionId, mutationToken: input.mutationToken, action: 'reject', reason: input.reason,
    analysisViewToken: input.analysisViewToken,
  }));
  if (result.decision.outcome !== 'rejected') return yield* Effect.fail(failed(`Submission ${input.submissionId} is ${result.decision.outcome}, not rejected`));
  const readback = yield* step(context, 'read-back-submission', readSubmission(client, input.submissionId));
  if (readback.decision?.outcome !== 'rejected') return yield* Effect.fail(failed(`Rejection of submission ${input.submissionId} was not confirmed by readback`));
  return { status: 'passed', data: { target: input.target, ...describeSubmission(readback), applied: true, changed: result.changed } };
}));
