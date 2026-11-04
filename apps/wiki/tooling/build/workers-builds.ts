import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runCommand } from '@daoyuan/cli/command';
import { formatCliFailure } from '@daoyuan/cli/failure';
import {
  parseCloudflareDeployedVersion,
  prepareSentrySourceMaps,
  readSentryBuildMetadata,
  readSentrySourceRevision,
  readSentryUploadConfiguration,
  recordSentryRelease,
  SENTRY_SOURCE_MAPS_ENV,
  uploadSentrySourceMaps,
  writeSentryBuildMetadata,
} from '@daoyuan/cli/sentry';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import { withoutBuildCacheCredentials, workersBuildCache } from '@daoyuan/workers-builds/cache';
import {
  assertWorkersBuildArtifact,
  resolveWorkersBuildArtifactPath,
  workersDeployArguments,
} from '@daoyuan/workers-builds/artifact';
import { workersBuildEnvironment, wranglerPublishEnvironment } from '@daoyuan/workers-builds/environment';
import { z } from 'zod';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');
const artifact = { projectRoot, label: 'Wiki' };
const sentryArtifactDirectory = resolve(projectRoot, '.sentry-sourcemaps');
const actionSchema = z.enum(['prepare', 'deploy', 'upload']);
const targetSchema = z.enum(['preview', 'production']);
const bareHttpsOriginSchema = z.url().superRefine((value, context) => {
  const url = new URL(value);
  if (
    url.protocol !== 'https:'
    || url.origin !== value
    || url.username !== ''
    || url.password !== ''
  ) {
    context.addIssue({ code: 'custom', message: 'Expected one HTTPS origin' });
  }
});
const buildInputSchema = z.strictObject({
  DAOYUAN_ENVIRONMENT: targetSchema,
  DAOYUAN_WIKI_PLATFORM_PROVIDER: z.literal('cloudflare'),
  DAOYUAN_ASSET_ORIGIN: bareHttpsOriginSchema,
  DAOYUAN_ENABLE_AGENT_FRIENDLY: z.literal('true'),
  NEXT_PUBLIC_SITE_URL: bareHttpsOriginSchema,
  NEXT_PUBLIC_CANONICAL_ORIGIN: bareHttpsOriginSchema,
  NEXT_PUBLIC_LEGACY_ORIGINS: z.literal(''),
  APPLAUSE_ALLOWED_ORIGINS: z.literal(''),
  CLOUDFLARE_WEB_ANALYTICS_TOKEN: z.string().min(1),
  NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: z.string().optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),
  // The server reporter's DSN is a Worker variable; the build needs only the flag.
  DAOYUAN_WIKI_SENTRY_ENABLED: z.string().optional(),
});

type WorkersBuildInput = z.infer<typeof buildInputSchema>;
type WorkersBuildTarget = z.infer<typeof targetSchema>;

const applicationVariablePrefixes = Object.freeze([
  'APPLAUSE_',
  'CLOUDFLARE_',
  'DAOYUAN_',
  'KV_',
  'NEXT_PUBLIC_',
  'SCRIPTS_',
  // The source-map upload token stays out of the application compiler.
  'SENTRY_',
  'VERCEL_',
  'WORKSHOP_',
]);

function expectedWorkerName(target: WorkersBuildTarget): string {
  return target === 'preview' ? 'daoyuan-wiki-preview' : 'daoyuan-wiki';
}

export function parseWikiWorkersBuildInput(
  environment: Readonly<Record<string, string | undefined>>,
): WorkersBuildInput {
  const input = Object.fromEntries(
    Object.keys(buildInputSchema.shape).map((name) => [name, environment[name]]),
  );
  input.NEXT_PUBLIC_LEGACY_ORIGINS ??= '';
  input.APPLAUSE_ALLOWED_ORIGINS ??= '';
  const parsed = buildInputSchema.safeParse(input);
  if (
    !parsed.success
    || parsed.data.NEXT_PUBLIC_SITE_URL
      !== parsed.data.NEXT_PUBLIC_CANONICAL_ORIGIN
  ) {
    throw new Error('Invalid Wiki Workers Builds input');
  }
  return parsed.data;
}

/** An enabled browser reporter requires uploaded source maps, as Workshop releases do. */
export function wikiBrowserSentryEnabled(input: WorkersBuildInput): boolean {
  return readEnabledSentryDsn(
    input.NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED,
    input.NEXT_PUBLIC_SENTRY_DSN,
  ) !== null;
}

/** An enabled server reporter requires uploaded Worker source maps. */
export function wikiServerSentryEnabled(input: WorkersBuildInput): boolean {
  return input.DAOYUAN_WIKI_SENTRY_ENABLED === 'true';
}

