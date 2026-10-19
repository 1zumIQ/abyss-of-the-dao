import { resolve } from 'node:path';

import { developmentPort } from '@daoyuan/config/development-ports';

import { runWorkshopCommand } from '../deployment/contracts';
import {
  assertCloudflareDevelopmentArtifact,
} from '../deployment/providers/cloudflare';
import { cloudflareDevelopmentEnvironment } from './cloudflare-environment';
import { withCloudflareDevelopmentVariablesFile } from './cloudflare-development-runtime';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');

async function main(): Promise<void> {
  const environment = await cloudflareDevelopmentEnvironment(
    projectRoot,
    process.env,
  );
  const port = String(developmentPort('workshop', process.env));
  await runWorkshopCommand(
    resolve(monorepoRoot, 'node_modules/.bin/tsx'),
    [resolve(projectRoot, 'tooling/environment/prepare-cloudflare-source.ts')],
    { cwd: projectRoot, environment },
  );
  await runWorkshopCommand(
    resolve(projectRoot, 'node_modules/.bin/vinext'),
    ['build'],
    { cwd: projectRoot, environment },
  );
  await assertCloudflareDevelopmentArtifact(projectRoot);
  await withCloudflareDevelopmentVariablesFile(
    resolve(projectRoot, 'dist/server/.dev.vars'),
    environment,
    async () => {
      await runWorkshopCommand(
        resolve(projectRoot, 'node_modules/.bin/wrangler'),
        [
          'dev',
          '--config',
          'dist/server/wrangler.json',
          '--host',
          '127.0.0.1',
          '--port',
          port,
        ],
        { cwd: projectRoot, environment },
      );
    },
  );
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Workshop Cloudflare artifact preview failed',
  );
  process.exitCode = 1;
});
