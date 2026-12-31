import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';

import { blocked, failed } from '@daoyuan/cli/operation';
import { resolveCloudflareBuildsApiToken } from '@daoyuan/cli/target';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { defineOperation } from '../../kernel/operation';
import { workerAccount } from './account';
import { matchCandidate, observeDeployment, readRecentBuilds, RECENT_BUILDS, type CandidateMatch, type DeploymentObservation, type RecentBuilds } from './active-deployment';
import { DEPLOY_WAIT_MAX_SECONDS, deployWaitContract } from './contract';
import { compareWatchedSources, type SourceComparison, type WatchPaths } from './watch-paths';
import { step } from '../../kernel/step';

/** Build outcomes after which no version built from the candidate will deploy. */
const FAILED_OUTCOMES = new Set(['fail', 'cancelled', 'terminated']);
/** How long after a candidate build stops its version may still be linked to it. */
const SETTLE_MS = 60_000;

/**
 * Whether the active versions already have the candidate's watched sources,
 * or why that is unknown; null while a candidate build decides instead.
 */
type Sources = Readonly<{ unchanged: true; served: readonly string[] }> | Readonly<{ unchanged: false; reason: string }> | null;
type Observed = Readonly<{ observation: DeploymentObservation; recent: RecentBuilds; match: CandidateMatch; sources: Sources }>;
type Outcome = 'active' | 'unchanged' | 'build-failed' | 'build-skipped' | 'unattributed' | 'replaced' | 'timeout' | 'interrupted';

/**
 * The outcome once further observations cannot change it, else null. A
 * candidate build that succeeded settles the wait only when a deployment
 * created since then serves none of the candidate: before that deployment the
 * build may have only uploaded its version, and a partial share may still be
 * rolling out.
 */
function settled({ observation, match, sources }: Observed, required: number, now: number): Outcome | null {
  if (match.candidatePercentage >= required) return 'active';
  if (sources?.unchanged) return 'unchanged';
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
  return build ? `Workers Build ${build.buildId} ${build.outcome ?? build.status ?? 'queued'}` : `no Workers Build among the newest ${RECENT_BUILDS}`;
}

/**
 * Polls the provider until versions built from the candidate serve the
 * required traffic, or until no build of it is needed: every active version
 * comes from an ancestor whose watched sources the candidate leaves as they
 * are. It fails once nothing left to observe can change that: the candidate's
 * newest build failed or was skipped, or a deployment made after that build
 * serves none of it. Otherwise it ends at the timeout. Never builds, deploys
 * or fetches. Each observation is logged; a wait that does not pass reports
 * the last observed state with `deploy status` for the same Worker as its
 * debug command.
 */
