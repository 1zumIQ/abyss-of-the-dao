import { defineOperation } from '../../../kernel/operation';
import { operatorClient } from '../../auth/operator-client';
import { describeSubmission } from '../stages';
import { readScriptReview, readSubmission, readSubmissionFindings } from '../client';
import { readReviewDiff } from '../review-client';
import { workshopSubmissionStatusContract } from '../review-contract';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

export default defineOperation(workshopSubmissionStatusContract, Effect.fn('ops-cli.workshop.submission.status')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const detail = yield* step(context, 'read-submission', readSubmission(client, input.submissionId));
  const [findings, scriptReview, diff] = yield* Effect.all([
    step(context, 'read-findings', readSubmissionFindings(client, input.submissionId)),
    input.scriptReview ? step(context, 'read-script-review', readScriptReview(client, input.submissionId)) : Effect.succeed(null),
    input.diff ? step(context, 'read-diff', readReviewDiff(client, input.submissionId)) : Effect.succeed(null),
  ], { concurrency: 'unbounded' });
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('submission.json', { detail, findings, ...(scriptReview === null ? {} : { scriptReview }), ...(diff === null ? {} : { diff }) }));
  return { status: 'passed', artifactPath, data: { target: input.target, ...describeSubmission(detail), mutationToken: detail.mutationToken, findings: findings === null ? null : { total: findings.total ?? 0, firstPage: findings.items?.length ?? 0 }, ...(scriptReview === null ? {} : { scriptReview }), ...(diff === null ? {} : { diffIncluded: true }) } };
}));
