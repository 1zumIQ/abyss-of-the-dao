import { open, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCliOptions } from '@daoyuan/cli/parse';
import { z } from 'zod';

import {
  appSchema,
  createCloudflareClient,
  resolveStorageTarget,
  targetSchema,
} from './cloudflare';
import {
  DEFAULT_SETTLE_MS,
  isVersionId,
  ROLLBACK_DEPTH,
  RetirementInterruptedError,
  retireVersions,
  takeInventory,
  type Inventory,
} from './retention';

const repositoryRoot = resolve(import.meta.dirname, '../../..');
// pnpm runs the script inside this workspace; resolve operator paths against
// the directory the command was started from.
const fromInvocation = (path: string) => resolve(process.env.INIT_CWD ?? process.cwd(), path);
const DEFAULT_MAX_PAGES = 10;

const USAGE = `Usage:
  pnpm response-store:retention preview --app <wiki|workshop> --target <preview|production>
      [--retain <version-id,...>] [--max-pages <n>] [--plan <file>]
  pnpm response-store:retention apply --plan <file> [--receipt <file>]

preview is read-only. It classifies every runtime-cache/<version-id>/ prefix as
active, rollback-protected, retired or unknown and can write a plan of the
retired versions. apply re-checks that plan against the current deployments and
deletes only whole prefixes that are still retired.
Requires CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.`;

const versionIdSchema = z.string().refine(isVersionId, 'Expected a Worker version ID');
const planSchema = z.strictObject({
  schemaVersion: z.literal(1),
  app: appSchema,
  target: targetSchema,
  worker: z.string(),
  bucket: z.string(),
  generatedAt: z.iso.datetime(),
  policy: z.strictObject({
    rollbackDepth: z.number().int().nonnegative(),
    retain: z.array(versionIdSchema),
    settleMs: z.number().int().nonnegative(),
  }),
  inventory: z.unknown(),
  retire: z.array(z.strictObject({ versionId: versionIdSchema, layouts: z.array(z.string()) })),
});
type Plan = z.infer<typeof planSchema>;

function credentials() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required.');
  return { accountId, token };
}

function printInventory(inventory: Inventory): void {
  console.log(`Current deployment ${inventory.currentDeployment.createdOn}: ${
    inventory.currentDeployment.versionIds.join(', ')
  }`);
  for (const prefix of inventory.prefixes) {
    console.log([
      prefix.class.padEnd(18),
      prefix.prefix,
      `${prefix.objects}${prefix.complete ? '' : '+'} objects`,
      `${prefix.bytes}${prefix.complete ? '' : '+'} bytes`,
      prefix.layouts.join(',') || '-',
      prefix.reason,
    ].join('  '));
  }
  for (const key of inventory.looseObjects) console.log(`${'unknown'.padEnd(18)}  ${key}  (outside a version prefix)`);
  const retired = inventory.prefixes.filter((prefix) => prefix.class === 'retired');
  console.log(`Retired: ${retired.length} versions, ${
    retired.reduce((total, { objects }) => total + objects, 0)
  } objects, ${retired.reduce((total, { bytes }) => total + bytes, 0)} bytes${
    retired.some(({ complete }) => !complete) ? ' (lower bound: listing was bounded)' : ''
  }.`);
}

