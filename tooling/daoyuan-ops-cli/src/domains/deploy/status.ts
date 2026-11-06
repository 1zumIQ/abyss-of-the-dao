import { resolveCloudflareBuildsApiToken } from '@daoyuan/cli/target';

import { defineOperation } from '../../kernel/operation';
import { workerAccount } from './account';
import { observeDeployment, readRecentBuilds } from './active-deployment';
import { deployStatusContract } from './contract';

/**
 * What the Worker serves now. The newest build is reported beside the
 * active versions, never in place of them: a successful build can be inactive.
 */
export default defineOperation(deployStatusContract, async ({ target }, context) => {
  // Targets without a Worker for `target` are skipped before the run.
  const workerName = context.subject.worker.workers[target]!;
  const credentials = await context.steps.run('read-account', () => workerAccount(context, target));
  const buildsApiToken = await context.steps.run('read-builds-token', () => resolveCloudflareBuildsApiToken(context.repositoryRoot, context.environment));
  const request = { credentials, buildsApiToken, signal: context.signal };
  const observation = await context.steps.run('read-active-deployment', () => observeDeployment(workerName, request));
  const recent = await context.steps.run('read-recent-builds', () => readRecentBuilds(workerName, request));
  const activeVersions = new Set(observation.deployment?.versions.map((version) => version.versionId) ?? []);
  const activeBuilds = new Set(observation.deployment?.versions.flatMap((version) => (
    version.source.available ? [version.source.build.buildId] : []
  )) ?? []);
  const latest = recent.available ? recent.builds[0] ?? null : null;
  return {
    status: 'passed',
    data: {
      target,
      ...observation,
      activeVersionIds: [...activeVersions],
      latestBuild: recent.available
        ? (latest && { ...latest, active: activeBuilds.has(latest.buildId) })
        : { available: false, reason: recent.reason },
    },
  };
});
