import { defineOperation } from '../../../kernel/operation';
import { describeSubmission, operatorClient } from '../stages';
import { readScriptReview, readSubmission, readSubmissionFindings } from '../client';
import { readReviewDiff } from '../review-client';
import { workshopSubmissionStatusContract } from '../review-contract';

export default defineOperation(workshopSubmissionStatusContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const detail = await context.steps.run('read-submission', () => readSubmission(client, input.submissionId));
  const [findings, scriptReview, diff] = await Promise.all([
    context.steps.run('read-findings', () => readSubmissionFindings(client, input.submissionId)),
    input.scriptReview ? context.steps.run('read-script-review', () => readScriptReview(client, input.submissionId)) : Promise.resolve(null),
    input.diff ? context.steps.run('read-diff', () => readReviewDiff(client, input.submissionId)) : Promise.resolve(null),
  ]);
  const artifactPath = await context.artifacts.writeJson('submission.json', { detail, findings, ...(scriptReview === null ? {} : { scriptReview }), ...(diff === null ? {} : { diff }) });
  return { status: 'passed', artifactPath, data: { target: input.target, ...describeSubmission(detail), mutationToken: detail.mutationToken, findings: findings === null ? null : { total: findings.total ?? 0, firstPage: findings.items?.length ?? 0 }, ...(scriptReview === null ? {} : { scriptReview }), ...(diff === null ? {} : { diffIncluded: true }) } };
});
