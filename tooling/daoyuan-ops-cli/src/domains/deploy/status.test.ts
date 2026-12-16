import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import { gitHistory } from '../../kernel/testing/git-history';
import { settleOnTestClock, startAtWallTime } from '../../kernel/testing/test-clock';
import { SHARED_BUILD_INPUTS } from './build-inputs';
import status from './status';
import wait from './wait';
import { runPromise } from '@daoyuan/effect-kit/run';

const account = 'a'.repeat(32);
const environment = {
  CLOUDFLARE_ACCOUNT_ID: account,
  CLOUDFLARE_API_TOKEN: 'account-token-value',
  DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN: 'builds-token-value',
};
const subject = {
  name: 'wiki',
  worker: {
    name: 'wiki',
    workers: { preview: 'daoyuan-wiki-preview', production: 'daoyuan-wiki' },
    deploy: { load: () => Promise.reject(new Error('not loaded')) },
  },
};
const candidate = 'c0ffee1234567890c0ffee1234567890c0ffee12';
const older = 'beef000000000000000000000000000000000000';
const [v1, v2] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];

type Provider = Readonly<{
  versions: readonly Readonly<{ version_id: string; percentage: number }>[];
  /** Build behind each version, with its trigger's include rules; `forbidden` answers 403 for Workers Builds. */
  builds: Readonly<Record<string, Readonly<{ commit: string; outcome?: string; watch?: readonly string[] }>>> | 'forbidden';
  recent?: readonly Readonly<{ id: string; commit: string; outcome: string | null; status?: string; createdOn: string; stoppedOn?: string }>[];
  /** When the active deployment was made (default 2026-11-03T10:00:00Z). */
  deployedOn?: string;
}>;

function provider(state: Provider | (() => Provider)) {
  const respond = (status: number, result: unknown) => new Response(JSON.stringify({ success: status === 200, errors: [], result }), { status });
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
    const current = typeof state === 'function' ? state() : state;
    const url = new URL(input);
    const path = url.pathname.replace(`/client/v4/accounts/${account}`, '');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      path.startsWith('/builds/') ? 'Bearer builds-token-value' : 'Bearer account-token-value',
    );
    if (path === '/workers/scripts/daoyuan-wiki-preview/deployments') {
      return respond(200, { deployments: [{ id: 'dep-active', created_on: current.deployedOn ?? '2026-11-03T10:00:00Z', source: 'wrangler', strategy: 'percentage', versions: current.versions }] });
    }
    if (path === '/builds/builds') {
      if (current.builds === 'forbidden') return respond(403, null);
      const builds = Object.fromEntries(Object.entries(current.builds).map(([version, build]) => [version, {
        build_uuid: `build-${version.slice(0, 1)}`, status: 'stopped', build_outcome: build.outcome ?? 'success',
        created_on: '2026-11-03T09:00:00Z', build_trigger_metadata: { commit_hash: build.commit, branch: 'dev-cf' },
        ...(build.watch ? { trigger: { path_includes: build.watch, path_excludes: [] } } : {}),
      }]));
      return respond(200, { builds });
    }
    if (path === '/workers/scripts') return respond(200, [{ id: 'daoyuan-wiki-preview', tag: 'tag-wiki' }, { id: 'other', tag: 'x' }]);
    if (path === '/builds/workers/tag-wiki/builds') {
      if (current.builds === 'forbidden') return respond(403, null);
      return respond(200, (current.recent ?? []).map((build) => ({
        build_uuid: build.id, status: build.status ?? 'stopped', build_outcome: build.outcome, created_on: build.createdOn,
        stopped_on: build.stoppedOn ?? null, build_trigger_metadata: { commit_hash: build.commit },
      })));
    }
    return respond(404, null);
  }));
}

/** Each context's wait runs on its own test clock. */
const clocks = new Map<object, TestRunner>();

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all([...clocks.values()].map((clock) => clock.dispose()));
  clocks.clear();
});

async function context(variables: Readonly<Record<string, string | undefined>> = environment) {
  const test = await createTestCapabilityContext(subject, { environment: variables });
  const clock = makeTestRunner();
  await startAtWallTime(clock);
  const run = { ...test.context, runner: clock.runner };
  clocks.set(run, clock);
  return { ...test, context: run };
}

