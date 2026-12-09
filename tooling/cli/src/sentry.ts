import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import { SentryCli } from '@sentry/cli';
import { parse } from 'dotenv';
import { z } from 'zod';

export const SENTRY_SOURCE_MAPS_ENV = 'DAOYUAN_SENTRY_SOURCE_MAPS';
const sourceRevisionSchema = z.string().regex(/^[0-9a-f]{40}$/u);
const buildMetadataSchema = z.strictObject({
  browserRelease: z.string().min(1),
  browserEnabled: z.boolean(),
  commit: sourceRevisionSchema.nullable(),
});
type SentryUploadConfiguration = Readonly<{
  org: string;
  project: string;
  authToken: string;
}>;

/** Vinext's client omits this define; keep the existing browser release equal to BUILD_ID. */
export function vinextBrowserSentryRelease() {
  return {
    name: 'daoyuan:browser-sentry-release',
    apply: 'build' as const,
    configResolved(config: { environments: Record<string, { define?: Record<string, unknown> }> }) {
      const key = 'process.env.__VINEXT_BUILD_ID';
      const value = config.environments.rsc?.define?.[key];
      if (typeof value !== 'string' || value === 'undefined') {
        throw new Error('Vinext server build ID is unavailable for browser release tracking');
      }
      const client = config.environments.client;
      client.define ??= {};
      client.define[key] = value;
    },
  };
}

/** Dirty builds remain publishable, but HEAD cannot identify their uncommitted source. */
export function readSentrySourceRevision(monorepoRoot: string): string | null {
  const options = { cwd: monorepoRoot, encoding: 'utf8' as const };
  if (execFileSync('git', ['status', '--porcelain'], options).trim()) return null;
  return execFileSync('git', ['rev-parse', 'HEAD'], options).trim();
}

/** Retain source identity with private build artifacts, rather than consulting HEAD during publication. */
export async function writeSentryBuildMetadata(projectRoot: string, commit: string | null, browserEnabled: boolean): Promise<void> {
  const metadata = {
    browserRelease: (await readFile(join(projectRoot, 'dist/server/BUILD_ID'), 'utf8')).trim(),
    browserEnabled,
    commit,
  };
  const directory = join(projectRoot, '.sentry-sourcemaps');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'release.json'), `${JSON.stringify(metadata)}\n`);
}

export async function readSentryBuildMetadata(projectRoot: string): Promise<z.infer<typeof buildMetadataSchema>> {
  const metadata = buildMetadataSchema.parse(JSON.parse(
    await readFile(join(projectRoot, '.sentry-sourcemaps/release.json'), 'utf8'),
  ) as unknown);
  if (metadata.browserRelease !== (await readFile(join(projectRoot, 'dist/server/BUILD_ID'), 'utf8')).trim()) {
    throw new Error('Sentry release metadata belongs to another build');
  }
  return metadata;
}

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
  // Reconciliation names the actual source and original deployment time, independently of this checkout.
  options: Readonly<{ commit: string | null; deployedAt?: Date; keepExistingCommits?: boolean }>,
): Promise<void> {
  const { commit } = options;
  const deployedAt = options.deployedAt === undefined
    ? undefined
    : String(Math.floor(options.deployedAt.getTime() / 1000));
  const cli = new SentryCli(null, configuration);
  const keepCommits = options.keepExistingCommits === true && await cli.execute(
    ['releases', 'info', version, '--quiet'],
    false,
  ).then(() => true, () => false);
  await cli.execute(['releases', 'new', version], true);
  if (commit === null) {
    console.warn(`Release ${version} was published from a dirty worktree; exact source commit association was omitted`);
  } else if (!keepCommits) {
    await cli.execute(['releases', 'set-commits', version, '--commit', `1zumIQ/abyss-of-the-dao@${commit}`], true);
  }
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
    // Joined output files and appended runs can leave blank lines between records.
    if (line.trim() === '') continue;
    const result = schema.safeParse(JSON.parse(line) as unknown);
    if (result.success) return result.data.version_id;
  }
  throw new Error('Wrangler output does not identify a deployed Worker version');
}