function wikiSentrySourceMapsEnabled(input: WorkersBuildInput): boolean {
  return wikiBrowserSentryEnabled(input) || wikiServerSentryEnabled(input);
}

export function wikiWorkersBuildEnvironment(
  source: Readonly<NodeJS.ProcessEnv>,
  input: WorkersBuildInput,
): NodeJS.ProcessEnv {
  return workersBuildEnvironment(source, applicationVariablePrefixes, {
    ...input,
    CLOUDFLARE_ENV: input.DAOYUAN_ENVIRONMENT === 'preview' ? 'preview' : '',
    ...(wikiBrowserSentryEnabled(input) ? { [SENTRY_SOURCE_MAPS_ENV]: 'true' } : {}),
  });
}

async function assertWikiWorkersBuildArtifact(
  target: WorkersBuildTarget,
): Promise<void> {
  await assertWorkersBuildArtifact(artifact, expectedWorkerName(target));
}

export function resolveWikiWorkersBuildArtifactPath(
  path: string,
  boundary: 'dist' | 'server',
): string {
  return resolveWorkersBuildArtifactPath(artifact, path, boundary);
}

/** Restore raw compilation before validating and attributing the current build. */
export async function prepareWikiWorkersBuild(
  input: WorkersBuildInput,
  environment: NodeJS.ProcessEnv,
  context: Readonly<{ projectRoot: string; monorepoRoot: string; runCommand: typeof runCommand }>,
): Promise<void> {
  const { projectRoot, monorepoRoot, runCommand } = context;
  const sentryArtifactDirectory = resolve(projectRoot, '.sentry-sourcemaps');
  const target = input.DAOYUAN_ENVIRONMENT;
  const sentryEnabled = wikiSentrySourceMapsEnabled(input);
  const sourceRevision = sentryEnabled ? readSentrySourceRevision(monorepoRoot) : null;
  if (sentryEnabled) {
    await readSentryUploadConfiguration(monorepoRoot, target);
    await rm(sentryArtifactDirectory, { recursive: true, force: true });
  }
  const cache = workersBuildCache(environment);
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    [...wikiWorkersBuildCheckArguments(), ...cache.arguments],
    { cwd: monorepoRoot, environment: cache.environment },
  );
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    ['run', 'build:cloudflare:compile', '--filter=@daoyuan/wiki', ...cache.arguments],
    { cwd: monorepoRoot, environment: cache.environment },
  );
  await assertWorkersBuildArtifact({ projectRoot, label: 'Wiki' }, expectedWorkerName(target));
  if (wikiBrowserSentryEnabled(input)) {
    await prepareSentrySourceMaps(
      resolve(projectRoot, 'dist/client'),
      resolve(sentryArtifactDirectory, 'client'),
    );
  }
  if (wikiServerSentryEnabled(input)) {
    // Wrangler still uploads the retained maps for Workers Logs and Issues.
    await prepareSentrySourceMaps(
      resolve(projectRoot, 'dist/server'),
      resolve(sentryArtifactDirectory, 'server'),
      { retainSourceMaps: true },
    );
  }
  if (sentryEnabled) await writeSentryBuildMetadata(projectRoot, sourceRevision, wikiBrowserSentryEnabled(input));
}

export function wikiWorkersBuildCheckArguments(): readonly string[] {
  return ['run', 'typecheck', 'lint', '--filter=@daoyuan/wiki...'];
}

export function wikiWorkersDeployArguments(
  action: 'deploy' | 'upload',
): readonly string[] {
  return workersDeployArguments(artifact, action);
}

/**
 * Workers Builds may consume Wrangler's structured output; keep its configured
 * file or directory and own only a temporary file.
 */
export function wikiWranglerOutputFile(
  environment: Readonly<Record<string, string | undefined>>,
): Readonly<{ path: string; temporary: boolean }> {
  const inheritedPath = environment.WRANGLER_OUTPUT_FILE_PATH;
  const inheritedDirectory = environment.WRANGLER_OUTPUT_FILE_DIRECTORY;
  return {
    path: resolve(projectRoot, inheritedPath || join(
      inheritedDirectory || tmpdir(), `wrangler-output-${randomUUID()}.json`,
    )),
    temporary: !inheritedPath && !inheritedDirectory,
  };
}

/**
 * Registers the exact Worker version a successful deploy published. The Worker
 * is already live when this runs, so a failure says so and names the version.
 */
