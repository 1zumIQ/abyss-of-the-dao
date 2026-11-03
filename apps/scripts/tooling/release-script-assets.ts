import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { parseCliOptions } from '@daoyuan/cli/parse';
import { readSentryUploadConfiguration, recordSentryRelease, SENTRY_SOURCE_MAPS_ENV, uploadSentrySourceMaps } from '@daoyuan/cli/sentry';
import { parseSentryDsn } from '@daoyuan/monitoring/sentry';
import pc from 'picocolors';
import {
  DEFAULT_SCRIPT_CDN_ORIGIN,
  DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN,
  DEFAULT_SCRIPT_PROD_APP_ORIGIN,
  WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV,
  type ScriptChannel,
} from './build-script-assets';
import {
  readReleaseEnvValues,
  releaseEnvFileHints,
  releaseEnvFiles,
  type ReleaseEnvValueResolution,
} from './release-env';
import {
  formatReleaseIntro,
  formatReleaseStep,
  formatReleaseSummary,
  formatReleaseTrustRoot,
} from './script-release-ui';

const execFileAsync = promisify(execFile);
const scriptsAppRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const root = path.resolve(scriptsAppRoot, '../..');
export const WORKSHOP_PUBLIC_SENTRY_DSN_ENV = 'NEXT_PUBLIC_SENTRY_DSN';

export type ReleaseScriptArgs = Readonly<{
  channel: ScriptChannel;
  canonicalOrigin: string;
  appOrigin: string;
  assetOrigin: string;
  allowDirty: boolean;
}>;

/** Release options before channel defaults; the legacy flags and the CLI operation both resolve through it. */
export type ScriptReleaseRequest = Readonly<{
  channel: ScriptChannel;
  canonicalOrigin?: string;
  appOrigin?: string;
  assetOrigin?: string;
  allowDirty?: boolean;
}>;

type RunPnpmResult = {
  stdout?: string;
  stderr?: string;
};

export type RunPnpm = (
  args: string[],
  env?: Record<string, string>,
) => Promise<RunPnpmResult | void>;

export type ScriptReleaseDependencies = {
  runPnpm?: RunPnpm;
  getGitStatus?: () => Promise<string>;
  getGitSha?: () => Promise<string>;
  readWorkshopDymodPublicKeyRegistry?: (
    channel: ScriptChannel,
  ) => ReleaseEnvValueResolution | undefined;
  readWorkshopPublicSentryDsn?: (
    channel: ScriptChannel,
  ) => ReleaseEnvValueResolution | undefined;
  now?: () => Date;
  log?: (message: string) => void;
  /** Environment for Sentry upload credentials; defaults to `process.env`. */
  environment?: Readonly<Record<string, string | undefined>>;
  /** Runs one named release step; the CLI operation records it, the legacy script just runs it. */
  runStep?: <T>(step: ReleaseStep, run: () => Promise<T>) => Promise<T>;
};

type ReleaseScriptAssetsOptions = ScriptReleaseDependencies & {
  argv?: string[];
};

export function resolveWorkshopDymodPublicKeyRegistry(
  channel: ScriptChannel,
  envFiles: readonly string[] = releaseEnvFiles(channel),
  environment: Readonly<Record<string, string | undefined>> = process.env,
): ReleaseEnvValueResolution | undefined {
  return readReleaseEnvValues(WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV, envFiles, environment)[0];
}

export function resolveWorkshopPublicSentryDsn(
  channel: ScriptChannel,
  envFiles: readonly string[] = releaseEnvFiles(channel),
  environment: Readonly<Record<string, string | undefined>> = process.env,
): ReleaseEnvValueResolution | undefined {
  const values = readReleaseEnvValues(WORKSHOP_PUBLIC_SENTRY_DSN_ENV, envFiles, environment);
  for (const entry of values) {
    if (parseSentryDsn(entry.value) === null) {
      throw new Error(`Invalid ${WORKSHOP_PUBLIC_SENTRY_DSN_ENV} in ${entry.source}`);
    }
  }
  const selected = values[0];
  if (selected !== undefined && values.some((entry) => entry.value !== selected.value)) {
    throw new Error(`Conflicting ${WORKSHOP_PUBLIC_SENTRY_DSN_ENV} values across Script and Workshop sources`);
  }
  return selected;
}

