import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { readSentryUploadConfiguration, recordSentryRelease, SENTRY_SOURCE_MAPS_ENV, uploadSentrySourceMaps } from '@daoyuan/cli/sentry';
import { previewOrigin } from '@daoyuan/cli/target';
import { parseSentryDsn } from '@daoyuan/monitoring/sentry';
import {
  DEFAULT_SCRIPT_PROD_APP_ORIGIN,
  WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV,
} from '../build/build-script-assets';
import { DEFAULT_SCRIPT_CDN_ORIGIN } from '../cdn/script-cdn-delivery';
import {
  readReleaseEnvValues,
  releaseEnvFileHints,
  releaseEnvFiles,
  type ReleaseEnvValueResolution,
} from '../env/release-env';
import {
  createScriptReleaseId,
  parseScriptChannel,
  scriptDeploymentTarget,
  type ScriptChannel,
} from './script-release-manifest';
import type { PublishScriptAssetsOptions } from './publish-script-assets';
import {
  formatReleaseIntro,
  formatReleaseStep,
  formatReleaseSummary,
  formatReleaseTrustRoot,
} from './script-release-ui';

const scriptsAppRoot = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const root = path.resolve(scriptsAppRoot, '../..');
export const WORKSHOP_PUBLIC_SENTRY_DSN_ENV = 'NEXT_PUBLIC_SENTRY_DSN';

export type ReleaseScriptArgs = Readonly<{
  channel: ScriptChannel;
  canonicalOrigin: string;
  appOrigin: string;
  assetOrigin: string;
  allowDirty: boolean;
}>;

/** Release options before channel defaults, as the CLI operation passes them. */
export type ScriptReleaseRequest = Pick<ReleaseScriptArgs, 'channel'>
  & Partial<Omit<ReleaseScriptArgs, 'channel'>>;

