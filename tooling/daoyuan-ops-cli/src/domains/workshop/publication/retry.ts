import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { operatorClient } from '../stages';
import { readPublication, retryPublication } from '../client';
import { workshopPublicationRetryContract } from '../review-contract';

export default defineOperation(workshopPublicationRetryContract, async (input, context) => {
  const client = await operatorClient(input.target, context);
  const before = await context.steps.run('read-publication', () => readPublication(client, input.publicationId));
  if (before.releasePublicationId !== input.publicationId) throw failed('The status identifies a different publication');
  const beforePath = await context.artifacts.writeJson('publication-before.json', before);
  const existing = before.attempts.find(attempt => attempt.attemptId === input.clientRequestId);
  if (existing && existing.reason !== 'manual_retry') throw failed('The retry request ID belongs to an initial publication attempt');
  const report = {
    target: input.target,
    releasePublicationId: input.publicationId,
    packageId: before.packageId,
    version: before.version,
    status: before.status,
    attemptId: input.clientRequestId,
    latestAttemptId: before.attempts.at(-1)?.attemptId ?? null,
    canRetry: before.canRetry,
    retryAvailableAt: before.retryAvailableAt,
    alreadyRegistered: existing !== undefined,
  };
  if (!input.apply) {
    context.steps.skip('retry-publication', 'Plan only: rerun with the same request ID and --apply for the server to register or replay the exact retry');
    return { status: 'passed', artifactPath: beforePath, data: { ...report, applied: false, changed: false } };
  }
  const receipt = await context.steps.run('retry-publication', () => retryPublication(client, input));
  await context.artifacts.writeJson('retry-receipt.json', receipt);
  if (receipt.releasePublicationId !== input.publicationId || receipt.attemptId !== input.clientRequestId) {
    throw failed('The retry receipt identifies a different publication or attempt');
  }
  const after = await context.steps.run('read-back-publication', () => readPublication(client, input.publicationId));
  const artifactPath = await context.artifacts.writeJson('retry.json', { before, receipt, after });
  const attempt = after.attempts.find(item => item.attemptId === input.clientRequestId && item.reason === 'manual_retry');
  if (after.releasePublicationId !== input.publicationId || after.packageId !== before.packageId
    || after.version !== before.version || !attempt) {
    throw failed('The exact retry attempt and unchanged publication identity were not confirmed by readback');
  }
  return { status: 'passed', artifactPath, data: {
    ...report, applied: true, changed: receipt.changed, status: after.status,
    canRetry: after.canRetry, retryAvailableAt: after.retryAvailableAt, alreadyRegistered: true,
    latestAttemptId: after.attempts.at(-1)?.attemptId ?? null,
    attemptStatus: attempt.status, attemptCount: after.attemptCount,
  } };
});
