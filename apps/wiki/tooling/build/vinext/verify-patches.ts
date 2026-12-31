import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { formatCliFailure } from '@daoyuan/cli/failure';
import * as z from 'zod';

const manifestPath = resolve(
  import.meta.dirname,
  '../../../node_modules/vinext/dist/daoyuan-patches.json',
);

const vinextPatchManifestSchema = z.object({
  package: z.literal('vinext'),
  packageVersion: z.literal('1.4.8'),
  capabilities: z.tuple([
    z.literal('mounted-slot-prefetch-compatibility'),
    z.literal('prefetch-interception-context'),
    z.literal('route-group-interception-ownership'),
    z.literal('active-request-scope-exit'),
    z.literal('explicit-route-provider-cache-policy'),
    z.literal('request-interception-cache-identity'),
    z.literal('encoded-route-handler-cache-identity'),
    z.literal('locale-independent-client-state'),
    z.literal('optimistic-loading-route-identity'),
    z.literal('empty-slot-cache-context'),
    z.literal('external-history-restore-url-state'),
    z.literal('contextual-loading-shell-cache-bypass'),
    z.literal('request-owned-module-loads'),
    z.literal('navigation-signal-tracing'),
  ]),
});

function patchContractError(reason: string, cause?: unknown) {
  return new Error(
    [
      `Installed vinext does not satisfy the DaoYuan patch contract: ${reason}.`,
      'Run "pnpm install" from the repository root after syncing pnpm-lock.yaml.',
    ].join(' '),
    cause === undefined ? undefined : { cause },
  );
}

export async function verifyVinextPatches(
  installedManifestPath: string = manifestPath,
) {
  let source: string;
  try {
    source = await readFile(installedManifestPath, 'utf8');
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    throw patchContractError(`the capability manifest ${missing ? 'is missing' : 'cannot be read'}`, error);
  }

  let input: unknown;
  try {
    input = JSON.parse(source);
  } catch (error) {
    throw patchContractError('the capability manifest is not valid JSON', error);
  }

  const result = vinextPatchManifestSchema.safeParse(input);
  if (!result.success) {
    throw patchContractError('the capability manifest is incompatible', result.error);
  }
  return result.data;
}

if (
  process.argv[1]
  && resolve(process.argv[1]) === resolve(import.meta.dirname, 'verify-patches.ts')
) {
  void verifyVinextPatches().catch((error: unknown) => {
    console.error(formatCliFailure(error, 'vinext patch verification failed'));
    process.exitCode = 1;
  });
}
