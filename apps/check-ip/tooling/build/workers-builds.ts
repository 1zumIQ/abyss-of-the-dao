import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCommand } from '@daoyuan/cli/command';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { InvalidDeploymentInputError } from '@daoyuan/cli/target';
import { assertWorkersBuildArtifact, workersDeployArguments } from '@daoyuan/workers-builds/artifact';
import { workersBuildEnvironment, wranglerPublishEnvironment } from '@daoyuan/workers-builds/environment';
import { assertWorkersBuildNodeRuntime } from '@daoyuan/workers-builds/node-runtime';
import { readWranglerWorkerNames } from '@daoyuan/workers-builds/wrangler-source';
import * as z from 'zod';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');
const artifact = { projectRoot, label: 'Check IP' };
const actionSchema = z.enum(['prepare', 'deploy']);
const targetSchema = z.literal('production');

const applicationVariablePrefixes = Object.freeze([
  'CLOUDFLARE_',
  'DAOYUAN_',
  'NEXT_PUBLIC_',
  'VERCEL_',
]);

function parseCheckIpWorkersBuildInput(
  environment: Readonly<Record<string, string | undefined>>,
) {
  const parsed = targetSchema.safeParse(environment.DAOYUAN_ENVIRONMENT);
  if (!parsed.success) {
    throw new InvalidDeploymentInputError('Check IP Workers Builds', ['DAOYUAN_ENVIRONMENT'], { cause: parsed.error });
  }
  return parsed.data;
}

/** Fails unless `dist` holds a built Check IP Worker. */
async function assertCheckIpWorkersBuildArtifact(): Promise<void> {
  await assertWorkersBuildArtifact(artifact, readWranglerWorkerNames(projectRoot).production);
}

async function prepare(
  environment: NodeJS.ProcessEnv,
): Promise<void> {
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    ['run', 'typecheck', 'lint', '--filter=@daoyuan/check-ip...'],
    { cwd: monorepoRoot, environment },
  );
  await runCommand(
    resolve(projectRoot, 'node_modules/.bin/vinext'),
    ['build'],
    { cwd: projectRoot, environment },
  );
  await assertCheckIpWorkersBuildArtifact();
}

async function publish(): Promise<void> {
  await assertCheckIpWorkersBuildArtifact();
  await runCommand(
    resolve(projectRoot, 'node_modules/.bin/wrangler'),
    workersDeployArguments(artifact, 'deploy'),
    { cwd: projectRoot, environment: wranglerPublishEnvironment(process.env) },
  );
}

async function main(): Promise<void> {
  assertWorkersBuildNodeRuntime(monorepoRoot);
  const action = actionSchema.parse(process.argv[2]);
  const target = parseCheckIpWorkersBuildInput(process.env);
  if (action === 'prepare') {
    await prepare(workersBuildEnvironment(process.env, applicationVariablePrefixes, {
      CLOUDFLARE_ENV: '',
      DAOYUAN_ENVIRONMENT: target,
    }));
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
