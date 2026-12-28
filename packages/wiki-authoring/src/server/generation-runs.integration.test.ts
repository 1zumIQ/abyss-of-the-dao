import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  runWikiGenerationLane,
  wikiGenerationWorkflowInputCodec,
  type WikiGenerationLaneRuntime,
  type WikiGenerationWorkflowInput,
  type WikiGenerationStartRuntime,
} from '../agent/generation';
import { wikiGenerationRuns } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { createRunWikiGenerationOperation, WikiGenerationOperationConflict, type WikiGenerationOperationPlan } from './generation-operation';

import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import { inRowCountedTransaction, type ReturnedRowsEntry } from '@daoyuan/database/testing/workshop/query-log';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import { readWikiEntryEditorState, readWikiEntryRevision } from '@daoyuan/wiki-authoring/server/entry-editor';
import { recordGeneratedWikiProposal, selectGeneratedWikiEntryRevision } from '@daoyuan/wiki-authoring/server/entry-revisions';
import {
  admitWikiGenerationLaneWriting,
  countUnresolvedWikiGenerationFailures,
  failPendingWikiGenerationLane,
  listWikiGenerationRuns,
  readWikiGenerationRun,
  readWikiGenerationRunFailures,
  readUnsettledWikiGenerationLanes,
  recordWikiGenerationRun,
  recordWikiGenerationRunInTransaction,
  settleWikiGenerationEntries,
  type WikiGenerationRunRecord,
} from '@daoyuan/wiki-authoring/server/generation-runs';
import { readWikiGenerationTargets } from '@daoyuan/wiki-authoring/server/generation-source';
import { pruneWikiHistory } from '@daoyuan/wiki-authoring/server/history';

import { wikiSourceFixtures, type WikiSourceFixtures } from './testing/source-fixtures';
import { runPromise } from '@daoyuan/effect-kit/run';

type WikiTestDatabase = WorkshopPGliteTestDatabase;

const MODEL = 'anthropic:direct/writer@default';
const SDK_REVISION = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const MATERIAL = 'a'.repeat(64);

let testDatabase: WikiTestDatabase;
let fixtures: WikiSourceFixtures;
let operator: string;
let packageRecordId: string;
let releaseId: string;
let entries: string[];

async function start(overrides: Partial<WikiGenerationRunRecord> = {}) {
  const record: WikiGenerationRunRecord = {
    runId: randomUUID(),
    releaseId,
    origin: { trigger: 'manual', actorProfileId: operator, retryOfRunId: null },
    scope: 'release',
    rewrite: false,
    fallback: false,
    model: MODEL,
    sdkRevision: SDK_REVISION,
    lanes: [[entries[0]!, entries[1]!], [entries[2]!]],
    skipped: [{ entryId: entries[3]!, reason: 'human' }],
    ...overrides,
  };
  const recording = await testDatabase.execute((database) => recordWikiGenerationRun(database, record));
  return { ...record, recording };
}

function selectResult(runId: string, entryId: string, rewrite = false) {
  return testDatabase.execute((database) => selectGeneratedWikiEntryRevision(database, {
    runId, rewrite,
    entryId,
    releaseId,
    content: { kind: 'lore', title: 'Sect', aliases: [], keywords: [], summary: 'A sect.', body: 'Body', category: 'factions' },
    images: [],
    related: [],
    model: MODEL,
    writingRuleRevision: SDK_REVISION,
    sourceMaterialHash: MATERIAL,
    actorProfileId: null,
  }));
}

async function select(runId: string, entryId: string, rewrite = false): Promise<string> {
  const outcome = await selectResult(runId, entryId, rewrite);
  if (outcome.status !== 'selected') throw new Error(`Expected a selection, got ${outcome.status}`);
  return outcome.revision.revisionId;
}

function run(runId: string) {
  return testDatabase.execute((database) => readWikiGenerationRun(database, runId));
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  fixtures = wikiSourceFixtures(testDatabase);
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    operator = await fixtures.insertProfile('Operator');
    packageRecordId = await fixtures.insertPackage('pack');
    entries = [];
    for (let index = 0; index < 4; index += 1) entries.push(await fixtures.insertEntry(packageRecordId));
    releaseId = await fixtures.insertRelease(packageRecordId, '1.0.0', entries);
  });
});

