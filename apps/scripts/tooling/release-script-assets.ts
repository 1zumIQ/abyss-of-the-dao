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

type ReleaseScriptArgs = {
  channel: ScriptChannel;
  canonicalOrigin: string;
  appOrigin: string;
  assetOrigin: string;
  allowDirty: boolean;
};

type RunPnpmResult = {
  stdout?: string;
  stderr?: string;
};

type RunPnpm = (
  args: string[],
  env?: Record<string, string>,
) => Promise<RunPnpmResult | void>;

type ReleaseScriptAssetsOptions = {
  argv?: string[];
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
};

export function resolveWorkshopDymodPublicKeyRegistry(
  channel: ScriptChannel,
  envFiles: readonly string[] = releaseEnvFiles(channel),
): ReleaseEnvValueResolution | undefined {
  return readReleaseEnvValues(WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV, envFiles)[0];
}

export function resolveWorkshopPublicSentryDsn(
  channel: ScriptChannel,
  envFiles: readonly string[] = releaseEnvFiles(channel),
): ReleaseEnvValueResolution | undefined {
  const values = readReleaseEnvValues(WORKSHOP_PUBLIC_SENTRY_DSN_ENV, envFiles);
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

function stringValue(
  value: unknown,
  fallback: string | undefined,
): string | undefined {
  return typeof value === 'string' ? value : fallback;
}

function parseArgs(argv: string[]): ReleaseScriptArgs {
  if (argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    process.exit(0);
  }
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
  const channel = requiredChannel(options.channel);
  const canonicalOrigin = stringValue(
    options.canonicalOrigin,
    channel === 'prod'
      ? DEFAULT_SCRIPT_PROD_APP_ORIGIN
      : DEFAULT_SCRIPT_PREVIEW_APP_ORIGIN,
  );
  const appOrigin = stringValue(options.appOrigin, channel === 'prod'
    ? DEFAULT_SCRIPT_PROD_APP_ORIGIN
    : undefined);
  if (!appOrigin) {
    throw new Error('Preview script release requires --app-origin');
  }

  return {
    channel,
    canonicalOrigin: canonicalOrigin!,
    assetOrigin: stringValue(options.assetOrigin, DEFAULT_SCRIPT_CDN_ORIGIN)!,
    appOrigin,
    allowDirty: options.allowDirty === true,
  };
}

async function main(): Promise<void> {
  await releaseScriptAssets();
}

type ReleaseStep = 'build:data' | 'build:script' | 'sentry:source-maps' | 'publish:script' | 'sentry:release';

/** Remote state an operator must assume when the release stops at each step. */
const RELEASE_STEP_STATE: Readonly<Record<ReleaseStep, string>> = {
  'build:data': 'No remote change.',
  'build:script': 'No remote change.',
  'sentry:source-maps': 'Sentry may hold some source maps for this release; the CDN is unchanged.',
  'publish:script': 'The publish:script cause states which CDN objects were confirmed.',
  'sentry:release': 'The CDN release was published and verified; Sentry release tracking failed. Reconcile this release without republishing.',
};

export async function releaseScriptAssets({
  argv = process.argv.slice(2),
  runPnpm = runPnpmCommand,
  getGitStatus = defaultGitStatus,
  getGitSha = defaultGitSha,
  readWorkshopDymodPublicKeyRegistry = resolveWorkshopDymodPublicKeyRegistry,
  readWorkshopPublicSentryDsn = resolveWorkshopPublicSentryDsn,
  now = () => new Date(),
  log = console.log,
}: ReleaseScriptAssetsOptions = {}): Promise<void> {
  const args = parseArgs(argv);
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
    root, args.channel === 'prod' ? 'production' : 'preview',
  );
  if (sentryUpload !== undefined) sourceDirty ??= (await getGitStatus()).trim() !== '';
  const releaseId = createReleaseId(now(), gitSha);
  log(formatReleaseIntro({ channel: args.channel, releaseId }));
  log(formatReleaseTrustRoot(publicKeyRegistry.source));
  log('');
  const completed: ReleaseStep[] = [];
  let step: ReleaseStep = 'build:data';
  try {
    await runPnpmStep(runPnpm, ['build:data']);
    completed.push(step);
    log(formatReleaseStep(0));
    step = 'build:script';
    await runPnpmStep(runPnpm, [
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
    });
    completed.push(step);
    log(formatReleaseStep(1));
    if (sentryUpload !== undefined) {
      step = 'sentry:source-maps';
      await uploadSentrySourceMaps(path.join(scriptsAppRoot, '.sentry-sourcemaps', args.channel), sentryUpload);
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
    await runPnpmStep(runPnpm, publishArgs);
    completed.push(step);
    if (sentryUpload !== undefined) {
      step = 'sentry:release';
      await recordSentryRelease(sentryUpload, releaseId, args.channel === 'prod' ? 'production' : 'preview', {
        commit: sourceDirty ? null : gitSha,
      });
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
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
