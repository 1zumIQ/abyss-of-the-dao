import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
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
import { assertWorkersBuildNodeRuntime } from '@daoyuan/workers-builds/node-runtime';
import {
  assertWorkersBuildArtifact,
  resolveWorkersBuildArtifactPath,
  workersDeployArguments,
} from '@daoyuan/workers-builds/artifact';
import { workersBuildEnvironment, wranglerPublishEnvironment } from '@daoyuan/workers-builds/environment';
import { captureWranglerOutput, type WranglerOutputCapture } from '@daoyuan/workers-builds/wrangler-output';
import { readWranglerSource, wranglerTargetEnvironment, wranglerWorkerName } from '@daoyuan/workers-builds/wrangler-source';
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
    ...(wikiBrowserSentryEnabled(input) ? { [SENTRY_SOURCE_MAPS_ENV]: 'true' } : {}),
  });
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
  const source = readWranglerSource(projectRoot);
  const wranglerEnvironment = wranglerTargetEnvironment(source, target);
  const workerName = wranglerWorkerName(source, wranglerEnvironment);
  const cache = workersBuildCache({ ...environment, CLOUDFLARE_ENV: wranglerEnvironment });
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
  await assertWorkersBuildArtifact({ projectRoot, label: 'Wiki' }, workerName);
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
  captureWranglerOutput(): Promise<WranglerOutputCapture>;
  runWrangler(outputEnvironment: Readonly<Record<string, string>>): Promise<void>;
  recordRelease(configuration: SentryConfiguration, version: string, commit: string | null, keepExistingCommits?: boolean): Promise<void>;
}>;

/**
 * Uploads enabled source maps before Wrangler publishes, then registers each
 * enabled producer's actual release. A version upload never records a deployment.
 */
export async function publishWikiWorkersBuild(
  action: 'deploy' | 'upload',
  input: WorkersBuildInput,
  steps: WikiPublicationSteps,
): Promise<void> {
  if (!wikiSentrySourceMapsEnabled(input)) {
    await steps.runWrangler({});
    return;
  }
  const sentryConfiguration = await steps.readSentryConfiguration();
  const build = await steps.readBuildMetadata();
  await steps.uploadSourceMaps(sentryConfiguration);
  if (action === 'upload') {
    await steps.runWrangler({});
    return;
  }
  // Only the server release needs the deployed version from Wrangler's output.
  const output = wikiServerSentryEnabled(input) ? await steps.captureWranglerOutput() : null;
  try {
    await steps.runWrangler(output?.environment ?? {});
    if (output) {
      await recordDeployedWikiRelease(
        () => output.read(),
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
    await output?.dispose();
  }
}

async function publish(
  action: 'deploy' | 'upload',
  input: WorkersBuildInput,
): Promise<void> {
  const target = input.DAOYUAN_ENVIRONMENT;
  const source = readWranglerSource(projectRoot);
  await assertWorkersBuildArtifact(artifact, wranglerWorkerName(source, wranglerTargetEnvironment(source, target)));
  await publishWikiWorkersBuild(action, input, {
    readSentryConfiguration: () => readSentryUploadConfiguration(monorepoRoot, target),
    uploadSourceMaps: (configuration) => uploadSentrySourceMaps(sentryArtifactDirectory, configuration),
    readBuildMetadata: () => readSentryBuildMetadata(projectRoot),
    captureWranglerOutput: () => captureWranglerOutput(process.env, projectRoot),
    runWrangler: (outputEnvironment) => runCommand(
      resolve(projectRoot, 'node_modules/.bin/wrangler'),
      wikiWorkersDeployArguments(action),
      {
        cwd: projectRoot,
        environment: wranglerPublishEnvironment(withoutBuildCacheCredentials(process.env), outputEnvironment),
      },
    ),
    recordRelease: (configuration, version, commit, keepExistingCommits) => recordSentryRelease(configuration, version, target, {
      commit, keepExistingCommits,
    }),
  });
}

async function main(): Promise<void> {
  assertWorkersBuildNodeRuntime(monorepoRoot);
  const action = actionSchema.parse(process.argv[2]);
  const input = parseWikiWorkersBuildInput(process.env);
  if (action === 'prepare') {
    await prepareWikiWorkersBuild(input, wikiWorkersBuildEnvironment(process.env, input), { projectRoot, monorepoRoot, runCommand });
  } else await publish(action, input);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(formatCliFailure(error, 'Wiki Workers Build failed'));
    process.exitCode = 1;
  });
}
