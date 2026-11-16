import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { describeSubmission, operatorClient } from '../stages';
import { readSubmission, submitReviewDecision } from '../client';
import { workshopSubmissionRejectContract } from '../review-contract';

export default defineOperation(workshopSubmissionRejectContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const detail = await context.steps.run('read-submission', () => readSubmission(client, input.submissionId));
  if (detail.mutationToken !== input.mutationToken) throw failed('The submission changed since review; read its current status and use the current mutation token');
  if (detail.decision !== null) {
    if (detail.decision.outcome !== 'rejected') throw failed(`Submission ${input.submissionId} is already approved`);
    // Applied replays must let the server compare the complete review payload.
    if (!input.apply) return { status: 'passed', data: { target: input.target, ...describeSubmission(detail), applied: false, changed: false } };
  }
  const report = { target: input.target, ...describeSubmission(detail) };
  if (!input.apply) {
    context.steps.skip('reject-submission', 'Plan only: rerun with --apply to reject the submission');
    return { status: 'passed', data: { ...report, applied: false } };
  }
  const result = await context.steps.run('reject-submission', () => submitReviewDecision(client, {
    submissionId: input.submissionId, mutationToken: input.mutationToken, action: 'reject', reason: input.reason,
    analysisViewToken: input.analysisViewToken,
  }));
  if (result.decision.outcome !== 'rejected') throw failed(`Submission ${input.submissionId} is ${result.decision.outcome}, not rejected`);
  const readback = await context.steps.run('read-back-submission', () => readSubmission(client, input.submissionId));
  if (readback.decision?.outcome !== 'rejected') throw failed(`Rejection of submission ${input.submissionId} was not confirmed by readback`);
  return { status: 'passed', data: { target: input.target, ...describeSubmission(readback), applied: true, changed: result.changed } };
});