describe('manual generation operations', () => {
  const work = 'dlc:daoyuan.pack';
  const instanceId = ({ runId, lane }: { runId: string; lane: number }) => `wiki-generation-${runId}-${lane}`;
  function operation(deliver: WikiGenerationStartRuntime['startLane'], database: WorkshopDatabaseExecutor = testDatabase.execute) {
    return createRunWikiGenerationOperation(database, () => ({
      enabled: async () => true,
      readSettings: async () => ({
        agent: { provider: 'writer', model: 'writer', effort: null, max_steps: 200, prompt_timeout_minutes: 25, sdk_revision: SDK_REVISION },
        providers: [{ provider: 'writer', access: 'anthropic', base_url: null, api_key_secret: 'WIKI_AGENT_KEY_WRITER' }],
      }),
      readTargets: (id) => testDatabase.execute((db) => readWikiGenerationTargets(db, id)),
      readSdkManifest: async () => ({ contract: 2, revision: SDK_REVISION, trusted: [], network: { allow: [] } }),
      credentialAvailable: async () => true,
      newRunId: randomUUID,
      reportStartFailure() {},
      startLane: deliver,
    }), instanceId);
  }

  async function propose(input: WikiGenerationWorkflowInput) {
    for (const entryId of input.groups.flat()) {
      await testDatabase.execute((db) => recordGeneratedWikiProposal(db, {
        runId: input.runId, releaseId: input.releaseId, version: input.version, entryId,
        content: { kind: 'lore', title: 'Sect', aliases: [], keywords: [], summary: 'A sect.', body: 'Body', category: 'factions' },
        images: [], related: [],
      }));
    }
  }

  const decode = (result: unknown) => z.array(z.uuid()).parse(result);
  function planWorks(works: string[], retryOfRunId: string | null = null): () => Promise<WikiGenerationOperationPlan<string[]>> {
    return async () => ({
      requests: works.map((packageId) => ({
        packageId, review: true, apply: true, origin: { trigger: 'manual', retryOfRunId, actorProfileId: operator },
      })),
      result: (starts) => starts.flatMap((start) => {
        if (start.status !== 'ready') throw new Error(`Expected a ready proposal run, got ${start.status}`);
        return start.runs.flatMap(({ runId }) => runId === null ? [] : [runId]);
      }),
    });
  }

  const frozenCommand = {
    actorProfileId: '018f0000-0000-7000-8000-000000000001', id: '018f0000-0000-7000-8000-000000000002',
    command: 'regenerate', input: { type: 'entries', entries: [{ entryId: '018f0000-0000-7000-8000-000000000003', revisionId: null }] },
  } as const;

  it('returns the original run from a frozen v1 bulk receipt after its run history has been pruned', async () => {
    // These persisted bytes and lookup key are independent of the current receipt writer.
    await testDatabase.database.query(`
      insert into workshop_wiki_generation_operations (key, receipt) values (
        '4f40d78ee48451c0c3ffe185e94560d540daff4d426e358b0b06a4c56483818d',
        '{"schemaVersion":1,"data":{
          "inputHash":"2252b8ed91057ff956840a5a90322ee9a464016482acb071495e59e6509781ad",
          "pending":[],"failedWorkflows":[],"result":{"action":"regenerate","overflow":false,"works":[{
            "packageId":"dlc:daoyuan.pack","title":"Pack","status":"ready","reason":null,"entries":1,"lanes":1,
            "kept":{"human":0,"hidden":0,"newer_source":0,"unchanged_source":0,"in_progress":0},
            "runIds":["018f0000-0000-7000-8000-000000000004"]
          }]}}}'::jsonb
      )
    `);
    const result = await operation(async (input) => instanceId(input))(frozenCommand, (stored) => stored, planWorks([]));
    expect(result).toMatchObject({ works: [{ runIds: ['018f0000-0000-7000-8000-000000000004'] }] });
  });

  it('delivers a pending v1 lane with the higher budget it pinned before the limits fell', async () => {
    const { runId } = await start({ lanes: [entries], skipped: [] });
    await testDatabase.database.query(`
      insert into workshop_wiki_generation_operations (key, receipt) values (
        '4f40d78ee48451c0c3ffe185e94560d540daff4d426e358b0b06a4c56483818d',
        '{"schemaVersion":1,"data":{
          "inputHash":"2252b8ed91057ff956840a5a90322ee9a464016482acb071495e59e6509781ad",
          "pending":[{"runId":"${runId}","lane":0,"groupSizes":[4],"settings":{
            "provider":{"id":"direct","access":"anthropic","baseUrl":null,"apiKeySecret":"WIKI_AGENT_KEY_DIRECT","gateway":null},
            "model":"writer","effort":null,"maxSteps":800,"promptTimeoutMinutes":120,
            "sdkRevision":"ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8"
          }}],"failedWorkflows":[],"result":["${runId}"]}}'::jsonb
      )
    `);
    const delivered: unknown[] = [];
    const execute = operation(async (input, settings) => {
      delivered.push(settings);
      return instanceId(input);
    });
    await execute(frozenCommand, decode, planWorks([]));
    expect(delivered).toMatchObject([{ maxSteps: 800, promptTimeoutMinutes: 120 }]);
  });

  it('replays the same settled proposal retry while a new intentional retry can write again', async () => {
    const prior = await start({ rewrite: true, lanes: [entries], skipped: [] });
    await testDatabase.execute((db) => failPendingWikiGenerationLane(db, { runId: prior.runId, lane: 0, reason: 'provider' }));
    const started: string[] = [];
    const execute = operation(async (input) => {
      started.push(input.runId);
      await propose(input);
      return instanceId(input);
    });
    const command = { command: 'retry' as const, actorProfileId: operator, input: { runId: prior.runId }, id: randomUUID() };
    const admit = planWorks([work], prior.runId);
    const first = await execute(command, decode, admit);
    expect(await run(first[0]!)).toMatchObject({ run: { status: 'succeeded', retryOfRunId: prior.runId } });
    expect(await execute(command, decode, admit)).toEqual(first);
    await expect(execute({ ...command, input: { runId: randomUUID() } }, decode, admit)).rejects.toBeInstanceOf(WikiGenerationOperationConflict);
    const next = await execute({ ...command, id: randomUUID() }, decode, admit);
    expect(next).not.toEqual(first);
    expect(started).toEqual([...first, ...next]);
  });

  it('resumes only undelivered works after interruption without reevaluating a bulk filter', async () => {
    const other = 'dlc:daoyuan.other';
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      const id = await fixtures.insertPackage('other');
      await fixtures.insertRelease(id, '2.0.0', [await fixtures.insertEntry(id)]);
    });
    const delivered: string[] = [];
    let disconnected = false;
    const deliver: WikiGenerationStartRuntime['startLane'] = async (input) => {
      if (disconnected) throw new Error('Connection lost');
      await propose(input);
      delivered.push(input.packageId);
      if (delivered.length === 1) disconnected = true;
      return instanceId(input);
    };
    const command = { command: 'regenerate' as const, actorProfileId: operator, input: { filter: 'all' }, id: randomUUID() };
    const abrupt = operation(deliver, (query) => {
      if (disconnected) throw new Error('Connection lost');
      return testDatabase.execute(query);
    });
    await expect(abrupt(command, decode, planWorks([work, other]))).rejects.toThrow();
    expect(delivered).toHaveLength(1);
    disconnected = false;
    const result = await operation(deliver)(command, decode, planWorks([]));
    expect(result).toHaveLength(2);
    expect(delivered.sort()).toEqual([other, work]);
  });

  it('keeps an admitted lane pending when a competing replay loses its start response', async () => {
    const command = { command: 'generate' as const, actorProfileId: operator, input: { work }, id: randomUUID() };
    let releaseStart!: () => void;
    let signalStart!: (input: WikiGenerationWorkflowInput) => void;
    const waiting = new Promise<void>((resolve) => { releaseStart = resolve; });
    const entered = new Promise<WikiGenerationWorkflowInput>((resolve) => { signalStart = resolve; });
    const first = operation(async (input) => {
      signalStart(input);
      await waiting;
      return instanceId(input);
    })(command, decode, planWorks([work]));
    const lane = await entered;
    const competing = operation(async () => { throw new Error('Response lost'); });
    await expect(competing(command, decode, planWorks([]))).rejects.toThrow();
    expect(await run(lane.runId)).toMatchObject({ run: { status: 'running', failed: 0 } });
    releaseStart();
    expect(await first).toEqual([lane.runId]);
    expect(await competing(command, decode, planWorks([]))).toEqual([lane.runId]);
  });
});

