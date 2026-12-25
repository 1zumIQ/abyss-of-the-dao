import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCommand } from '@daoyuan/cli/command';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { assertCloudflarePlatform } from '@daoyuan/schema/platform-provider';

import { verifyVinextPatches } from '../vinext/verify-patches';

const projectRoot = resolve(import.meta.dirname, '../../..');

export async function runWikiBuild(
  environment: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  assertCloudflarePlatform(environment, 'DAOYUAN_WIKI_PLATFORM_PROVIDER');
  await verifyVinextPatches();
  // Vite would publish an LFS pointer as if it were the image.
  await runCommand('bash', [resolve(projectRoot, '../../tooling/agent-environment/lfs.sh')], { cwd: projectRoot, environment });
  await runCommand('pnpm', ['sync:catalog-public'], { cwd: projectRoot, environment });
  await runCommand(
    resolve(projectRoot, 'node_modules/.bin/vinext'),
    ['build'],
    { cwd: projectRoot, environment },
  );
}

if (
  process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void runWikiBuild().catch((error: unknown) => {
    console.error(formatCliFailure(error, 'Wiki build failed'));
    process.exitCode = 1;
  });
}