function requiredChannel(value: unknown): ScriptChannel {
  if (typeof value !== 'string') {
    throw new Error('Script release requires --channel prod|preview');
  }
  return parseChannel(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** Applies channel defaults: Production origins, the CDN asset origin, and a required Preview app origin. */
export function resolveScriptReleaseArgs(request: ScriptReleaseRequest): ReleaseScriptArgs {
  const channel = parseChannel(request.channel);
  const canonicalOrigin = request.canonicalOrigin ?? (channel === 'prod'
    ? DEFAULT_SCRIPT_PROD_APP_ORIGIN
    : DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN);
  const appOrigin = request.appOrigin ?? (channel === 'prod'
    ? DEFAULT_SCRIPT_PROD_APP_ORIGIN
    : undefined);
  if (!appOrigin) {
    throw new Error('Preview script release requires --app-origin');
  }
  return {
    channel,
    canonicalOrigin,
    assetOrigin: request.assetOrigin ?? DEFAULT_SCRIPT_CDN_ORIGIN,
    appOrigin,
    allowDirty: request.allowDirty === true,
  };
}

function parseArgs(argv: string[]): ReleaseScriptArgs {
  const options = parseCliOptions({
    name: 'release-script-assets',
    args: argv,
    options: [
      '--channel <channel>',
      '--canonical-origin <canonicalOrigin>',
      '--app-origin <appOrigin>',
      '--asset-origin <assetOrigin>',
      '--allow-dirty',
    ],
    unknownError: 'Unknown argument: %s',
  });
  return resolveScriptReleaseArgs({
    channel: requiredChannel(options.channel),
    canonicalOrigin: stringValue(options.canonicalOrigin),
    appOrigin: stringValue(options.appOrigin),
    assetOrigin: stringValue(options.assetOrigin),
    allowDirty: options.allowDirty === true,
  });
}

async function main(argv: string[]): Promise<void> {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return;
  }
  await releaseScriptAssets({ argv });
}

export const SCRIPT_RELEASE_STEPS = ['build:data', 'build:script', 'sentry:source-maps', 'publish:script', 'sentry:release'] as const;
export type ReleaseStep = 'build:data' | 'build:script' | 'sentry:source-maps' | 'publish:script' | 'sentry:release';

/** Remote state an operator must assume when the release stops at each step. */
const RELEASE_STEP_STATE: Readonly<Record<ReleaseStep, string>> = {
  'build:data': 'No remote change.',
  'build:script': 'No remote change.',
  'sentry:source-maps': 'Sentry may hold some source maps for this release; the CDN is unchanged.',
  'publish:script': 'The publish:script cause states which CDN objects were confirmed.',
  'sentry:release': 'The CDN release was published and verified; Sentry release tracking failed. Reconcile this release without republishing.',
};

export type ScriptReleaseResult = Readonly<{
  channel: ScriptChannel;
  releaseId: string;
  gitSha: string;
  completed: readonly ReleaseStep[];
  summary: Readonly<{
    canonicalOrigin: string;
    appOrigin: string;
    assetOrigin: string;
    trustRootSource: string;
    sentry: boolean;
  }>;
}>;

/** Legacy entry: parses `release:script:*` flags, then runs the release. */
export async function releaseScriptAssets({
  argv = process.argv.slice(2),
  ...dependencies
}: ReleaseScriptAssetsOptions = {}): Promise<ScriptReleaseResult> {
  return runScriptRelease(parseArgs(argv), dependencies);
}

export type ScriptReleasePlan = Readonly<{
  channel: ScriptChannel;
  canonicalOrigin: string;
  appOrigin: string;
  assetOrigin: string;
  steps: readonly ReleaseStep[];
  cleanTreeRequired: boolean;
  worktreeClean: boolean;
  trustRootSource: string | null;
  sentry: boolean;
  /** Conditions the release would stop on before its first build step. */
  blockers: readonly string[];
}>;

/** Reports what a release would run, without building, uploading or publishing. */
export async function planScriptRelease(
  args: ReleaseScriptArgs,
  {
    getGitStatus = defaultGitStatus,
    readWorkshopDymodPublicKeyRegistry = resolveWorkshopDymodPublicKeyRegistry,
    readWorkshopPublicSentryDsn = resolveWorkshopPublicSentryDsn,
    environment = process.env,
  }: ScriptReleaseDependencies = {},
): Promise<ScriptReleasePlan> {
  const blockers: string[] = [];
  const cleanTreeRequired = args.channel === 'prod' && !args.allowDirty;
  const worktreeClean = (await getGitStatus()).trim() === '';
  if (cleanTreeRequired && !worktreeClean) {
    blockers.push('Production script release requires a clean Git worktree before building.');
  }
  const trustRoot = readWorkshopDymodPublicKeyRegistry(args.channel);
  if (!trustRoot) {
    blockers.push(`Workshop controller public key registry is required: set ${WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV} or add it to ${releaseEnvFileHints(args.channel).join(' or ')}.`);
  }
  let sentry = false;
  try {
    sentry = readWorkshopPublicSentryDsn(args.channel) !== undefined;
    if (sentry) await readSentryUploadConfiguration(root, args.channel === 'prod' ? 'production' : 'preview', environment);
  } catch (error) {
    blockers.push(error instanceof Error ? error.message : String(error));
  }
  return {
    channel: args.channel,
    canonicalOrigin: args.canonicalOrigin,
    appOrigin: args.appOrigin,
    assetOrigin: args.assetOrigin,
    steps: SCRIPT_RELEASE_STEPS.filter((step) => sentry || !step.startsWith('sentry:')),
    cleanTreeRequired,
    worktreeClean,
    trustRootSource: trustRoot?.source ?? null,
    sentry,
    blockers,
  };
}

/** Builds and publishes one immutable Scripts release from resolved options. */
export async function runScriptRelease(args: ReleaseScriptArgs, {
  runPnpm = runPnpmCommand,
  getGitStatus = defaultGitStatus,
  getGitSha = defaultGitSha,
  readWorkshopDymodPublicKeyRegistry = resolveWorkshopDymodPublicKeyRegistry,
  readWorkshopPublicSentryDsn = resolveWorkshopPublicSentryDsn,
  now = () => new Date(),
  log = console.log,
  environment = process.env,
  runStep = (_step, run) => run(),
}: ScriptReleaseDependencies = {}): Promise<ScriptReleaseResult> {
  let sourceDirty: boolean | undefined;
  if (args.channel === 'prod' && !args.allowDirty) {
    const gitStatus = await getGitStatus();
    sourceDirty = gitStatus.trim() !== '';
    if (sourceDirty) {
      throw new Error(
        'Production script release requires a clean Git worktree before building. Use --allow-dirty to bypass.',
      );
    }
  }

  const gitSha = (await getGitSha()).trim();
  const publicKeyRegistry = readWorkshopDymodPublicKeyRegistry(args.channel);
  if (!publicKeyRegistry) {
    throw new Error(
      [
        `Workshop controller public key registry is required for ${args.channel} release builds.`,
        `Set ${WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV} or add it to`,
        releaseEnvFileHints(args.channel).join(' or '),
      ].join(' '),
    );
  }
  const sentryDsn = readWorkshopPublicSentryDsn(args.channel);
  const sentryUpload = sentryDsn === undefined ? undefined : await readSentryUploadConfiguration(
    root, args.channel === 'prod' ? 'production' : 'preview', environment,
  );
  if (sentryUpload !== undefined) sourceDirty ??= (await getGitStatus()).trim() !== '';
  const releaseId = createReleaseId(now(), gitSha);
  log(formatReleaseIntro({ channel: args.channel, releaseId }));
  log(formatReleaseTrustRoot(publicKeyRegistry.source));
  log('');
  const completed: ReleaseStep[] = [];
  let step: ReleaseStep = 'build:data';
  try {
    await runStep(step, () => runPnpmStep(runPnpm, ['build:data']));
    completed.push(step);
    log(formatReleaseStep(0));
    step = 'build:script';
    await runStep(step, () => runPnpmStep(runPnpm, [
      'build:script',
      '--channel',
      args.channel,
      '--canonical-origin',
      args.canonicalOrigin,
      '--asset-origin',
      args.assetOrigin,
      '--app-origin',
      args.appOrigin,
      '--release-id',
      releaseId,
      '--git-sha',
      gitSha,
    ], {
      [WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV]: publicKeyRegistry.value,
      [WORKSHOP_PUBLIC_SENTRY_DSN_ENV]: sentryDsn?.value ?? '',
      [SENTRY_SOURCE_MAPS_ENV]: sentryUpload === undefined ? 'false' : 'true',
    }));
    completed.push(step);
    log(formatReleaseStep(1));
    if (sentryUpload !== undefined) {
      step = 'sentry:source-maps';
      await runStep(step, () => uploadSentrySourceMaps(path.join(scriptsAppRoot, '.sentry-sourcemaps', args.channel), sentryUpload));
      completed.push(step);
    }
    const publishArgs = [
      'publish:script',
      '--channel',
      args.channel,
      '--asset-origin',
      args.assetOrigin,
    ];
    publishArgs.push('--app-origin', args.appOrigin);
    publishArgs.push('--release-id', releaseId, '--git-sha', gitSha);
    if (args.channel === 'prod' || args.allowDirty) {
      publishArgs.push('--allow-dirty');
    }
    step = 'publish:script';
    await runStep(step, () => runPnpmStep(runPnpm, publishArgs));
    completed.push(step);
    if (sentryUpload !== undefined) {
      step = 'sentry:release';
      await runStep(step, () => recordSentryRelease(sentryUpload, releaseId, args.channel === 'prod' ? 'production' : 'preview', {
        commit: sourceDirty ? null : gitSha,
      }));
      completed.push(step);
    }
  } catch (error) {
    throw new Error(
      `Script ${args.channel} release ${releaseId} failed at ${step}. `
      + `Completed: ${completed.length === 0 ? 'none' : completed.join(', ')}. ${RELEASE_STEP_STATE[step]}`,
      { cause: error },
    );
  }
  log(formatReleaseStep(2));
  log('');
  log(formatReleaseSummary({
    channel: args.channel,
    releaseId,
    appOrigin: args.appOrigin,
    assetOrigin: args.assetOrigin,
  }));
  return {
    channel: args.channel,
    releaseId,
    gitSha,
    completed,
    summary: {
      canonicalOrigin: args.canonicalOrigin,
      appOrigin: args.appOrigin,
      assetOrigin: args.assetOrigin,
      trustRootSource: publicKeyRegistry.source,
      sentry: sentryUpload !== undefined,
    },
  };
}

async function runPnpmCommand(
  args: string[],
  env?: Record<string, string>,
): Promise<RunPnpmResult> {
  return execFileAsync('pnpm', args, {
    cwd: root,
    env: env ? { ...process.env, ...env } : undefined,
  });
}

async function defaultGitSha(): Promise<string> {
  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: root });
  return stdout.trim();
}

async function defaultGitStatus(): Promise<string> {
  const { stdout } = await execFileAsync('git', ['status', '--porcelain'], { cwd: root });
  return stdout;
}

async function runPnpmStep(
  runPnpm: RunPnpm,
  args: string[],
  env?: Record<string, string>,
): Promise<void> {
  const result = await runPnpm(args, env);
  const stderr = result?.stderr;
  if (stderr) {
    process.stderr.write(stderr);
  }
}

function parseChannel(value: string): ScriptChannel {
  if (value === 'prod' || value === 'preview') {
    return value;
  }
  throw new Error(`Invalid channel: ${value}`);
}

function createReleaseId(date: Date, gitSha: string): string {
  const timestamp = date.toISOString().replace(/\.\d{3}Z$/, '').replace(/[-:T]/g, '');
  return `${timestamp}-${gitSha.slice(0, 7)}`;
}

function printHelp(): void {
  console.log(`${pc.bold('Usage:')}
  pnpm release:script:prod
  pnpm release:script:preview --app-origin <preview-url> [--canonical-origin <url>]
`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
