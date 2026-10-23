import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseCloudflareDeployedVersion,
  prepareSentrySourceMaps,
  readSentryUploadConfiguration,
  recordSentryRelease,
  SENTRY_SOURCE_MAPS_ENV,
  uploadSentrySourceMaps,
} from '@daoyuan/cli/sentry';
import { readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';
import { parse as parseJsonc } from 'jsonc-parser';
import { z } from 'zod';

import { runWikiBuild } from '../platform/run-build';

const projectRoot = resolve(import.meta.dirname, '../..');
const monorepoRoot = resolve(projectRoot, '../..');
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
const generatedConfigSchema = z.looseObject({
  name: z.string(),
  keep_vars: z.literal(true),
  main: z.string(),
  assets: z.looseObject({ directory: z.string() }),
  vars: z.record(z.string(), z.unknown()).optional(),
  env: z.never().optional(),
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
  const environment: NodeJS.ProcessEnv = { ...source };
  for (const name of Object.keys(environment)) {
    if (applicationVariablePrefixes.some((prefix) => name.startsWith(prefix))) {
      delete environment[name];
    }
  }
  return Object.assign(environment, input, {
    CLOUDFLARE_ENV: input.DAOYUAN_ENVIRONMENT === 'preview' ? 'preview' : '',
    CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
    ...(wikiBrowserSentryEnabled(input) ? { [SENTRY_SOURCE_MAPS_ENV]: 'true' } : {}),
  });
}

async function readGeneratedConfig(): Promise<z.infer<typeof generatedConfigSchema>> {
  const path = resolve(projectRoot, 'dist/server/wrangler.json');
  const errors: Array<{ error: number; offset: number; length: number }> = [];
  const decoded: unknown = parseJsonc(
    await readFile(path, 'utf8'),
    errors,
    { allowTrailingComma: true },
  );
  const parsed = generatedConfigSchema.safeParse(decoded);
  if (errors.length > 0 || !parsed.success) {
    throw new Error('Generated Wiki Workers Builds configuration is invalid');
  }
  return parsed.data;
}

async function assertWikiWorkersBuildArtifact(
  target: WorkersBuildTarget,
): Promise<void> {
  const config = await readGeneratedConfig();
  if (
    config.name !== expectedWorkerName(target)
  ) {
    throw new Error('Generated Wiki artifact targets another Workers Builds project');
  }
  const [main, assets] = await Promise.all([
    stat(resolveWikiWorkersBuildArtifactPath(config.main, 'server')),
    stat(resolveWikiWorkersBuildArtifactPath(config.assets.directory, 'dist')),
  ]).catch(() => {
    throw new Error('Generated Wiki Workers Builds artifact is unavailable');
  });
  if (!main.isFile() || !assets.isDirectory()) {
    throw new Error('Generated Wiki Workers Builds artifact is unavailable');
  }
}

export function resolveWikiWorkersBuildArtifactPath(
  path: string,
  boundary: 'dist' | 'server',
): string {
  const distRoot = resolve(projectRoot, 'dist');
  const serverRoot = resolve(distRoot, 'server');
  const boundaryRoot = boundary === 'server' ? serverRoot : distRoot;
  const absolutePath = resolve(serverRoot, path);
  const relativePath = relative(boundaryRoot, absolutePath);
  if (
    relativePath === '..'
    || relativePath.startsWith(`..${sep}`)
    || isAbsolute(relativePath)
  ) {
    throw new Error('Generated Wiki Workers Builds artifact path is invalid');
  }
  return absolutePath;
}

async function runCommand(
  command: string,
  arguments_: readonly string[],
  cwd: string,
  environment: NodeJS.ProcessEnv,
): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(command, [...arguments_], {
      cwd,
      env: environment,
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolvePromise();
      else reject(new Error(
        signal
          ? `Wiki Workers Build terminated by ${signal}`
          : `Wiki Workers Build failed with exit code ${code ?? 'unknown'}`,
      ));
    });
  });
}

async function prepare(
  input: WorkersBuildInput,
  environment: NodeJS.ProcessEnv,
): Promise<void> {
  const target = input.DAOYUAN_ENVIRONMENT;
  const sentryEnabled = wikiSentrySourceMapsEnabled(input);
  if (sentryEnabled) {
    await readSentryUploadConfiguration(monorepoRoot, target);
    await rm(sentryArtifactDirectory, { recursive: true, force: true });
  }
  await runCommand(
    resolve(monorepoRoot, 'node_modules/.bin/turbo'),
    wikiWorkersBuildCheckArguments(),
    monorepoRoot,
    environment,
  );
  await runWikiBuild(environment);
  await assertWikiWorkersBuildArtifact(target);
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
}

