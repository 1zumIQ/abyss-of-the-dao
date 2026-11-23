import { setTimeout as sleep } from 'node:timers/promises';

import { blocked, failed } from '@daoyuan/cli/operation';
import { resolveCloudflareBuildsApiToken } from '@daoyuan/cli/target';

import { defineOperation } from '../../kernel/operation';
import { workerAccount } from './account';
import { matchCandidate, observeDeployment, readRecentBuilds, type CandidateMatch, type DeploymentObservation, type RecentBuilds } from './active-deployment';
import { deployWaitContract } from './contract';

const MAX_TIMEOUT_SECONDS = 3_300;
/** Build outcomes after which no version built from the candidate will deploy. */
const FAILED_OUTCOMES = new Set(['fail', 'cancelled', 'terminated']);
/** How long after a candidate build stops its version may still be linked to it. */
const SETTLE_MS = 60_000;

type Observed = Readonly<{ observation: DeploymentObservation; recent: RecentBuilds; match: CandidateMatch }>;
type Outcome = 'active' | 'build-failed' | 'build-skipped' | 'unattributed' | 'replaced' | 'timeout' | 'interrupted';

/**
 * The outcome once further observations cannot change it, else null. A
 * candidate build that succeeded settles the wait only when a deployment
 * created since then serves none of the candidate: before that deployment the
 * build may have only uploaded its version, and a partial share may still be
 * rolling out.
 */
function settled({ observation, match }: Observed, required: number, now: number): Outcome | null {
  if (match.candidatePercentage >= required) return 'active';
  const build = match.candidateBuild;
  if (build?.outcome == null) return null;
  if (FAILED_OUTCOMES.has(build.outcome)) return 'build-failed';
  if (build.outcome === 'skipped') return 'build-skipped';
  if (build.outcome !== 'success' || match.candidatePercentage > 0) return null;
  const deployedAfterBuild = Date.parse(observation.deployment?.createdOn ?? '') >= Date.parse(build.createdOn ?? '');
  const linkSettled = now - Date.parse(build.stoppedOn ?? '') >= SETTLE_MS;
  if (!deployedAfterBuild || !linkSettled) return null;
  return match.unmappedPercentage > 0 ? 'unattributed' : 'replaced';
}

function describeBuild(match: CandidateMatch): string {
  const build = match.candidateBuild;
  return build ? `Workers Build ${build.buildId} ${build.outcome ?? build.status ?? 'queued'}` : 'no Workers Build among the newest 20';
}

/**
 * Polls the provider until versions built from the candidate serve the
 * required traffic or nothing left to observe can change that: its newest
 * build failed or was skipped, or a deployment made after its build serves
 * none of it. Otherwise it ends at the timeout. Never builds or deploys. Each
 * observation is logged; a wait that does not pass reports the last observed
 * state with `deploy status` for the same Worker as its debug command.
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
    // Without Builds no version can be attributed, so the wait could only time out.
    if (!recent.available && recent.forbidden) throw blocked(recent.reason, { missing: ['DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN'] });
    observations += 1;
    const match = matchCandidate(observation, commit, recent);
    context.log.info(`${workerName}: ${commit} serves ${match.candidatePercentage}% of traffic`
      + `${match.unmappedPercentage ? `, ${match.unmappedPercentage}% has no source commit` : ''}; ${describeBuild(match)}`);
    return { observation, recent, match };
  };

  let last = await context.steps.run('observe', observe);
  let outcome: Outcome = 'timeout';
  for (;;) {
    const settledOutcome = settled(last, required, Date.now());
    if (settledOutcome) {
      outcome = settledOutcome;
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
  const build = last.match.candidateBuild;
  const deployment = last.observation.deployment;
  const reasons: Record<Exclude<Outcome, 'active'>, string> = {
    'build-failed': `Workers Build ${build?.buildId} for ${commit} ended ${build?.outcome}`,
    'build-skipped': `Workers Build ${build?.buildId} skipped ${commit}, so ${workerName} deploys no version built from it`,
    unattributed: `Workers Build ${build?.buildId} for ${commit} succeeded, but deployment ${deployment?.id}, made after it, serves `
      + `${last.match.unmappedPercentage}% from versions no Workers Build is linked to, so their commit is unknown; `
      + 'the build log\'s "Current Version ID" names the version it deployed',
    replaced: `Deployment ${deployment?.id}, made after Workers Build ${build?.buildId} for ${commit}, serves ${last.match.otherCommits.join(', ')}`,
    timeout: `${commit} serves ${last.match.candidatePercentage}% of ${workerName} traffic after ${Math.round(data.waitedMs / 1_000)} s; required ${required}%`
      + (last.match.otherCommits.length ? ` (active: ${last.match.otherCommits.join(', ')})` : '')
      + (last.match.unmappedPercentage ? ` (${last.match.unmappedPercentage}% without a source commit)` : '')
      + `; ${describeBuild(last.match)}`,
    interrupted: 'The wait was cancelled before the candidate became active',
  };
  const reason = reasons[outcome];
  const artifactPath = await context.artifacts.writeJson(`${context.subject.name}-last-observation.json`, data);
  // A recorded failed step carries the debug command; the result keeps the last observation.
  await context.steps.run('evaluate', () => Promise.reject(failed(reason)), { debug }).catch(() => undefined);
  return { status: 'failed', reason, artifactPath, data };
});