export type ScriptReleaseDependencies = {
  runPnpm: (args: string[], env?: Record<string, string>) => Promise<void>;
  /** Publishes the built package; the CLI operation binds its environment and log. */
  publishAssets: (options: PublishScriptAssetsOptions) => Promise<void>;
  getGitStatus: () => Promise<string>;
  getGitSha: () => Promise<string>;
  readWorkshopDymodPublicKeyRegistry: (
    channel: ScriptChannel,
  ) => ReleaseEnvValueResolution | undefined;
  readWorkshopPublicSentryDsn: (
    channel: ScriptChannel,
  ) => ReleaseEnvValueResolution | undefined;
  now?: () => Date;
  log: (message: string) => void;
  /** Environment for Sentry upload credentials. */
  environment: Readonly<Record<string, string | undefined>>;
  /** Runs one named release step; the CLI operation records it. */
  runStep?: <T>(step: ReleaseStep, run: () => Promise<T>) => Promise<T>;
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

/** Applies channel defaults: Production origins, the CDN asset origin, and a required Preview app origin. */
export function resolveScriptReleaseArgs(request: ScriptReleaseRequest): ReleaseScriptArgs {
  const channel = parseScriptChannel(request.channel);
  const canonicalOrigin = request.canonicalOrigin ?? (channel === 'prod'
    ? DEFAULT_SCRIPT_PROD_APP_ORIGIN
    : previewOrigin());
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

const SCRIPT_RELEASE_STEPS = ['build:data', 'build:script', 'sentry:source-maps', 'publish:script', 'sentry:release'] as const;
type ReleaseStep = (typeof SCRIPT_RELEASE_STEPS)[number];

/** Remote state an operator must assume when the release stops at each step. */
const RELEASE_STEP_STATE: Readonly<Record<ReleaseStep, string>> = {
  'build:data': 'No remote change.',
  'build:script': 'No remote change.',
  'sentry:source-maps': 'Sentry may hold some source maps for this release; the CDN is unchanged.',
  'publish:script': 'The publish cause states which CDN objects were confirmed.',
  'sentry:release': 'The CDN release was published and verified; Sentry release tracking failed. Reconcile this release without republishing.',
};

type ReleaseOrigins = Pick<ReleaseScriptArgs, 'canonicalOrigin' | 'appOrigin' | 'assetOrigin'>;

export type ScriptReleaseResult = Pick<ReleaseScriptArgs, 'channel'> & Readonly<{
  releaseId: string;
  gitSha: string;
  completed: readonly ReleaseStep[];
  summary: ReleaseOrigins & Readonly<{ trustRootSource: string; sentry: boolean }>;
}>;

export type ScriptReleasePlan = Pick<ReleaseScriptArgs, 'channel'> & ReleaseOrigins & Readonly<{
  steps: readonly ReleaseStep[];
  cleanTreeRequired: boolean;
  worktreeClean: boolean;
  trustRootSource: string | null;
  sentry: boolean;
  /** Conditions the release would stop on before its first build step. */
  blockers: readonly string[];
}>;

/** Production releases build a committed tree unless the operator overrides it. */
function requiresCleanTree(args: ReleaseScriptArgs): boolean {
  return args.channel === 'prod' && !args.allowDirty;
}

async function readWorktreeClean(getGitStatus: ScriptReleaseDependencies['getGitStatus']): Promise<boolean> {
  return (await getGitStatus()).trim() === '';
}

function requireCleanTree(args: ReleaseScriptArgs, worktreeClean: boolean): void {
  if (requiresCleanTree(args) && !worktreeClean) {
    throw new Error('Production script release requires a clean Git worktree before building.');
  }
}

function requireTrustRoot(
  channel: ScriptChannel,
  readRegistry: ScriptReleaseDependencies['readWorkshopDymodPublicKeyRegistry'],
): ReleaseEnvValueResolution {
  const registry = readRegistry(channel);
  if (!registry) {
    throw new Error(
      [
        `Workshop controller public key registry is required for ${channel} release builds.`,
        `Set ${WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_ENV} or add it to`,
        releaseEnvFileHints(channel).join(' or '),
      ].join(' '),
    );
  }
  return registry;
}

function readSentryUpload(channel: ScriptChannel, environment: ScriptReleaseDependencies['environment']) {
  return readSentryUploadConfiguration(root, scriptDeploymentTarget(channel), environment);
}

/** Reports what a release would run, without building, uploading or publishing. */
export async function planScriptRelease(
  args: ReleaseScriptArgs,
  {
    getGitStatus,
    readWorkshopDymodPublicKeyRegistry,
    readWorkshopPublicSentryDsn,
    environment,
  }: Pick<
    ScriptReleaseDependencies,
    'getGitStatus' | 'readWorkshopDymodPublicKeyRegistry' | 'readWorkshopPublicSentryDsn' | 'environment'
  >,
): Promise<ScriptReleasePlan> {
  const blockers: string[] = [];
  const attempt = async <T>(precondition: () => T | Promise<T>): Promise<T | undefined> => {
    try {
      return await precondition();
    } catch (error) {
      blockers.push(error instanceof Error ? error.message : String(error));
      return undefined;
    }
  };
  const worktreeClean = await readWorktreeClean(getGitStatus);
  await attempt(() => requireCleanTree(args, worktreeClean));
  const trustRoot = await attempt(() => requireTrustRoot(args.channel, readWorkshopDymodPublicKeyRegistry));
  const sentry = await attempt(() => readWorkshopPublicSentryDsn(args.channel)) !== undefined;
  if (sentry) await attempt(() => readSentryUpload(args.channel, environment));
  return {
    channel: args.channel,
    canonicalOrigin: args.canonicalOrigin,
    appOrigin: args.appOrigin,
    assetOrigin: args.assetOrigin,
    steps: SCRIPT_RELEASE_STEPS.filter((step) => sentry || !step.startsWith('sentry:')),
    cleanTreeRequired: requiresCleanTree(args),
    worktreeClean,
    trustRootSource: trustRoot?.source ?? null,
    sentry,
    blockers,
  };
}

/** Builds and publishes one immutable Scripts release from resolved options. */
export async function runScriptRelease(args: ReleaseScriptArgs, {
  runPnpm,
  publishAssets,
  getGitStatus,
  getGitSha,
  readWorkshopDymodPublicKeyRegistry,
  readWorkshopPublicSentryDsn,
  now = () => new Date(),
  log,
  environment,
  runStep = (_step, run) => run(),
}: ScriptReleaseDependencies): Promise<ScriptReleaseResult> {
  let worktreeClean: boolean | undefined;
  if (requiresCleanTree(args)) {
    worktreeClean = await readWorktreeClean(getGitStatus);
    requireCleanTree(args, worktreeClean);
  }

  const gitSha = (await getGitSha()).trim();
  const publicKeyRegistry = requireTrustRoot(args.channel, readWorkshopDymodPublicKeyRegistry);
  const sentryDsn = readWorkshopPublicSentryDsn(args.channel);
  const sentryUpload = sentryDsn === undefined ? undefined : await readSentryUpload(args.channel, environment);
  if (sentryUpload !== undefined) worktreeClean ??= await readWorktreeClean(getGitStatus);
  const releaseId = createScriptReleaseId(now(), gitSha);
  log(formatReleaseIntro({ channel: args.channel, releaseId }));
  log(formatReleaseTrustRoot(publicKeyRegistry.source));
  log('');
  const completed: ReleaseStep[] = [];
  let step: ReleaseStep = 'build:data';
  try {
    await runStep(step, () => runPnpm(['build:data']));
    completed.push(step);
    log(formatReleaseStep(0));
    step = 'build:script';
    await runStep(step, () => runPnpm([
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
    step = 'publish:script';
    await runStep(step, () => publishAssets({
      channel: args.channel,
      assetOrigin: args.assetOrigin,
      appOrigin: args.appOrigin,
      releaseId,
      gitSha,
      // Production cleanliness was checked before the build, which dirties the tree.
      allowDirty: args.channel === 'prod' || args.allowDirty,
      dryRun: false,
    }));
    completed.push(step);
    if (sentryUpload !== undefined) {
      step = 'sentry:release';
      await runStep(step, () => recordSentryRelease(sentryUpload, releaseId, scriptDeploymentTarget(args.channel), {
        commit: worktreeClean ? gitSha : null,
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
