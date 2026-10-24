import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { formatCliFailure } from '@daoyuan/cli/failure';
import { parse as parseJsonc } from 'jsonc-parser';
import { z } from 'zod';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');
const actionSchema = z.enum(['prepare', 'deploy']);
const buildInputSchema = z.strictObject({
  DAOYUAN_ENVIRONMENT: z.literal('production'),
});
const generatedConfigSchema = z.looseObject({
  name: z.string(),
  keep_vars: z.literal(true),
  main: z.string(),
  assets: z.looseObject({ directory: z.string() }),
  env: z.never().optional(),
});

type WorkersBuildTarget = 'production';

const applicationVariablePrefixes = Object.freeze([
  'CLOUDFLARE_',
  'DAOYUAN_',
  'NEXT_PUBLIC_',
  'VERCEL_',
]);

const EXPECTED_WORKER_NAME = 'daoyuan-check-ip';

function parseCheckIpWorkersBuildInput(
  environment: Readonly<Record<string, string | undefined>>,
): WorkersBuildTarget {
  const parsed = buildInputSchema.safeParse({
    DAOYUAN_ENVIRONMENT: environment.DAOYUAN_ENVIRONMENT,
  });
  if (!parsed.success) {
    throw new Error('Invalid Check IP Workers Builds input');
  }
  return parsed.data.DAOYUAN_ENVIRONMENT;
}

function checkIpWorkersBuildEnvironment(
  source: Readonly<NodeJS.ProcessEnv>,
  target: WorkersBuildTarget,
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...source };
  for (const name of Object.keys(environment)) {
    if (applicationVariablePrefixes.some((prefix) => name.startsWith(prefix))) {
      delete environment[name];
    }
  }
  return Object.assign(environment, {
    CLOUDFLARE_ENV: '',
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    DAOYUAN_ENVIRONMENT: target,
  });
}

async function readGeneratedConfig(): Promise<z.infer<typeof generatedConfigSchema>> {
  const path = resolve(projectRoot, 'dist/server/wrangler.json');
  const errors: Array<{ error: number; offset: number; length: number }> = [];
  const decoded: unknown = parseJsonc(
    await readFile(path, 'utf8'),
    errors,
    { allowTrailingComma: true },
  );
  const parsed = generatedConfigSchema.safeParse(decoded);
  if (errors.length > 0 || !parsed.success) {
    throw new Error('Generated Check IP Workers Builds configuration is invalid');
  }
  return parsed.data;
}

function resolveCheckIpWorkersBuildArtifactPath(
  path: string,
  boundary: 'dist' | 'server',
): string {
  const distRoot = resolve(projectRoot, 'dist');
  const serverRoot = resolve(distRoot, 'server');
  const boundaryRoot = boundary === 'server' ? serverRoot : distRoot;
  const absolutePath = resolve(serverRoot, path);
  const relativePath = relative(boundaryRoot, absolutePath);
  if (
    relativePath === '..'
    || relativePath.startsWith(`..${sep}`)
    || isAbsolute(relativePath)
  ) {
    throw new Error('Generated Check IP Workers Builds artifact path is invalid');
  }
  return absolutePath;
}

async function assertCheckIpWorkersBuildArtifact(): Promise<void> {
  const config = await readGeneratedConfig();
  if (config.name !== EXPECTED_WORKER_NAME) {
    throw new Error('Generated Check IP artifact targets another Workers Builds project');
  }
  const [main, assets] = await Promise.all([
    stat(resolveCheckIpWorkersBuildArtifactPath(config.main, 'server')),
    stat(resolveCheckIpWorkersBuildArtifactPath(config.assets.directory, 'dist')),
  ]).catch((cause: unknown) => {
    throw new Error('Generated Check IP Workers Builds artifact is unavailable', { cause });
  });
  if (!main.isFile() || !assets.isDirectory()) {
    throw new Error('Generated Check IP Workers Builds artifact is unavailable');
  }
}

async function runCommand(
  command: string,
  arguments_: readonly string[],
  cwd: string,
  environment: NodeJS.ProcessEnv,
): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(command, [...arguments_], {
      cwd,
      env: environment,
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      // Name the step; its own output was already inherited.
      const step = [basename(command), arguments_[0]].filter(Boolean).join(' ');
      reject(new Error(
        signal
          ? `Check IP Workers Build step ${step} terminated by ${signal}`
          : `Check IP Workers Build step ${step} failed with exit code ${code ?? 'unknown'}`,
      ));
    });
  });
}

function checkIpWorkersBuildCheckArguments(): readonly string[] {
  return ['run', 'typecheck', 'lint', '--filter=@daoyuan/check-ip...'];
}

function checkIpWorkersDeployArguments(): readonly string[] {
  return [
    'deploy',
    '--config',
    resolve(projectRoot, 'dist/server/wrangler.json'),
    '--cwd',
    projectRoot,
    '--keep-vars',
  ];
}

async function prepare(
  environment: NodeJS.ProcessEnv,
): Promise<void> {
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    checkIpWorkersBuildCheckArguments(),
    monorepoRoot,
    environment,
  );
  await runCommand(
    resolve(projectRoot, 'node_modules/.bin/vinext'),
    ['build'],
    projectRoot,
    environment,
  );
  await assertCheckIpWorkersBuildArtifact();
}

async function publish(): Promise<void> {
  await assertCheckIpWorkersBuildArtifact();
  await runCommand(
    resolve(projectRoot, 'node_modules/.bin/wrangler'),
    checkIpWorkersDeployArguments(),
    projectRoot,
    Object.assign({ ...process.env }, {
      CLOUDFLARE_ENV: '',
      CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
      WRANGLER_LOG: 'error',
    }),
  );
}

async function main(): Promise<void> {
  const action = actionSchema.parse(process.argv[2]);
  const target = parseCheckIpWorkersBuildInput(process.env);
  if (action === 'prepare') {
    await prepare(checkIpWorkersBuildEnvironment(process.env, target));
  } else {
    await publish();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(formatCliFailure(error, 'Check IP Workers Build failed'));
    process.exitCode = 1;
  });
}
