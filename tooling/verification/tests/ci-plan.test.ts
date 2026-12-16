import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  checkManifest,
  planCache,
  previousResults,
  promotedResults,
  verificationBudgetMs,
  verificationSummary,
  type TurboTask,
} from '../ci-plan/cache.ts';
import { dryRunGroups, fullRunners, fullWorkloads, remainingWork, requestedTasks, selectedWorkloads, turboArgs } from '../ci-plan/full.ts';
import { wikiSuites } from '../../../e2e/fixtures/wiki-suites';
import {
  checkPlanLimits,
  defaultWeight,
  integrityChecks,
  missedTasks,
  planShards,
  planStages,
  requiresCompletePlan,
  shardDepth,
  type MissedTask,
  type PlanDryRunTask,
} from '../ci-plan/plan.ts';

const stage = fc.constantFrom(...planStages);
const missedArb = fc.uniqueArray(
  fc.record({ taskId: fc.stringMatching(/^@daoyuan\/[a-z]{1,6}#[a-z:]{1,8}$/u), stage, weight: fc.integer({ min: 0, max: 400 }) }),
  { selector: ({ taskId }) => taskId, maxLength: 60 },
);
const limitsArb = fc.record({ targetWeight: fc.integer({ min: 1, max: 500 }), maxShards: fc.integer({ min: 1, max: 12 }) });
const loadOf = (shard: Readonly<Record<string, readonly string[]>>, weights: ReadonlyMap<string, number>) => (
  [...shard.static, ...shard.test].reduce((sum, taskId) => sum + weights.get(taskId)!, 0)
);

function dryRunTask(taskId: string, overrides: Partial<PlanDryRunTask> = {}): PlanDryRunTask {
  return { taskId, command: 'run', dependencies: [], dependents: [], cache: { status: 'MISS' }, ...overrides };
}

describe('Check workflow plan', () => {
  it('keeps a documentation change out of the browser matrix even on a cold cache', () => {
    expect(requiresCompletePlan(['docs/operations/ci.md'], {})).toBe(false);
    expect(selectedWorkloads(new Set(['@daoyuan/verification#test:repo-docs']))).toEqual([]);
  });

  it('limits shared jobs to affected targets and keeps the Preview build', () => {
    const affected = new Set([
      '@daoyuan/ui#test:e2e', '@daoyuan/e2e#test:wiki-pages', '@daoyuan/wiki#test:built-cache',
    ]);
    const jobs = fullRunners(selectedWorkloads(affected));
    expect(jobs.flatMap((job) => job.tasks).sort()).toEqual([
      '@daoyuan/ui#test:e2e', 'test:built-cache', 'test:wiki-pages',
    ]);
    expect(jobs.find((job) => job.preview)?.tasks).toEqual(['test:built-cache']);
  });

  it('resolves a bare build target per package before checking the cache', () => {
    const builds = [dryRunTask('wiki#build'), dryRunTask('workshop#build')];
    expect(requestedTasks(['build'], builds, new Set(['workshop#build']))).toEqual([builds[1]]);
  });

  it('expands coverage for an explicit full run or a change to the planner itself', () => {
    expect(requiresCompletePlan([], { FULL_LABEL: 'true' })).toBe(true);
    expect(requiresCompletePlan([], { TURBO_FORCE: 'true' })).toBe(true);
    expect(requiresCompletePlan(['tooling/verification/ci-plan/full.ts'], {})).toBe(true);
  });

  describe('signed artifact verification', () => {
    // A signed PUT from Turbo 2.11.14 with a team slug and a fixture key.
    const artifact = Buffer.from(
      'KLUv/QBYdQMAMgUTGoC3OsBmf4UvNCBEhBkAmgtJB98VltBcUC4FNivNCawEGKvp6SbHEg4+hK+wBxI3IlIoyeL7zTH12479d2b71W2spkOhBiTYAbIoKQwA6A78zwAKwOYA2G4DlAOQHGAAra6gAIazOIQiFCM=',
      'base64',
    );
    const headers = { 'x-artifact-tag': 'WSDCf9xQgyLjvUnCt1GyqNMdpMVOpCXqwcA92J5HKgQ=', 'content-length': String(artifact.length) };
    const env = {
      TURBO_API: 'https://cache.example', TURBO_TEAM: 'daoyuan-ci', TURBO_TOKEN: 'reader',
      TURBO_REMOTE_CACHE_SIGNATURE_KEY: '0123456789abcdef0123456789abcdef', TURBO_CACHE: 'local:rw,remote:r',
    };
    const task: TurboTask = {
      ...dryRunTask('e2e#test:wiki-pages'), hash: '7e80fc666fd1a47e',
      resolvedTaskDefinition: { cache: true }, cache: { status: 'HIT', source: 'REMOTE' },
    };
    const signed = () => Promise.resolve(new Response(artifact, { headers }));

    // A cancelled aggregate saves no PR results, so each hit stands on its own bytes.
    it('schedules remote hits without a valid signature over the exact task and artifact, naming why', async () => {
      const check = async (response: Response, target = task, changes = {}) => {
        const [result] = await planCache({ ...env, ...changes }, [], () => Promise.resolve(response)).verifyHits([target]);
        return [missedTasks('test', [result], {}).length, result.verdict];
      };
      expect(await check(new Response(artifact, { headers }))).toEqual([0, 'signed']);
      expect(await check(new Response(artifact, { headers }), { ...task, hash: '7e80fc666fd1a47f' }))
        .toEqual([1, 'invalid-signature']);
      expect(await check(new Response(artifact.map(byte => byte ^ 1), { headers }))).toEqual([1, 'invalid-signature']);
      expect(await check(new Response(artifact.subarray(1), { headers }))).toEqual([1, 'download-error']);
      expect(await check(new Response(artifact))).toEqual([1, 'download-error']);
      expect(await check(new Response(null, { status: 404 }))).toEqual([1, 'expired']);
      expect(await check(new Response(null, { status: 503 }))).toEqual([1, 'download-error']);
      expect(await check(new Response(artifact, { headers }), { ...task, cache: { status: 'MISS' } })).toEqual([1, 'absent']);
      expect(await check(new Response(artifact, { headers }), task, { TURBO_FORCE: 'true' })).toEqual([1, 'forced']);
      expect(await check(new Response(artifact, { headers }), task, { TURBO_REMOTE_CACHE_SIGNATURE_KEY: '' }))
        .toEqual([1, 'unverifiable']);
    });

    it('bounds each batch by its own budget, so a late batch still verifies', async () => {
      const hang = (_: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason), { once: true });
      });
      let request: typeof fetch = hang;
      const cache = planCache(env, [], (url, init) => request(url, init), 50);
      const [stalled] = await cache.verifyHits([task], 'Fast test');
      expect(stalled.verdict).toBe('budget');
      expect(stalled.cache.status).toBe('MISS');
      // Starts after the first batch's budget has run out.
      request = signed;
      const [late] = await cache.verifyHits([task], 'Full Wiki fixtures');
      expect(late.verdict).toBe('signed');
      const [first, second] = cache.reports();
      expect(first).toMatchObject({ label: 'Fast test', counts: { budget: 1 }, leftMs: 0 });
      expect(second).toMatchObject({ label: 'Full Wiki fixtures', counts: { signed: 1 } });
      expect(second.leftMs).toBeGreaterThan(0);
    });

    it('reports verdicts per batch and the cache access without credentials or endpoints', async () => {
      const cache = planCache(env, [], signed);
      await cache.verifyHits([task, { ...task, taskId: 'e2e#test:wiki-fixtures', cache: { status: 'MISS' } }], 'Full Wiki pages');
      const summary = verificationSummary(cache.reports(), env).join('\n');
      expect(summary).toContain('Cache access: shared read-only (`local:rw,remote:r`)');
      expect(summary).toMatch(/\| signed \| absent \|/u);
      expect(summary).toMatch(/\| Full Wiki pages \| [\d.]+ \| 1 \| 1 \| [\d.]+ \|/u);
      for (const secret of [env.TURBO_API, env.TURBO_TOKEN, env.TURBO_REMOTE_CACHE_SIGNATURE_KEY, task.hash]) {
        expect(summary).not.toContain(secret);
      }
      expect(verificationSummary(cache.reports(), { ...env, TURBO_CACHE: 'local:rw,remote:rw' }).join('\n'))
        .toContain('Cache access: remote read/write');
    });
  });

  describe('signed results of earlier runs of the same PR', () => {
    const native = {
      GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/42/merge', DAOYUAN_CI_TOOLCHAIN: 'linux-x64',
      PR_RESULTS_KEY: 'pr-checks-v2-Linux-X64-42-120-1', TURBO_REMOTE_CACHE_SIGNATURE_KEY: 'a'.repeat(32),
    };
    // A current-base candidate runs on dev-cf and names the PR it verified.
    const candidate = {
      ...native, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/dev-cf',
      PR_RESULTS_REF: 'refs/pull/42/merge', PR_RESULTS_KEY: 'pr-checks-v2-Linux-X64-42-130-1',
    };
    const wiki: TurboTask = {
      ...dryRunTask('e2e#test:wiki-pages'), hash: '7e80fc666fd1a47e', resolvedTaskDefinition: { cache: true },
    };
    const remote = { ...wiki, cache: { status: 'HIT', source: 'REMOTE' } };
    const changed = { ...wiki, hash: '7e80fc666fd1a47f' };
    const produce = async (env: NodeJS.ProcessEnv) => {
      const run = planCache(env);
      await run.verifyHits([wiki]);
      return { key: env.PR_RESULTS_KEY!, tags: run.candidate() };
    };
    const consume = async (env: NodeJS.ProcessEnv, previous: { key: string; tags: string }[], tasks = [wiki, changed]) => (
      (await planCache(env, previous).verifyHits(tasks)).map((task) => [task.hash, task.verdict, task.cache.run]));

    it('reuses only matching tasks from a successful plan on the same PR, attempt key and toolchain', async () => {
      const draft = await produce(native);
      const ready = { ...native, PR_RESULTS_KEY: 'pr-checks-v2-Linux-X64-42-121-1' };
      const hits = async (changes = {}, previous = [draft]) => (await consume({ ...ready, ...changes }, previous,
        [remote, { ...remote, hash: changed.hash }])).filter(([, verdict]) => verdict === 'pr').map(([hash]) => hash);
      expect(await hits()).toEqual([wiki.hash]);
      expect(await hits({}, [{ ...draft, tags: draft.tags.slice(1) }])).toEqual([]);
      expect(await hits({}, [{ ...draft, key: 'pr-checks-v2-Linux-X64-42-120-2' }])).toEqual([]);
      for (const change of [
        { GITHUB_REF: 'refs/pull/43/merge' }, { GITHUB_EVENT_NAME: 'push' }, { DAOYUAN_CI_TOOLCHAIN: 'linux-arm64' },
        { TURBO_FORCE: 'true' }, { TURBO_REMOTE_CACHE_SIGNATURE_KEY: 'b'.repeat(32) },
      ]) expect(await hits(change)).toEqual([]);
      // The PR's own namespace no longer has the entry: run it again.
      expect(await consume(ready, [draft], [wiki])).toEqual([[wiki.hash, 'absent', undefined]]);
    });

    it("lets a candidate reuse the PR's and an earlier candidate's results without their Turbo entries", async () => {
      const draft = await produce(native);
      expect(await consume(candidate, [draft])).toEqual([
        [wiki.hash, 'recorded', draft.key], [changed.hash, 'absent', undefined],
      ]);
      const earlier = await produce({ ...candidate, PR_RESULTS_KEY: 'pr-checks-v2-Linux-X64-42-125-1' });
      expect(await consume(candidate, [earlier])).toEqual([
        [wiki.hash, 'recorded', earlier.key], [changed.hash, 'absent', undefined],
      ]);
      // A shared entry can still be restored, so the result counts as a full PR hit.
      expect(await consume(candidate, [draft], [remote])).toEqual([[wiki.hash, 'pr', draft.key]]);
      // The candidate records every checked task again under its own key.
      const next = planCache(candidate, [draft]);
      await next.verifyHits([wiki, changed]);
      expect(next.candidate().split(' ')).toHaveLength(2);
    });

    it("never lets a candidate reuse another PR's, a tampered or a forced result", async () => {
      const draft = await produce(native);
      const other = await produce({ ...native, GITHUB_REF: 'refs/pull/43/merge', PR_RESULTS_KEY: 'pr-checks-v2-Linux-X64-43-120-1' });
      const none = [[wiki.hash, 'absent', undefined], [changed.hash, 'absent', undefined]];
      expect(await consume(candidate, [other])).toEqual(none);
      expect(await consume(candidate, [{ ...other, key: draft.key }])).toEqual(none);
      expect(await consume(candidate, [{ ...draft, tags: draft.tags.replace(/^./u, (c) => (c === '0' ? '1' : '0')) }]))
        .toEqual(none);
      for (const change of [
        { PR_RESULTS_REF: 'refs/pull/43/merge' }, { PR_RESULTS_REF: 'refs/heads/dev-cf' }, { PR_RESULTS_REF: '' },
        { DAOYUAN_CI_TOOLCHAIN: 'linux-arm64' }, { TURBO_REMOTE_CACHE_SIGNATURE_KEY: 'b'.repeat(32) },
      ]) expect(await consume({ ...candidate, ...change }, [draft])).toEqual(none);
      expect((await consume({ ...candidate, TURBO_FORCE: 'true' }, [draft])).map(([, verdict]) => verdict))
        .toEqual(['forced', 'forced']);
    });

    it('reads only result files of this PR, and nothing that is missing', () => {
      const root = mkdtempSync(path.join(tmpdir(), 'pr-results-'));
      try {
        const save = (name: string, tags?: string) => {
          mkdirSync(path.join(root, 'pr-results', name), { recursive: true });
          if (tags !== undefined) writeFileSync(path.join(root, 'pr-results', name, 'pr-checks'), tags);
        };
        save('pr-checks-v2-Linux-X64-42-120-1', 'pr tags\n');
        save('pr-checks-v2-Linux-X64-42-125-2', 'candidate tags\n');
        save('pr-checks-v2-Linux-X64-43-126-1', 'other PR');
        save('pr-checks-v2-Linux-X64-42-127-1');
        save('pr-checks-v2-Linux-X64-42-128-1x', 'malformed key');
        const results = { ...candidate, PR_PREVIOUS_RESULTS: path.join(root, 'pr-results') };
        expect(previousResults(results)).toEqual([
          { key: 'pr-checks-v2-Linux-X64-42-120-1', tags: 'pr tags\n' },
          { key: 'pr-checks-v2-Linux-X64-42-125-2', tags: 'candidate tags\n' },
        ]);
        expect(previousResults({ ...results, PR_RESULTS_REF: '' })).toEqual([]);
        expect(previousResults({ ...results, PR_PREVIOUS_RESULTS: path.join(root, 'missing') })).toEqual([]);
        writeFileSync(path.join(root, 'pr-checks'), 'restored tags');
        const restored = { ...native, RUNNER_TEMP: root, PR_PREVIOUS_KEY: 'pr-checks-v2-Linux-X64-42-119-1' };
        expect(previousResults(restored)).toEqual([{ key: restored.PR_PREVIOUS_KEY, tags: 'restored tags' }]);
        expect(previousResults({ ...restored, PR_PREVIOUS_KEY: 'pr-checks-v2-Linux-X64-43-119-1' })).toEqual([]);
        expect(previousResults({ ...restored, PR_PREVIOUS_RESULTS: results.PR_PREVIOUS_RESULTS })).toHaveLength(1);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });

  describe('results that a merged PR passed on its merged tree', () => {
    const toolchain = '"Ubuntu 24.04.5 LTS"/X64/v24.24.0/11.29.1';
    const pr = {
      GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/42/merge', GITHUB_RUN_ID: '120',
      DAOYUAN_CI_TOOLCHAIN: toolchain,
    };
    const candidate = { ...pr, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/dev-cf', PR_RESULTS_REF: 'refs/pull/42/merge' };
    const merge = 'a'.repeat(40);
    const wiki: TurboTask = {
      ...dryRunTask('@daoyuan/e2e#test:wiki-pages'), hash: '7e80fc666fd1a47e',
      resolvedTaskDefinition: { cache: true, outputs: [] },
    };
    const build: TurboTask = { ...wiki, taskId: '@daoyuan/wiki#build', resolvedTaskDefinition: { cache: true, outputs: ['.next/**'] } };
    const records = (entries: unknown) => {
      const root = mkdtempSync(path.join(tmpdir(), 'promoted-'));
      const file = path.join(root, 'promoted.json');
      writeFileSync(file, typeof entries === 'string' ? entries : JSON.stringify({ version: 1, entries }));
      return { file, cleanup: () => rmSync(root, { recursive: true, force: true }) };
    };
    const now = Date.parse('2026-12-14T08:00:00Z');
    const hoursAgo = (hours: number) => now / 1000 - hours * 3600;
    const entry = (tasks: unknown[], changes = {}) => ({ pr: 41, merge, toolchain, tasks, promotedAt: hoursAgo(1), ...changes });
    const read = (env: NodeJS.ProcessEnv, file: string) => promotedResults({ ...env, PR_PROMOTED_RESULTS: file }, now);
    const verdicts = async (env: NodeJS.ProcessEnv, tasks: TurboTask[], file: string) => (
      await planCache(env, [], fetch, verificationBudgetMs, read(env, file))
        .verifyHits(tasks)).map((task) => [task.verdict, task.cache.status, task.cache.run]);

    it('skips an output-free task whose exact hash a merged PR passed, only in PR runs and candidates', async () => {
      const { file, cleanup } = records([entry([[wiki.taskId, wiki.hash], [build.taskId, build.hash]])]);
      try {
        const promoted = ['promoted', 'HIT', `#41 ${merge}`];
        expect(await verdicts(pr, [wiki, { ...wiki, hash: '7e80fc666fd1a47f' }], file))
          .toEqual([promoted, ['absent', 'MISS', undefined]]);
        expect(await verdicts(candidate, [wiki], file)).toEqual([promoted]);
        // Builds restore outputs that a recorded pass cannot supply.
        expect(await verdicts(pr, [build], file)).toEqual([['absent', 'MISS', undefined]]);
        for (const env of [
          { ...pr, GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/dev-cf' },
          { ...pr, GITHUB_EVENT_NAME: 'schedule', GITHUB_REF: 'refs/heads/dev-cf' },
          { ...pr, DAOYUAN_CI_TOOLCHAIN: '"Ubuntu 26.04 LTS"/X64/v24.24.0/11.29.1' },
        ]) expect(await verdicts(env, [wiki], file)).toEqual([['absent', 'MISS', undefined]]);
        expect(await verdicts({ ...pr, TURBO_FORCE: 'true' }, [wiki], file)).toEqual([['forced', 'MISS', undefined]]);
      } finally {
        cleanup();
      }
    });

    it("lists only tasks the run executed, leaving promoted and the PR's earlier results out", async () => {
      const { file, cleanup } = records([entry([[wiki.taskId, wiki.hash]])]);
      try {
        const env = { ...pr, PR_RESULTS_KEY: 'pr-checks-v2-Linux-X64-42-120-1', TURBO_REMOTE_CACHE_SIGNATURE_KEY: 'a'.repeat(32) };
        const other = { ...wiki, taskId: '@daoyuan/e2e#test:wiki-fixtures' };
        const cache = planCache(env, [], fetch, verificationBudgetMs, read(env, file));
        const checked = await cache.verifyHits([wiki, other]);
        expect(cache.candidate().split(' ')).toHaveLength(1);
        // A candidate's recorded result came from an earlier run on another tree.
        const recorded = { ...other, taskId: '@daoyuan/e2e#test:wiki-cross-zone', verdict: 'recorded' as const,
          cache: { status: 'HIT', source: 'PR', run: 'pr-checks-v2-Linux-X64-42-119-1' } };
        const tested = { revision: 'b'.repeat(40), tree: 'c'.repeat(40) };
        expect(JSON.parse(checkManifest(env, tested, [...checked, recorded, build]))).toEqual({
          version: 1, run: 120, ...tested, toolchain, tasks: [[other.taskId, other.hash]],
        });
      } finally {
        cleanup();
      }
    });

    it('publishes a manifest only from a PR run or candidate with certified output-free tasks', () => {
      const tested = { revision: 'b'.repeat(40), tree: 'c'.repeat(40) };
      expect(JSON.parse(checkManifest(candidate, tested, [wiki])).tasks).toEqual([[wiki.taskId, wiki.hash]]);
      expect(checkManifest({ ...pr, GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/dev-cf' }, tested, [wiki])).toBe('');
      expect(checkManifest({ ...pr, DAOYUAN_CI_TOOLCHAIN: '' }, tested, [wiki])).toBe('');
      expect(checkManifest(pr, { ...tested, tree: '' }, [wiki])).toBe('');
      expect(checkManifest(pr, tested, [build])).toBe('');
    });

    it('accepts an entry for seven days from its admission, even in a newer artifact', () => {
      // The promoter carries older entries forward, and each upload restarts the artifact's retention.
      const { file, cleanup } = records([
        entry([[wiki.taskId, wiki.hash]], { pr: 38, promotedAt: hoursAgo(170) }),
        entry([[wiki.taskId, '7e80fc666fd1a47f']], { pr: 39, promotedAt: hoursAgo(167) }),
        entry([['@daoyuan/e2e#test:wiki-fixtures', wiki.hash]], { pr: 40, promotedAt: undefined }),
        entry([['@daoyuan/e2e#test:wiki-cross-zone', wiki.hash]], { pr: 41, promotedAt: hoursAgo(-1) }),
      ]);
      try {
        expect([...read(pr, file).values()]).toEqual([{ pr: 39, merge }]);
      } finally {
        cleanup();
      }
    });

    it('ignores malformed records and keeps the valid ones', () => {
      for (const contents of ['not json', JSON.stringify({ version: 2, entries: [entry([[wiki.taskId, wiki.hash]])] })]) {
        const { file, cleanup } = records(contents);
        try {
          expect(read(pr, file).size).toBe(0);
        } finally {
          cleanup();
        }
      }
      const { file, cleanup } = records([
        null, entry([[wiki.taskId, wiki.hash]], { pr: '41' }), entry([[wiki.taskId, wiki.hash]], { merge: 'main' }),
        entry([[wiki.taskId, 'ABC'], [wiki.taskId], ['wiki pages', wiki.hash], [wiki.taskId, wiki.hash]], { pr: 40 }),
      ]);
      try {
        expect([...read(pr, file).values()]).toEqual([{ pr: 40, merge }]);
        expect(read(pr, path.join(path.dirname(file), 'missing.json')).size).toBe(0);
      } finally {
        cleanup();
      }
    });
  });

  it('requires both Auth flows and ignores misses outside the workload', () => {
    const auth = fullWorkloads.find((job) => job.tasks.includes('test:auth-cookie-flow'))!;
    const cookie = dryRunTask('e2e#test:auth-cookie-flow', { cache: { status: 'HIT' } });
    const dpop = dryRunTask('e2e#test:auth-dpop-flow');
    const plan = (graph: PlanDryRunTask[]) => remainingWork(auth, requestedTasks(auth.tasks, graph));
    expect(plan([cookie, dpop])?.tasks).toEqual([dpop.taskId]);
    expect(plan([cookie, { ...dpop, cache: cookie.cache }, dryRunTask('wiki#build')])).toBeUndefined();
    expect(() => plan([cookie])).toThrow();
  });

  it('shares setup in large matrices without dropping a task or skipping a sibling on failure', () => {
    const tasks = fullWorkloads.flatMap((job) => job.tasks);
    const runners = fullRunners(fullWorkloads);
    expect(runners.flatMap((runner) => runner.tasks).sort()).toEqual(tasks.sort());
    const runtime = runners.find((runner) => runner.tasks.includes('test:workshop-runtime'))!;
    expect(runtime.browsers).toBe('chromium webkit');
    expect(turboArgs(runtime)).toEqual(expect.arrayContaining([
      'test:e2e:transport', '--concurrency=1', '--continue=dependencies-successful',
    ]));
    const creator = runners.find((runner) => runner.tasks.includes('test:character-creator-artifact'))!;
    expect(creator.tasks).toContain('test:smoke:native-lint');
  });

  it('keeps short suites independent when other workloads hit the cache', () => {
    const selected = fullWorkloads.filter((job) => job.tasks.some((task) => [
      'test:workshop-runtime', 'test:e2e:transport', 'test:smoke:native-lint',
    ].includes(task)));
    expect(fullRunners(selected)).toEqual(selected);
  });

  it('fetches the pinned migration tree only for a shard that archives it', () => {
    const test = ['@daoyuan/database#db:verify-current-lineage'];
    expect(shardDepth({ static: [], test })).toBe(1);
    expect(shardDepth({ static: [], test: [...test, '@daoyuan/database#db:verify-rebaseline'] })).toBe(0);
  });

  it('shares planning only across matching arguments and environments', () => {
    const jobs = fullWorkloads.filter((job) => job.args);
    const groups = dryRunGroups(jobs);
    expect(groups.flat().map((job) => job.name).sort()).toEqual(jobs.map((job) => job.name).sort());
    expect(groups.length).toBeLessThan(jobs.length);
    for (const group of groups) {
      expect(new Set(group.map((job) => JSON.stringify(job.args))).size).toBe(1);
    }
    const first = jobs[0]!;
    expect(dryRunGroups([first, { ...first, preview: true }])).toHaveLength(2);
  });

  it('runs each Wiki suite as its own job with the ordinary Playwright selection', () => {
    const jobs = fullWorkloads.filter((job) => job.tasks.some((task) => /^test:wiki-(?!interactions$)/u.test(task)));
    expect(jobs.flatMap((job) => job.tasks).sort()).toEqual(Object.keys(wikiSuites).map((suite) => `test:wiki-${suite}`).sort());
    for (const job of jobs) {
      expect(job.tasks, job.name).toHaveLength(1);
      const args = turboArgs(job);
      const passthrough = args.slice(args.indexOf('--'));
      expect(passthrough[0]).toBe('--');
      expect(passthrough).toEqual(expect.arrayContaining(['--no-deps', '--grep-invert', '@performance-budget']));
      // A shard would split one suite's hash; each suite already has its own.
      expect(passthrough.filter((arg) => arg.startsWith('--shard')), job.name).toEqual([]);
    }
  });

  it.each([
    ['packages/database/migrations/workshop/change.sql', true, false],
    ['packages/config/tsconfig/base.json', true, false],
    ['packages/config/testing/playwright.ts', false, false],
    ['.github/workflows/audit-nightly.yml', false, false],
    ['.github/actions/solver-toolchain/action.yml', false, true],
    ['packages/previewer/solver/src/lib.rs', false, true],
    ['packages/previewer/generated/resolver-profile/solver.wasm', false, true],
    ['packages/previewer/src/panel.tsx', false, false],
    ['pnpm-lock.yaml', true, true],
  ] as const)('selects integrity checks for %s', (file, database, wasm) => {
    expect(integrityChecks(['README.md', file])).toEqual({ database, wasm });
  });

  it('splits a medium Fast workload but keeps the smaller follow-up in one job', () => {
    // The two hosted checks on PR #1233 carried total weights of 159 and 65.
    const tasks = (weights: number[]) => weights.map((weight, i): MissedTask => ({
      taskId: `workspace-${i}#test:unit`, stage: 'test', weight,
    }));
    expect(planShards(tasks([60, 34, 30, 20, 15]), checkPlanLimits)).toHaveLength(2);
    expect(planShards(tasks([30, 20, 15]), checkPlanLimits)).toHaveLength(1);
  });

  it('puts every missed task in exactly one shard, under its own stage', () => {
    fc.assert(fc.property(missedArb, limitsArb, (missed, limits) => {
      const shards = planShards(missed, limits);
      for (const planStage of planStages) {
        expect(shards.flatMap((shard) => shard[planStage]).sort())
          .toEqual(missed.filter((task) => task.stage === planStage).map(({ taskId }) => taskId).sort());
      }
    }), { numRuns: 300, seed: 20261208 });
  });

  it('uses the fewest jobs the target weight allows, never more than the limit, and leaves none empty', () => {
    fc.assert(fc.property(missedArb, limitsArb, (missed, limits) => {
      const shards = planShards(missed, limits);
      const total = missed.reduce((sum, task) => sum + task.weight, 0);
      expect(shards).toHaveLength(missed.length === 0
        ? 0
        : Math.max(1, Math.min(limits.maxShards, missed.length, Math.ceil(total / limits.targetWeight))));
      for (const shard of shards) expect(shard.static.length + shard.test.length).toBeGreaterThan(0);
    }), { numRuns: 300, seed: 20261208 });
  });

  it('keeps every job within the heaviest task of an even split', () => {
    fc.assert(fc.property(missedArb, limitsArb, (missed, limits) => {
      const weights = new Map(missed.map((task) => [task.taskId, task.weight]));
      const shards = planShards(missed, limits);
      const total = missed.reduce((sum, task) => sum + task.weight, 0);
      const heaviest = Math.max(0, ...missed.map((task) => task.weight));
      for (const shard of shards) expect(loadOf(shard, weights)).toBeLessThanOrEqual(total / shards.length + heaviest);
    }), { numRuns: 300, seed: 20261208 });
  });

  it('plans the same shards whatever order Turbo lists the tasks in', () => {
    fc.assert(fc.property(
      missedArb.chain((missed) => fc.tuple(fc.constant(missed), fc.shuffledSubarray(missed, { minLength: missed.length }))),
      limitsArb,
      ([missed, shuffled], limits) => {
        expect(planShards(shuffled, limits)).toEqual(planShards(missed, limits));
      },
    ), { numRuns: 200, seed: 20261208 });
  });

  it('plans the tasks the stage asked for that miss the cache, and only those', () => {
    const graph = fc.uniqueArray(fc.record({
      name: fc.stringMatching(/^[a-z]{1,5}$/u),
      hit: fc.boolean(),
      scriptless: fc.boolean(),
      build: fc.constantFrom('none', 'hit', 'miss'),
    }), { selector: ({ name }) => name, maxLength: 20 });
    fc.assert(fc.property(graph, (packages) => {
      const tasks = packages.flatMap(({ name, hit, scriptless, build }) => {
        const root = dryRunTask(`${name}#test:unit`, {
          command: scriptless ? '<NONEXISTENT>' : 'vitest run',
          cache: { status: hit ? 'HIT' : 'MISS' },
          dependencies: build === 'none' ? [] : [`${name}#build`],
        });
        return build === 'none' ? [root] : [root, dryRunTask(`${name}#build`, {
          cache: { status: build === 'hit' ? 'HIT' : 'MISS' },
          dependents: [root.taskId],
        })];
      });
      const weights = Object.fromEntries(tasks.map(({ taskId }) => [taskId, 10]));
      const planned = missedTasks('test', tasks, weights);
      expect(planned.map(({ taskId }) => taskId).sort()).toEqual(packages
        .filter(({ hit, scriptless }) => !hit && !scriptless)
        .map(({ name }) => `${name}#test:unit`)
        .sort());
      // A missed build runs with the suite that needs it, so the suite carries its weight.
      for (const { taskId, weight } of planned) {
        const { build } = packages.find(({ name }) => taskId.startsWith(`${name}#`))!;
        expect(weight).toBe(build === 'miss' ? 20 : 10);
      }
    }), { numRuns: 200, seed: 20261208 });
  });

  it('weighs an unmeasured task as the median measured one', () => {
    expect(defaultWeight({ a: 1, b: 40, c: 7 })).toBe(7);
    expect(defaultWeight({})).toBe(1);
    expect(missedTasks('static', [dryRunTask('new#lint')], { a: 1, b: 40, c: 7 }))
      .toEqual([{ taskId: 'new#lint', stage: 'static', weight: 7 }] satisfies MissedTask[]);
  });
});
