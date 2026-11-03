import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCliOptions } from '@daoyuan/cli/parse';
import { z } from 'zod';

import { appSchema, resolveStorageTarget, targetSchema } from './cloudflare';
import { applyResponseStoreRetention, assertPlanStorage } from './ops/apply';
import { formatInventory, readRetentionPlan, writeRetentionPlan } from './ops/plan';
import { DEFAULT_MAX_PAGES, previewResponseStoreRetention } from './ops/preview';
import { isVersionId } from './retention';

const repositoryRoot = resolve(import.meta.dirname, '../../..');
// pnpm runs the script inside this workspace; resolve operator paths against
// the directory the command was started from.
const fromInvocation = (path: string) => resolve(process.env.INIT_CWD ?? process.cwd(), path);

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

function credentials() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token) throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required.');
  return { accountId, token };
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
  const { inventory, plan } = await previewResponseStoreRetention({
    app, target, storage, credentials: credentials(), retain, maxPages,
  });
  console.log(`${storage.worker} / ${storage.bucket}`);
  for (const line of formatInventory(inventory)) console.log(line);
  if (typeof options.plan !== 'string') return;
  const planPath = fromInvocation(options.plan);
  await writeRetentionPlan(planPath, plan);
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
  const plan = await readRetentionPlan(planPath);
  await assertPlanStorage(repositoryRoot, plan);
  const { receipt, receiptPath } = await applyResponseStoreRetention({
    plan,
    planPath,
    receiptPath: typeof options.receipt === 'string' ? fromInvocation(options.receipt) : undefined,
    credentials: credentials(),
    onReceiptAfterFailure: (path) => console.error(`Receipt written to ${path}.`),
  });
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