describe('Wiki history maintenance', () => {
  it('previews a finished run and deletes it with its results while retaining its revision and retry', async () => {
    const entryId = entries[0]!;
    const ancestor = await start({ lanes: [[entryId]], skipped: [] });
    await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: ancestor.runId, lane: 0, reason: 'provider',
    }));
    const first = await start({
      lanes: [[entryId, entries[1]!]], skipped: [],
      origin: { trigger: 'manual', actorProfileId: operator, retryOfRunId: ancestor.runId },
    });
    const revisionId = await select(first.runId, entryId);
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, first.runId, [
      { entryId, status: 'selected', revisionId },
      { entryId: entries[1]!, status: 'failed', reason: 'provider' },
    ]));
    const retry = await start({
      lanes: [[entries[1]!]], skipped: [],
      origin: { trigger: 'manual', actorProfileId: operator, retryOfRunId: first.runId },
    });
    await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: retry.runId, lane: 0, reason: 'interrupted',
    }));

    const prune = (apply: boolean) => testDatabase.execute((database) =>
      pruneWikiHistory(database, { runIds: [ancestor.runId, first.runId], revisionIds: [], apply }));
    expect(await prune(false)).toMatchObject({
      applied: false, blockers: [], clearedRetryLinks: [retry.runId],
      runs: expect.arrayContaining([
        expect.objectContaining({ runId: ancestor.runId, entryIds: [entryId] }),
        expect.objectContaining({ runId: first.runId, entryIds: [entryId, entries[1]].sort() }),
      ]),
    });
    expect(await run(first.runId)).not.toBeNull();
    expect(await prune(true)).toMatchObject({ applied: true });
    expect(await run(first.runId)).toBeNull();
    expect(await run(ancestor.runId)).toBeNull();
    expect(await run(retry.runId)).toMatchObject({ run: { status: 'failed', retryOfRunId: null } });
    expect(await testDatabase.execute((database) => readWikiEntryRevision(database, entryId, revisionId))).not.toBeNull();
    expect(await prune(true)).toMatchObject({ applied: true, runs: [], missingRunIds: [ancestor.runId, first.runId] });
  });

  it('removes an old selected revision without changing the head or its retained generation result', async () => {
    const entryId = entries[0]!;
    const stored = await start({ lanes: [[entryId]], skipped: [], rewrite: true });
    const revisionId = await select(stored.runId, entryId, true);
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, stored.runId, [
      { entryId, status: 'selected', revisionId },
    ]));
    const replacement = await start({ lanes: [[entryId]], skipped: [], rewrite: true });
    const headId = await select(replacement.runId, entryId, true);
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, replacement.runId, [
      { entryId, status: 'selected', revisionId: headId },
    ]));
    const running = await start({ lanes: [[entries[1]!]], skipped: [] });

    const request = { revisionIds: [revisionId], runIds: [replacement.runId], apply: true };
    expect(await testDatabase.execute((database) => pruneWikiHistory(database, {
      ...request, runIds: [replacement.runId, running.runId], revisionIds: [headId, revisionId],
    }))).toMatchObject({
      applied: false,
      blockers: expect.arrayContaining([
        { kind: 'current_revision', id: headId },
        { kind: 'running_generation', id: running.runId },
      ]),
    });
    expect(await testDatabase.execute((database) => readWikiEntryRevision(database, entryId, revisionId))).not.toBeNull();
    expect(await run(replacement.runId)).not.toBeNull();
    expect(await testDatabase.execute((database) => pruneWikiHistory(database, request))).toMatchObject({
      applied: true, clearedParents: [headId], clearedResults: [{ runId: stored.runId, entryId }],
    });
    expect(await run(stored.runId)).toMatchObject({
      entries: [{ outcome: 'selected', revisionId: null }],
      run: { written: 1, status: 'succeeded' },
    });
    expect(await testDatabase.execute((database) => readWikiEntryRevision(database, entryId, revisionId))).toBeNull();
    expect(await run(replacement.runId)).toBeNull();
    // An old Workflow replay still carries its authorized same-release rewrite.
    expect(await selectResult(stored.runId, entryId, true)).toEqual({ status: 'not_found' });
    expect(await testDatabase.execute((database) => readWikiEntryEditorState(database, entryId)))
      .toMatchObject({ head: { revisionId: headId, parentRevisionId: null, visibility: 'listed' } });
  });
});

