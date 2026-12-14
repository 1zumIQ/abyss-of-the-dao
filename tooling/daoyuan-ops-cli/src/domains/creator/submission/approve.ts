import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';

import { defineOperation } from '../../../kernel/operation';
import { creatorSubmissionApproveContract } from '../contract';
import { approvedPublication, describeSubmission, operatorClient } from '../../workshop/stages';
import { readSubmission, submitReviewDecision } from '../../workshop/client';
import { step } from '../../../kernel/step';

export default defineOperation(creatorSubmissionApproveContract, Effect.fn('ops-cli.creator.submission.approve')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const detail = yield* step(context, 'read-submission', readSubmission(client, input.submissionId));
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
  const approval = yield* step(context, 'approve-submission', Effect.gen(function* () {
    const result = yield* submitReviewDecision(client, {
      submissionId: input.submissionId,
      mutationToken: detail.mutationToken,
      action: 'approve',
      note: input.note ?? null,
      analysisViewToken: input.analysisViewToken,
    });
    if (result.decision.outcome !== 'approved') return yield* Effect.fail(failed(`Submission ${input.submissionId} is ${result.decision.outcome}, not approved`));
    return { changed: result.changed, releasePublicationId: result.decision.releasePublication.releasePublicationId };
  }));
  return { status: 'passed', data: { ...report, applied: true, ...approval } };
}));
