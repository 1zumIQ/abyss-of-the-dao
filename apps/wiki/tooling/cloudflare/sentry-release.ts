import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCliOptions } from '@daoyuan/cli/parse';
import { readSentryUploadConfiguration, recordSentryRelease } from '@daoyuan/cli/sentry';
import { z } from 'zod';

const monorepoRoot = resolve(import.meta.dirname, '../../../..');
const USAGE = 'Usage: pnpm --filter @daoyuan/wiki sentry:release:reconcile --target <preview|production> '
  + '--version <worker-version-id> --commit <deployed-commit-sha> [--deployed-at <ISO time>] [--dry-run]';

const reconciliationSchema = z.strictObject({
  target: z.enum(['preview', 'production']),
  version: z.uuid(),
  commit: z.string().regex(/^[0-9a-f]{40}$/u),
  deployedAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)).optional(),
  dryRun: z.literal(true).optional(),
});

type WikiSentryReleaseReconciliation = z.infer<typeof reconciliationSchema>;

export function parseWikiSentryReleaseReconciliation(
  args: readonly string[],
): WikiSentryReleaseReconciliation {
  const options = parseCliOptions({
    name: 'sentry:release:reconcile',
    args,
    options: ['--target <target>', '--version <version>', '--commit <commit>', '--deployed-at <time>', '--dry-run'],
    unknownError: USAGE,
  });
  const parsed = reconciliationSchema.safeParse(Object.fromEntries(
    Object.entries(options).filter(([key]) => key !== '--'),
  ));
  if (!parsed.success) throw new Error(USAGE);
  return parsed.data;
}

type Repository = Readonly<{
  head(): string;
  shallow(): boolean;
}>;

const gitRepository: Repository = {
  head: () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: monorepoRoot, encoding: 'utf8' }).trim(),
  shallow: () => execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
    cwd: monorepoRoot,
    encoding: 'utf8',
  }).trim() === 'true',
};

/**
 * Registers commits and a deploy for a Wiki Worker version that is already
 * live, without publishing another Worker. `set-commits --auto` reads the local
 * checkout, so it must be the deployed commit with its full history.
 */
export async function reconcileWikiSentryRelease(
  request: WikiSentryReleaseReconciliation,
  repository: Repository = gitRepository,
  record: typeof recordSentryRelease = recordSentryRelease,
): Promise<void> {
  if (repository.head() !== request.commit) {
    throw new Error(`Check out the deployed commit ${request.commit} before reconciling its Sentry release`);
  }
  if (repository.shallow()) {
    throw new Error('Fetch the full Git history before reconciling a Sentry release');
  }
  const deployedAt = request.deployedAt?.toISOString() ?? 'the current time';
  if (request.dryRun) {
    console.info(`Would register ${request.target} Sentry release ${request.version} at ${request.commit}, deployed at ${deployedAt}`);
    return;
  }
  await record(
    await readSentryUploadConfiguration(monorepoRoot, request.target),
    request.version,
    request.target,
    request.deployedAt === undefined ? {} : { deployedAt: request.deployedAt },
  );
  console.info(`Registered ${request.target} Sentry release ${request.version} at ${request.commit}, deployed at ${deployedAt}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void Promise.resolve()
    .then(() => reconcileWikiSentryRelease(parseWikiSentryReleaseReconciliation(process.argv.slice(2))))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : 'Sentry release reconciliation failed');
      if (error instanceof Error && error.cause instanceof Error) console.error(`Cause: ${error.cause.message}`);
      process.exitCode = 1;
    });
}
