import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { formatCliFailure } from '@daoyuan/cli/failure';
import { parseCliOptions } from '@daoyuan/cli/parse';
import { readSentryUploadConfiguration, recordSentryRelease } from '@daoyuan/cli/sentry';
import { z } from 'zod';

const monorepoRoot = resolve(import.meta.dirname, '../../../..');
const USAGE = 'Usage: pnpm --filter @daoyuan/wiki sentry:release:reconcile --target <preview|production> '
  + '--version <worker-or-browser-UUID|script-release-id> --commit <deployed-commit-sha> --deployed-at <ISO time> [--dry-run]';

const reconciliationSchema = z.strictObject({
  target: z.enum(['preview', 'production']),
  version: z.union([z.uuid(), z.string().regex(/^\d{14}-[0-9a-f]{7,40}$/u)]),
  commit: z.string().regex(/^[0-9a-f]{40}$/u),
  deployedAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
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

/** Reconcile one already-published Worker, browser build or Scripts release from deployment evidence. */
export async function reconcileWikiSentryRelease(
  request: WikiSentryReleaseReconciliation,
  record: typeof recordSentryRelease = recordSentryRelease,
): Promise<void> {
  const deployedAt = request.deployedAt.toISOString();
  if (request.dryRun) {
    console.info(`Would register ${request.target} Sentry release ${request.version} at ${request.commit}, deployed at ${deployedAt}`);
    return;
  }
  await record(
    await readSentryUploadConfiguration(monorepoRoot, request.target),
    request.version,
    request.target,
    { commit: request.commit, deployedAt: request.deployedAt },
  );
  console.info(`Registered ${request.target} Sentry release ${request.version} at ${request.commit}, deployed at ${deployedAt}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void Promise.resolve()
    .then(() => reconcileWikiSentryRelease(parseWikiSentryReleaseReconciliation(process.argv.slice(2))))
    .catch((error: unknown) => {
      console.error(formatCliFailure(error, 'Sentry release reconciliation failed'));
      process.exitCode = 1;
    });
}
