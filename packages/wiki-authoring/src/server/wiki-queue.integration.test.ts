import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';

import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import {
  saveWikiEntryRevision,
  setWikiEntryVisibility,
} from '@daoyuan/wiki-authoring/server/entry-revisions';
import {
  countWikiQueues,
  listWikiQueue,
  markWikiRevisionsReviewed,
  readWikiQueueEntries,
  readWikiQueueTargets,
  type WikiQueueFilter,
} from '@daoyuan/wiki-authoring/server/wiki-queue';

import { generateWikiFixture, wikiSourceFixtures, type WikiSourceFixtures } from './testing/source-fixtures';

type WikiTestDatabase = WorkshopPGliteTestDatabase;

const MODEL = 'anthropic:direct/writer@default';

let testDatabase: WikiTestDatabase;
let fixtures: WikiSourceFixtures;
let editor: string;
let packageRecordId: string;
/** Entries of 1.10.0, the highest release; 1.9.0 is older by SemVer though newer by text. */
let agent: string;
let missing: string;
let human: string;
let hidden: string;
let outdated: string;
let r19: string;
let r110: string;

function lore(title: string) {
  return { kind: 'lore' as const, title, aliases: [], keywords: [], summary: 'A sect.', body: 'Body', category: 'factions' };
}

async function generate(entryId: string, releaseId: string, title: string): Promise<string> {
  const outcome = await testDatabase.execute((database) => generateWikiFixture(database, {
    runId: randomUUID(), entryId, releaseId, content: lore(title), images: [], related: [],
    model: MODEL, writingRuleRevision: 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8', sourceMaterialHash: 'a'.repeat(64), actorProfileId: null,
  }, editor));
  if (outcome.status !== 'selected') throw new Error(`Expected a selection, got ${outcome.status}`);
  return outcome.revision.revisionId;
}

function filter(overrides: Partial<WikiQueueFilter> = {}): WikiQueueFilter {
  return { queue: 'all', search: '', packageRecordId: null, kind: 'all', model: null, ...overrides };
}

function list(overrides: Partial<WikiQueueFilter> = {}, limit = 50, cursor: Parameters<typeof listWikiQueue>[1]['cursor'] = null) {
  return testDatabase.execute((database) => listWikiQueue(database, { ...filter(overrides), cursor, limit }));
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  fixtures = wikiSourceFixtures(testDatabase);
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    editor = await fixtures.insertProfile();
    packageRecordId = await fixtures.insertPackage('pack');
    [agent, missing, human, hidden, outdated] = await Promise.all(
      Array.from({ length: 5 }, () => fixtures.insertEntry(packageRecordId)),
    ) as [string, string, string, string, string];
    r19 = await fixtures.insertRelease(packageRecordId, '1.9.0', [outdated]);
    // A withdrawn work's entries are in no queue.
    const withdrawn = await fixtures.insertPackage('gone', { withdrawn: true });
    await fixtures.insertRelease(withdrawn, '1.0.0', [await fixtures.insertEntry(withdrawn)]);
  });
  // Written while 1.9.0 was the highest release; 1.10.0 changes the entry.
  await generate(outdated, r19, 'Old page');
  // Its replacement of a built-in entry has no Wiki document, so it is in no queue.
  r110 = await withReplicaFixtureWrites(testDatabase.database, async () => (
    fixtures.insertRelease(packageRecordId, '1.10.0', [agent, missing, human, hidden, outdated], {
      replacements: [await fixtures.insertEntry(packageRecordId)],
    })
  ));
  await generate(agent, r110, 'Agent page');
  const humanHead = await generate(human, r110, 'Draft');
  await testDatabase.execute((database) => saveWikiEntryRevision(database, {
    operationId: randomUUID(), entryId: human, base: humanHead, actorProfileId: editor, content: lore('Human page'),
  }));
  const hiddenHead = await generate(hidden, r110, 'Hidden page');
  await testDatabase.execute((database) => setWikiEntryVisibility(database, {
    operationId: randomUUID(), entryId: hidden, base: hiddenHead, actorProfileId: editor, visibility: 'hidden',
  }));
});

