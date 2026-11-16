import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { approvedPublication, describeSubmission, operatorClient } from '../stages';
import { readSubmission, submitReviewDecision } from '../client';
import { workshopSubmissionApproveContract } from '../review-contract';

export default defineOperation(workshopSubmissionApproveContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const detail = await context.steps.run('read-submission', () => readSubmission(client, input.submissionId));
  if (detail.mutationToken !== input.mutationToken) throw failed('The submission changed since review; read its current status and use the current mutation token');
  const existing = approvedPublication(detail);
  // Applied replays must let the server compare the complete review payload.
  if (existing !== null && !input.apply) return { status: 'passed', data: { target: input.target, ...describeSubmission(detail), applied: false, changed: false, releasePublicationId: existing } };
  const report = { target: input.target, ...describeSubmission(detail) };
  if (!input.apply) {
    context.steps.skip('approve-submission', 'Plan only: rerun with --apply to approve the submission');
    return { status: 'passed', data: { ...report, applied: false, releasePublicationId: null } };
  }
  const result = await context.steps.run('approve-submission', () => submitReviewDecision(client, {
    submissionId: input.submissionId, mutationToken: input.mutationToken, action: 'approve', note: input.note ?? null,
    analysisViewToken: input.analysisViewToken,
  }));
  if (result.decision.outcome !== 'approved') throw failed(`Submission ${input.submissionId} is ${result.decision.outcome}, not approved`);
  const readback = await context.steps.run('read-back-submission', () => readSubmission(client, input.submissionId));
  if (readback.decision?.outcome !== 'approved') throw failed(`Approval of submission ${input.submissionId} was not confirmed by readback`);
  return { status: 'passed', data: { target: input.target, ...describeSubmission(readback), applied: true, changed: result.changed, releasePublicationId: readback.decision.releasePublication.releasePublicationId } };
});
