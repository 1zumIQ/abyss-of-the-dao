import { rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { developmentPort } from '@daoyuan/config/development-ports';

import {
  assertCloudflareDevelopmentArtifact,
  relocateCloudflareArtifactConfig,
} from '../deployment/providers/cloudflare';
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
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/tsx'),
    [resolve(projectRoot, 'tooling/build/prepare-cloudflare-source.ts')],
    { cwd: projectRoot, environment },
  );
  try {
    await runCommand(
      resolve(projectRoot, 'node_modules/.bin/vinext'),
      ['build'],
      { cwd: projectRoot, environment },
    );
  } finally {
    // The Vite plugin can copy a source .dev.vars into its build output.
    await rm(resolve(projectRoot, 'dist/server/.dev.vars'), { force: true });
  }
  const generatedConfig = await assertCloudflareDevelopmentArtifact(projectRoot);
  const config = relocateCloudflareArtifactConfig(projectRoot, generatedConfig);
  await withCloudflareDevelopmentVariables(environment, async (configPath) => {
    await writeFile(configPath, JSON.stringify(config), { encoding: 'utf8', mode: 0o600 });
    await runCommand(
      resolve(projectRoot, 'node_modules/.bin/wrangler'),
      [
        'dev',
        '--config',
        configPath,
        '--persist-to',
        'dist/server/.wrangler/state',
        '--host',
        '127.0.0.1',
        '--port',
        port,
      ],
      { cwd: projectRoot, environment },
    );
  });
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : 'Workshop Cloudflare artifact preview failed',
  );
  process.exitCode = 1;
});
