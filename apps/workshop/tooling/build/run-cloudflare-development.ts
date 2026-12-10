import { resolve } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { developmentPort } from '@daoyuan/config/development-ports';

import { cloudflareDevelopmentEnvironment } from '../environment/cloudflare-environment';
import {
  withCloudflareDevelopmentVariables,
  WORKSHOP_DEVELOPMENT_CONFIG_PATH_VARIABLE,
} from '../environment/cloudflare-development-runtime';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');

async function main(): Promise<void> {
  const environment = await cloudflareDevelopmentEnvironment(
    projectRoot,
    process.env,
  );
  const port = String(developmentPort('workshop', process.env));
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/tsx'),
    [resolve(projectRoot, 'tooling/build/prepare-cloudflare-source.ts')],
    { cwd: projectRoot, environment },
  );
  await withCloudflareDevelopmentVariables(environment, async (configPath) => {
    await runCommand(
      resolve(projectRoot, 'node_modules/.bin/vite'),
      ['dev', '--host', '127.0.0.1', '--port', port],
      {
        cwd: projectRoot,
        environment: { ...environment, [WORKSHOP_DEVELOPMENT_CONFIG_PATH_VARIABLE]: configPath },
      },
    );
  });
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Workshop Cloudflare development failed',
  );
  process.exitCode = 1;
});
