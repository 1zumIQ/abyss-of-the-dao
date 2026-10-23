import { copyFile, mkdir, readFile, readdir, rename } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import { SentryCli } from '@sentry/cli';
import { parse } from 'dotenv';
import { z } from 'zod';

export const SENTRY_SOURCE_MAPS_ENV = 'DAOYUAN_SENTRY_SOURCE_MAPS';
type SentryUploadConfiguration = Readonly<{
  org: string;
  project: string;
  authToken: string;
}>;

/** Build credentials never enter the application environment or public artifacts. */
export async function readSentryUploadConfiguration(
  monorepoRoot: string,
  target: 'preview' | 'production',
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Promise<SentryUploadConfiguration> {
  let authToken = environment.SENTRY_AUTH_TOKEN;
  if (authToken === undefined) {
    try {
      authToken = parse(await readFile(join(monorepoRoot, '.env.sentry-build-plugin'), 'utf8'))
        .SENTRY_AUTH_TOKEN;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  if (!authToken?.trim()) {
    throw new Error('SENTRY_AUTH_TOKEN is required before building or publishing Sentry source maps');
  }
  return {
    org: 'mayuworld',
    project: target === 'preview' ? 'daoyuan-workshop-preview' : 'daoyuan-workshop',
    authToken,
  };
}

const javascriptFile = /\.(?:c|m)?js$/u;

/** Collect artifacts privately, inject Debug IDs, then copy the shipping files. */
export async function prepareSentrySourceMaps(
  outputDirectory: string,
  artifactDirectory: string,
  options: Readonly<{ retainSourceMaps?: boolean }> = {},
): Promise<void> {
  const entries = await readdir(outputDirectory, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const source = join(entry.parentPath, entry.name);
    const relativePath = relative(outputDirectory, source);
    if (!javascriptFile.test(entry.name) && !entry.name.endsWith('.map')) continue;
    const destination = join(artifactDirectory, relativePath);
    await mkdir(dirname(destination), { recursive: true });
    if (entry.name.endsWith('.map') && options.retainSourceMaps !== true) await rename(source, destination);
    else await copyFile(source, destination);
  }
  const artifacts = (await readdir(artifactDirectory, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile());
  if (!artifacts.some(file => file.name.endsWith('.map'))) {
    throw new Error('Sentry source maps are missing from the selected build');
  }
  await new SentryCli(null, {}).execute(['sourcemaps', 'inject', artifactDirectory], false);
  for (const file of artifacts) {
    if (!javascriptFile.test(file.name) && !(options.retainSourceMaps && file.name.endsWith('.map'))) continue;
    const source = join(file.parentPath, file.name);
    const destination = join(outputDirectory, relative(artifactDirectory, source));
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
}

/** Upload is an explicit release operation; errors stop publication. */
export async function uploadSentrySourceMaps(
  artifactDirectory: string,
  configuration: SentryUploadConfiguration,
): Promise<void> {
  await new SentryCli(null, configuration).execute([
    'sourcemaps', 'upload', '--strict', '--validate', '--wait', artifactDirectory,
  ], true);
}

/** Associate a published version with its commits and deployment environment. */
export async function recordSentryRelease(
  configuration: SentryUploadConfiguration,
  version: string,
  environment: 'preview' | 'production',
  // Reconciliation records the original deployment time instead of the current time.
  options: Readonly<{ deployedAt?: Date }> = {},
): Promise<void> {
  const deployedAt = options.deployedAt === undefined
    ? undefined
    : String(Math.floor(options.deployedAt.getTime() / 1000));
  const cli = new SentryCli(null, configuration);
  await cli.execute(['releases', 'new', version], true);
  await cli.execute(['releases', 'set-commits', version, '--auto', '--ignore-missing'], true);
  await cli.execute([
    'releases', 'finalize', version, ...(deployedAt === undefined ? [] : ['--released', deployedAt]),
  ], true);
  await cli.execute([
    'deploys', 'new', '--release', version, '--env', environment,
    ...(deployedAt === undefined ? [] : ['--finished', deployedAt]),
  ], true);
}

/** Wrangler's deployed version is the SDK's existing CF_VERSION_METADATA release. */
export function parseCloudflareDeployedVersion(output: string): string {
  const schema = z.object({ type: z.literal('deploy'), version_id: z.uuid() });
  for (const line of output.trim().split('\n').reverse()) {
    const result = schema.safeParse(JSON.parse(line) as unknown);
    if (result.success) return result.data.version_id;
  }
  throw new Error('Wrangler output does not identify a deployed Worker version');
}
