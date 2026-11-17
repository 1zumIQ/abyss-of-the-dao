import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  withReplicaFixtureWrites,
} from '@daoyuan/database/testing/workshop/pglite';

import { selectGeneratedWikiEntryRevision } from '@daoyuan/wiki-authoring/server/entry-revisions';
import {
  countUnresolvedWikiGenerationFailures,
  failPendingWikiGenerationLane,
  listWikiGenerationRuns,
  readWikiGenerationRun,
  readWikiGenerationRunFailures,
  recordWikiGenerationRun,
  settleWikiGenerationEntries,
  type WikiGenerationRunRecord,
} from '@daoyuan/wiki-authoring/server/generation-runs';

import { wikiSourceFixtures, type WikiSourceFixtures } from './testing/source-fixtures';

type WikiTestDatabase = Awaited<ReturnType<typeof createWorkshopPGliteTestDatabase>>;

const MODEL = 'anthropic:direct/writer@default';
const SDK_REVISION = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';

let testDatabase: WikiTestDatabase;
let fixtures: WikiSourceFixtures;
let operator: string;
let releaseId: string;
let entries: string[];

function record(overrides: Partial<WikiGenerationRunRecord> = {}): WikiGenerationRunRecord {
  return {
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
}

async function select(entryId: string, operationId = randomUUID()): Promise<string> {
  const outcome = await testDatabase.execute((database) => selectGeneratedWikiEntryRevision(database, {
    operationId,
    entryId,
    releaseId,
    content: { kind: 'lore', title: 'Sect', aliases: [], keywords: [], summary: 'A sect.', body: 'Body', category: 'factions' },
    images: [],
    related: [],
    model: MODEL,
    writingRuleRevision: SDK_REVISION,
    actorProfileId: null,
  }));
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
    const packageRecordId = await fixtures.insertPackage('pack');
    entries = [];
    for (let index = 0; index < 4; index += 1) entries.push(await fixtures.insertEntry(packageRecordId));
    releaseId = await fixtures.insertRelease(packageRecordId, '1.0.0', entries);
  });
});

afterEach(async () => {
  await testDatabase.close();
});

describe('the Wiki generation run record', () => {
  it('counts what its lanes settle and finishes once nothing is pending', async () => {
    const started = record();
    await testDatabase.execute((database) => recordWikiGenerationRun(database, started));
    // A replayed start records nothing twice.
    await testDatabase.execute((database) => recordWikiGenerationRun(database, started));
    expect((await run(started.runId))?.run).toMatchObject({
      status: 'running', planned: 3, written: 0, skipped: 1, failed: 0, lanes: 2,
      actor: { displayName: 'Operator' }, title: 'Pack 1.0.0', version: '1.0.0', finishedAt: null,
    });

    const revisionId = await select(entries[0]!);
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

  it('finishes succeeded when nothing failed and failed when nothing was written', async () => {
    const clean = record({ lanes: [[entries[0]!]], skipped: [] });
    await testDatabase.execute((database) => recordWikiGenerationRun(database, clean));
    await testDatabase.execute((database) => settleWikiGenerationEntries(database, clean.runId, [
      { entryId: entries[0]!, status: 'superseded', reason: 'newer_source' },
    ]));
    expect((await run(clean.runId))?.run).toMatchObject({ status: 'succeeded', written: 0, skipped: 1 });

    const lost = record({ lanes: [[entries[1]!]], skipped: [] });
    await testDatabase.execute((database) => recordWikiGenerationRun(database, lost));
    await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: lost.runId, lane: 0, reason: 'sandbox_unavailable',
    }));
    expect((await run(lost.runId))?.run).toMatchObject({ status: 'failed', failed: 1 });
  });

  it('lists runs newest first with totals, and counts failures nobody retried', async () => {
    const failing = record({ lanes: [[entries[0]!]], skipped: [] });
    await testDatabase.execute((database) => recordWikiGenerationRun(database, failing));
    await testDatabase.execute((database) => failPendingWikiGenerationLane(database, {
      runId: failing.runId, lane: 0, reason: 'provider',
    }));
    const running = record({ lanes: [[entries[1]!]], skipped: [] });
    await testDatabase.execute((database) => recordWikiGenerationRun(database, running));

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
    await testDatabase.execute((database) => recordWikiGenerationRun(database, record({
      lanes: [[entries[0]!]],
      skipped: [],
      origin: { trigger: 'manual', actorProfileId: operator, retryOfRunId: failing.runId },
    })));
    expect(await testDatabase.execute((database) => countUnresolvedWikiGenerationFailures(database, now, 100))).toBe(0);
    expect((await run(failing.runId))?.run.retried).toBe(true);
  });

  it('keeps runs, outcomes and revisions as history the guards protect', async () => {
    const started = record({ lanes: [[entries[0]!]], skipped: [] });
    await testDatabase.execute((database) => recordWikiGenerationRun(database, started));
    const revisionId = await select(entries[0]!);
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
  });
});
