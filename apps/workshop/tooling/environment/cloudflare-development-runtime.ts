import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { formatCloudflareDevelopmentVariables } from './cloudflare-environment';

function preserveCleanupOnTermination(): () => void {
  const deferToChild = () => undefined;
  process.on('SIGINT', deferToChild);
  process.on('SIGTERM', deferToChild);
  return () => {
    process.off('SIGINT', deferToChild);
    process.off('SIGTERM', deferToChild);
  };
}

export const WORKSHOP_DEVELOPMENT_CONFIG_PATH_VARIABLE = 'DAOYUAN_WORKSHOP_DEVELOPMENT_CONFIG_PATH';

export async function withCloudflareDevelopmentVariables<T>(
  environment: Readonly<Record<string, string | undefined>>,
  action: (configPath: string) => Promise<T>,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'daoyuan-workshop-runtime-'));
  const restoreSignalHandling = preserveCleanupOnTermination();
  try {
    await writeFile(
      join(directory, '.dev.vars'),
      formatCloudflareDevelopmentVariables(environment),
      { encoding: 'utf8', mode: 0o600 },
    );
    return await action(join(directory, 'wrangler.json'));
  } finally {
    await rm(directory, { recursive: true, force: true }).finally(restoreSignalHandling);
  }
}
