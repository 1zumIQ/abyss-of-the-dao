import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestCapabilityContext } from '../../kernel/testing/capability-context';
import verifySuite from '../verify/suite';
import cleanup from './cleanup';
import record from './record';
import report from './report';
import resource from './resource';
import start from './start';
import { runPromise } from '@daoyuan/effect-kit/run';

const candidate = 'c0ffee1234567890c0ffee1234567890c0ffee12';
const draft = '0190f0a0-0000-7000-8000-000000000001';
const packageId = '0190f0a0-0000-7000-8000-0000000000aa';
const scriptedBin = fileURLToPath(new URL('../../kernel/testing/scripted-daoyuan.mjs', import.meta.url));
const cliBin = fileURLToPath(new URL('../../../bin/daoyuan.mjs', import.meta.url));
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

let root: string;
let environment: Record<string, string>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'daoyuan-acceptance-'));
  await mkdir(join(root, 'runs'));
  environment = {
    PATH: process.env.PATH ?? '',
    DAOYUAN_RUNS_DIR: join(root, 'runs'),
    DAOYUAN_ACCEPTANCE_DIR: join(root, 'acceptance'),
    DAOYUAN_BIN: scriptedBin,
    SCRIPTED_DAOYUAN_CALLS: join(root, 'calls.log'),
    SCRIPTED_DAOYUAN: '[]',
    DAOYUAN_WORKSHOP_OPERATOR_TOKEN: 'o'.repeat(40),
    HOME: root,
  };
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(root, { recursive: true, force: true });
});

async function context() {
  return (await createTestCapabilityContext({}, { environment, repositoryRoot: root })).context;
}

/** A finished (or abandoned) CLI run in the runs directory. */
async function run(id: string, outcome: Record<string, unknown>) {
  const directory = join(root, 'runs', id);
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'run.json'), JSON.stringify({ id }));
  await writeFile(join(directory, 'outcome.json'), JSON.stringify({
    version: 1, runId: id, command: 'daoyuan x', operation: 'x', pid: process.pid,
    startedAt: '2026-11-03T10:00:00.000Z', updatedAt: '2026-11-03T10:00:01.000Z', steps: [], ...outcome,
  }));
}

async function calls(): Promise<string[]> {
  return (await readFile(join(root, 'calls.log'), 'utf8').catch(() => '')).split('\n').filter(Boolean);
}

describe('acceptance records and reports', () => {
  it('reports completed checks, the current blocker, remaining work and resolved blockers from persisted records', async () => {
    const ctx = await context();
    await runPromise(start.run({ acceptance: 'nov3', candidate, target: 'preview', suite: ['creator-publication'] }, ctx));
    await run('run-ok', { state: 'finished', envelope: { status: 'passed', durationMs: 1200 } });
    await run('run-blocked', { state: 'finished', envelope: { status: 'blocked', reason: 'No operator token', debugCommand: 'daoyuan auth check' } });
    await run('run-later-ok', { state: 'finished', envelope: { status: 'passed', durationMs: 800 } });
    await run('run-failed', { state: 'finished', envelope: { status: 'failed', failedStep: 'apply', reason: 'build broke', debugCommand: 'daoyuan creator build --target preview' } });

    expect((await runPromise(record.run({ acceptance: 'nov3', check: 'creator-publication/operator', run: 'run-blocked' }, ctx))).data).toMatchObject({ status: 'blocked' });
    await runPromise(record.run({ acceptance: 'nov3', check: 'creator-publication/operator', run: 'run-later-ok' }, ctx));
    await runPromise(record.run({ acceptance: 'nov3', check: 'creator-publication/deployment', run: 'run-ok' }, ctx));
    await runPromise(record.run({ acceptance: 'nov3', check: 'creator-publication/build', run: 'run-failed' }, ctx));
    await runPromise(record.run({ acceptance: 'nov3', check: 'manual/visual', status: 'skipped', detail: 'Covered by CI', reusedFrom: 'ci:123', reusedIdentity: 'sha abc' }, ctx));

    const network = vi.fn(() => Promise.reject(new Error('no network in reports')));
    vi.stubGlobal('fetch', network);
    const runsBefore = await readdir(join(root, 'runs'));
    const result = await runPromise(report.run({ acceptance: 'nov3' }, ctx));
    expect(result).toMatchObject({
      status: 'passed',
      artifactPath: 'acceptance/nov3/report.md',
      data: {
        outcome: 'failed',
        counts: { passed: 2, failed: 1, blocked: 0, skipped: 1, not_run: 1 },
        currentBlocker: { name: 'creator-publication/build', status: 'failed', reason: 'build broke' },
        remaining: ['creator-publication/release'],
        nextCommand: 'daoyuan creator build --target preview',
        resolvedBlockers: ['creator-publication/operator'],
      },
    });
    const markdown = await readFile(join(root, 'acceptance/nov3/report.md'), 'utf8');
    expect(markdown).toContain('Outcome: **failed**');
    expect(markdown).toContain('| creator-publication/release | not_run |');
    expect(markdown).toContain('reused: ci:123');
    expect((await runPromise(report.run({ acceptance: 'nov3' }, ctx))).data).toEqual(result.data);
    expect(await readdir(join(root, 'runs'))).toEqual(runsBefore);
    expect(network).not.toHaveBeenCalled();
    expect(await calls()).toEqual([]);
  });

  it('refuses to adopt a different candidate or target', async () => {
    const ctx = await context();
    await runPromise(start.run({ acceptance: 'pinned', candidate, target: 'preview' }, ctx));
    expect((await runPromise(start.run({ acceptance: 'pinned', candidate: candidate.slice(0, 9), target: 'preview' }, ctx))).data).toMatchObject({ reopened: true });
    await expect(runPromise(start.run({ acceptance: 'pinned', candidate: 'deadbeef', target: 'preview' }, ctx))).rejects.toThrow('start a new acceptance');
    await expect(runPromise(start.run({ acceptance: 'pinned', candidate, target: 'production' }, ctx))).rejects.toThrow('targets preview');
  });
});

