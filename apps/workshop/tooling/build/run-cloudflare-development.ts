import { resolve } from 'node:path';

import { runCommand } from '@daoyuan/cli/command';
import { developmentPort } from '@daoyuan/config/development-ports';

import { startCloudDatabaseBridge } from '../environment/cloud-database-bridge';
import {
  cloudflareDevelopmentEnvironment,
  WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE,
} from '../environment/cloudflare-environment';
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
  const databaseBridge = await startCloudDatabaseBridge(
    environment[WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE] ?? '',
    process.env,
  );
  if (databaseBridge) {
    environment[WORKSHOP_LOCAL_HYPERDRIVE_CONNECTION_VARIABLE] = databaseBridge.connectionString;
    console.log('Postgres port 5432 is unreachable here; bridging the Preview database over its WebSocket endpoint through the HTTPS proxy.');
  }
  try {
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
  } finally {
    await databaseBridge?.close();
  }
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Workshop Cloudflare development failed',
  );
  process.exitCode = 1;
});
