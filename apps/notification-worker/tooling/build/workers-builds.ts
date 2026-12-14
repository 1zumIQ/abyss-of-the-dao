import { randomUUID } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCommand } from '@daoyuan/cli/command';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { withoutApplicationVariables } from '@daoyuan/workers-builds/environment';
import { assertWorkersBuildNodeRuntime } from '@daoyuan/workers-builds/node-runtime';
import { readWranglerSource, wranglerTargetEnvironment } from '@daoyuan/workers-builds/wrangler-source';
import { z } from 'zod';

import { notificationWranglerConfig } from './run-wrangler';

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

async function runBuildWrangler(
  target: WorkersBuildTarget,
  action: 'prepare' | 'deploy' | 'upload',
  environment: NodeJS.ProcessEnv,
): Promise<void> {
  const args = wranglerArguments(target, action);
  const cli = resolve(projectRoot, 'node_modules/.bin/wrangler');
  if (target === 'production') return runCommand(cli, args, { cwd: projectRoot, environment });
  // Place the temporary file beside the source so Wrangler resolves relative entrypoints identically.
  const path = resolve(projectRoot, `.env.wrangler-${randomUUID()}.json`);
  const config = notificationWranglerConfig(target, projectRoot);
  await writeFile(path, JSON.stringify(config), { flag: 'wx', mode: 0o600 });
  try {
    await runCommand(cli, [...args, '--config', path], {
      cwd: projectRoot, environment: { ...environment, WRANGLER_LOG: 'error' },
    });
  } finally {
    await rm(path, { force: true });
  }
}

async function prepare(target: WorkersBuildTarget): Promise<void> {
  const environment = workersBuildCheckEnvironment(process.env);
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    ['run', 'typecheck', 'lint', '--filter=@daoyuan/notification-worker...'],
    { cwd: monorepoRoot, environment },
  );
  await runBuildWrangler(target, 'prepare', environment);
}

async function publish(target: WorkersBuildTarget, action: 'deploy' | 'upload'): Promise<void> {
  await runBuildWrangler(target, action, {
    ...process.env,
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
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
