import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCommand } from '@daoyuan/cli/command';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { withoutApplicationVariables } from '@daoyuan/workers-builds/environment';
import { assertWorkersBuildNodeRuntime } from '@daoyuan/workers-builds/node-runtime';
import { readWranglerSource, wranglerTargetEnvironment } from '@daoyuan/workers-builds/wrangler-source';
import { z } from 'zod';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');
const actionSchema = z.enum(['prepare', 'deploy', 'upload']);
const targetSchema = z.enum(['preview', 'production']);

type WorkersBuildTarget = z.infer<typeof targetSchema>;

const applicationVariablePrefixes = Object.freeze(['CLOUDFLARE_', 'DAOYUAN_']);

export function parseWorkersBuildTarget(environment: Readonly<Record<string, string | undefined>>): WorkersBuildTarget {
  const parsed = targetSchema.safeParse(environment.DAOYUAN_ENVIRONMENT);
  if (!parsed.success) throw new Error('Invalid Notification Worker Workers Builds input');
  return parsed.data;
}

/** Checks and the dry-run bundle need no account access or application variables. */
export function workersBuildCheckEnvironment(source: Readonly<NodeJS.ProcessEnv>): NodeJS.ProcessEnv {
  return withoutApplicationVariables(source, applicationVariablePrefixes);
}

/** `keep_vars` retains the session secret, so these commands need no deployment input. */
export function wranglerArguments(target: WorkersBuildTarget, action: 'prepare' | 'deploy' | 'upload'): string[] {
  const environment = `--env=${wranglerTargetEnvironment(readWranglerSource(projectRoot), target)}`;
  if (action === 'prepare') return ['deploy', '--dry-run', '--outdir', 'dist', environment];
  return action === 'deploy' ? ['deploy', environment] : ['versions', 'upload', environment];
}

async function prepare(target: WorkersBuildTarget): Promise<void> {
  const environment = workersBuildCheckEnvironment(process.env);
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    ['run', 'typecheck', 'lint', '--filter=@daoyuan/notification-worker...'],
    { cwd: monorepoRoot, environment },
  );
  await runCommand(resolve(projectRoot, 'node_modules/.bin/wrangler'), wranglerArguments(target, 'prepare'), {
    cwd: projectRoot,
    environment,
  });
}

async function publish(target: WorkersBuildTarget, action: 'deploy' | 'upload'): Promise<void> {
  await runCommand(resolve(projectRoot, 'node_modules/.bin/wrangler'), wranglerArguments(target, action), {
    cwd: projectRoot,
    environment: {
      ...process.env,
      CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    },
  });
}

async function main(): Promise<void> {
  assertWorkersBuildNodeRuntime(monorepoRoot);
  const action = actionSchema.parse(process.argv[2]);
  const target = parseWorkersBuildTarget(process.env);
  if (action === 'prepare') await prepare(target);
  else await publish(target, action);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(formatCliFailure(error, 'Notification Worker Workers Build failed'));
    process.exitCode = 1;
  });
}
