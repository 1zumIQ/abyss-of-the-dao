import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { workshopDeploymentTargetSchema, runWorkshopCommand } from './contracts';
import { publishCloudflareBuildsArtifact } from './providers/cloudflare';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');

async function main(): Promise<void> {
  const target = workshopDeploymentTargetSchema.parse(process.argv[2]);
  await publishCloudflareBuildsArtifact({
    environment: process.env,
    projectRoot,
    monorepoRoot,
    runCommand: runWorkshopCommand,
  }, target);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(
      error instanceof Error
        ? error.message
        : 'Cloudflare Workers Builds publication failed',
    );
    process.exitCode = 1;
  });
}
