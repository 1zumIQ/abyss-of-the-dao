import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRedisRestConfigSchema } from '@/platform/redis';
import { loadProjectRuntimeEnv } from '../runtime/runtime-env-loader';

const REDIS_PROVIDER_TESTS = [
  'src/platform/redis/server/redis-store.provider.test.ts',
  'src/modules/auth/embed-session/server/redis/redis-embed-grant-repository.provider.test.ts',
  'src/modules/catalog/applause/server/redis/repository.provider.test.ts',
  'src/modules/catalog/sharing/server/share-repository.provider.test.ts',
] as const;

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

  const jestBin = resolve(process.cwd(), 'node_modules/jest/bin/jest.js');
  const nodeOptions = [process.env.NODE_OPTIONS, '--experimental-vm-modules']
    .filter(Boolean)
    .join(' ');
  const child = spawn(process.execPath, [
    jestBin,
    '--runInBand',
    '--runTestsByPath',
    ...REDIS_PROVIDER_TESTS,
    ...process.argv.slice(2),
  ], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      NODE_OPTIONS: nodeOptions,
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
