import { open } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { failed } from '@daoyuan/cli/operation';
import { defineOperation } from '../../../kernel/operation';
import { responseStoreApplyContract } from '../contract';

import { createCloudflareClient, resolveStorageTarget } from '@daoyuan/response-store-tooling/cloudflare';
import {
  classifyRetirementTargets,
  RetirementInterruptedError,
  retireVersions,
} from '@daoyuan/response-store-tooling/retention';
import { resolveRetentionCredentials } from './credentials';
import { readRetentionPlan, type RetentionCredentials, type RetentionPlan } from '@daoyuan/response-store-tooling/plan';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

/** Refuses a plan whose Worker or bucket no longer matches the checked-in configuration. */
export const assertPlanStorage = Effect.fn('ops-cli.storage.assert-plan-storage')(function* (repositoryRoot: string, plan: RetentionPlan): Effect.fn.Return<void, unknown> {
  const storage = yield* awaitPort(resolveStorageTarget(repositoryRoot, plan.app, plan.target));
  if (storage.worker !== plan.worker || storage.bucket !== plan.bucket) {
    return yield* Effect.fail(new Error(`The plan targets ${plan.worker} / ${plan.bucket}, but the configuration names ${
      storage.worker} / ${storage.bucket}.`));
  }
});

export function defaultReceiptPath(planPath: string, startedAt: string): string {
  return `${planPath.replace(/\.json$/u, '')}.receipt-${startedAt.replaceAll(':', '-')}.json`;
}

/** The planned versions classified against fresh deployments, without deleting anything. */
export const checkRetentionPlan = Effect.fn('ops-cli.storage.check-retention-plan')(function* ({
  plan,
  credentials,
  now = Date.now(),
  fetch,
}: Readonly<{
  plan: RetentionPlan;
  credentials: RetentionCredentials;
  now?: number;
  fetch?: typeof globalThis.fetch;
}>) {
  const client = createCloudflareClient({ ...credentials, fetch });
  const classifications = yield* awaitPort(classifyRetirementTargets({
    source: client.deployments(plan.worker),
    policy: plan.policy,
    targets: plan.retire,
    now,
  }));
  return {
    retire: classifications.filter(({ class: kind }) => kind === 'retired').map(({ versionId }) => versionId!),
    refused: classifications
      .filter(({ class: kind }) => kind !== 'retired')
      .map(({ versionId, class: kind, reason }) => ({ versionId: versionId!, class: kind, reason })),
  };
});

/**
 * Deletes every planned prefix that is still retired and records the run in
 * its own receipt, reserved before the first deletion so a completed apply
 * can never lose its record to an existing file. An interrupted run keeps the
 * results of the deletions it already made.
 */
export const applyResponseStoreRetention = Effect.fn('ops-cli.storage.apply-response-store-retention')(function* ({
  plan,
  planPath,
  receiptPath: requestedReceiptPath,
  credentials,
  onReceiptAfterFailure,
  fetch,
}: Readonly<{
  plan: RetentionPlan;
  planPath: string;
  receiptPath?: string;
  credentials: RetentionCredentials;
  onReceiptAfterFailure?: (receiptPath: string) => void;
  fetch?: typeof globalThis.fetch;
}>) {
  const client = createCloudflareClient({ ...credentials, fetch });
  const startedAt = new Date().toISOString();
  const receiptPath = requestedReceiptPath ?? defaultReceiptPath(planPath, startedAt);
  const receiptFile = yield* Effect.acquireRelease(
    portStep(() => open(receiptPath, 'wx')),
    (file) => portStep(() => file.close()).pipe(Effect.orDie),
  );
  const header = {
    schemaVersion: 1,
    app: plan.app,
    target: plan.target,
    worker: plan.worker,
    bucket: plan.bucket,
    plan: planPath,
    startedAt,
  };
  const receipt = yield* portStep(() => retireVersions({
    bucket: client.bucket(plan.bucket),
    source: client.deployments(plan.worker),
    policy: plan.policy,
    targets: plan.retire,
    now: Date.now(),
  })).pipe(Effect.tapError((error) => Effect.gen(function* () {
    yield* portStep(() => receiptFile.writeFile(`${JSON.stringify({
      ...header,
      finishedAt: new Date().toISOString(),
      error: error instanceof Error ? error.message : String(error),
      ...error instanceof RetirementInterruptedError ? error.receipt : {},
    }, null, 2)}\n`));
    onReceiptAfterFailure?.(receiptPath);
  })));
  yield* portStep(() => receiptFile.writeFile(`${JSON.stringify({
    ...header, finishedAt: new Date().toISOString(), ...receipt,
  }, null, 2)}\n`));
  return { receipt, receiptPath };
}, Effect.scoped);

export default defineOperation(responseStoreApplyContract, Effect.fn('ops-cli.storage.response-store.apply')(function* (input, context) {
  const planPath = resolve(context.repositoryRoot, input.plan);
  const plan = yield* step(context, 'read-plan', portStep(() => readRetentionPlan(planPath)).pipe(
    Effect.mapError((error) => failed(`Retention plan ${input.plan} is missing or invalid`, { cause: error })),
  ));
  yield* step(context, 'check-storage', assertPlanStorage(context.repositoryRoot, plan));
  const credentials = yield* step(context, 'resolve-credentials', resolveRetentionCredentials(context, plan.app, plan.target));
  const subject = { app: plan.app, target: plan.target, worker: plan.worker, bucket: plan.bucket };
  if (!input.apply) {
    const check = yield* step(context, 'plan-retirement', checkRetentionPlan({ plan, credentials }));
    const data = { ...subject, applied: false, wouldRetire: check.retire.length, refused: check.refused };
    return check.refused.length > 0
      ? { status: 'failed', reason: 'The plan names versions that are no longer retired; run preview again', data }
      : { status: 'passed', data };
  }
  const receiptPath = input.receipt === undefined
    ? context.artifacts.path('retention-receipt.json')
    : resolve(context.repositoryRoot, input.receipt);
  const { receipt } = yield* step(context, 'apply-retirement', applyResponseStoreRetention({
    plan,
    planPath,
    receiptPath,
    credentials,
    onReceiptAfterFailure: (path) => context.log.error(`Receipt written to ${relative(context.repositoryRoot, path)}.`),
  }));
  const incomplete = receipt.versions.filter(({ outcome }) => outcome === 'incomplete');
  return {
    status: incomplete.length > 0 ? 'failed' : 'passed',
    ...incomplete.length > 0 ? { reason: `${incomplete.length} versions were not fully removed; see the receipt` } : {},
    artifactPath: relative(context.repositoryRoot, receiptPath),
    data: {
      ...subject,
      applied: true,
      versions: receipt.versions.map(({ versionId, outcome, objectsDeleted, bytesDeleted, remainingObjects, failures }) => ({
        versionId, outcome, objectsDeleted, bytesDeleted, remainingObjects, failures: failures.length,
      })),
      metadataStorage: receipt.metadataStorage.outcome,
    },
  };
}));
