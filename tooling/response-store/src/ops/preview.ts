import { relative, resolve } from 'node:path';

import { defineOperation } from '@daoyuan/cli/operation';

import {
  createCloudflareClient,
  resolveStorageTarget,
  type CacheApp,
  type CacheStorageTarget,
  type CacheTarget,
} from '../cloudflare';
import { DEFAULT_SETTLE_MS, ROLLBACK_DEPTH, takeInventory, type Inventory } from '../retention';
import { responseStorePreviewContract } from './contract';
import { resolveRetentionCredentials } from './credentials';
import {
  formatInventory,
  serializeRetentionPlan,
  summarizeInventory,
  writeRetentionPlan,
  type RetentionCredentials,
  type RetentionPlan,
} from './plan';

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
  const storage = await context.steps.run('resolve-storage', () => (
    resolveStorageTarget(context.repositoryRoot, input.app, input.target)
  ));
  const credentials = await context.steps.run('resolve-credentials', () => (
    resolveRetentionCredentials(context, input.app, input.target)
  ));
  const { inventory, plan } = await context.steps.run('take-inventory', () => previewResponseStoreRetention({
    app: input.app,
    target: input.target,
    storage,
    credentials,
    retain: input.retain,
    maxPages: input.maxPages === undefined ? undefined : Number(input.maxPages),
  }));
  context.log.info(`${storage.worker} / ${storage.bucket}`);
  for (const line of formatInventory(inventory)) context.log.info(line);
  const planPath = await context.steps.run('write-plan', async () => {
    if (input.plan === undefined) return context.artifacts.write('retention-plan.json', serializeRetentionPlan(plan));
    const path = resolve(context.repositoryRoot, input.plan);
    await writeRetentionPlan(path, plan);
    return relative(context.repositoryRoot, path);
  });
  return {
    status: 'passed',
    artifactPath: planPath,
    data: {
      app: input.app,
      target: input.target,
      ...storage,
      planPath,
      ...summarizeInventory(inventory),
    },
  };
});
