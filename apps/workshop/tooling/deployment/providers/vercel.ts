import { access, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

import {
  assertWorkshopDeploymentManifest,
  writeWorkshopDeploymentManifest,
  type WorkshopDeploymentProvider,
  type WorkshopDeploymentTarget,
} from '../contracts';

const cloudflareOnlyEnvironmentNames = Object.freeze([
  'CLOUDFLARE_ACCOUNT_ID',
  'CLOUDFLARE_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_EMAIL',
  'CLOUDFLARE_ENV',
  'DAOYUAN_ENVIRONMENT',
  'DAOYUAN_WORKSHOP_DEPLOYMENT_ENV_FILE',
  'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
  'DAOYUAN_WORKSHOP_R2_ACCOUNT_ID',
  'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
  'DAOYUAN_WORKSHOP_UPLOAD_CALLBACK_HMAC_KEY',
]);

function vercelEnvironment(
  environment: Readonly<NodeJS.ProcessEnv>,
  target: WorkshopDeploymentTarget | null,
): NodeJS.ProcessEnv {
  const selectedEnvironment: NodeJS.ProcessEnv = {
    ...environment,
    DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: 'vercel',
    ...(target === null
      ? {}
      : {
        DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET: target,
        VERCEL_ENV: target,
      }),
  };
  for (const name of cloudflareOnlyEnvironmentNames) {
    delete selectedEnvironment[name];
  }
  return selectedEnvironment;
}

function manifestPath(projectRoot: string): string {
  return resolve(projectRoot, '.vercel/workshop-deployment.json');
}

async function assertVercelOutput(projectRoot: string): Promise<void> {
  await access(resolve(projectRoot, '.vercel/output/config.json')).catch(() => {
    throw new Error('Vercel prebuilt output is unavailable');
  });
}

export const vercelDeploymentProvider: WorkshopDeploymentProvider =
  Object.freeze({
    async build(context, target) {
      await context.runCommand(
        resolve(context.projectRoot, 'node_modules/.bin/next'),
        ['build'],
        {
          cwd: context.projectRoot,
          environment: vercelEnvironment(context.environment, target),
        },
      );
    },

    async prepare(context, target) {
      const environment = vercelEnvironment(context.environment, target);
      await rm(manifestPath(context.projectRoot), { force: true });
      await context.runCommand(
        resolve(context.projectRoot, 'node_modules/.bin/vercel'),
        ['pull', '--yes', '--environment', target],
        { cwd: context.projectRoot, environment },
      );
      await context.runCommand(
        resolve(context.projectRoot, 'node_modules/.bin/vercel'),
        ['build', '--yes', '--target', target],
        { cwd: context.projectRoot, environment },
      );
      await assertVercelOutput(context.projectRoot);
      await writeWorkshopDeploymentManifest(
        manifestPath(context.projectRoot),
        'vercel',
        target,
      );
    },

    async publish(context, target, options) {
      await assertWorkshopDeploymentManifest(
        manifestPath(context.projectRoot),
        'vercel',
        target,
      );
      await assertVercelOutput(context.projectRoot);
      if (options.dryRun) return;

      await context.runCommand(
        resolve(context.projectRoot, 'node_modules/.bin/vercel'),
        ['deploy', '--prebuilt', '--yes', '--target', target],
        {
          cwd: context.projectRoot,
          environment: vercelEnvironment(context.environment, target),
        },
      );
    },
  });
