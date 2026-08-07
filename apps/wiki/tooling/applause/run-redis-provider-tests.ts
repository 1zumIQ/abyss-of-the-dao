import { spawn } from 'node:child_process';
import { globSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRedisRestConfigSchema } from '@/platform/redis';
import { loadProjectRuntimeEnv } from '../runtime/runtime-env-loader';

function discoverRedisProviderTests(): readonly string[] {
  const tests = globSync('src/**/*.provider.test.ts', { cwd: process.cwd() }).sort();
  if (tests.length === 0) {
    throw new Error('No Redis provider contract tests discovered under src/');
  }
  return tests;
}

export async function runRedisProviderTests(): Promise<number> {
  loadProjectRuntimeEnv('provider-test');
  const redisConfig = parseRedisRestConfigSchema(process.env);
  if (!redisConfig.config) {
    console.error([
      'Redis provider environment validation failed:',
      ...redisConfig.invalidVariables.map((variable) => `- [Redis] ${variable}`),
    ].join('\n'));
    return 1;
  }

  const vitestBin = resolve(process.cwd(), 'node_modules/vitest/vitest.mjs');
  const child = spawn(process.execPath, [
    vitestBin,
    'run',
    '--no-file-parallelism',
    '--maxWorkers=1',
    ...discoverRedisProviderTests(),
    ...process.argv.slice(2),
  ], {
    cwd: process.cwd(),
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

  return await new Promise<number>((resolveExit) => {
    child.once('error', () => resolveExit(1));
    child.once('exit', (code) => resolveExit(code ?? 1));
  });
}

async function main(): Promise<void> {
  process.exitCode = await runRedisProviderTests();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
