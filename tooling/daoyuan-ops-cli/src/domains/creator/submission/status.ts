import { defineOperation } from '../../../kernel/operation';
import { creatorSubmissionStatusContract } from '../contract';
import { describeSubmission, operatorClient } from '../../workshop/stages';
import { readSubmission, readSubmissionFindings } from '../../workshop/client';

export default defineOperation(creatorSubmissionStatusContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const detail = await context.steps.run('read-submission', () => readSubmission(client, input.submissionId));
  const findings = await context.steps.run('read-findings', () => readSubmissionFindings(client, input.submissionId));
  const artifactPath = await context.artifacts.writeJson('submission.json', { detail, findings });
  return {
    status: 'passed',
    artifactPath,
    data: {
      target: input.target,
      ...describeSubmission(detail),
      findings: findings === null ? null : { total: findings.total ?? 0, firstPage: findings.items?.length ?? 0 },
    },
  };
});
