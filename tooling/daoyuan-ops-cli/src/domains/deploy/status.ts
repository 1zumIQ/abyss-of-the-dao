import { relative } from 'node:path';

import { formatCliFailure } from '@daoyuan/cli/failure';
import { resolveCloudflareBuildsApiToken } from '@daoyuan/cli/target';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { workerAccount } from './account';
import { observeDeployment, readRecentBuilds } from './active-deployment';
import { deriveWatchPaths, watchPathDrift } from './build-inputs';
import { deployStatusContract } from './contract';
import { step } from '../../kernel/step';

/**
 * What the Worker serves now. The newest build is reported beside the
 * active versions, never in place of them: a successful build can be inactive.
 * `watchPaths` compares the trigger of the build behind the active version
 * with the paths the Worker's dependencies need: `extra` includes start
 * builds that deploy nothing new; `unwatched` inputs and `excluded` rules
 * miss changes it would deploy.
 */
export default defineOperation(deployStatusContract, Effect.fn('ops-cli.deploy.status')(function* ({ target }, context) {
  // Targets without a Worker for `target` are skipped before the run.
  const workerName = context.subject.worker.workers[target]!;
  const credentials = yield* step(context, 'read-account', workerAccount(context, target));
  const buildsApiToken = yield* step(context, 'read-builds-token', portStep(() => resolveCloudflareBuildsApiToken(context.repositoryRoot, context.environment)));
  const request = { credentials, buildsApiToken, signal: context.signal };
  const observation = yield* step(context, 'read-active-deployment', observeDeployment(workerName, request));
  const recent = yield* step(context, 'read-recent-builds', readRecentBuilds(workerName, request));
  const activeVersions = new Set(observation.deployment?.versions.map((version) => version.versionId) ?? []);
  const activeBuilds = new Set(observation.deployment?.versions.flatMap((version) => (
    version.source.available ? [version.source.build.buildId] : []
  )) ?? []);
  const latest = recent.available ? recent.builds[0] ?? null : null;
  const trigger = observation.deployment?.versions.flatMap(({ source }) => (
    source.available && source.build.watchPaths ? [source.build.watchPaths] : []
  ))[0] ?? null;
  const watchPaths = yield* step(context, 'derive-watch-paths', deriveWatchPaths(
    context.repositoryRoot,
    relative(context.repositoryRoot, context.workspaceRoot),
  ).pipe(
    Effect.map((expected) => ({
      available: true as const,
      expected: expected.includes,
      trigger: trigger && { ...trigger, ...watchPathDrift(expected, trigger) },
    })),
    Effect.catch((error) => Effect.succeed({
      available: false as const,
      reason: `the Worker's build inputs could not be derived: ${formatCliFailure(error, 'unknown error')}`,
    })),
  ));
  return {
    status: 'passed',
    data: {
      target,
      ...observation,
      activeVersionIds: [...activeVersions],
      watchPaths,
      latestBuild: recent.available
        ? (latest && { ...latest, active: activeBuilds.has(latest.buildId) })
        : { available: false, reason: recent.reason },
    },
  };
}));