describe('writing admission across runs', () => {
  const admitted = (runId: string, lane: number) => testDatabase.execute((database) => (
    admitWikiGenerationLaneWriting(database, { runId, lane }, 3)
  ));
  /** Two runs of two lanes each, the first recorded first. */
  async function twoRuns() {
    const first = await start({ lanes: [[entries[0]!], [entries[1]!]], skipped: [] });
    const second = await start({ lanes: [[entries[2]!], [entries[3]!]], skipped: [] });
    return { first: first.runId, second: second.runId };
  }

  it('admits the oldest lanes that still hold pending entries, up to the limit, in the order runs started', async () => {
    const { first, second } = await twoRuns();
    expect(await Promise.all([admitted(first, 0), admitted(first, 1), admitted(second, 0), admitted(second, 1)]))
      .toEqual([true, true, true, false]);
  });

  it.each([
    ['settles its last entry', (runId: string) => testDatabase.execute((database) => settleWikiGenerationEntries(database, runId, [
      { entryId: entries[1]!, status: 'failed', reason: 'unanswered' },
    ]))],
    ['is failed by reconciliation', (runId: string) => testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId, lane: 1, reason: 'interrupted',
    }))],
  ])('admits the next lane once an admitted lane %s', async (_, settle) => {
    const { first, second } = await twoRuns();
    await settle(first);
    expect(await admitted(second, 1)).toBe(true);
  });

  it('stamps a run\'s start once it holds the run-order lock, not when its transaction began', async () => {
    // One PGlite connection cannot hold two transactions at once, so this pins what makes start order follow
    // commit order: the stamp is taken by the insert, after the lock that every recording holds until it commits.
    const runId = randomUUID();
    const { began, startedAt } = await testDatabase.execute((database) => database.transaction(async (transaction) => {
      const [now] = (await transaction.execute(sql`select now() as began`)).rows as { began: string | Date }[];
      await transaction.execute(sql`select pg_sleep(0.05)`);
      await runPromise(recordWikiGenerationRunInTransaction(transaction, {
        runId, releaseId, origin: { trigger: 'manual', actorProfileId: operator, retryOfRunId: null }, scope: 'release',
        rewrite: false, fallback: false, model: MODEL, sdkRevision: SDK_REVISION, lanes: [[entries[0]!]], skipped: [],
      }));
      const [run] = await transaction.select({ startedAt: wikiGenerationRuns.startedAt }).from(wikiGenerationRuns)
        .where(eq(wikiGenerationRuns.runId, runId));
      return { began: new Date(now!.began), startedAt: run!.startedAt };
    }));
    expect(startedAt.getTime() - began.getTime()).toBeGreaterThanOrEqual(50);
  });

  it('admits a waiting lane once an admitted lane\'s Workflow fails and records its interruption', async () => {
    const one = (runId: string, lane: number) => testDatabase.execute((database) => (
      admitWikiGenerationLaneWriting(database, { runId, lane }, 1)
    ));
    const first = await start({ lanes: [[entries[0]!]], skipped: [] });
    const second = await start({ lanes: [[entries[1]!]], skipped: [] });
    expect(await one(second.runId, 0)).toBe(false);
    const storageError = new Error('Release storage unavailable');
    const unused = async (): Promise<never> => {
      throw new Error('This lane fails before it uses this');
    };
    const runtime: WikiGenerationLaneRuntime = {
      readSettings: async () => ({
        provider: { id: 'writer', access: 'anthropic', baseUrl: null, apiKeySecret: 'WIKI_AGENT_KEY_WRITER', gateway: null },
        model: 'writer', effort: null, maxSteps: 200, promptTimeoutMinutes: 25, sdkRevision: SDK_REVISION,
      }),
      credentialAvailable: async () => true,
      readReferenceIndex: async () => ({ versions: [] }),
      prepareImages: async () => ({ pending: 0, created: 0, images: {}, document: { entries: {} } }),
      admitWriting: ({ runId, lane }) => one(runId, lane),
      // The lane is admitted, then loses its source and its Workflow fails.
      loadRelease: async () => { throw storageError; },
      failPending: (input) => testDatabase.execute((database) => failPendingWikiGenerationLane(database, input)),
      claimUsage: async () => null,
      observeInterruption: () => undefined,
      release: async () => undefined,
      reportWarning: () => undefined,
      now: () => 0,
      prepareAgent: unused, beginGroup: unused, readConversationBudget: unused, narrowGroup: unused, clearTurn: unused,
      readCommitted: unused, refreshImages: unused, select: unused, readProposed: unused, propose: unused,
      startPublication: unused, settle: unused,
    };
    const payload = wikiGenerationWorkflowInputCodec.encode({
      runId: first.runId, lane: 0, packageId: 'dlc:daoyuan.pack', releaseId, version: '1.0.0',
      actorProfileId: operator, groups: [[entries[0]!]], rewrite: false, review: true,
    });
    const step = {
      executionId: first.runId,
      do: async <Result>(_name: string, _policy: unknown, callback: () => Promise<Result>) => callback(),
      sleep: unused,
      prompt: unused,
    };

    await expect(runWikiGenerationLane(payload, step, runtime)).rejects.toBe(storageError);
    expect(await one(second.runId, 0)).toBe(true);
  });
});

