import { failed } from '@daoyuan/cli/operation';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../../kernel/operation';
import { operatorClient } from '../../auth/operator-client';
import { readPublication, retryPublication } from '../client';
import { workshopPublicationRetryContract } from '../review-contract';
import { step } from '../../../kernel/step';

export default defineOperation(workshopPublicationRetryContract, Effect.fn('ops-cli.workshop.publication.retry')(function* (input, context) {
  const client = yield* operatorClient(input.target, context);
  const before = yield* step(context, 'read-publication', readPublication(client, input.publicationId));
  if (before.releasePublicationId !== input.publicationId) return yield* Effect.fail(failed('The status identifies a different publication'));
  const beforePath = yield* awaitPort(context.artifacts.writeJson('publication-before.json', before));
  const existing = before.attempts.find(attempt => attempt.attemptId === input.clientRequestId);
  if (existing && existing.reason !== 'manual_retry') return yield* Effect.fail(failed('The retry request ID belongs to an initial publication attempt'));
  const report = {
    target: input.target,
    releasePublicationId: input.publicationId,
    packageId: before.packageId,
    version: before.version,
    status: before.status,
    attemptId: input.clientRequestId,
    latestAttemptId: before.attempts.at(-1)?.attemptId ?? null,
    canRetry: before.canRetry,
    alreadyRegistered: existing !== undefined,
  };
  if (!input.apply) {
    context.steps.skip('retry-publication', 'Plan only: rerun with the same request ID and --apply for the server to register or replay the exact retry');
    return { status: 'passed', artifactPath: beforePath, data: { ...report, applied: false, changed: false } };
  }
  const receipt = yield* step(context, 'retry-publication', retryPublication(client, input));
  yield* awaitPort(context.artifacts.writeJson('retry-receipt.json', receipt));
  if (receipt.releasePublicationId !== input.publicationId || receipt.attemptId !== input.clientRequestId) {
    return yield* Effect.fail(failed('The retry receipt identifies a different publication or attempt'));
  }
  const after = yield* step(context, 'read-back-publication', readPublication(client, input.publicationId));
  const artifactPath = yield* awaitPort(context.artifacts.writeJson('retry.json', { before, receipt, after }));
  const attempt = after.attempts.find(item => item.attemptId === input.clientRequestId && item.reason === 'manual_retry');
  if (after.releasePublicationId !== input.publicationId || after.packageId !== before.packageId
    || after.version !== before.version || !attempt) {
    return yield* Effect.fail(failed('The exact retry attempt and unchanged publication identity were not confirmed by readback'));
  }
  return { status: 'passed', artifactPath, data: {
    ...report, applied: true, changed: receipt.changed, status: after.status,
    canRetry: after.canRetry, alreadyRegistered: true,
    latestAttemptId: after.attempts.at(-1)?.attemptId ?? null,
    attemptStatus: attempt.status, attemptCount: after.attemptCount,
  } };
}));
