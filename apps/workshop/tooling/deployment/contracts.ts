import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { z } from 'zod';

import { platformProviderSchema } from '@daoyuan/schema/platform-provider';

export const workshopPlatformProviderSchema = platformProviderSchema;
export const workshopDeploymentTargetSchema = z.enum([
  'preview',
  'production',
]);
export const workshopDeploymentActionSchema = z.enum([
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
export type WorkshopDeploymentAction = z.infer<
  typeof workshopDeploymentActionSchema
>;

export type WorkshopDeploymentRequest = Readonly<{
  action: WorkshopDeploymentAction;
  provider: WorkshopPlatformProvider;
  target: WorkshopDeploymentTarget | null;
}>;

export type WorkshopCommandOptions = Readonly<{
  cwd: string;
  environment: NodeJS.ProcessEnv;
}>;

export type WorkshopCommandRunner = (
  command: string,
  arguments_: readonly string[],
  options: WorkshopCommandOptions,
) => Promise<void>;

export type WorkshopDeploymentContext = Readonly<{
  environment: Readonly<NodeJS.ProcessEnv>;
  projectRoot: string;
  monorepoRoot: string;
  runCommand: WorkshopCommandRunner;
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

const deploymentManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  provider: workshopPlatformProviderSchema,
  target: workshopDeploymentTargetSchema,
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
  const hasExplicitBuildSelection = action.data === 'build'
    && (arguments_.length === 2 || arguments_.length === 3);
  if (
    !isWorkspaceBuildTask
    && !hasExplicitBuildSelection
    && arguments_.length !== 3
  ) {
    invalidSelection('arguments');
  }

  const provider = workshopPlatformProviderSchema.safeParse(
    isWorkspaceBuildTask
      ? environment.DAOYUAN_WORKSHOP_PLATFORM_PROVIDER
      : arguments_[1],
  );
  if (!provider.success) invalidSelection('provider');

  const rawTarget = arguments_[2];
  const target = action.data === 'build' && rawTarget === undefined
    ? null
    : workshopDeploymentTargetSchema.safeParse(rawTarget);
  if (target !== null && !target.success) invalidSelection('target');

  return Object.freeze({
    action: action.data,
    provider: provider.data,
    target: target === null ? null : target.data,
  });
}

export async function runWorkshopCommand(
  command: string,
  arguments_: readonly string[],
  options: WorkshopCommandOptions,
): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(command, [...arguments_], {
      cwd: options.cwd,
      env: options.environment,
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      reject(new Error(
        signal
          ? `Workshop command terminated by ${signal}`
          : `Workshop command failed with exit code ${code ?? 'unknown'}`,
      ));
    });
  });
}

export async function writeWorkshopDeploymentManifest(
  path: string,
  provider: WorkshopPlatformProvider,
  target: WorkshopDeploymentTarget,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify({
    schemaVersion: 1,
    provider,
    target,
  }, null, 2)}\n`, 'utf8');
}

export async function assertWorkshopDeploymentManifest(
  path: string,
  provider: WorkshopPlatformProvider,
  target: WorkshopDeploymentTarget,
): Promise<void> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(await readFile(path, 'utf8')) as unknown;
  } catch {
    throw new Error('Workshop deployment artifact manifest is unavailable');
  }
  const manifest = deploymentManifestSchema.safeParse(decoded);
  if (
    !manifest.success
    || manifest.data.provider !== provider
    || manifest.data.target !== target
  ) {
    throw new Error('Workshop deployment artifact does not match the selection');
  }
}