export function wikiWorkersBuildCheckArguments(): readonly string[] {
  return ['run', 'typecheck', 'lint', '--filter=@daoyuan/wiki...'];
}

export function wikiWorkersDeployArguments(
  action: 'deploy' | 'upload',
): readonly string[] {
  return [
    ...(action === 'deploy' ? ['deploy'] : ['versions', 'upload']),
    '--config',
    resolve(projectRoot, 'dist/server/wrangler.json'),
    '--cwd',
    projectRoot,
    '--keep-vars',
  ];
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
        + 'reconcile that version with sentry:release:reconcile',
    { cause });
  }
}

function fetchFullHistory(): void {
  // `sentry-cli releases set-commits --auto` needs the history a shallow clone omits.
  const shallow = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
    cwd: monorepoRoot,
    encoding: 'utf8',
  }).trim();
  if (shallow === 'true') execFileSync('git', ['fetch', '--unshallow'], { cwd: monorepoRoot, stdio: 'inherit' });
}

type SentryConfiguration = Awaited<ReturnType<typeof readSentryUploadConfiguration>>;

/** The external operations of one publication, in the order publication uses them. */
type WikiPublicationSteps = Readonly<{
  readSentryConfiguration(): Promise<SentryConfiguration>;
  uploadSourceMaps(configuration: SentryConfiguration): Promise<void>;
  fetchFullHistory(): void;
  runWrangler(outputPath: string | undefined): Promise<void>;
  readWranglerOutput(path: string): Promise<string>;
  recordRelease(configuration: SentryConfiguration, version: string): Promise<void>;
  removeWranglerOutput(path: string): Promise<void>;
}>;

/**
 * Uploads enabled source maps before Wrangler publishes. Only a deploy with the
 * server reporter enabled registers the deployed version afterwards; a version
 * upload never records a deployment.
 */
export async function publishWikiWorkersBuild(
  action: 'deploy' | 'upload',
  input: WorkersBuildInput,
  steps: WikiPublicationSteps,
  outputFile: Readonly<{ path: string; temporary: boolean }> = wikiWranglerOutputFile(process.env),
): Promise<void> {
  const sentryConfiguration = wikiSentrySourceMapsEnabled(input) ? await steps.readSentryConfiguration() : null;
  if (sentryConfiguration) await steps.uploadSourceMaps(sentryConfiguration);
  // Server events use the Worker version as their release.
  const releaseConfiguration = action === 'deploy' && wikiServerSentryEnabled(input) ? sentryConfiguration : null;
  if (!releaseConfiguration) {
    await steps.runWrangler(undefined);
    return;
  }
  steps.fetchFullHistory();
  try {
    await steps.runWrangler(outputFile.path);
    await recordDeployedWikiRelease(
      () => steps.readWranglerOutput(outputFile.path),
      (version) => steps.recordRelease(releaseConfiguration, version),
    );
  } finally {
    if (outputFile.temporary) await steps.removeWranglerOutput(outputFile.path);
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
    fetchFullHistory,
    runWrangler: (outputPath) => runCommand(
      resolve(projectRoot, 'node_modules/.bin/wrangler'),
      wikiWorkersDeployArguments(action),
      projectRoot,
      Object.assign({ ...process.env }, {
        CLOUDFLARE_ENV: '',
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
        CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
        WRANGLER_LOG: 'error',
        ...(outputPath === undefined ? {} : { WRANGLER_OUTPUT_FILE_PATH: outputPath }),
      }),
    ),
    readWranglerOutput: (path) => readFile(path, 'utf8'),
    recordRelease: (configuration, version) => recordSentryRelease(configuration, version, target),
    removeWranglerOutput: (path) => rm(path, { force: true }),
  });
}

async function main(): Promise<void> {
  const action = actionSchema.parse(process.argv[2]);
  const input = parseWikiWorkersBuildInput(process.env);
  const environment = wikiWorkersBuildEnvironment(process.env, input);
  if (action === 'prepare') await prepare(input, environment);
  else await publish(action, input);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Wiki Workers Build failed');
    if (error instanceof Error && error.cause instanceof Error) console.error(`Cause: ${error.cause.message}`);
    process.exitCode = 1;
  });
}
