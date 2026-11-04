import { resolve } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { developmentPort } from '@daoyuan/config/development-ports';

import { cloudflareDevelopmentEnvironment } from '../environment/cloudflare-environment';
import { withCloudflareDevelopmentVariables } from '../environment/cloudflare-development-runtime';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');

async function main(): Promise<void> {
  const environment = await cloudflareDevelopmentEnvironment(
    projectRoot,
    process.env,
  );
  const port = String(developmentPort('workshop', process.env));
  await withCloudflareDevelopmentVariables(projectRoot, environment, async () => {
    await runCommand(
      resolve(monorepoRoot, 'node_modules/.bin/tsx'),
      [resolve(projectRoot, 'tooling/build/prepare-cloudflare-source.ts')],
      { cwd: projectRoot, environment },
    );
    await runCommand(
      resolve(projectRoot, 'node_modules/.bin/vite'),
      ['dev', '--host', '127.0.0.1', '--port', port],
      { cwd: projectRoot, environment },
    );
  });
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Workshop Cloudflare development failed',
  );
  process.exitCode = 1;
});
