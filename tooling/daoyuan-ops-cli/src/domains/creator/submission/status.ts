import { defineOperation } from '../../../kernel/operation';
import { creatorSubmissionStatusContract } from '../contract';
import { operatorClient } from '../../auth/operator-client';
import { describeSubmission } from '../../workshop/stages';
import { readSubmission, readSubmissionFindings } from '../../workshop/client';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

export default defineOperation(creatorSubmissionStatusContract, Effect.fn('ops-cli.creator.submission.status')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const detail = yield* step(context, 'read-submission', readSubmission(client, input.submissionId));
  const findings = yield* step(context, 'read-findings', readSubmissionFindings(client, input.submissionId));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('submission.json', { detail, findings }));
  return {
    status: 'passed',
    artifactPath,
    data: {
      target: input.target,
      ...describeSubmission(detail),
      findings: findings === null ? null : { total: findings.total ?? 0, firstPage: findings.items?.length ?? 0 },
    },
  };
}));
