import { rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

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

export async function withCloudflareDevelopmentVariables<T>(
  projectRoot: string,
  environment: Readonly<Record<string, string | undefined>>,
  action: () => Promise<T>,
): Promise<T> {
  return withCloudflareDevelopmentVariablesFile(
    resolve(projectRoot, '.dev.vars'),
    environment,
    action,
  );
}

export async function withCloudflareDevelopmentVariablesFile<T>(
  devVarsPath: string,
  environment: Readonly<Record<string, string | undefined>>,
  action: () => Promise<T>,
): Promise<T> {
  const restoreSignalHandling = preserveCleanupOnTermination();
  try {
    await writeFile(
      devVarsPath,
      formatCloudflareDevelopmentVariables(environment),
      { encoding: 'utf8', flag: 'wx', mode: 0o600 },
    );
  } catch (error) {
    restoreSignalHandling();
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(
        'Workshop Cloudflare development refuses to overwrite an existing .dev.vars',
        { cause: error },
      );
    }
    throw error;
  }

  try {
    return await action();
  } finally {
    await rm(devVarsPath, { force: true });
    restoreSignalHandling();
  }
}
