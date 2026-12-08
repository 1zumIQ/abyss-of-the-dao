import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { runCommand } from '@daoyuan/cli/command';
import { z } from 'zod';

/** Cloudflare is Workshop's only platform; the explicit argument stays fail-closed. */
const workshopPlatformProviderSchema = z.enum(['cloudflare']);
export const workshopDeploymentTargetSchema = z.enum([
  'preview',
  'production',
]);
const workshopDeploymentActionSchema = z.enum([
  'build',
  'prepare',
  'publish',
  'verify',
  'deploy',
]);

export type WorkshopPlatformProvider = z.infer<
  typeof workshopPlatformProviderSchema
>;
export type WorkshopDeploymentTarget = z.infer<
  typeof workshopDeploymentTargetSchema
>;
type WorkshopDeploymentAction = z.infer<
  typeof workshopDeploymentActionSchema
>;

export type WorkshopDeploymentRequest = Readonly<{
  action: WorkshopDeploymentAction;
  provider: WorkshopPlatformProvider;
  target: WorkshopDeploymentTarget | null;
}>;

export type WorkshopDeploymentContext = Readonly<{
  environment: Readonly<NodeJS.ProcessEnv>;
  projectRoot: string;
  monorepoRoot: string;
  runCommand: typeof runCommand;
}>;

export type WorkshopDeploymentProvider = Readonly<{
  build: (
    context: WorkshopDeploymentContext,
    target: WorkshopDeploymentTarget | null,
  ) => Promise<void>;
  prepare: (
    context: WorkshopDeploymentContext,
    target: WorkshopDeploymentTarget,
  ) => Promise<void>;
  publish: (
    context: WorkshopDeploymentContext,
    target: WorkshopDeploymentTarget,
    options: Readonly<{ dryRun: boolean }>,
  ) => Promise<void>;
}>;

const deploymentConfigurationSha256Schema = z.string().regex(/^[a-f0-9]{64}$/u);

/**
 * The build writes this manifest and the same deployment run reads it back, so
 * it carries no Envelope; any mismatch rejects the artifact and the next build
 * regenerates it.
 */
const deploymentManifestSchema = z.strictObject({
  provider: workshopPlatformProviderSchema,
  target: workshopDeploymentTargetSchema,
  buildConfigurationSha256: deploymentConfigurationSha256Schema.nullable(),
});

function invalidSelection(variableName: string): never {
  throw new Error(`Invalid Workshop deployment selection: ${variableName}`);
}

export function resolveWorkshopDeploymentRequest(
  arguments_: readonly unknown[],
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopDeploymentRequest {
  const action = workshopDeploymentActionSchema.safeParse(arguments_[0]);
  if (!action.success) invalidSelection('action');

  const isWorkspaceBuildTask = action.data === 'build' && arguments_.length === 1;
  const expectedArgumentCount = action.data === 'build' ? 2 : 3;
  if (!isWorkspaceBuildTask && arguments_.length !== expectedArgumentCount) {
    invalidSelection('arguments');
  }

  const provider = workshopPlatformProviderSchema.safeParse(
    isWorkspaceBuildTask
      ? environment.DAOYUAN_WORKSHOP_PLATFORM_PROVIDER
      : arguments_[1],
  );
  if (!provider.success) invalidSelection('provider');

  const rawTarget = isWorkspaceBuildTask
    ? environment.DAOYUAN_WORKSHOP_DEPLOYMENT_TARGET
    : arguments_[2];
  const target = rawTarget === undefined || rawTarget === ''
    ? null
    : workshopDeploymentTargetSchema.safeParse(rawTarget);
  if (target !== null && !target.success) invalidSelection('target');

  return Object.freeze({
    action: action.data,
    provider: provider.data,
    target: target === null ? null : target.data,
  });
}

export async function writeWorkshopDeploymentManifest(
  path: string,
  provider: WorkshopPlatformProvider,
  target: WorkshopDeploymentTarget,
  buildConfigurationSha256: string | null = null,
): Promise<void> {
  const data = deploymentManifestSchema.parse({
    provider,
    target,
    buildConfigurationSha256,
  });
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export async function assertWorkshopDeploymentManifest(
  path: string,
  provider: WorkshopPlatformProvider,
  target: WorkshopDeploymentTarget,
  buildConfigurationSha256: string | null = null,
): Promise<void> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch (error) {
    throw new Error('Workshop deployment artifact manifest is unavailable', { cause: error });
  }
  const manifest = deploymentManifestSchema.safeParse(decoded);
  if (!manifest.success) {
    throw new Error('Workshop deployment artifact does not match the selection');
  }
  if (
    manifest.data.provider !== provider
    || manifest.data.target !== target
    || manifest.data.buildConfigurationSha256
      !== buildConfigurationSha256
  ) {
    throw new Error('Workshop deployment artifact does not match the selection');
  }
}