describe('the Wiki queues', () => {
  it('sorts each entry of the highest release by SemVer into its queues', async () => {
    const page = await list();
    expect(page.counts).toEqual({ unreviewed: 2, missing: 1, outdated: 1, hidden: 1, all: 5 });
    expect(page.works).toEqual([{
      packageRecordId,
      packageId: 'dlc:daoyuan.pack',
      title: 'Pack 1.10.0',
      publisherDisplayName: null,
      version: '1.10.0',
      entries: 5,
      missing: 1,
      outdated: 1,
    }]);
    expect(page.models).toEqual([MODEL]);
    expect(new Set((await list({ queue: 'unreviewed' })).items.map(({ entryId }) => entryId))).toEqual(new Set([agent, outdated]));
    expect((await list({ queue: 'missing' })).items).toMatchObject([{ entryId: missing, head: null, kind: 'lore' }]);
    expect((await list({ queue: 'outdated' })).items).toMatchObject([{
      entryId: outdated, head: { sourceVersion: '1.9.0', sourceCurrent: false, title: 'Old page' },
    }]);
    expect((await list({ queue: 'hidden' })).items.map(({ entryId }) => entryId)).toEqual([hidden]);
  });

  it('counts every queue of the listed works without a page or filters', async () => {
    expect(await testDatabase.execute((database) => countWikiQueues(database))).toEqual({ unreviewed: 2, missing: 1, outdated: 1, hidden: 1, all: 5 });
  });

  it('leaves pages of entries a newer release keeps unchanged out of Outdated, with their own source', async () => {
    await withReplicaFixtureWrites(testDatabase.database, () => fixtures.insertRelease(
      packageRecordId,
      '1.11.0',
      [agent, missing, human, hidden, outdated],
      { contentHashes: Object.fromEntries([agent, human, hidden, outdated].map((id) => [id, `hash-${r110}-${id}`])) },
    ));
    expect((await list({ queue: 'outdated' })).items.map(({ entryId }) => entryId)).toEqual([outdated]);
    expect((await list({ search: 'Agent page' })).items).toMatchObject([{
      entryId: agent, version: '1.11.0', head: { sourceVersion: '1.10.0', sourceCurrent: true },
    }]);
  });

  it('searches titles and entry IDs, filters by work, kind and model, and pages by cursor', async () => {
    expect((await list({ search: 'human' })).items.map(({ entryId }) => entryId)).toEqual([human]);
    expect((await list({ search: missing.slice(0, 13) })).total).toBe(1);
    expect((await list({ kind: 'character' })).total).toBe(0);
    expect((await list({ model: MODEL })).total).toBe(3);
    expect((await list({ packageRecordId: randomUUID() })).counts.all).toBe(0);

    const first = await list({}, 2);
    const second = await list({}, 2, first.nextCursor);
    const third = await list({}, 2, second.nextCursor);
    const seen = [...first.items, ...second.items, ...third.items].map(({ entryId }) => entryId);
    expect(new Set(seen)).toEqual(new Set([agent, missing, human, hidden, outdated]));
    expect(seen).toHaveLength(5);
    expect(third.nextCursor).toBeNull();
  });

  it('marks only current unreviewed Agent heads reviewed, which leaves the queue', async () => {
    const targets = await testDatabase.execute((database) => readWikiQueueTargets(database, filter(), 'reviewable', 10));
    expect(new Set(targets.map(({ entryId }) => entryId))).toEqual(new Set([agent, outdated]));
    const heads = targets.map(({ headRevisionId }) => headRevisionId!);
    const humanTarget = (await testDatabase.execute((database) => readWikiQueueEntries(database, [human])))[0]!;
    expect(await testDatabase.execute((database) => markWikiRevisionsReviewed(database, {
      revisionIds: [...heads, humanTarget.headRevisionId!], actorProfileId: editor,
    }))).toBe(2);
    expect(await testDatabase.execute((database) => markWikiRevisionsReviewed(database, {
      revisionIds: heads, actorProfileId: editor,
    }))).toBe(0);
    expect((await list()).counts.unreviewed).toBe(0);

    // A new Agent page starts unreviewed again.
    await generate(outdated, r110, 'New page');
    expect((await list({ queue: 'unreviewed' })).items.map(({ entryId }) => entryId)).toEqual([outdated]);
  });
});
