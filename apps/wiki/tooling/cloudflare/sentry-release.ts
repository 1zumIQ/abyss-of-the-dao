import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { formatCliFailure } from '@daoyuan/cli/failure';
import { parseCliOptions } from '@daoyuan/cli/parse';
import { readSentryUploadConfiguration, recordSentryRelease } from '@daoyuan/cli/sentry';
import { z } from 'zod';

import {
  sentryReleaseCommitSchema,
  sentryReleaseDeployedAtSchema,
  sentryReleaseVersionSchema,
} from '../ops/sentry/contract';

const monorepoRoot = resolve(import.meta.dirname, '../../../..');
const USAGE = 'Usage: pnpm --filter @daoyuan/wiki sentry:release:reconcile --target <preview|production> '
  + '--version <worker-or-browser-UUID|script-release-id> --commit <deployed-commit-sha> --deployed-at <ISO time> [--dry-run]';

const reconciliationSchema = z.strictObject({
  target: z.enum(['preview', 'production']),
  version: sentryReleaseVersionSchema,
  commit: sentryReleaseCommitSchema,
  deployedAt: sentryReleaseDeployedAtSchema.transform((value) => new Date(value)),
  dryRun: z.literal(true).optional(),
});

export type WikiSentryReleaseReconciliation = z.infer<typeof reconciliationSchema>;

export type WikiSentryReleaseReconciliationResult = Readonly<{
  target: WikiSentryReleaseReconciliation['target'];
  version: string;
  commit: string;
  deployedAt: string;
  /** True only when the release was written to Sentry; a dry run writes nothing. */
  applied: boolean;
}>;

type SentryUploadConfiguration = Awaited<ReturnType<typeof readSentryUploadConfiguration>>;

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

/**
 * Reconcile one already-published Worker, browser build or Scripts release from
 * deployment evidence. It returns the outcome and prints nothing.
 */
export async function reconcileWikiSentryRelease(
  request: WikiSentryReleaseReconciliation,
  record: typeof recordSentryRelease,
  readConfiguration: () => Promise<SentryUploadConfiguration>,
): Promise<WikiSentryReleaseReconciliationResult> {
  const deployedAt = request.deployedAt.toISOString();
  const result = { target: request.target, version: request.version, commit: request.commit, deployedAt };
  if (request.dryRun) return { ...result, applied: false };
  await record(
    await readConfiguration(),
    request.version,
    request.target,
    { commit: request.commit, deployedAt: request.deployedAt },
  );
  return { ...result, applied: true };
}

async function main(): Promise<void> {
  const request = parseWikiSentryReleaseReconciliation(process.argv.slice(2));
  const result = await reconcileWikiSentryRelease(
    request,
    recordSentryRelease,
    () => readSentryUploadConfiguration(monorepoRoot, request.target),
  );
  console.info(`${result.applied ? 'Registered' : 'Would register'} ${result.target} Sentry release ${result.version} `
    + `at ${result.commit}, deployed at ${result.deployedAt}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(formatCliFailure(error, 'Sentry release reconciliation failed'));
    process.exitCode = 1;
  });
}