/** Runs deploy.wait, moving its clock past each poll interval as soon as the wait sleeps. */
function waitUntilDone(input: Parameters<typeof wait.run>[0], run: Parameters<typeof wait.run>[1]) {
  const clock = clocks.get(run)!;
  return settleOnTestClock(clock, runPromise(wait.run(input, run), { runner: clock.runner }));
}

describe('deploy.status', () => {
  it.each(['environment', '.env'])('describes an active candidate using the Builds token from %s', async (source) => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: { [v1]: { commit: candidate } }, recent: [
      { id: `build-1`, commit: candidate, outcome: 'success', createdOn: '2026-11-03T09:00:00Z' },
    ] });
    const { context: run } = await context({
      ...environment,
      DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN: source === 'environment' ? 'builds-token-value' : undefined,
    });
    await writeFile(join(run.repositoryRoot, '.env'), `DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN=${source === '.env' ? 'builds-token-value' : 'ignored-file-token'}\n`);
    expect(await runPromise(status.run({ target: 'preview', worker: 'wiki' }, { ...run, workspaceRoot: join(run.repositoryRoot, 'apps/wiki') }), { runner: run.runner })).toMatchObject({
      status: 'passed',
      data: {
        worker: 'daoyuan-wiki-preview',
        observedAt: expect.any(String),
        deployment: { id: 'dep-active', versions: [{ versionId: v1, percentage: 100, source: { available: true, build: { commit: candidate, buildId: 'build-1' } } }] },
        latestBuild: { buildId: 'build-1', active: true },
      },
    });
  });

  it('compares the active build\'s trigger with the watch paths the Worker\'s dependencies need', async () => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: { [v1]: { commit: candidate, watch: ['apps/wiki/*', 'packages/*', ...SHARED_BUILD_INPUTS] } } });
    const { context: run } = await context();
    const workspaceRoot = join(run.repositoryRoot, 'apps/wiki');
    const read = () => runPromise(status.run({ target: 'preview', worker: 'wiki' }, { ...run, workspaceRoot }), { runner: run.runner });
    expect((await read()).data).toMatchObject({ watchPaths: { available: false } });

    await writeFile(join(run.repositoryRoot, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n  - packages/*\n');
    for (const [directory, manifest] of [
      ['apps/wiki', { name: '@daoyuan/wiki', dependencies: { '@daoyuan/content': 'workspace:*' } }],
      ['packages/content', { name: '@daoyuan/content' }],
      ['packages/domain', { name: '@daoyuan/domain' }],
    ] as const) {
      await mkdir(join(run.repositoryRoot, directory), { recursive: true });
      await writeFile(join(run.repositoryRoot, directory, 'package.json'), JSON.stringify(manifest));
    }
    expect((await read()).data).toMatchObject({
      watchPaths: {
        available: true,
        expected: ['apps/wiki/*', 'packages/content/*', ...SHARED_BUILD_INPUTS].sort(),
        trigger: { unwatched: ['packages/content/*'], extra: ['packages/*'] },
      },
    });
  });

  it('reports a newer successful build that is not active', async () => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: { [v1]: { commit: older } }, recent: [
      { id: 'build-new', commit: candidate, outcome: 'success', createdOn: '2026-11-03T11:00:00Z' },
      { id: 'build-1', commit: older, outcome: 'success', createdOn: '2026-11-03T09:00:00Z' },
    ] });
    const { context: run } = await context();
    expect(await runPromise(status.run({ target: 'preview', worker: 'wiki' }, run), { runner: run.runner })).toMatchObject({
      data: {
        deployment: { versions: [{ source: { build: { commit: older } } }] },
        latestBuild: { buildId: 'build-new', commit: candidate, outcome: 'success', active: false },
      },
    });
  });

  it('describes a mixed traffic split per version', async () => {
    provider({ versions: [{ version_id: v1, percentage: 30 }, { version_id: v2, percentage: 70 }], builds: { [v1]: { commit: candidate }, [v2]: { commit: older } } });
    const { context: run } = await context();
    const result = await runPromise(status.run({ target: 'preview', worker: 'wiki' }, run), { runner: run.runner });
    expect(result.data).toMatchObject({ deployment: { versions: [
      { versionId: v1, percentage: 30, source: { build: { commit: candidate } } },
      { versionId: v2, percentage: 70, source: { build: { commit: older } } },
    ] } });
  });

  it('keeps an unavailable source mapping explicit instead of guessing from builds', async () => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: 'forbidden' });
    const { context: run } = await context();
    expect(await runPromise(status.run({ target: 'preview', worker: 'wiki' }, run), { runner: run.runner })).toMatchObject({
      status: 'passed',
      data: {
        deployment: { versions: [{ versionId: v1, source: { available: false, reason: expect.stringContaining('DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN') } }] },
        latestBuild: { available: false },
      },
    });
  });

  it('blocks without account credentials, naming only the variables', async () => {
    provider({ versions: [], builds: {} });
    const { context: run } = await createTestCapabilityContext(subject, { environment: {} });
    await expect(runPromise(status.run({ target: 'preview', worker: 'wiki' }, run))).rejects.toMatchObject({
      status: 'blocked',
      missing: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
    });
  });
});

describe('Workers Builds credentials', () => {
  it.each(['status', 'wait'])('blocks deploy.%s without a Builds token instead of using the account token', async (command) => {
    provider({ versions: [], builds: {} });
    const { context: run } = await context({ ...environment, DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN: undefined });
    const result = command === 'status'
      ? runPromise(status.run({ target: 'preview', worker: 'wiki' }, run), { runner: run.runner })
      : waitUntilDone({ target: 'preview', worker: 'wiki', commit: candidate, traffic: '100', timeout: '0', interval: '1' }, run);
    await expect(result).rejects.toMatchObject({
      status: 'blocked',
      missing: ['DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN'],
    });
  });
});

describe('deploy.wait', () => {
  const input = { target: 'preview' as const, worker: 'wiki' as const, commit: candidate.slice(0, 12), traffic: '100', timeout: '30', interval: '1' };

  it('settles once the candidate serves the required traffic', async () => {
    let calls = 0;
    provider(() => {
      calls += 1;
      return calls < 3
        ? { versions: [{ version_id: v1, percentage: 100 }], builds: { [v1]: { commit: older } } }
        : { versions: [{ version_id: v2, percentage: 100 }], builds: { [v2]: { commit: candidate } } };
    });
    const { context: run } = await context();
    expect(await waitUntilDone(input, run)).toMatchObject({
      status: 'passed',
      data: { outcome: 'active', match: { candidatePercentage: 100 }, lastObservation: { deployment: { versions: [{ versionId: v2 }] } } },
    });
  });

  it('accepts a partial rollout only when the required share says so', async () => {
    provider({ versions: [{ version_id: v1, percentage: 30 }, { version_id: v2, percentage: 70 }], builds: { [v1]: { commit: candidate }, [v2]: { commit: older } } });
    const { context: run } = await context();
    expect(await waitUntilDone({ ...input, traffic: '30' }, run)).toMatchObject({ status: 'passed' });
    const { context: strict, steps, debug } = await context();
    expect(await waitUntilDone({ ...input, timeout: '1' }, strict)).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('serves 30%'),
      data: { outcome: 'timeout', match: { candidatePercentage: 30, otherCommits: [older] } },
      artifactPath: expect.stringContaining('wiki-last-observation.json'),
    });
    expect(steps.at(-1)).toMatchObject({ name: 'evaluate', status: 'failed' });
    expect(debug.evaluate).toEqual({ operation: 'deploy.status', input: { target: 'preview', worker: 'wiki' } });
  });

  it.each([
    ['fail', 'build-failed'],
    ['skipped', 'build-skipped'],
  ])('stops at a candidate build that ended %s with the last observed state', async (buildOutcome, outcome) => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: { [v1]: { commit: older } }, recent: [
      { id: 'build-ended', commit: candidate, outcome: buildOutcome, createdOn: '2026-11-03T11:00:00Z', stoppedOn: '2026-11-03T11:01:00Z' },
    ] });
    const { context: run } = await context();
    expect(await waitUntilDone(input, run)).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('build-ended'),
      data: { outcome, observations: 1, lastObservation: { deployment: { id: 'dep-active' } } },
    });
  });

  it('stops when a deployment made after the candidate build serves no linked version', async () => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: {}, recent: [
      { id: 'build-ok', commit: candidate, outcome: 'success', createdOn: '2026-11-03T09:00:00Z', stoppedOn: '2026-11-03T09:05:00Z' },
    ] });
    const { context: run } = await context();
    expect(await waitUntilDone(input, run)).toMatchObject({
      status: 'failed',
      data: { outcome: 'unattributed', observations: 1, match: { candidatePercentage: 0, unmappedPercentage: 100 } },
    });
  });

  it('stops when a deployment made after the candidate build serves another commit', async () => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: { [v1]: { commit: older } }, recent: [
      { id: 'build-later', commit: older, outcome: 'success', createdOn: '2026-11-03T09:30:00Z', stoppedOn: '2026-11-03T09:35:00Z' },
      { id: 'build-ok', commit: candidate, outcome: 'success', createdOn: '2026-11-03T09:00:00Z', stoppedOn: '2026-11-03T09:05:00Z' },
    ] });
    const { context: run } = await context();
    expect(await waitUntilDone(input, run)).toMatchObject({
      status: 'failed',
      data: { outcome: 'replaced', observations: 1, match: { otherCommits: [older] } },
    });
  });

  it('keeps waiting for a version a just-finished build has not linked yet, logging each observation', async () => {
    const stoppedOn = new Date().toISOString();
    let calls = 0;
    provider(() => {
      calls += 1;
      return {
        versions: [{ version_id: v1, percentage: 100 }],
        builds: calls < 3 ? {} : { [v1]: { commit: candidate } },
        recent: [{ id: 'build-ok', commit: candidate, outcome: 'success', createdOn: '2026-11-03T09:00:00Z', stoppedOn }],
      };
    });
    const { context: run, logs } = await context();
    expect(await waitUntilDone(input, run)).toMatchObject({ status: 'passed', data: { outcome: 'active', observations: 2 } });
    expect(logs).toHaveLength(2);
  });

  it('keeps waiting while a candidate build has only uploaded its version', async () => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: { [v1]: { commit: older } }, recent: [
      { id: 'build-ok', commit: candidate, outcome: 'success', createdOn: '2026-11-03T11:00:00Z', stoppedOn: '2026-11-03T11:05:00Z' },
    ] });
    const { context: run } = await context();
    expect(await waitUntilDone({ ...input, timeout: '1' }, run)).toMatchObject({ status: 'failed', data: { outcome: 'timeout' } });
  });

  it('blocks when the Builds token is refused instead of waiting', async () => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: 'forbidden' });
    const { context: run } = await context();
    await expect(waitUntilDone(input, run)).rejects.toMatchObject({
      status: 'blocked',
      missing: ['DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN'],
    });
  });

  it('times out on unmapped traffic without inferring the commit', async () => {
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: {} });
    const { context: run } = await context();
    expect(await waitUntilDone({ ...input, timeout: '1' }, run)).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('100% without a source commit'),
      data: { outcome: 'timeout', match: { candidatePercentage: 0, unmappedPercentage: 100 } },
    });
  });
});

describe('deploy.wait without a candidate build', () => {
  const watch = ['apps/wiki/*', 'packages/*'];

  /** A served commit and a candidate after it in the run's repository. */
  async function history(repositoryRoot: string, candidateFiles: Readonly<Record<string, string>>) {
    const repository = gitHistory(repositoryRoot);
    const served = await repository.commit({ 'apps/wiki/page.ts': 'a' });
    return { served, candidate: await repository.commit(candidateFiles) };
  }

  it('passes when the served version already has the candidate\'s watched sources', async () => {
    const { context: run } = await context();
    const { served, candidate: commit } = await history(run.repositoryRoot, { 'docs/notes.md': 'b' });
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: { [v1]: { commit: served, watch } } });
    expect(await waitUntilDone({ target: 'preview', worker: 'wiki', commit, traffic: '100', timeout: '30', interval: '1' }, run)).toMatchObject({
      status: 'passed',
      data: { outcome: 'unchanged', observations: 1, sources: { unchanged: true, served: [served] } },
    });
  });

  it.each([
    ['changes a watched file', { 'apps/wiki/page.ts': 'b' }, false],
    ['is missing from the local repository', { 'docs/notes.md': 'b' }, true],
  ])('keeps waiting for a candidate that %s', async (_case, files, missing) => {
    const { context: run } = await context();
    const { served, candidate } = await history(run.repositoryRoot, files);
    provider({ versions: [{ version_id: v1, percentage: 100 }], builds: { [v1]: { commit: served, watch } } });
    const commit = missing ? 'c0ffee1234567890c0ffee1234567890c0ffee12' : candidate;
    expect(await waitUntilDone({ target: 'preview', worker: 'wiki', commit, traffic: '100', timeout: '1', interval: '1' }, run)).toMatchObject({
      status: 'failed',
      data: { outcome: 'timeout', sources: { unchanged: false } },
    });
  });
});