async function preview(args: readonly string[]): Promise<void> {
  const options = parseCliOptions({
    name: 'response-store:retention preview',
    args,
    options: ['--app <app>', '--target <target>', '--retain <ids>', '--max-pages <pages>', '--plan <file>'],
    unknownError: `Unknown option %s\n${USAGE}`,
  });
  const app = appSchema.parse(options.app);
  const target = targetSchema.parse(options.target);
  const retain = typeof options.retain === 'string'
    ? z.array(versionIdSchema).parse(options.retain.split(','))
    : [];
  const maxPages = z.coerce.number().int().positive().parse(options.maxPages ?? DEFAULT_MAX_PAGES);
  const storage = await resolveStorageTarget(repositoryRoot, app, target);
  const client = createCloudflareClient(credentials());
  const policy = { rollbackDepth: ROLLBACK_DEPTH[target], retain, settleMs: DEFAULT_SETTLE_MS };
  const inventory = await takeInventory({
    bucket: client.bucket(storage.bucket),
    source: client.deployments(storage.worker),
    policy,
    now: Date.now(),
    maxPagesPerPrefix: maxPages,
  });
  console.log(`${storage.worker} / ${storage.bucket}`);
  printInventory(inventory);
  if (typeof options.plan !== 'string') return;
  const plan: Plan = {
    schemaVersion: 1,
    app,
    target,
    ...storage,
    generatedAt: new Date().toISOString(),
    policy,
    inventory,
    retire: inventory.prefixes
      .filter((prefix) => prefix.class === 'retired')
      .map(({ versionId, layouts }) => ({ versionId: versionId!, layouts: [...layouts] })),
  };
  const planPath = fromInvocation(options.plan);
  await writeFile(planPath, `${JSON.stringify(plan, null, 2)}\n`, { flag: 'wx' });
  console.log(`Plan written to ${planPath}. Review it, then run apply with --plan.`);
}

async function apply(args: readonly string[]): Promise<void> {
  const options = parseCliOptions({
    name: 'response-store:retention apply',
    args,
    options: ['--plan <file>', '--receipt <file>'],
    unknownError: `Unknown option %s\n${USAGE}`,
  });
  if (typeof options.plan !== 'string') throw new Error(USAGE);
  const planPath = fromInvocation(options.plan);
  const plan = planSchema.parse(JSON.parse(await readFile(planPath, 'utf8')) as unknown);
  const storage = await resolveStorageTarget(repositoryRoot, plan.app, plan.target);
  if (storage.worker !== plan.worker || storage.bucket !== plan.bucket) {
    throw new Error(`The plan targets ${plan.worker} / ${plan.bucket}, but the configuration names ${
      storage.worker} / ${storage.bucket}.`);
  }
  const client = createCloudflareClient(credentials());
  const startedAt = new Date().toISOString();
  // Every run gets its own receipt, reserved before the first deletion so a
  // completed apply can never lose its record to an existing file.
  const receiptPath = typeof options.receipt === 'string'
    ? fromInvocation(options.receipt)
    : `${planPath.replace(/\.json$/u, '')}.receipt-${startedAt.replaceAll(':', '-')}.json`;
  const receiptFile = await open(receiptPath, 'wx');
  const header = {
    schemaVersion: 1,
    app: plan.app,
    target: plan.target,
    worker: plan.worker,
    bucket: plan.bucket,
    plan: planPath,
    startedAt,
  };
  let receipt: Awaited<ReturnType<typeof retireVersions>>;
  try {
    receipt = await retireVersions({
      bucket: client.bucket(plan.bucket),
      source: client.deployments(plan.worker),
      policy: plan.policy,
      targets: plan.retire,
      now: Date.now(),
    });
    await receiptFile.writeFile(`${JSON.stringify({
      ...header, finishedAt: new Date().toISOString(), ...receipt,
    }, null, 2)}\n`);
  } catch (error) {
    // An interrupted run keeps the results of the deletions it already made.
    await receiptFile.writeFile(`${JSON.stringify({
      ...header,
      finishedAt: new Date().toISOString(),
      error: error instanceof Error ? error.message : String(error),
      ...error instanceof RetirementInterruptedError ? error.receipt : {},
    }, null, 2)}\n`);
    console.error(`Receipt written to ${receiptPath}.`);
    throw error;
  } finally {
    await receiptFile.close();
  }
  for (const version of receipt.versions) {
    console.log(`${version.outcome.padEnd(14)}  ${version.versionId}  ${version.objectsDeleted} objects  ${
      version.bytesDeleted} bytes  ${version.remainingObjects} remaining  ${version.failures.length} failures`);
  }
  console.log(`CacheMetadata storage: ${receipt.metadataStorage.outcome}. Receipt written to ${receiptPath}.`);
  if (receipt.versions.some(({ outcome }) => outcome === 'incomplete')) process.exitCode = 1;
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'preview') await preview(args);
  else if (command === 'apply') await apply(args);
  else throw new Error(USAGE);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
