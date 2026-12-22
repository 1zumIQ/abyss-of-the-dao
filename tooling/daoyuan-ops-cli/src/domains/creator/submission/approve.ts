import * as Effect from 'effect/Effect';

import { defineOperation } from '../../../kernel/operation';
import { creatorSubmissionApproveContract } from '../contract';
import { operatorClient } from '../../auth/operator-client';
import { approve, approvedPublication, describeSubmission } from '../../workshop/stages';
import { readSubmission } from '../../workshop/client';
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
  const approval = yield* step(context, 'approve-submission', approve(client, detail, input));
  return { status: 'passed', data: { ...report, applied: true, ...approval } };
}));
