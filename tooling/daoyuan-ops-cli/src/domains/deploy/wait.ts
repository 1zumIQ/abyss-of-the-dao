import { setTimeout as sleep } from 'node:timers/promises';

import { failed } from '@daoyuan/cli/operation';
import { resolveCloudflareBuildsApiToken } from '@daoyuan/cli/target';

import { defineOperation } from '../../kernel/operation';
import { workerAccount } from './account';
import { matchCandidate, observeDeployment, readRecentBuilds, type CandidateMatch, type DeploymentObservation, type RecentBuilds } from './active-deployment';
import { deployWaitContract } from './contract';

const MAX_TIMEOUT_SECONDS = 3_300;

type Observed = Readonly<{ observation: DeploymentObservation; recent: RecentBuilds; match: CandidateMatch }>;

/**
 * Polls the provider until versions built from the candidate serve the
 * required traffic, its newest build fails, or the time runs out. Never
 * builds or deploys. A failed or timed-out wait reports the last observed
 * state and `deploy status` for the same Worker as its debug command.
 */
export default defineOperation(deployWaitContract, async (input, context) => {
  const { target, commit } = input;
  const workerName = context.subject.worker.workers[target]!;
  const required = Number(input.traffic);
  const timeoutMs = Math.min(Number(input.timeout), MAX_TIMEOUT_SECONDS) * 1_000;
  const intervalMs = Math.max(Number(input.interval), 1) * 1_000;
  const credentials = await context.steps.run('read-account', () => workerAccount(context, target));
  const buildsApiToken = await context.steps.run('read-builds-token', () => resolveCloudflareBuildsApiToken(context.repositoryRoot, context.environment));
  const request = { credentials, buildsApiToken, signal: context.signal };
  const debug = { operation: 'deploy.status', input: { target, worker: context.subject.name } };
  const started = Date.now();
  let observations = 0;

  const observe = async (): Promise<Observed> => {
    const observation = await observeDeployment(workerName, request);
    const recent = await readRecentBuilds(workerName, request);
    observations += 1;
    return { observation, recent, match: matchCandidate(observation, commit, recent) };
  };

  let last = await context.steps.run('observe', observe);
  let outcome: 'active' | 'build-failed' | 'timeout' | 'interrupted' = 'timeout';
  for (;;) {
    if (last.match.candidatePercentage >= required) {
      outcome = 'active';
      break;
    }
    if (last.match.failedBuild) {
      outcome = 'build-failed';
      break;
    }
    if (Date.now() - started + intervalMs > timeoutMs) break;
    try {
      await sleep(intervalMs, undefined, { signal: context.signal });
    } catch {
      outcome = 'interrupted';
      break;
    }
    last = await observe();
  }

  const data = {
    target,
    worker: workerName,
    commit,
    requiredTraffic: required,
    outcome,
    observations,
    waitedMs: Date.now() - started,
    match: last.match,
    lastObservation: last.observation,
    recentBuilds: last.recent.available ? last.recent.builds.slice(0, 5) : last.recent,
  };
  if (outcome === 'active') {
    context.steps.skip('evaluate', `${last.match.candidatePercentage}% of traffic serves ${commit}`);
    return { status: 'passed', data };
  }
  const reasons = {
    'build-failed': `Workers Build ${last.match.failedBuild?.buildId} for ${commit} ended ${last.match.failedBuild?.outcome}`,
    timeout: `${commit} serves ${last.match.candidatePercentage}% of ${workerName} traffic after ${Math.round(data.waitedMs / 1_000)} s; required ${required}%`
      + (last.match.otherCommits.length ? ` (active: ${last.match.otherCommits.join(', ')})` : '')
      + (last.match.unmappedPercentage ? ` (${last.match.unmappedPercentage}% without a source commit)` : ''),
    interrupted: 'The wait was cancelled before the candidate became active',
  } as const;
  const reason = reasons[outcome];
  const artifactPath = await context.artifacts.writeJson(`${context.subject.name}-last-observation.json`, data);
  // A recorded failed step carries the debug command; the result keeps the last observation.
  await context.steps.run('evaluate', () => Promise.reject(failed(reason)), { debug }).catch(() => undefined);
  return { status: 'failed', reason, artifactPath, data };
});
