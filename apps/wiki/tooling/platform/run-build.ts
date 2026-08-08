import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolvePlatformProvider } from '@daoyuan/schema/platform-provider';

import { materializePrerenderAssets } from '../cloudflare/materialize-prerender-assets';

const projectRoot = resolve(import.meta.dirname, '../..');

async function runCommand(
  command: string,
  arguments_: readonly string[],
  environment: NodeJS.ProcessEnv,
): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(command, [...arguments_], {
      cwd: projectRoot,
      env: environment,
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      reject(new Error(
        signal
          ? `Wiki build terminated by ${signal}`
          : `Wiki build failed with exit code ${code ?? 'unknown'}`,
      ));
    });
  });
}

export async function runWikiBuild(
  environment: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const provider = resolvePlatformProvider(environment, 'DAOYUAN_WIKI_PLATFORM_PROVIDER');
  await runCommand('pnpm', ['sync:catalog-public'], environment);
  await runCommand(
    resolve(projectRoot, `node_modules/.bin/${
      provider === 'cloudflare' ? 'vinext' : 'next'
    }`),
    ['build'],
    environment,
  );
  if (provider === 'cloudflare') {
    await materializePrerenderAssets({ projectRoot });
  }
}

if (
  process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void runWikiBuild().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Wiki build failed');
    process.exitCode = 1;
  });
}
