import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  resolveWorkshopDeploymentRequest,
  runWorkshopCommand,
  type WorkshopDeploymentContext,
  type WorkshopDeploymentProvider,
} from './contracts';
import { cloudflareDeploymentProvider } from './providers/cloudflare';
import { vercelDeploymentProvider } from './providers/vercel';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');

const deploymentProviders = Object.freeze({
  cloudflare: cloudflareDeploymentProvider,
  vercel: vercelDeploymentProvider,
}) satisfies Readonly<Record<string, WorkshopDeploymentProvider>>;

export async function runWorkshopDeployment(
  arguments_: readonly unknown[],
  context: WorkshopDeploymentContext,
): Promise<void> {
  const request = resolveWorkshopDeploymentRequest(
    arguments_,
    context.environment,
  );
  const provider = deploymentProviders[request.provider];

  if (request.action === 'build') {
    await provider.build(context, request.target);
    return;
  }
  if (request.target === null) {
    throw new Error('Workshop deployment target is required');
  }
  if (request.action === 'prepare') {
    await provider.prepare(context, request.target);
    return;
  }
  if (request.action === 'publish') {
    await provider.publish(context, request.target, { dryRun: false });
    return;
  }

  await provider.prepare(context, request.target);
  await provider.publish(context, request.target, {
    dryRun: request.action === 'verify',
  });
}

async function main(): Promise<void> {
  await runWorkshopDeployment(process.argv.slice(2), {
    environment: process.env,
    projectRoot,
    monorepoRoot,
    runCommand: runWorkshopCommand,
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error) => {
    console.error(
      error instanceof Error
        ? error.message
        : 'Workshop deployment command failed',
    );
    process.exitCode = 1;
  });
}
