import { execFileSync, spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import * as Effect from 'effect/Effect';
import { getPath } from 'sentry';
import * as z from 'zod';

import { awaitCommand } from '@daoyuan/cli/command';
import { readOptionalEnvironmentFile, type Target } from '@daoyuan/cli/target';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

export const SENTRY_SOURCE_MAPS_ENV = 'DAOYUAN_SENTRY_SOURCE_MAPS';

/** The private staging directory of a build's source maps and release metadata. */
export function sentryArtifactDirectory(projectRoot: string): string {
  return join(projectRoot, '.sentry-sourcemaps');
}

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
    const directory = sentryArtifactDirectory(projectRoot);
    yield* portStep(() => mkdir(directory, { recursive: true }));
    yield* portStep(() => writeFile(join(directory, 'release.json'), `${JSON.stringify(metadata)}\n`));
  }),
);

function readBuildId(projectRoot: string): Effect.Effect<string, unknown> {
  return portStep(() => readFile(join(projectRoot, 'dist/server/BUILD_ID'), 'utf8')).pipe(Effect.map((text) => text.trim()));
}

export const readSentryBuildMetadata: (projectRoot: string) => Promise<z.infer<typeof buildMetadataSchema>> = promiseFunction(
  Effect.fn('cli.sentry.read-build-metadata')(function* (projectRoot: string) {
    const text = yield* portStep(() => readFile(join(sentryArtifactDirectory(projectRoot), 'release.json'), 'utf8'));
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
  target: Target,
  environment?: Readonly<Record<string, string | undefined>>,
) => Promise<SentryUploadConfiguration> = promiseFunction(Effect.fn('cli.sentry.read-upload-configuration')(function* (
  monorepoRoot: string,
  target: Target,
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const authToken = environment.SENTRY_AUTH_TOKEN
    ?? (yield* readOptionalEnvironmentFile(join(monorepoRoot, '.env.sentry-build-plugin')))?.SENTRY_AUTH_TOKEN;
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

/** The end of a captured command's output kept for its failure. */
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
 * `'inherit'` streams the CLI's output to this process. A function receives
 * what a failed command printed, which stays out of the error: it can quote
 * Sentry's answer.
 */
const runSentryCli = Effect.fn('cli.sentry.run-cli')(function* (
  args: readonly string[],
  configuration: SentryUploadConfiguration | null,
  output: 'inherit' | ((printed: string) => void),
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
  yield* awaitCommand(child, `sentry ${args.slice(0, 2).join(' ')}`).pipe(
    Effect.tapError(() => Effect.sync(() => { if (output !== 'inherit') output(printed); })),
  );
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
  yield* runSentryCli(['sourcemap', 'inject', artifactDirectory], null, (printed) => { process.stderr.write(printed); });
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
  environment: Target,
  // Reconciliation names the actual source and original deployment time, independently of this checkout.
  options: SentryReleaseOptions,
) => Promise<void> = promiseFunction(Effect.fn('cli.sentry.record-release')(function* (
  configuration: SentryUploadConfiguration,
  version: string,
  environment: Target,
  options: SentryReleaseOptions,
) {
  const { commit } = options;
  const deployedAt = options.deployedAt?.toISOString();
  const release = `${configuration.org}/${version}`;
  const run = (args: readonly string[]) => runSentryCli(args, configuration, 'inherit');
  let refusal = '';
  const keepCommits = options.keepExistingCommits === true && (yield* runSentryCli(
    ['release', 'view', release, '--json'],
    configuration,
    (printed) => { refusal = printed; },
  ).pipe(
    Effect.as(true),
    // The CLI exits alike for every HTTP status, so only its text tells a missing release, which has
    // no commits to keep, from a refused or unavailable Sentry.
    Effect.catch((error) => {
      if (refusal.includes('404 Not Found')) return Effect.succeed(false);
      process.stderr.write(refusal);
      return Effect.fail(error);
    }),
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
