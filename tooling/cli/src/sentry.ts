import { execFileSync, spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import { parse } from 'dotenv';
import * as Effect from 'effect/Effect';
import { getPath } from 'sentry';
import { z } from 'zod';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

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
export const writeSentryBuildMetadata: (projectRoot: string, commit: string | null, browserEnabled: boolean) => Promise<void> = promiseFunction(
  Effect.fn('cli.sentry.write-build-metadata')(function* (projectRoot: string, commit: string | null, browserEnabled: boolean) {
    const metadata = {
      browserRelease: (yield* readBuildId(projectRoot)),
      browserEnabled,
      commit,
    };
    const directory = join(projectRoot, '.sentry-sourcemaps');
    yield* portStep(() => mkdir(directory, { recursive: true }));
    yield* portStep(() => writeFile(join(directory, 'release.json'), `${JSON.stringify(metadata)}\n`));
  }),
);

function readBuildId(projectRoot: string): Effect.Effect<string, unknown> {
  return portStep(() => readFile(join(projectRoot, 'dist/server/BUILD_ID'), 'utf8')).pipe(Effect.map((text) => text.trim()));
}

export const readSentryBuildMetadata: (projectRoot: string) => Promise<z.infer<typeof buildMetadataSchema>> = promiseFunction(
  Effect.fn('cli.sentry.read-build-metadata')(function* (projectRoot: string) {
    const text = yield* portStep(() => readFile(join(projectRoot, '.sentry-sourcemaps/release.json'), 'utf8'));
    const metadata = yield* Effect.try({
      try: () => buildMetadataSchema.parse(JSON.parse(text) as unknown),
      catch: (cause) => cause,
    });
    if (metadata.browserRelease !== (yield* readBuildId(projectRoot))) {
      return yield* Effect.fail(new Error('Sentry release metadata belongs to another build'));
    }
    return metadata;
  }),
);

/** Build credentials never enter the application environment or public artifacts. */
export const readSentryUploadConfiguration: (
  monorepoRoot: string,
  target: 'preview' | 'production',
  environment?: Readonly<Record<string, string | undefined>>,
) => Promise<SentryUploadConfiguration> = promiseFunction(Effect.fn('cli.sentry.read-upload-configuration')(function* (
  monorepoRoot: string,
  target: 'preview' | 'production',
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const authToken = environment.SENTRY_AUTH_TOKEN ?? (yield* portStep(() => readFile(join(monorepoRoot, '.env.sentry-build-plugin'), 'utf8')).pipe(
    Effect.map((text): string | undefined => parse(text).SENTRY_AUTH_TOKEN),
    // Without the local plugin file the token is simply unset; the check below then names it.
    Effect.catchIf((error) => (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT', () => Effect.succeed(undefined)),
  ));
  if (!authToken?.trim()) {
    return yield* Effect.fail(new Error('SENTRY_AUTH_TOKEN is required before building or publishing Sentry source maps'));
  }
  const configuration: SentryUploadConfiguration = {
    org: 'mayuworld',
    project: target === 'preview' ? 'daoyuan-workshop-preview' : 'daoyuan-workshop',
    authToken,
  };
  return configuration;
}));

/** The end of a failed command's captured output kept in its error. */
const CAPTURED_OUTPUT_CHARS = 4_000;

/**
 * Runs the `sentry` CLI (the `sentry` package, 4.x) in a child process, as
 * `@sentry/cli` 3 ran its native binary, so the CLI's own runtime stays out of
 * the build process. `SENTRY_BINARY_PATH`, which `@sentry/cli` 3 also read,
 * names an executable to run instead; tests stand in a recorder.
 *
 * With a configuration, the CLI uses exactly that token, organization and
 * project: `SENTRY_FORCE_ENV_TOKEN` keeps a stored `sentry auth login` from
 * replacing the token. The CLI's usage telemetry and update check stay off.
 * `'inherit'` streams the CLI's output to this process; `'capture'` keeps it,
 * and a failure's error ends with what the command printed.
 */
const runSentryCli = Effect.fn('cli.sentry.run-cli')(function* (
  args: readonly string[],
  configuration: SentryUploadConfiguration | null,
  output: 'inherit' | 'capture',
) {
  const override = process.env.SENTRY_BINARY_PATH;
  const [command, commandArgs] = override === undefined || override === ''
    ? [process.execPath, [getPath(), ...args]]
    : [override, [...args]];
  const environment: NodeJS.ProcessEnv = {
    ...process.env,
    ...(configuration === null ? {} : {
      SENTRY_AUTH_TOKEN: configuration.authToken,
      SENTRY_FORCE_ENV_TOKEN: '1',
      SENTRY_ORG: configuration.org,
      SENTRY_PROJECT: configuration.project,
    }),
    SENTRY_CLI_NO_TELEMETRY: '1',
    SENTRY_CLI_NO_UPDATE_CHECK: '1',
  };
  yield* Effect.callback<void, unknown>((resume) => {
    const child = spawn(command, commandArgs, {
      env: environment,
      stdio: output === 'inherit' ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'],
    });
    let printed = '';
    const keep = (chunk: Buffer) => {
      printed = `${printed}${chunk.toString('utf8')}`.slice(-CAPTURED_OUTPUT_CHARS);
    };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    child.once('error', (error) => {
      resume(Effect.fail(error));
    });
    child.once('close', (code, signal) => {
      if (code === 0) {
        resume(Effect.void);
        return;
      }
      const status = signal ?? `exit ${code}`;
      resume(Effect.fail(new Error(`sentry ${args.slice(0, 2).join(' ')} failed (${status})${printed.trim() === '' ? '' : `: ${printed.trim()}`}`)));
    });
    // An interrupted publication stops the CLI instead of leaving it running.
    return Effect.sync(() => {
      child.kill();
    });
  });
});

const javascriptFile = /\.(?:c|m)?js$/u;

/** Collect artifacts privately, inject Debug IDs, then copy the shipping files. */
export const prepareSentrySourceMaps: (
  outputDirectory: string,
  artifactDirectory: string,
  options?: Readonly<{ retainSourceMaps?: boolean }>,
) => Promise<void> = promiseFunction(Effect.fn('cli.sentry.prepare-source-maps')(function* (
  outputDirectory: string,
  artifactDirectory: string,
  options: Readonly<{ retainSourceMaps?: boolean }> = {},
) {
  const entries = yield* portStep(() => readdir(outputDirectory, { recursive: true, withFileTypes: true }));
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const source = join(entry.parentPath, entry.name);
    const relativePath = relative(outputDirectory, source);
    if (!javascriptFile.test(entry.name) && !entry.name.endsWith('.map')) continue;
    const destination = join(artifactDirectory, relativePath);
    yield* portStep(() => mkdir(dirname(destination), { recursive: true }));
    if (entry.name.endsWith('.map') && options.retainSourceMaps !== true) yield* portStep(() => rename(source, destination));
    else yield* portStep(() => copyFile(source, destination));
  }
  const artifacts = (yield* portStep(() => readdir(artifactDirectory, { recursive: true, withFileTypes: true })))
    .filter(entry => entry.isFile());
  if (!artifacts.some(file => file.name.endsWith('.map'))) {
    return yield* Effect.fail(new Error('Sentry source maps are missing from the selected build'));
  }
  yield* runSentryCli(['sourcemap', 'inject', artifactDirectory], null, 'capture');
  for (const file of artifacts) {
    if (!javascriptFile.test(file.name) && !(options.retainSourceMaps && file.name.endsWith('.map'))) continue;
    const source = join(file.parentPath, file.name);
    const destination = join(outputDirectory, relative(artifactDirectory, source));
    yield* portStep(() => mkdir(dirname(destination), { recursive: true }));
    yield* portStep(() => copyFile(source, destination));
  }
}));

/** How long an upload waits for Sentry to process the artifacts; `@sentry/cli` 3 waited without a limit. */
const SOURCE_MAP_PROCESSING_SECONDS = 600;

/** Upload is an explicit release operation; errors stop publication. */
export const uploadSentrySourceMaps: (artifactDirectory: string, configuration: SentryUploadConfiguration) => Promise<void> = promiseFunction(
  (artifactDirectory: string, configuration: SentryUploadConfiguration) => runSentryCli([
    'sourcemap', 'upload', artifactDirectory, `--wait=${SOURCE_MAP_PROCESSING_SECONDS}`,
  ], configuration, 'inherit'),
);

type SentryReleaseOptions = Readonly<{ commit: string | null; deployedAt?: Date; keepExistingCommits?: boolean }>;

/** Associate a published version with its commits and deployment environment. */
export const recordSentryRelease: (
  configuration: SentryUploadConfiguration,
  version: string,
  environment: 'preview' | 'production',
  // Reconciliation names the actual source and original deployment time, independently of this checkout.
  options: SentryReleaseOptions,
) => Promise<void> = promiseFunction(Effect.fn('cli.sentry.record-release')(function* (
  configuration: SentryUploadConfiguration,
  version: string,
  environment: 'preview' | 'production',
  options: SentryReleaseOptions,
) {
  const { commit } = options;
  const deployedAt = options.deployedAt?.toISOString();
  const release = `${configuration.org}/${version}`;
  const run = (args: readonly string[]) => runSentryCli(args, configuration, 'inherit');
  const keepCommits = options.keepExistingCommits === true && (yield* runSentryCli(
    ['release', 'view', release, '--json'],
    configuration,
    'capture',
  ).pipe(
    Effect.as(true),
    // A release Sentry cannot show has no commits to keep, so they are set as for a new release.
    Effect.orElseSucceed(() => false),
  ));
  yield* run(['release', 'create', release, '--project', configuration.project]);
  if (commit === null) {
    console.warn(`Release ${version} was published from a dirty worktree; exact source commit association was omitted`);
  } else if (!keepCommits) {
    yield* run(['release', 'set-commits', release, '--commit', `1zumIQ/abyss-of-the-dao@${commit}`]);
  }
  yield* run(['release', 'finalize', release, ...(deployedAt === undefined ? [] : ['--released', deployedAt])]);
  yield* run(['release', 'deploy', release, environment, ...(deployedAt === undefined ? [] : ['--finished', deployedAt])]);
}));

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