export default defineOperation(deployWaitContract, Effect.fn('ops-cli.deploy.wait')(function* (input, context) {
  const { target, commit } = input;
  const workerName = context.subject.worker.workers[target]!;
  const required = Number(input.traffic);
  const timeoutMs = Math.min(Number(input.timeout), DEPLOY_WAIT_MAX_SECONDS) * 1_000;
  const intervalMs = Math.max(Number(input.interval), 1) * 1_000;
  const credentials = yield* step(context, 'read-account', workerAccount(context, target));
  const buildsApiToken = yield* step(context, 'read-builds-token', portStep(() => resolveCloudflareBuildsApiToken(context.repositoryRoot, context.environment)));
  const request = { credentials, buildsApiToken, signal: context.signal };
  const debug = { operation: 'deploy.status', input: { target, worker: context.subject.name } };
  // Read the operation's clock without its signal, so an interrupted wait still reports its duration.
  const started = yield* Clock.currentTimeMillis;
  let observations = 0;
  const candidate = commit.toLowerCase();
  // Each served commit is compared once: neither it nor the candidate changes during the wait.
  const comparisons = new Map<string, SourceComparison>();
  const compare = Effect.fn('ops-cli.deploy.compare')(function* (served: string, watchPaths: WatchPaths) {
    const key = `${served}\0${JSON.stringify(watchPaths)}`;
    const known = comparisons.get(key);
    if (known) return known;
    const comparison = yield* compareWatchedSources(context.repositoryRoot, served, candidate, watchPaths, context.signal);
    comparisons.set(key, comparison);
    return comparison;
  });
  const compareSources = Effect.fn('ops-cli.deploy.compare-sources')(function* ({ deployment }: DeploymentObservation, match: CandidateMatch): Effect.fn.Return<Sources, unknown> {
    if (match.candidateBuild || match.candidatePercentage > 0 || !deployment?.versions.length) return null;
    const served = new Set<string>();
    for (const { source } of deployment.versions) {
      if (!source.available || source.build.commit === null || !source.build.watchPaths) return null;
      const comparison = yield* compare(source.build.commit, source.build.watchPaths);
      if (!comparison.known) return { unchanged: false, reason: comparison.reason };
      if (comparison.watchedChanges.length) {
        return { unchanged: false, reason: `${commit} changes ${comparison.watchedChanges.length} watched files since ${source.build.commit}, such as ${comparison.watchedChanges[0]}` };
      }
      served.add(source.build.commit);
    }
    return { unchanged: true, served: [...served] };
  });

  const observe = Effect.fn('ops-cli.deploy.observe')(function* (): Effect.fn.Return<Observed, unknown> {
    const observation = yield* observeDeployment(workerName, request);
    const recent = yield* readRecentBuilds(workerName, request);
    // Without Builds no version can be attributed, so the wait could only time out.
    if (!recent.available && recent.forbidden) return yield* Effect.fail(blocked(recent.reason, { missing: ['DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN'] }));
    observations += 1;
    const match = matchCandidate(observation, commit, recent);
    const sources = yield* compareSources(observation, match);
    context.log.info(`${workerName}: ${commit} serves ${match.candidatePercentage}% of traffic`
      + `${match.unmappedPercentage ? `, ${match.unmappedPercentage}% has no source commit` : ''}; ${describeBuild(match)}`
      + (sources ? `; ${sources.unchanged ? `its watched sources match the served ${sources.served.join(', ')}` : sources.reason}` : ''));
    return { observation, recent, match, sources };
  });

  let last = yield* step(context, 'observe', observe());
  // The pause between observations ends early on the operation's signal; an
  // observation the signal aborts fails the operation, as a failed fetch does.
  const signalled = Effect.callback<void>((resume) => {
    if (context.signal.aborted) {
      resume(Effect.void);
      return;
    }
    const onAbort = () => { resume(Effect.void); };
    context.signal.addEventListener('abort', onAbort, { once: true });
    return Effect.sync(() => { context.signal.removeEventListener('abort', onAbort); });
  });
  const pause = Effect.raceFirst(Effect.as(Effect.sleep(intervalMs), 'elapsed' as const), Effect.as(signalled, 'signalled' as const));
  // Observe again every interval until the outcome is settled, the next
  // observation would start after the timeout, or the signal ends the pause.
  const outcome = yield* Effect.gen(function* () {
    for (;;) {
      const at = yield* Clock.currentTimeMillis;
      const settledOutcome = settled(last, required, at);
      if (settledOutcome) return settledOutcome;
      if (at - started + intervalMs > timeoutMs) return 'timeout' as const;
      if ((yield* pause) === 'signalled') return 'interrupted' as const;
      last = yield* observe();
    }
  }).pipe(Effect.withSpan('ops-cli.deploy.wait'));
  const finished = yield* Clock.currentTimeMillis;

  const data = {
    target,
    worker: workerName,
    commit,
    requiredTraffic: required,
    outcome,
    observations,
    waitedMs: finished - started,
    match: last.match,
    sources: last.sources,
    lastObservation: last.observation,
    recentBuilds: last.recent.available ? last.recent.builds.slice(0, 5) : last.recent,
  };
  if (outcome === 'active' || outcome === 'unchanged') {
    context.steps.skip('evaluate', last.sources?.unchanged
      ? `${commit} changes no file in the build watch paths of ${last.sources.served.join(', ')}, which ${workerName} serves`
      : `${last.match.candidatePercentage}% of traffic serves ${commit}`);
    return { status: 'passed', data };
  }
  const build = last.match.candidateBuild;
  const deployment = last.observation.deployment;
  const reasons: Record<Exclude<Outcome, 'active' | 'unchanged'>, string> = {
    'build-failed': `Workers Build ${build?.buildId} for ${commit} ended ${build?.outcome}`,
    'build-skipped': `Workers Build ${build?.buildId} skipped ${commit}, so ${workerName} deploys no version built from it`,
    unattributed: `Workers Build ${build?.buildId} for ${commit} succeeded, but deployment ${deployment?.id}, made after it, serves `
      + `${last.match.unmappedPercentage}% from versions no Workers Build is linked to, so their commit is unknown; `
      + 'the build log\'s "Current Version ID" names the version it deployed',
    replaced: `Deployment ${deployment?.id}, made after Workers Build ${build?.buildId} for ${commit}, serves ${last.match.otherCommits.join(', ')}`,
    timeout: `${commit} serves ${last.match.candidatePercentage}% of ${workerName} traffic after ${Math.round(data.waitedMs / 1_000)} s; required ${required}%`
      + (last.match.otherCommits.length ? ` (active: ${last.match.otherCommits.join(', ')})` : '')
      + (last.match.unmappedPercentage ? ` (${last.match.unmappedPercentage}% without a source commit)` : '')
      + `; ${describeBuild(last.match)}`
      + (last.sources && !last.sources.unchanged ? `; ${last.sources.reason}` : ''),
    interrupted: 'The wait was cancelled before the candidate became active',
  };
  const reason = reasons[outcome];
  const artifactPath = yield* awaitPort(context.artifacts.writeJson(`${context.subject.name}-last-observation.json`, data));
  // A recorded failed step carries the debug command; the result keeps the last observation.
  yield* step(context, 'evaluate', Effect.fail(failed(reason)), { debug }).pipe(
    // This failure is what the line records as the evaluate step on purpose; the operation returns the same reason as its failed result next.
    Effect.ignore,
  );
  return { status: 'failed', reason, artifactPath, data };
}));
