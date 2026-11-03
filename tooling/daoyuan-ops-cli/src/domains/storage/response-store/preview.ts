import { relative, resolve } from 'node:path';

import { defineOperation } from '../../../kernel/operation';
import { responseStorePreviewContract } from '../contract';

import {
  createCloudflareClient,
  resolveStorageTarget,
  type CacheApp,
  type CacheStorageTarget,
  type CacheTarget,
} from '@daoyuan/response-store-tooling/cloudflare';
import { DEFAULT_SETTLE_MS, ROLLBACK_DEPTH, takeInventory, type Inventory } from '@daoyuan/response-store-tooling/retention';
import { resolveRetentionCredentials } from './credentials';
import {
  formatInventory,
  summarizeInventory,
  writeRetentionPlan,
  type RetentionCredentials,
  type RetentionPlan,
} from '@daoyuan/response-store-tooling/plan';

export const DEFAULT_MAX_PAGES = 10;

export type RetentionPreview = Readonly<{ inventory: Inventory; plan: RetentionPlan }>;

/**
 * Inventories every `runtime-cache/<version-id>/` prefix of a deployed app's
 * Response Store bucket and builds the plan of its retired versions. Read-only.
 */
export async function previewResponseStoreRetention({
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
  credentials: RetentionCredentials;
  retain?: readonly string[];
  maxPages?: number;
  now?: number;
  fetch?: typeof globalThis.fetch;
}>): Promise<RetentionPreview> {
  const client = createCloudflareClient({ ...credentials, fetch });
  const policy = { rollbackDepth: ROLLBACK_DEPTH[target], retain: [...retain], settleMs: DEFAULT_SETTLE_MS };
  const inventory = await takeInventory({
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
}

export default defineOperation(responseStorePreviewContract, async (input, context) => {
  // Response Store Workers are named for their App directory, which the persisted plan records.
  const app = input.worker;
  const storage = await context.steps.run('resolve-storage', () => (
    resolveStorageTarget(context.repositoryRoot, app, input.target)
  ));
  const credentials = await context.steps.run('resolve-credentials', () => (
    resolveRetentionCredentials(context, app, input.target)
  ));
  const { inventory, plan } = await context.steps.run('take-inventory', () => previewResponseStoreRetention({
    app,
    target: input.target,
    storage,
    credentials,
    retain: input.retain,
    maxPages: input.maxPages === undefined ? undefined : Number(input.maxPages),
  }));
  context.log.info(`${storage.worker} / ${storage.bucket}`);
  for (const line of formatInventory(inventory)) context.log.info(line);
  const planPath = await context.steps.run('write-plan', async () => {
    if (input.plan === undefined) return context.artifacts.writeJson('retention-plan.json', plan);
    const path = resolve(context.repositoryRoot, input.plan);
    await writeRetentionPlan(path, plan);
    return relative(context.repositoryRoot, path);
  });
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
});