describe('acceptance cleanup', () => {
  async function inventory() {
    const ctx = await context();
    await runPromise(start.run({ acceptance: 'qa', candidate, target: 'preview' }, ctx));
    // Task-created temporary files live outside the repository root.
    const authFile = join(await mkdtemp(join(tmpdir(), 'daoyuan-auth-')), 'temporary-auth.json');
    await writeFile(authFile, '{"token":"temporary"}');
    const add = (input: Parameters<typeof resource.run>[0]) => runPromise(resource.run(input, ctx));
    await add({ acceptance: 'qa', kind: 'workshop-package', resourceId: packageId, target: 'preview', disposition: 'disposable', locator: [`draft=${draft}`] });
    await add({ acceptance: 'qa', kind: 'auth-file', resourceId: 'temporary-auth', target: 'local', disposition: 'disposable', locator: [`path=${authFile}`] });
    await add({ acceptance: 'qa', kind: 'workshop-package', resourceId: 'published-qa', target: 'preview', disposition: 'audit', note: 'Publication history' });
    await add({ acceptance: 'qa', kind: 'tavern-fixture', resourceId: 'shared-host', target: 'local', disposition: 'shared', locator: ['fixture=/tmp/other/fixture.json'] });
    await add({ acceptance: 'qa', kind: 'tavern-fixture', resourceId: 'kept-host', target: 'local', disposition: 'retained', note: 'Kept for the next journey' });
    return { ctx, authFile };
  }

  /** The Workshop routes cleanup uses: draft editor reads and the unpublished-package delete. */
  function workshop(state: { exists: boolean; failDelete: boolean }) {
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      requests.push(`${init.method ?? 'GET'} ${path}`);
      expect(new URL(url).origin).toBe('https://preview.example.com');
      if (path === `/workshop/api/drafts/${draft}/editor`) {
        return state.exists
          ? editor(null)
          : Response.json({ schemaVersion: 1, data: { code: 'NOT_FOUND', message: 'gone' } }, { status: 404 });
      }
      if (path === `/workshop/api/authoring/packages/${packageId}` && init.method === 'DELETE') {
        if (state.failDelete) return Response.json({ schemaVersion: 1, data: { code: 'UNAVAILABLE', message: 'try later' } }, { status: 503 });
        state.exists = false;
        return Response.json({ schemaVersion: 1, data: { packageRecordId: packageId, releasedSlug: true, reclaimedDraftBytes: 10, cleanupBatchIds: [] } });
      }
      return new Response(null, { status: 404 });
    }));
    return requests;
  }

  /** The draft editor read model, as far as the CLI decodes it. */
  function editor(publication: unknown) {
    return Response.json({ schemaVersion: 1, data: {
      package: { packageRecordId: packageId, packageId: 'mod:qa', slug: 'qa' },
      stage: publication === null ? 'draft' : 'published',
      draft: { draftId: draft, revision: 1, frozen: publication !== null },
      validation: null, submission: null, publication, permissions: {},
    } });
  }

  it('plans owned disposable resources and explains retained and shared exclusions', async () => {
    const { ctx } = await inventory();
    const result = await runPromise(cleanup.run({ acceptance: 'qa', apply: false }, ctx));
    expect(result.data).toMatchObject({
      applied: false,
      pending: [`workshop-package:${packageId}`, 'auth-file:temporary-auth'],
      plan: expect.arrayContaining([
        expect.objectContaining({ resource: 'workshop-package:published-qa', action: 'keep', reason: 'Immutable audit or publication history is retained' }),
        expect.objectContaining({ resource: 'tavern-fixture:shared-host', action: 'exclude' }),
        expect.objectContaining({ resource: 'tavern-fixture:kept-host', action: 'keep', reason: 'Kept for the next journey' }),
      ]),
    });
    expect(await calls()).toEqual([]);
  });

  it('keeps per-resource outcomes through a partial cleanup and repeats only the remaining write', async () => {
    const { ctx, authFile } = await inventory();
    const state = { exists: true, failDelete: true };
    const requests = workshop(state);

    const partial = await runPromise(cleanup.run({ acceptance: 'qa', apply: true }, ctx));
    expect(partial).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining(`workshop-package:${packageId}`),
      data: { outcomes: { 'auth-file:temporary-auth': { status: 'cleaned' }, [`workshop-package:${packageId}`]: { status: 'failed' } } },
    });
    await expect(stat(authFile)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await runPromise(cleanup.run({ acceptance: 'qa', apply: false }, ctx))).data).toMatchObject({ pending: [`workshop-package:${packageId}`] });

    state.failDelete = false;
    requests.length = 0;
    expect(await runPromise(cleanup.run({ acceptance: 'qa', apply: true }, ctx))).toMatchObject({
      status: 'passed',
      data: { outcomes: { [`workshop-package:${packageId}`]: { status: 'cleaned' } }, remaining: [] },
    });
    // The completed file removal is not repeated; the package is deleted once and read back.
    expect(requests).toEqual([
      `GET /workshop/api/drafts/${draft}/editor`,
      `DELETE /workshop/api/authoring/packages/${packageId}`,
      `GET /workshop/api/drafts/${draft}/editor`,
    ]);
    expect((await runPromise(cleanup.run({ acceptance: 'qa', apply: false }, ctx))).data).toMatchObject({ pending: [] });

    const summary = await runPromise(report.run({ acceptance: 'qa' }, ctx));
    expect(summary.data).toMatchObject({
      resources: expect.arrayContaining([
        { key: `workshop-package:${packageId}`, disposition: 'disposable', state: 'cleaned' },
        { key: 'workshop-package:published-qa', disposition: 'audit', state: 'audit' },
        { key: 'tavern-fixture:shared-host', disposition: 'shared', state: 'shared' },
      ]),
    });
    expect(JSON.stringify(summary)).not.toContain('o'.repeat(40));
  });

  it('refuses a resource that is not recorded and never deletes a published package', async () => {
    const { ctx } = await inventory();
    await expect(runPromise(cleanup.run({ acceptance: 'qa', resource: ['workshop-package:someone-else'], apply: true }, ctx))).rejects.toThrow('Not recorded');
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      expect(init.method ?? 'GET').toBe('GET');
      expect(new URL(url).pathname).toBe(`/workshop/api/drafts/${draft}/editor`);
      return editor({ releasePublicationId: 'publication', version: '1.0.0', status: 'succeeded' });
    }));
    expect(await runPromise(cleanup.run({ acceptance: 'qa', resource: [`workshop-package:${packageId}`], apply: true }, ctx))).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('withdrawn through moderation'),
    });
  });

  it('keeps a package whose editor it cannot decode instead of treating it as unpublished', async () => {
    const { ctx } = await inventory();
    const methods: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      methods.push(init.method ?? 'GET');
      return Response.json({ schemaVersion: 2, data: { publication: null } });
    }));
    expect(await runPromise(cleanup.run({ acceptance: 'qa', resource: [`workshop-package:${packageId}`], apply: true }, ctx))).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('unrecognized response'),
    });
    expect(methods).toEqual(['GET']);
  });
});

