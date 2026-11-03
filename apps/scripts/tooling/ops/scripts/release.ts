import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { defineOperation, failed, type OperationContext } from '@daoyuan/cli/operation';
import { scriptsReleaseContract } from '@daoyuan/ops-cli/contracts/scripts';

import { readScriptsToolingEnv } from '../../env/load-env';
import { releaseEnvFiles } from '../../env/release-env';
import { publishScriptAssets } from '../../release/publish-script-assets';
import {
  planScriptRelease,
  resolveScriptReleaseArgs,
  resolveWorkshopDymodPublicKeyRegistry,
  resolveWorkshopPublicSentryDsn,
  runScriptRelease,
  type ScriptReleaseDependencies,
} from '../../release/release-script-assets';

const execFileAsync = promisify(execFile);
const maxBuffer = 64 * 1024 * 1024;

/** Release dependencies bound to the operation's repository, environment and deadline. */
export function scriptReleaseDependencies(context: OperationContext): ScriptReleaseDependencies {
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
      if (stderr) context.log.warn(stderr);
      return {};
    },
    publishAssets: (options) => publishScriptAssets({
      ...options,
      outputRoot: context.workspaceRoot,
      // The Scripts env files may hold CLOUDFLARE_ZONE_ID and Wrangler credentials.
      environment: readScriptsToolingEnv(context.environment, { projectRoot: context.workspaceRoot }),
      log: (message) => context.log.info(message),
    }),
    getGitStatus: () => git(['status', '--porcelain']),
    getGitSha: async () => (await git(['rev-parse', 'HEAD'])).trim(),
    readWorkshopDymodPublicKeyRegistry: (channel) => (
      resolveWorkshopDymodPublicKeyRegistry(channel, releaseEnvFiles(channel), context.environment)
    ),
    readWorkshopPublicSentryDsn: (channel) => (
      resolveWorkshopPublicSentryDsn(channel, releaseEnvFiles(channel), context.environment)
    ),
    log: (message) => context.log.info(message),
    environment: context.environment,
    runStep: (step, run) => context.steps.run(step, run),
  };
}

export default defineOperation(scriptsReleaseContract, async (input, context) => {
  const args = await context.steps.run('resolve-release', async () => {
    try {
      return resolveScriptReleaseArgs({ channel: input.channel, appOrigin: input.appOrigin });
    } catch (error) {
      throw failed((error as Error).message, { missing: input.appOrigin ? [] : ['app-origin'] });
    }
  });
  const dependencies = scriptReleaseDependencies(context);
  if (!input.apply) {
    const plan = await context.steps.run('plan-release', () => planScriptRelease(args, dependencies));
    context.steps.skip('apply-release', 'Dry run: pass --apply to build and publish');
    return { status: 'passed', data: { applied: false, ready: plan.blockers.length === 0, ...plan } };
  }
  const result = await runScriptRelease(args, dependencies);
  return { status: 'passed', data: { applied: true, ...result } };
});