export async function recordDeployedWikiRelease(
  readWranglerOutput: () => Promise<string>,
  recordRelease: (version: string) => Promise<void>,
): Promise<string> {
  let version: string | undefined;
  try {
    version = parseCloudflareDeployedVersion(await readWranglerOutput());
    await recordRelease(version);
    return version;
  } catch (cause) {
    throw new Error(version === undefined
      ? 'Wiki Worker was deployed, but its version could not be read for Sentry release tracking'
      : `Wiki Worker version ${version} was deployed, but Sentry release tracking failed; `
        + 'reconcile that version with daoyuan sentry reconcile',
    { cause });
  }
}

type SentryConfiguration = Awaited<ReturnType<typeof readSentryUploadConfiguration>>;

/** The external operations of one publication, in the order publication uses them. */
type WikiPublicationSteps = Readonly<{
  readSentryConfiguration(): Promise<SentryConfiguration>;
  uploadSourceMaps(configuration: SentryConfiguration): Promise<void>;
  readBuildMetadata(): ReturnType<typeof readSentryBuildMetadata>;
  runWrangler(outputPath: string | undefined): Promise<void>;
  readWranglerOutput(path: string): Promise<string>;
  recordRelease(configuration: SentryConfiguration, version: string, commit: string | null, keepExistingCommits?: boolean): Promise<void>;
  removeWranglerOutput(path: string): Promise<void>;
}>;

/**
 * Uploads enabled source maps before Wrangler publishes, then registers each
 * enabled producer's actual release. A version upload never records a deployment.
 */
export async function publishWikiWorkersBuild(
  action: 'deploy' | 'upload',
  input: WorkersBuildInput,
  steps: WikiPublicationSteps,
  outputFile: Readonly<{ path: string; temporary: boolean }> = wikiWranglerOutputFile(process.env),
): Promise<void> {
  if (!wikiSentrySourceMapsEnabled(input)) {
    await steps.runWrangler(undefined);
    return;
  }
  const sentryConfiguration = await steps.readSentryConfiguration();
  const build = await steps.readBuildMetadata();
  await steps.uploadSourceMaps(sentryConfiguration);
  if (action === 'upload') {
    await steps.runWrangler(undefined);
    return;
  }
  const serverEnabled = wikiServerSentryEnabled(input);
  try {
    await steps.runWrangler(serverEnabled ? outputFile.path : undefined);
    if (serverEnabled) {
      await recordDeployedWikiRelease(
        () => steps.readWranglerOutput(outputFile.path),
        (version) => steps.recordRelease(sentryConfiguration, version, build.commit),
      );
    }
    if (build.browserEnabled) {
      try {
        await steps.recordRelease(sentryConfiguration, build.browserRelease, build.commit, true);
      } catch (cause) {
        throw new Error(`Wiki Worker was deployed, but browser release ${build.browserRelease} tracking failed; `
          + 'reconcile that release with daoyuan sentry reconcile', { cause });
      }
    }
  } finally {
    if (serverEnabled && outputFile.temporary) await steps.removeWranglerOutput(outputFile.path);
  }
}

async function publish(
  action: 'deploy' | 'upload',
  input: WorkersBuildInput,
): Promise<void> {
  const target = input.DAOYUAN_ENVIRONMENT;
  await assertWikiWorkersBuildArtifact(target);
  await publishWikiWorkersBuild(action, input, {
    readSentryConfiguration: () => readSentryUploadConfiguration(monorepoRoot, target),
    uploadSourceMaps: (configuration) => uploadSentrySourceMaps(sentryArtifactDirectory, configuration),
    readBuildMetadata: () => readSentryBuildMetadata(projectRoot),
    runWrangler: (outputPath) => runCommand(
      resolve(projectRoot, 'node_modules/.bin/wrangler'),
      wikiWorkersDeployArguments(action),
      {
        cwd: projectRoot,
        environment: wranglerPublishEnvironment(
          withoutBuildCacheCredentials(process.env),
          outputPath === undefined ? {} : { WRANGLER_OUTPUT_FILE_PATH: outputPath },
        ),
      },
    ),
    readWranglerOutput: (path) => readFile(path, 'utf8'),
    recordRelease: (configuration, version, commit, keepExistingCommits) => recordSentryRelease(configuration, version, target, {
      commit, keepExistingCommits,
    }),
    removeWranglerOutput: (path) => rm(path, { force: true }),
  });
}

async function main(): Promise<void> {
  const action = actionSchema.parse(process.argv[2]);
  const input = parseWikiWorkersBuildInput(process.env);
  const environment = wikiWorkersBuildEnvironment(process.env, input);
  if (action === 'prepare') await prepareWikiWorkersBuild(input, environment, { projectRoot, monorepoRoot, runCommand });
  else await publish(action, input);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(formatCliFailure(error, 'Wiki Workers Build failed'));
    process.exitCode = 1;
  });
}
