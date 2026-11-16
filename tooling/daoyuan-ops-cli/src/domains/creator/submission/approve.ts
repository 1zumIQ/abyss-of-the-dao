import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { creatorSubmissionApproveContract } from '../contract';
import { approvedPublication, describeSubmission, operatorClient } from '../../workshop/stages';
import { readSubmission, submitReviewDecision } from '../../workshop/client';

export default defineOperation(creatorSubmissionApproveContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const detail = await context.steps.run('read-submission', () => readSubmission(client, input.submissionId));
  const report = { target: input.target, ...describeSubmission(detail) };
  const existing = approvedPublication(detail);
  if (existing !== null) {
    context.steps.skip('approve-submission', 'The submission is already approved');
    return { status: 'passed', data: { ...report, applied: false, releasePublicationId: existing } };
  }
  if (!input.apply) {
    context.steps.skip('approve-submission', 'Plan only: rerun with --apply to approve the submission');
    return { status: 'passed', data: { ...report, applied: false, releasePublicationId: null } };
  }
  const approval = await context.steps.run('approve-submission', async () => {
    const result = await submitReviewDecision(client, {
      submissionId: input.submissionId,
      mutationToken: detail.mutationToken,
      action: 'approve',
      note: input.note ?? null,
      analysisViewToken: input.analysisViewToken,
    });
    if (result.decision.outcome !== 'approved') throw failed(`Submission ${input.submissionId} is ${result.decision.outcome}, not approved`);
    return { changed: result.changed, releasePublicationId: result.decision.releasePublication.releasePublicationId };
  });
  return { status: 'passed', data: { ...report, applied: true, ...approval } };
});
