import { relative, resolve } from 'node:path';

import { defineOperation } from '../../../kernel/operation';
import { responseStorePreviewContract } from '../contract';

import { readCloudflareAccountCredentials, type CloudflareAccountCredentials } from '@daoyuan/cli/target';
import {
  createCloudflareClient,
  resolveStorageTarget,
  type CacheApp,
  type CacheStorageTarget,
  type CacheTarget,
} from '@daoyuan/response-store-tooling/cloudflare';
import { DEFAULT_SETTLE_MS, ROLLBACK_DEPTH, takeInventory, type Inventory } from '@daoyuan/response-store-tooling/retention';
import {
  formatInventory,
  summarizeInventory,
  writeRetentionPlan,
  type RetentionPlan,
} from '@daoyuan/response-store-tooling/plan';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { step } from '../../../kernel/step';

export const DEFAULT_MAX_PAGES = 10;

export type RetentionPreview = Readonly<{ inventory: Inventory; plan: RetentionPlan }>;

/**
 * Inventories every `runtime-cache/<version-id>/` prefix of a deployed app's
 * Response Store bucket and builds the plan of its retired versions. Read-only.
 */
export const previewResponseStoreRetention = Effect.fn('ops-cli.storage.preview-response-store-retention')(function* ({
  app,
  target,
  storage,
  credentials,
  retain = [],
  maxPages = DEFAULT_MAX_PAGES,
  now = Date.now(),
  fetch,
}: Readonly<{
  app: CacheApp;
  target: CacheTarget;
  storage: CacheStorageTarget;
  credentials: CloudflareAccountCredentials;
  retain?: readonly string[];
  maxPages?: number;
  now?: number;
  fetch?: typeof globalThis.fetch;
}>): Effect.fn.Return<RetentionPreview, unknown> {
  const client = createCloudflareClient({ ...credentials, fetch });
  const policy = { rollbackDepth: ROLLBACK_DEPTH[target], retain: [...retain], settleMs: DEFAULT_SETTLE_MS };
  const inventory = yield* takeInventory({
    bucket: client.bucket(storage.bucket),
    source: client.deployments(storage.worker),
    policy,
    now,
    maxPagesPerPrefix: maxPages,
  });
  return {
    inventory,
    plan: {
      schemaVersion: 1,
      app,
      target,
      ...storage,
      generatedAt: new Date(now).toISOString(),
      policy,
      inventory,
      retire: inventory.prefixes
        .filter((prefix) => prefix.class === 'retired')
        .map(({ versionId, layouts }) => ({ versionId: versionId!, layouts: [...layouts] })),
    },
  };
});

export default defineOperation(responseStorePreviewContract, Effect.fn('ops-cli.storage.response-store.preview')(function* (input, context) {
  // Response Store Workers are named for their App directory, which the persisted plan records.
  const app = input.worker;
  const storage = yield* step(context, 'resolve-storage', resolveStorageTarget(context.repositoryRoot, app, input.target));
  const credentials = yield* step(context, 'resolve-credentials', readCloudflareAccountCredentials({
    repositoryRoot: context.repositoryRoot, workspace: `apps/${app}`, target: input.target, environment: context.environment,
  }));
  const { inventory, plan } = yield* step(context, 'take-inventory', previewResponseStoreRetention({
    app,
    target: input.target,
    storage,
    credentials,
    retain: input.retain,
    maxPages: input.maxPages === undefined ? undefined : Number(input.maxPages),
  }));
  context.log.info(`${storage.worker} / ${storage.bucket}`);
  for (const line of formatInventory(inventory)) context.log.info(line);
  const planPath = yield* step(context, 'write-plan', Effect.gen(function* () {
    if (input.plan === undefined) return yield* awaitPort(context.artifacts.writeJson('retention-plan.json', plan));
    const path = resolve(context.repositoryRoot, input.plan);
    yield* writeRetentionPlan(path, plan);
    return relative(context.repositoryRoot, path);
  }));
  return {
    status: 'passed',
    artifactPath: planPath,
    data: {
      target: input.target,
      ...storage,
      planPath,
      ...summarizeInventory(inventory),
    },
  };
}));
