import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';
import { formatCliFailure } from '@daoyuan/cli/failure';
import { readSentryUploadConfiguration, SENTRY_SOURCE_MAPS_ENV } from '@daoyuan/cli/sentry';

import {
  cloudflareWorkersBuildEnvironment,
  parseCloudflareWorkersBuildInput,
} from '../environment/cloudflare-environment';
import {
  runWorkshopCommand,
} from './contracts';
import {
  assertCloudflareDeploymentArtifact,
  cloudflareDeploymentProvider,
  publishCloudflareWorkersBuildArtifact,
} from './providers/cloudflare';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');
const actionSchema = z.enum(['prepare', 'deploy', 'upload']);

async function prepare(environment: NodeJS.ProcessEnv): Promise<void> {
  const input = parseCloudflareWorkersBuildInput(environment);
  const target = input.DAOYUAN_ENVIRONMENT;
  await readSentryUploadConfiguration(monorepoRoot, target, environment);
  const isolatedEnvironment = await cloudflareWorkersBuildEnvironment(
    projectRoot,
    environment,
    input,
  );
  isolatedEnvironment[SENTRY_SOURCE_MAPS_ENV] = 'true';
  await runWorkshopCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    ['run', 'typecheck', 'lint', '--filter=@daoyuan/workshop...'],
    { cwd: monorepoRoot, environment: isolatedEnvironment },
  );
  await cloudflareDeploymentProvider.build({
    environment: isolatedEnvironment,
    projectRoot,
    monorepoRoot,
    runCommand: runWorkshopCommand,
  }, target);
  await assertCloudflareDeploymentArtifact(
    projectRoot,
    target,
    input.DAOYUAN_WORKSHOP_PRODUCTION_FLAGSHIP_APP_ID,
  );
}

async function publish(
  environment: NodeJS.ProcessEnv,
  action: 'deploy' | 'upload',
): Promise<void> {
  const input = parseCloudflareWorkersBuildInput(environment);
  await publishCloudflareWorkersBuildArtifact({
    environment,
    projectRoot,
    monorepoRoot,
    runCommand: runWorkshopCommand,
  }, input.DAOYUAN_ENVIRONMENT, action);
}

async function main(): Promise<void> {
  const action = actionSchema.parse(process.argv[2]);
  if (action === 'prepare') await prepare(process.env);
  else await publish(process.env, action);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(formatCliFailure(error, 'Workshop Workers Build failed'));
    process.exitCode = 1;
  });
}
