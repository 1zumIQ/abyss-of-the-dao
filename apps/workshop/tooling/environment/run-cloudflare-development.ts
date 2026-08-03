import { rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { runWorkshopCommand } from '../deployment/contracts';
import {
  cloudflareDevelopmentEnvironment,
  formatCloudflareDevelopmentVariables,
} from './cloudflare-environment';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');

function preserveCleanupOnTermination(): () => void {
  const deferToChild = () => undefined;
  process.on('SIGINT', deferToChild);
  process.on('SIGTERM', deferToChild);
  return () => {
    process.off('SIGINT', deferToChild);
    process.off('SIGTERM', deferToChild);
  };
}

async function main(): Promise<void> {
  const environment = await cloudflareDevelopmentEnvironment(
    projectRoot,
    process.env,
  );
  const devVarsPath = resolve(projectRoot, '.dev.vars');
  const restoreSignalHandling = preserveCleanupOnTermination();
  try {
    await writeFile(
      devVarsPath,
      formatCloudflareDevelopmentVariables(environment),
      { encoding: 'utf8', flag: 'wx', mode: 0o600 },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(
        'Workshop Cloudflare development refuses to overwrite an existing .dev.vars',
      );
    }
    throw error;
  }

  try {
    await runWorkshopCommand(
      resolve(monorepoRoot, 'node_modules/.bin/tsx'),
      [resolve(projectRoot, 'tooling/environment/prepare-cloudflare-source.ts')],
      { cwd: projectRoot, environment },
    );
    await runWorkshopCommand(
      resolve(projectRoot, 'node_modules/.bin/vinext'),
      ['dev', '--hostname', '127.0.0.1', '--port', '3001'],
      { cwd: projectRoot, environment },
    );
  } finally {
    await rm(devVarsPath, { force: true });
    restoreSignalHandling();
  }
}

void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Workshop Cloudflare development failed',
  );
  process.exitCode = 1;
});