describe('the Wiki generation run record', () => {
  it('records no run whose entries another running run still writes, until that run settles them', async () => {
    const first = await start({ lanes: [[entries[0]!, entries[1]!]], skipped: [] });
    expect(first.recording).toEqual({ status: 'recorded' });

    const overlapping = await start({ lanes: [[entries[1]!, entries[2]!]], skipped: [] });
    expect(overlapping.recording).toEqual({ status: 'busy', entryIds: [entries[1]] });
    expect(await run(overlapping.runId)).toBeNull();
    const targets = await testDatabase.execute((database) => readWikiGenerationTargets(database, 'dlc:daoyuan.pack'));
    expect(targets?.releases[0]?.entries.filter((entry) => entry.inProgress).map((entry) => entry.entryId))
      .toEqual([entries[0], entries[1]]);

    await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: first.runId, lane: 0, reason: 'interrupted',
    }));
    expect((await start({ lanes: [[entries[1]!, entries[2]!]], skipped: [] })).recording).toEqual({ status: 'recorded' });
  });

  it('plans and records a changed release while the previous release is still writing the entry', async () => {
    const entryId = entries[0]!;
    const lane = { lanes: [[entryId]], skipped: [] };
    const previous = await start(lane);
    const nextRelease = await withReplicaFixtureWrites(testDatabase.database, () =>
      fixtures.insertRelease(packageRecordId, '2.0.0', [entryId]));

    const targets = await testDatabase.execute((database) => readWikiGenerationTargets(database, 'dlc:daoyuan.pack'));
    expect(targets?.releases).toMatchObject([{
      releaseId: nextRelease, entries: [{ entryId, refusal: null, inProgress: false }],
    }]);
    expect((await start({ ...lane, releaseId: nextRelease })).recording).toEqual({ status: 'recorded' });
    expect(await selectResult(previous.runId, entryId)).toEqual({ status: 'superseded', reason: 'changed_source' });
  });

  it('finds the same run again on a replay instead of calling its own entries busy', async () => {
    const { recording: _first, ...record } = await start({ lanes: [[entries[0]!]], skipped: [] });
    expect(await testDatabase.execute((database) => recordWikiGenerationRun(database, record)))
      .toEqual({ status: 'recorded' });
    expect(await run(record.runId)).toMatchObject({ run: { planned: 1 } });
  });

  it('allows unknown Workflow recovery only after the lane has aged past its start grace periods', async () => {
    const started = await start();
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, started.runId, [
      { entryId: entries[2]!, status: 'failed', reason: 'provider' },
    ]));
    const now = Date.now();
    const unsettled = (age: number) => testDatabase.execute((database) =>
      readUnsettledWikiGenerationLanes(database, now + age));
    expect(await unsettled(0)).toEqual([]);
    expect(await unsettled(60 * 60_000)).toEqual([{ runId: started.runId, lane: 0 }]);
    expect(await unsettled(3 * 24 * 60 * 60_000)).toEqual([
      { runId: started.runId, lane: 0, inactiveSince: expect.any(Date) },
    ]);
  });

  it('reaches lanes beyond the first bounded batch while all earlier lanes are still active', async () => {
    const lanes = entries.map((entryId) => [entryId]);
    for (let index = 0; index < 13; index += 1) {
      const release = await withReplicaFixtureWrites(testDatabase.database, () =>
        fixtures.insertRelease(packageRecordId, `2.0.${index}`, entries));
      await start({ releaseId: release, lanes, skipped: [] });
    }
    await testDatabase.database.query('select setseed(0.5)');
    const seen = new Set<string>();
    const now = Date.now() + 60 * 60_000;
    for (let pass = 0; pass < 10 && seen.size < 52; pass += 1) {
      const batch = await testDatabase.execute((database) => readUnsettledWikiGenerationLanes(database, now));
      expect(batch.length).toBeLessThan(52);
      for (const { runId, lane } of batch) seen.add(`${runId}-${lane}`);
    }
    expect(seen.size).toBe(52);
  });

  it.each(['settled entry', 'unsettled selection'] as const)(
    'preserves a lane whose unknown Workflow has recent progress from a %s', async (progress) => {
      const started = await start();
      const cutoff = new Date(Date.now() - 60_000);
      if (progress === 'unsettled selection') {
        await select(started.runId, entries[0]!);
      } else {
        await testDatabase.execute((database) => settleWikiGenerationEntries(database, started.runId, [
          { entryId: entries[0]!, status: 'refused', problems: ['Missing source'] },
        ]));
      }
      expect(await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
        runId: started.runId, lane: 0, reason: 'not_started', inactiveSince: cutoff,
      }))).toBe(false);
      expect((await run(started.runId))?.entries).toContainEqual(expect.objectContaining({
        entryId: entries[1], outcome: 'pending',
      }));
    },
  );

  it('counts what its lanes settle and finishes once nothing is pending', async () => {
    const started = await start();
    // A replayed start records nothing twice.
    await testDatabase.execute((database) => recordWikiGenerationRun(database, started));
    expect((await run(started.runId))?.run).toMatchObject({
      status: 'running', planned: 3, written: 0, skipped: 1, failed: 0, lanes: 2,
      actor: { displayName: 'Operator' }, title: 'Pack 1.0.0', version: '1.0.0', finishedAt: null,
    });

    const revisionId = await select(started.runId, entries[0]!);
    const lane0 = [
      { entryId: entries[0]!, status: 'selected', revisionId },
      { entryId: entries[1]!, status: 'refused', problems: ['a citation does not resolve', 'too long'] },
    ] as const;
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, started.runId, lane0));
    // A replayed step settles nothing again.
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, started.runId, lane0));
    expect((await run(started.runId))?.run).toMatchObject({ status: 'running', written: 1, failed: 1 });

    await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: started.runId, lane: 1, reason: 'interrupted',
    }));
    const finished = await run(started.runId);
    expect(finished?.run).toMatchObject({ status: 'partial', written: 1, skipped: 1, failed: 2 });
    expect(finished?.run.finishedAt).toBeInstanceOf(Date);
    expect(finished?.entries.map(({ entryId, outcome, reason, problems }) => ({ entryId, outcome, reason, problems })))
      .toEqual([
        { entryId: entries[2], outcome: 'failed', reason: 'interrupted', problems: null },
        { entryId: entries[1], outcome: 'refused', reason: null, problems: 'a citation does not resolve\ntoo long' },
        { entryId: entries[3], outcome: 'skipped', reason: 'human', problems: null },
        { entryId: entries[0], outcome: 'selected', reason: null, problems: null },
      ].sort((left, right) => {
        const order = ['failed', 'refused', 'pending', 'superseded', 'skipped', 'selected'];
        return order.indexOf(left.outcome) - order.indexOf(right.outcome)
          || left.entryId!.localeCompare(right.entryId!);
      }));
    expect(await testDatabase.execute((database) => readWikiGenerationRunFailures(database, started.runId)))
      .toEqual({ packageId: 'dlc:daoyuan.pack', status: 'partial', rewrite: false, entryIds: [entries[1], entries[2]].sort() });
  });

  it('settles a group with one failure reason in a single entry update', async () => {
    const { runId } = await start({ lanes: [entries], skipped: [] });
    const statements: ReturnedRowsEntry[] = [];
    await inRowCountedTransaction(testDatabase.database, statements, (transaction) => settleWikiGenerationEntries(
      transaction, runId, entries.map((entryId) => ({ entryId, status: 'failed', reason: 'provider' })),
    ));
    const updates = statements.filter(({ query }) => query.startsWith('update "workshop_wiki_generation_run_entries"'));
    expect(updates.map(({ rowCount }) => rowCount)).toEqual([entries.length]);
  });

  it('counts a group failure once per pending entry and keeps the first result for repeated entries', async () => {
    const { runId } = await start({ lanes: [entries], skipped: [] });
    const settle = () => testDatabase.execute((database) => settleWikiGenerationEntries(database, runId, [
      { entryId: entries[0]!, status: 'failed', reason: 'provider' },
      { entryId: entries[1]!, status: 'failed', reason: 'provider' },
      { entryId: entries[1]!, status: 'failed', reason: 'timeout' },
      { entryId: entries[2]!, status: 'superseded', reason: 'newer_source' },
      { entryId: entries[2]!, status: 'failed', reason: 'provider' },
    ]));
    await settle();
    await settle();
    const result = await run(runId);
    expect(result?.run).toMatchObject({ status: 'running', failed: 2, skipped: 1 });
    expect(Object.fromEntries(result!.entries.map((entry) => [entry.entryId, entry.reason]))).toEqual({
      [entries[0]!]: 'provider', [entries[1]!]: 'provider', [entries[2]!]: 'newer_source', [entries[3]!]: null,
    });
  });

  it('records the selection a stopped lane committed instead of failing it', async () => {
    const started = await start();
    // The lane wrote the first entry and stopped before recording it.
    const revisionId = await select(started.runId, entries[0]!);

    const settle = () => testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: started.runId, lane: 0, reason: 'interrupted',
    }));
    expect(await settle()).toBe(true);
    expect(await settle()).toBe(false);

    const record = await run(started.runId);
    // Lane 1 still holds a pending entry, so the run keeps running.
    expect(record?.run).toMatchObject({ status: 'running', written: 1, failed: 1 });
    expect(record?.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ entryId: entries[0], outcome: 'selected', revisionId, reason: null }),
      expect.objectContaining({ entryId: entries[1], outcome: 'failed', reason: 'interrupted', revisionId: null }),
    ]));
  });

  it('records the entries a run keeps because their content is unchanged', async () => {
    const started = await start({ lanes: [[entries[0]!]], skipped: [{ entryId: entries[1]!, reason: 'unchanged_source' }] });
    expect((await run(started.runId))?.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ entryId: entries[1], outcome: 'skipped', reason: 'unchanged_source' }),
    ]));
  });

  it('finishes succeeded when nothing failed and failed when nothing was written', async () => {
    const clean = await start({ lanes: [[entries[0]!]], skipped: [] });
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, clean.runId, [
      { entryId: entries[0]!, status: 'superseded', reason: 'newer_source' },
    ]));
    expect((await run(clean.runId))?.run).toMatchObject({ status: 'succeeded', written: 0, skipped: 1 });

    const lost = await start({ lanes: [[entries[1]!]], skipped: [] });
    await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: lost.runId, lane: 0, reason: 'sandbox_unavailable',
    }));
    expect((await run(lost.runId))?.run).toMatchObject({ status: 'failed', failed: 1 });
  });

  it('lists runs newest first with totals, and counts failures nobody retried', async () => {
    const failing = await start({ lanes: [[entries[0]!]], skipped: [] });
    await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: failing.runId, lane: 0, reason: 'provider',
    }));
    const running = await start({ lanes: [[entries[1]!]], skipped: [] });

    const list = (query: Partial<Parameters<typeof listWikiGenerationRuns>[1]> = {}) => testDatabase.execute(
      (database) => listWikiGenerationRuns(database, { search: '', status: 'all', startedBy: 'anyone', cursor: null, limit: 1, ...query }),
    );
    const first = await list();
    expect(first.total).toBe(2);
    expect(first.items).toHaveLength(1);
    const second = await list({ cursor: first.nextCursor });
    expect(new Set([first.items[0]!.runId, second.items[0]!.runId])).toEqual(new Set([failing.runId, running.runId]));
    expect(second.nextCursor).toBeNull();
    expect((await list({ status: 'failures', limit: 50 })).items.map(({ runId }) => runId)).toEqual([failing.runId]);
    expect((await list({ status: 'running', limit: 50 })).items.map(({ runId }) => runId)).toEqual([running.runId]);
    expect((await list({ search: 'no such work', limit: 50 })).total).toBe(0);
    // Both runs were started by an operator; none followed a Registry event.
    expect((await list({ startedBy: 'manual', limit: 50 })).total).toBe(2);
    expect((await list({ startedBy: 'automatic', limit: 50 })).total).toBe(0);
    expect((await list({ search: 'dlc:daoyuan.pack', limit: 50 })).total).toBe(2);

    const now = new Date(Date.now() + 60_000);
    expect(await testDatabase.execute((database) => countUnresolvedWikiGenerationFailures(database, now, 100))).toBe(1);
    await start({
      lanes: [[entries[0]!]],
      skipped: [],
      origin: { trigger: 'manual', actorProfileId: operator, retryOfRunId: failing.runId },
    });
    expect(await testDatabase.execute((database) => countUnresolvedWikiGenerationFailures(database, now, 100))).toBe(0);
    expect((await run(failing.runId))?.run.retried).toBe(true);
  });

  it('keeps runs, outcomes and revisions as history the guards protect', async () => {
    const started = await start({ lanes: [[entries[0]!]], skipped: [] });
    const revisionId = await select(started.runId, entries[0]!);
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, started.runId, [
      { entryId: entries[0]!, status: 'selected', revisionId },
    ]));

    await expect(fixtures.query('delete from workshop_wiki_generation_runs where run_id = $1', [started.runId]))
      .rejects.toThrow('retained history');
    await expect(fixtures.query('delete from workshop_wiki_generation_run_entries where run_id = $1', [started.runId]))
      .rejects.toThrow('retained history');
    await expect(fixtures.query(
      `update workshop_wiki_generation_run_entries set outcome = 'failed', reason = 'x', revision_id = null
       where run_id = $1`,
      [started.runId],
    )).rejects.toThrow('settles once');
    await expect(fixtures.query(
      'update workshop_wiki_generation_runs set written = written + 1 where run_id = $1',
      [started.runId],
    )).rejects.toThrow('immutable');

    await expect(fixtures.query(
      `update workshop_wiki_entry_revisions set visibility = 'hidden' where revision_id = $1`,
      [revisionId],
    )).rejects.toThrow('immutable except for one review marker');
    await fixtures.query(
      'update workshop_wiki_entry_revisions set reviewed_at = now(), reviewed_by_profile_id = $2 where revision_id = $1',
      [revisionId, operator],
    );
    await expect(fixtures.query(
      'update workshop_wiki_entry_revisions set reviewed_at = now(), reviewed_by_profile_id = $2 where revision_id = $1',
      [revisionId, operator],
    )).rejects.toThrow('immutable except for one review marker');

    await testDatabase.database.exec(`
      create role wiki_test_runtime;
      grant usage on schema public to wiki_test_runtime;
      grant select, delete on workshop_wiki_generation_run_entries to wiki_test_runtime;
      grant execute on function workshop_wiki_history_maintenance_allowed(oid) to wiki_test_runtime;
      set role wiki_test_runtime;
      set daoyuan.wiki_history_prune = 'on';
    `);
    try {
      await expect(fixtures.query('delete from workshop_wiki_generation_run_entries where run_id = $1', [started.runId]))
        .rejects.toThrow('retained history');
    } finally {
      await testDatabase.database.exec('reset daoyuan.wiki_history_prune; reset role');
    }
  });
});
