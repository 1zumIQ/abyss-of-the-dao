import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

import { blocked } from '@daoyuan/cli/operation';
import { requireCloudflareZoneId } from '@daoyuan/cli/target';
import { createCloudflareWafSyncDependencies } from '@daoyuan/cloudflare-waf/sync';
import { readWranglerAuthToken } from '@daoyuan/cloudflare-waf/waf-client';
import type { ProvisionContext, ReleaseContext, ScriptsProvision } from '@daoyuan/app-manifest/provisions';

import { buildScriptAssets, getScriptOutputPaths } from '../build/build-script-assets';
import { DEFAULT_SCRIPT_CDN_ORIGIN } from '../cdn/script-cdn-delivery';
import { syncScriptCdnCacheRules } from '../cdn/sync-script-cdn-cache';
import { readScriptsToolingEnv, scriptsToolingEnvMode } from '../env/load-env';
import { releaseEnvFiles } from '../env/release-env';
import { publishScriptAssets } from './publish-script-assets';
import {
  planScriptRelease,
  resolveScriptReleaseArgs,
  resolveWorkshopDymodPublicKeyRegistry,
  resolveWorkshopPublicSentryDsn,
  runScriptRelease,
  type ReleaseScriptArgs,
  type ScriptReleaseDependencies,
} from './release-script-assets';

const execFileAsync = promisify(execFile);
const maxBuffer = 64 * 1024 * 1024;

/** The Scripts env files may hold CLOUDFLARE_ZONE_ID and Wrangler credentials. */
function toolingEnvironment(context: ProvisionContext) {
  return readScriptsToolingEnv(context.environment, { projectRoot: context.workspaceRoot });
}

/** Release dependencies bound to the repository, environment and deadline. */
function scriptReleaseDependencies(context: ReleaseContext): ScriptReleaseDependencies {
  const git = async (args: string[]) => (await execFileAsync('git', args, {
    cwd: context.repositoryRoot, signal: context.signal, maxBuffer,
  })).stdout;
  return {
    async runPnpm(args, env) {
      const { stderr } = await execFileAsync('pnpm', args, {
        cwd: context.repositoryRoot,
        env: { ...context.environment, ...env } as NodeJS.ProcessEnv,
        signal: context.signal,
        maxBuffer,
      });
      if (stderr) context.log(stderr);
    },
    publishAssets: (options) => publishScriptAssets({
      ...options,
      outputRoot: context.workspaceRoot,
      environment: toolingEnvironment(context),
      log: context.log,
    }),
    getGitStatus: () => git(['status', '--porcelain']),
    getGitSha: async () => (await git(['rev-parse', 'HEAD'])).trim(),
    readWorkshopDymodPublicKeyRegistry: (channel) => (
      resolveWorkshopDymodPublicKeyRegistry(channel, releaseEnvFiles(channel), context.environment)
    ),
    readWorkshopPublicSentryDsn: (channel) => (
      resolveWorkshopPublicSentryDsn(channel, releaseEnvFiles(channel), context.environment)
    ),
    log: context.log,
    environment: context.environment,
    runStep: (step, run) => context.runStep(step, run),
  };
}

/** Scripts CDN builds, releases and Cache Rules, for the `scripts` commands. */
export const scripts = {
  async build(channel, context) {
    const manifest = await buildScriptAssets({
      outputRoot: context.workspaceRoot,
      channel,
      environment: readScriptsToolingEnv(context.environment, {
        mode: scriptsToolingEnvMode(channel),
        projectRoot: context.workspaceRoot,
      }),
    });
    return {
      manifest,
      outputDirectory: path.relative(context.repositoryRoot, getScriptOutputPaths(context.workspaceRoot, channel).channelRoot),
    };
  },
  // A dry run uploads nothing; it reports the objects a publish or promotion would write.
  publish: (request, context) => publishScriptAssets({
    ...request,
    outputRoot: context.workspaceRoot,
    environment: toolingEnvironment(context),
    log: context.log,
  }),
  resolveRelease: ({ channel, appOrigin }) => resolveScriptReleaseArgs({ channel, appOrigin }),
  planRelease: (release, context) => planScriptRelease(release, scriptReleaseDependencies(context)),
  runRelease: (release, context) => runScriptRelease(release, scriptReleaseDependencies(context)),
  async cacheRulesAccess(zoneId, context) {
    // The legacy script loads the Scripts env files; CLOUDFLARE_ZONE_ID may live there.
    const environment = toolingEnvironment(context);
    const zone = requireCloudflareZoneId(zoneId, environment);
    try {
      return { zoneId: zone, token: await readWranglerAuthToken('@daoyuan/scripts', environment) };
    } catch (cause) {
      throw blocked('Cloudflare authentication is unavailable: run wrangler login or set CLOUDFLARE_API_TOKEN', {
        missing: ['CLOUDFLARE_API_TOKEN'],
        cause,
      });
    }
  },
  syncCacheRules: ({ apply, zoneId, token }, context) => syncScriptCdnCacheRules(
    apply,
    DEFAULT_SCRIPT_CDN_ORIGIN,
    {
      ...createCloudflareWafSyncDependencies(zoneId, '@daoyuan/scripts', Promise.resolve(token)),
      log: context.log,
    },
  ),
} satisfies ScriptsProvision<ReleaseScriptArgs>;
