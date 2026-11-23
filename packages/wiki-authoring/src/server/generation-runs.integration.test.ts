import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
} from '@daoyuan/database/testing/workshop/pglite';

import { readWikiEntryEditorState, readWikiEntryRevision } from '@daoyuan/wiki-authoring/server/entry-editor';
import { selectGeneratedWikiEntryRevision } from '@daoyuan/wiki-authoring/server/entry-revisions';
import {
  countUnresolvedWikiGenerationFailures,
  failPendingWikiGenerationLane,
  listWikiGenerationRuns,
  readWikiGenerationRun,
  readWikiGenerationRunFailures,
  readUnsettledWikiGenerationLanes,
  recordWikiGenerationRun,
  settleWikiGenerationEntries,
  type WikiGenerationRunRecord,
} from '@daoyuan/wiki-authoring/server/generation-runs';
import { readWikiGenerationTargets } from '@daoyuan/wiki-authoring/server/generation-source';
import { pruneWikiHistory } from '@daoyuan/wiki-authoring/server/history';

import { wikiSourceFixtures, type WikiSourceFixtures } from './testing/source-fixtures';

type WikiTestDatabase = Awaited<ReturnType<typeof createWorkshopPGliteTestDatabase>>;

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

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  fixtures = wikiSourceFixtures(testDatabase);
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    operator = await fixtures.insertProfile('Operator');
    packageRecordId = await fixtures.insertPackage('pack');
    entries = [];
    for (let index = 0; index < 4; index += 1) entries.push(await fixtures.insertEntry(packageRecordId));
    releaseId = await fixtures.insertRelease(packageRecordId, '1.0.0', entries);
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

afterEach(async () => {
  await testDatabase.close();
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

  it('lists the lanes of runs started before an instant that still hold pending entries', async () => {
    const started = await start();
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, started.runId, [
      { entryId: entries[2]!, status: 'failed', reason: 'provider' },
    ]));
    const unsettled = (startedBefore: Date) => testDatabase.execute((database) => readUnsettledWikiGenerationLanes(
      database, { startedBefore, limit: 10 },
    ));
    expect(await unsettled(new Date(Date.now() + 60_000))).toEqual([
      expect.objectContaining({ runId: started.runId, lane: 0 }),
    ]);
    expect(await unsettled(new Date(Date.now() - 60_000))).toEqual([]);
  });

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

  it('records the selection a stopped lane committed instead of failing it', async () => {
    const started = await start();
    // The lane wrote the first entry and stopped before recording it.
    const revisionId = await select(started.runId, entries[0]!);

    await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: started.runId, lane: 0, reason: 'interrupted',
    }));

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