describe('verify suite', () => {
  const creatorInput = { acceptance: 'suite', suite: 'creator-publication', target: 'preview' as const, candidate, draft, entryId: 'entry_0190f0a0-0000-7000-8000-000000000002' };
  const passing = [
    { prefix: 'auth whoami', status: 'passed', data: { permissions: ['identity.read', 'workshop.actor'] } },
    { prefix: 'deploy wait', status: 'passed', data: { lastObservation: { deployment: { id: 'dep-1' } } } },
    { prefix: 'creator build', status: 'passed', artifactPath: '.daoyuan/runs/build/character-creator/character-creator.regex.json' },
    { prefix: 'creator release', status: 'passed' },
  ];

  async function begin(suites = ['creator-publication', 'tavern-native']) {
    const ctx = await context();
    await runPromise(start.run({ acceptance: 'suite', candidate, target: 'preview', suite: suites }, ctx));
    return ctx;
  }

  it('reports missing inputs before running anything', async () => {
    const ctx = await begin();
    await expect(runPromise(verifySuite.run({ ...creatorInput, draft: undefined, entryId: undefined, apply: false }, ctx))).rejects.toMatchObject({
      status: 'blocked',
      missing: ['--draft', '--entry-id'],
    });
    expect(await calls()).toEqual([]);
  });

  it('plans with read-only prerequisites, then runs the rest and resumes without repeating work', async () => {
    environment.SCRIPTED_DAOYUAN = JSON.stringify(passing);
    const ctx = await begin();
    const plan = await runPromise(verifySuite.run({ ...creatorInput, apply: false }, ctx));
    expect(plan).toMatchObject({ status: 'passed', data: { steps: [
      { check: 'creator-publication/operator', state: 'ran', status: 'passed' },
      { check: 'creator-publication/deployment', state: 'ran', status: 'passed' },
      { check: 'creator-publication/build', state: 'planned', command: 'daoyuan creator build --target preview' },
      { check: 'creator-publication/release', state: 'planned', reason: 'Needs creator-publication/build artifact' },
    ] } });
    expect(await calls()).toEqual([
      'auth whoami --target preview',
      `deploy wait --target preview --worker workshop --commit ${candidate} --timeout 0`,
    ]);

    const applied = await runPromise(verifySuite.run({ ...creatorInput, apply: true }, ctx));
    expect(applied).toMatchObject({ status: 'passed', data: { steps: [
      { state: 'completed' }, { state: 'ran', status: 'passed' }, { state: 'ran', status: 'passed' }, { state: 'ran', status: 'passed' },
    ] } });
    expect((await calls()).slice(2)).toEqual([
      `deploy wait --target preview --worker workshop --commit ${candidate} --timeout 0`,
      'creator build --target preview',
      `creator release --target preview --draft ${draft} --entry-id ${creatorInput.entryId} --artifact .daoyuan/runs/build/character-creator/character-creator.regex.json --apply`,
    ]);

    // A restart reports completed work and calls nothing.
    expect((await runPromise(verifySuite.run({ ...creatorInput, apply: true }, ctx))).data).toMatchObject({ steps: [
      { state: 'completed' }, { state: 'completed' }, { state: 'completed' }, { state: 'completed' },
    ] });
    expect(await calls()).toHaveLength(5);

    // The native suite was selected but is not started by the creator suite.
    const summary = await runPromise(report.run({ acceptance: 'suite' }, ctx));
    expect(summary.data).toMatchObject({
      outcome: 'incomplete',
      remaining: ['tavern-native/fixture', 'tavern-native/install-restore'],
    });
    expect(JSON.parse(await readFile(join(root, 'acceptance/suite/record.json'), 'utf8'))).toMatchObject({
      identities: { 'workshop-deployment': { deployment: { id: 'dep-1' } } },
    });
  }, 60_000);

  it('fails a check whose passing result cannot be recorded', async () => {
    const ctx = await begin(['creator-publication']);
    environment.SCRIPTED_DAOYUAN = JSON.stringify([
      { ...passing[0], clobber: join(root, 'acceptance/suite/record.json') },
      ...passing.slice(1),
    ]);

    const result = await runPromise(verifySuite.run({ ...creatorInput, apply: false }, ctx));

    expect(result).toMatchObject({ status: 'failed', data: { steps: [{
      check: 'creator-publication/operator', state: 'ran', status: 'failed',
      reason: expect.stringContaining('could not be recorded'),
    }, { state: 'not-run' }, { state: 'not-run' }, { state: 'not-run' }] } });
  }, 60_000);

  it('observes deployment drift before continuing a planned suite', async () => {
    environment.SCRIPTED_DAOYUAN = JSON.stringify(passing);
    const ctx = await begin();
    await runPromise(verifySuite.run({ ...creatorInput, apply: false }, ctx));
    environment.SCRIPTED_DAOYUAN = JSON.stringify([
      passing[0],
      { prefix: 'deploy wait', status: 'failed', reason: `${candidate} serves 0%`, data: { match: { candidatePercentage: 0, otherCommits: ['beef123'] } } },
    ]);
    const result = await runPromise(verifySuite.run({ ...creatorInput, apply: true }, ctx));
    expect(result).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('creator-publication/deployment'),
      data: {
        nextCommand: 'daoyuan debug deploy',
        steps: [{ state: 'completed', status: 'passed' }, { state: 'ran', status: 'failed' }, { state: 'not-run' }, { state: 'not-run' }],
      },
    });
    expect((await calls()).some((command) => command.startsWith('creator '))).toBe(false);
    expect(JSON.parse(await readFile(join(root, 'acceptance/suite/record.json'), 'utf8'))).toMatchObject({
      drift: [{ detail: `beef123 active instead of ${candidate}` }],
    });
  }, 60_000);

  it('reports an interrupted suite check without manually linking its run and resumes the remaining work', async () => {
    const ctx = await begin(['creator-publication']);
    environment.SCRIPTED_DAOYUAN = JSON.stringify([passing[0], passing[1], { prefix: 'creator build', hang: true }]);
    const child = spawn(process.execPath, [cliBin, 'verify', 'suite',
      '--acceptance', 'suite', '--suite', 'creator-publication', '--target', 'preview',
      '--candidate', candidate, '--draft', draft, '--entry-id', creatorInput.entryId, '--apply',
    ], { cwd: repositoryRoot, env: { ...process.env, ...environment }, stdio: 'ignore' });
    const exited = new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    try {
      await vi.waitFor(async () => {
        expect(await calls()).toContain('creator build --target preview');
      }, { timeout: 15_000 });
    } finally {
      child.kill('SIGINT');
      await exited;
    }
    expect((await runPromise(report.run({ acceptance: 'suite' }, ctx))).data).toMatchObject({
      outcome: 'interrupted',
      currentBlocker: { name: 'creator-publication/build' },
      remaining: ['creator-publication/release'],
    });

    environment.SCRIPTED_DAOYUAN = JSON.stringify(passing);
    expect(await runPromise(verifySuite.run({ ...creatorInput, apply: true }, ctx))).toMatchObject({ status: 'passed' });
    expect((await runPromise(report.run({ acceptance: 'suite' }, ctx))).data).toMatchObject({
      outcome: 'passed', resolvedBlockers: ['creator-publication/build'],
    });
  }, 60_000);

  it('rejects a moved candidate and a suite the acceptance did not select', async () => {
    const ctx = await begin(['creator-publication']);
    await expect(runPromise(verifySuite.run({ ...creatorInput, candidate: 'beef1234', apply: false }, ctx))).rejects.toThrow('start a new acceptance');
    await expect(runPromise(verifySuite.run({ acceptance: 'suite', suite: 'tavern-native', target: 'preview', candidate, apply: false }, ctx)))
      .rejects.toThrow('does not select tavern-native');
  });
});
