import { spawn } from 'node:child_process';
import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRedisRestConfigSchema } from '@daoyuan/redis/config';
import { loadProjectRuntimeEnv } from '../runtime/runtime-env-loader';

/**
 * Use the provider-test credentials for disposable keys. Each workspace
 * runs its own provider contract suites with its Vitest configuration.
 */
const PROVIDER_TEST_WORKSPACES = [
  '../../packages/auth',
  '../../packages/redis',
  '../../packages/registry',
  '../../packages/applause',
  '../../packages/sharing',
] as const;

function discoverRedisProviderTests(workspace: string): readonly string[] {
  return globSync('src/**/*.provider.test.ts', { cwd: workspace }).sort();
}

function runWorkspaceProviderTests(
  workspace: string,
  tests: readonly string[],
): Promise<number> {
  const vitestBin = resolve(workspace, 'node_modules/vitest/vitest.mjs');
  const child = spawn(process.execPath, [
    vitestBin,
    'run',
    '--no-file-parallelism',
    '--maxWorkers=1',
    ...tests,
    ...process.argv.slice(2),
  ], {
    cwd: workspace,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      DAOYUAN_TEST_PLATFORM_REDIS: '1',
      DAOYUAN_TEST_AUTH_EMBED_REDIS: '1',
      DAOYUAN_TEST_APPLAUSE_REDIS: '1',
      DAOYUAN_TEST_SHARING_REDIS: '1',
    },
    stdio: 'inherit',
  });

  return new Promise<number>((resolveExit) => {
    child.once('error', () => resolveExit(1));
    child.once('exit', (code) => resolveExit(code ?? 1));
  });
}

async function runRedisProviderTests(): Promise<number> {
  loadProjectRuntimeEnv('provider-test');
  const redisConfig = parseRedisRestConfigSchema(process.env);
  if (!redisConfig.config) {
    console.error([
      'Redis provider environment validation failed:',
      ...redisConfig.invalidVariables.map((variable) => `- [Redis] ${variable}`),
    ].join('\n'));
    return 1;
  }

  const suites = PROVIDER_TEST_WORKSPACES.map((workspace) => {
    const root = resolve(process.cwd(), workspace);
    return { root, tests: discoverRedisProviderTests(root) };
  });
  if (suites.some(({ tests }) => tests.length === 0)) {
    throw new Error('A Redis provider workspace has no contract tests under src/');
  }

  let exitCode = 0;
  for (const { root, tests } of suites) {
    const code = await runWorkspaceProviderTests(root, tests);
    if (code !== 0) exitCode = code;
  }
  return exitCode;
}

async function main(): Promise<void> {
  process.exitCode = await runRedisProviderTests();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
