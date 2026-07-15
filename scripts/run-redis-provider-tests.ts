import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRedisRestConfigSchema } from '../src/server/redis/config-schema';
import { loadProjectRuntimeEnv } from './runtime-env-loader';

const APPLAUSE_PROVIDER_TEST = 'src/server/applause/redis/repository.provider.test.ts';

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
    APPLAUSE_PROVIDER_TEST,
    ...process.argv.slice(2),
  ], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      NODE_OPTIONS: nodeOptions,
      DAOYUAN_TEST_APPLAUSE_REDIS: '1',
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
