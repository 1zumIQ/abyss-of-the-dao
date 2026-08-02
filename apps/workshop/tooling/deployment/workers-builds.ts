import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import {
  cloudflareWorkersBuildEnvironment,
  parseCloudflareWorkersBuildInput,
} from '../environment/cloudflare-environment';
import {
  runWorkshopCommand,
  writeWorkshopDeploymentManifest,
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
  const isolatedEnvironment = await cloudflareWorkersBuildEnvironment(
    projectRoot,
    environment,
    input,
  );
  await runWorkshopCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    workshopWorkersBuildCheckArguments(),
    { cwd: monorepoRoot, environment: isolatedEnvironment },
  );
  await cloudflareDeploymentProvider.build({
    environment: isolatedEnvironment,
    projectRoot,
    monorepoRoot,
    runCommand: runWorkshopCommand,
  }, target);
  await assertCloudflareDeploymentArtifact(projectRoot, target);
  await writeWorkshopDeploymentManifest(
    resolve(projectRoot, 'dist/workshop-deployment.json'),
    'cloudflare',
    target,
  );
}

export function workshopWorkersBuildCheckArguments(): readonly string[] {
  return ['run', 'typecheck', 'lint', '--filter=@daoyuan/workshop...'];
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
    console.error(
      error instanceof Error
        ? error.message
        : 'Workshop Workers Build failed',
    );
    process.exitCode = 1;
  });
}
