import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';

import { wikiEntryDocumentCodec, type WikiEntryCitation } from '@daoyuan/content/wiki-dataset';
import type { WikiEntryContent } from '@daoyuan/content/wiki-dataset/entry-content';
import { inRowCountedTransaction, type ReturnedRowsEntry } from '@daoyuan/database/testing/workshop/query-log';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import { readWikiEntryEditorState, readWikiEntryRevision } from '@daoyuan/wiki-authoring/server/entry-editor';
import {
  acceptGeneratedWikiSummary,
  recordGeneratedWikiProposal,
  refreshGeneratedWikiImages,
  saveWikiEntryRevision,
  setWikiEntryVisibility,
  type WikiGeneratedRevisionInput,
  type WikiGeneratedRevisionOutcome,
  type WikiRevisionOutcome,
} from '@daoyuan/wiki-authoring/server/entry-revisions';
import { readWikiGenerationRun, recordWikiGenerationRun } from '@daoyuan/wiki-authoring/server/generation-runs';
import {
  readCommittedWikiRevisionIds,
  readWikiGenerationTargets,
  readWikiPackageOfReleasePublication,
} from '@daoyuan/wiki-authoring/server/generation-source';
import { readWikiPublicationSelections } from '@daoyuan/wiki-authoring/server/publication-source';
import { pruneWikiHistory } from '@daoyuan/wiki-authoring/server/history';

import { wikiGenerationOperationId } from '../generation-operation-id';
import { generateWikiFixture, wikiSourceFixtures, type WikiSourceFixtures } from './testing/source-fixtures';
import { runPromise } from '@daoyuan/effect-kit/run';

type WikiTestDatabase = WorkshopPGliteTestDatabase;

const PACKAGE_ID = 'dlc:daoyuan.pack';
const MODEL = 'anthropic:direct/writer@default';
const SDK_REVISION = 'ce2ff60fb88551e927fe5f645aef80ef5b0b4aa8';
const MATERIAL = 'a'.repeat(64);

let testDatabase: WikiTestDatabase;
let fixtures: WikiSourceFixtures;
let editor: string;
let packageRecordId: string;
let entryId: string;
/** Release 2.0.0 (R2) and 3.0.0 (R3) of the same entry. */
let r2: string;
let r3: string;

function lore(body: string): WikiEntryContent {
  return { kind: 'lore', title: 'Sect', aliases: [], keywords: ['sect'], summary: 'A sect.', body, category: 'factions' };
}

function generate(
  releaseId: string,
  body: string,
  overrides: Partial<WikiGeneratedRevisionInput> = {},
): Promise<WikiGeneratedRevisionOutcome> {
  return testDatabase.execute((database) => generateWikiFixture(database, {
    runId: randomUUID(),
    entryId,
    releaseId,
    content: lore(body),
    images: [],
    related: [],
    model: MODEL,
    writingRuleRevision: SDK_REVISION,
    sourceMaterialHash: MATERIAL,
    actorProfileId: null,
    ...overrides,
  }, editor));
}

function selected(outcome: WikiGeneratedRevisionOutcome | WikiRevisionOutcome) {
  if (outcome.status !== 'selected') throw new Error(`Expected a selection, got ${JSON.stringify(outcome)}`);
  return outcome.revision;
}

async function headBody(): Promise<string | null> {
  const [row] = (await fixtures.query(`
    select r.document -> 'data' ->> 'body' as body
    from workshop_wiki_entries e join workshop_wiki_entry_revisions r on r.revision_id = e.head_revision_id
    where e.entry_id = $1
  `, [entryId])).rows as { body: string }[];
  return row?.body ?? null;
}

/** The content hash the fixtures give an entry of a release by default. */
function contentHash(releaseId: string, entry = entryId): string {
  return `hash-${releaseId}-${entry}`;
}

function yank(releaseId: string) {
  return withReplicaFixtureWrites(testDatabase.database, () => fixtures.query(
    'update workshop_package_releases set yanked_at = published_at, yanked_by_profile_id = $1 where release_id = $2',
    [editor, releaseId],
  ));
}

function targets() {
  return testDatabase.execute((database) => readWikiGenerationTargets(database, PACKAGE_ID));
}

async function proposalForHumanPage() {
  const current = selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
    operationId: randomUUID(), entryId, base: null, actorProfileId: editor,
    content: lore('Edited body'), initial: { releaseId: r3, images: [] },
  })));
  const runId = randomUUID();
  await testDatabase.execute((database) => recordWikiGenerationRun(database, {
    runId, releaseId: r3, origin: { trigger: 'manual', actorProfileId: editor, retryOfRunId: null },
    scope: 'entries', rewrite: true, fallback: false, model: MODEL, sdkRevision: SDK_REVISION,
    lanes: [[entryId]], skipped: [],
  }));
  await testDatabase.execute((database) => recordGeneratedWikiProposal(database, {
    runId, entryId, releaseId: r3, version: '3.0.0',
    content: { ...lore('Generated body'), summary: 'An independent proposed summary.' },
    images: [], related: [],
  }));
  const accept = () => testDatabase.execute((database) => acceptGeneratedWikiSummary(database, {
    runId, entryId, base: current.revisionId, actorProfileId: editor,
  }));
  return { runId, current, accept };
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  fixtures = wikiSourceFixtures(testDatabase);
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    editor = await fixtures.insertProfile();
    packageRecordId = await fixtures.insertPackage('pack');
    entryId = await fixtures.insertEntry(packageRecordId);
    r2 = await fixtures.insertRelease(packageRecordId, '2.0.0', [entryId]);
    r3 = await fixtures.insertRelease(packageRecordId, '3.0.0', [entryId]);
  });
});

describe('generated summary proposals', () => {
  it('shows the proposal and leaves the selected document alone until approval', async () => {
    const { runId, current, accept } = await proposalForHumanPage();
    const detail = () => testDatabase.execute((database) => readWikiGenerationRun(database, runId));
    expect(await detail()).toMatchObject({ run: { status: 'succeeded' }, entries: [{
      outcome: 'proposed', proposal: {
        summary: 'An independent proposed summary.', currentSummary: 'A sect.', base: current.revisionId, applied: false,
      },
    }] });
    expect((await testDatabase.execute(readWikiPublicationSelections)).entries[0]?.revisionId).toBe(current.revisionId);
    const revision = selected(await accept());
    const currentState = await testDatabase.execute((database) => readWikiEntryEditorState(database, entryId));
    expect(currentState?.head?.revisionId).toBe(revision.revisionId);
    expect(wikiEntryDocumentCodec.decode(currentState?.head?.document).data).toMatchObject({
      body: 'Edited body', summary: 'An independent proposed summary.',
    });
    expect(await detail()).toMatchObject({ entries: [{ proposal: { applied: true } }] });
    expect(await accept()).toMatchObject({ revision: { revisionId: revision.revisionId } });
    await testDatabase.execute((database) => pruneWikiHistory(database, {
      runIds: [runId], revisionIds: [], apply: true,
    }));
    expect(await accept()).toEqual({ status: 'not_found' });
    expect(await testDatabase.execute((database) => readWikiEntryEditorState(database, entryId)))
      .toMatchObject({ head: { revisionId: revision.revisionId } });
  });

  it('keeps an edit made after the summary was reviewed', async () => {
    const { current, accept } = await proposalForHumanPage();
    const edited = selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: current.revisionId, actorProfileId: editor,
      content: lore('New human edit'),
    })));
    expect(await accept()).toEqual({ status: 'conflict', headRevisionId: edited.revisionId });
    expect(await headBody()).toBe('New human edit');
  });

  it('keeps a proposal applied when its approval revision is removed', async () => {
    const { runId, accept } = await proposalForHumanPage();
    const approved = selected(await accept());
    const head = selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: approved.revisionId, actorProfileId: editor,
      content: lore('New human edit'),
    })));
    expect(await testDatabase.execute((database) => pruneWikiHistory(database, {
      runIds: [], revisionIds: [approved.revisionId], apply: true,
    }))).toMatchObject({ applied: true, preservedApprovals: [{ runId, entryId }] });
    expect(await testDatabase.execute((database) => readWikiGenerationRun(database, runId)))
      .toMatchObject({ entries: [{ proposal: { applied: true } }] });
    expect(await testDatabase.execute((database) => acceptGeneratedWikiSummary(database, {
      runId, entryId, base: head.revisionId, actorProfileId: editor,
    }))).toEqual({ status: 'not_found' });
    expect(await headBody()).toBe('New human edit');
  });
});

describe('refreshGeneratedWikiImages', () => {
  const image = {
    url: 'https://content.example/packages/pack/releases/3.0.0/assets/portrait.webp',
    width: 800,
    height: 1_200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: { url: 'https://content.example/og/portrait.jpg', width: 512, height: 768 },
    theme: 'default',
    tags: [],
  };

  /** Release 4.0.0, whose entry file differs from R3's. */
  let r4: string;

  async function release4() {
    r4 = await withReplicaFixtureWrites(testDatabase.database, () => fixtures.insertRelease(packageRecordId, '4.0.0', [entryId]));
  }

  async function prepareRefresh(sourceMaterialHash: string, entries = [entryId], releaseId = r4) {
    const runId = randomUUID();
    await testDatabase.execute((database) => recordWikiGenerationRun(database, {
      runId, releaseId, origin: { trigger: 'manual', actorProfileId: editor, retryOfRunId: null },
      scope: 'entries', rewrite: false, fallback: false, model: 'anthropic:direct/other@default', sdkRevision: SDK_REVISION,
      lanes: [entries], skipped: [],
    }));
    return () => testDatabase.execute((database) => refreshGeneratedWikiImages(database, {
      runId, releaseId, entries: entries.map((id) => ({ entryId: id, sourceMaterialHash, images: [image] })),
    }));
  }

  it('carries an Agent head written from the same material to the release\'s images and source', async () => {
    const related: WikiEntryCitation[] = [{ kind: 'entry', datasetId: 'builtin:v54', id: 'wiki:42', entryKind: 'character' }];
    const head = selected(await generate(r3, 'From R3', { related }));
    await release4();

    const refresh = await prepareRefresh(MATERIAL);
    const revision = selected((await refresh()).get(entryId)!);
    expect(revision).toMatchObject({
      parentRevisionId: head.revisionId, sourceReleaseId: r4, contentAuthor: 'agent', contentModel: MODEL,
    });
    const stored = await testDatabase.execute((database) => readWikiEntryRevision(database, entryId, revision.revisionId));
    expect(wikiEntryDocumentCodec.decode(stored?.document).data).toMatchObject({
      body: 'From R3',
      summary: 'A sect.',
      images: [image],
      sources: [{ kind: 'workshop', releaseId: r4, entryId, version: '4.0.0' }, ...related],
    });
  });

  it('leaves an entry to a conversation when the Agent would read it differently, or a person wrote it', async () => {
    const head = selected(await generate(r3, 'From R3'));
    await release4();
    const changed = await prepareRefresh('b'.repeat(64));
    expect((await changed()).has(entryId)).toBe(false);

    selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: head.revisionId, actorProfileId: editor, content: lore('Edited'),
    })));
    const edited = await prepareRefresh(MATERIAL);
    expect((await edited()).has(entryId)).toBe(false);
  });

  it('screens new and changed entries together without opening selection transactions', async () => {
    selected(await generate(r3, 'From R3'));
    const fresh = await withReplicaFixtureWrites(testDatabase.database, () => fixtures.insertEntry(packageRecordId));
    const statements: ReturnedRowsEntry[] = [];
    const results = await inRowCountedTransaction(testDatabase.database, statements, (transaction) => refreshGeneratedWikiImages(
      transaction, {
        runId: randomUUID(), releaseId: r3,
        entries: [entryId, fresh].map((id) => ({ entryId: id, sourceMaterialHash: 'b'.repeat(64), images: [] })),
      },
    ));
    expect(results.size).toBe(0);
    expect(statements.map(({ rowCount }) => rowCount)).toEqual([2]);
  });

  it('recovers a committed refresh after an edit and leaves new entries for the Agent', async () => {
    selected(await generate(r3, 'From R3'));
    const fresh = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const id = await fixtures.insertEntry(packageRecordId);
      r4 = await fixtures.insertRelease(packageRecordId, '4.0.0', [entryId, id]);
      return id;
    });
    const refresh = await prepareRefresh(MATERIAL, [fresh, entryId]);
    const first = await refresh();
    expect([...first.keys()]).toEqual([entryId]);
    const revision = selected(first.get(entryId)!);
    selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: revision.revisionId, actorProfileId: editor, content: lore('Edited'),
    })));
    expect(await refresh()).toEqual(first);
    expect(await headBody()).toBe('Edited');
  });

  it('distinguishes a missing entry from an operation already committed for another entry', async () => {
    const runId = randomUUID();
    const other = await withReplicaFixtureWrites(testDatabase.database, () => fixtures.insertEntry(packageRecordId));
    const missing = randomUUID();
    selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: wikiGenerationOperationId(runId, other), entryId, base: null, actorProfileId: editor,
      content: lore('Edited'), initial: { releaseId: r3, images: [] },
    })));
    const results = await testDatabase.execute((database) => refreshGeneratedWikiImages(database, {
      runId, releaseId: r3, entries: [other, missing].map((id) => ({ entryId: id, sourceMaterialHash: MATERIAL, images: [] })),
    }));
    expect(results.get(other)).toEqual({ status: 'rejected', reason: 'operation_reused' });
    expect(results.get(missing)).toEqual({ status: 'not_found' });
  });

  it('applies the automatic rule to a head written from a newer release', async () => {
    selected(await generate(r3, 'From R3'));
    const refresh = await prepareRefresh(MATERIAL, [entryId], r2);
    expect((await refresh()).get(entryId)).toEqual({ status: 'superseded', reason: 'newer_source' });
  });
});

describe('selectGeneratedWikiEntryRevision', () => {
  it('selects a first result as a listed Agent revision with its citations after its own source', async () => {
    const related: WikiEntryCitation[] = [
      { kind: 'entry', datasetId: 'builtin:v54', id: 'wiki:42', entryKind: 'character' },
    ];
    const revision = selected(await generate(r3, 'From R3', { related }));
    expect(revision).toMatchObject({
      entryId,
      parentRevisionId: null,
      sourceReleaseId: r3,
      contentAuthor: 'agent',
      contentAuthorProfileId: null,
      contentModel: MODEL,
      contentWritingRuleRevision: SDK_REVISION,
      actorProfileId: null,
      visibility: 'listed',
    });
    const stored = await testDatabase.execute((database) => readWikiEntryRevision(database, entryId, revision.revisionId));
    expect(wikiEntryDocumentCodec.decode(stored?.document).data.sources).toEqual([
      { kind: 'workshop', releaseId: r3, entryId, version: '3.0.0' },
      ...related,
    ]);
    // The projection reads the document it selected.
    const selections = await testDatabase.execute(readWikiPublicationSelections);
    expect(selections.entries.map(({ revisionId }) => revisionId)).toEqual([revision.revisionId]);
  });

  it('converges on the newer release in either completion order', async () => {
    // An R2 result that finishes after R3 changed the entry describes the old content.
    expect(await generate(r2, 'Early R2')).toEqual({ status: 'superseded', reason: 'changed_source' });
    selected(await generate(r3, 'From R3'));
    // A late R2 result is discarded.
    expect(await generate(r2, 'Late R2')).toEqual({ status: 'superseded', reason: 'newer_source' });
    expect(await headBody()).toBe('From R3');
  });

  it('replaces the head with a result of an older release that holds the current content', async () => {
    const first = selected(await generate(r3, 'From R3'));
    const r35 = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const id = await fixtures.insertRelease(packageRecordId, '3.5.0', [entryId]);
      await fixtures.insertRelease(packageRecordId, '4.0.0', [entryId], { contentHashes: { [entryId]: contentHash(id) } });
      return id;
    });
    // 3.5.0 changed the entry and 4.0.0 kept that content, so a 3.5.0 result is current.
    expect(selected(await generate(r35, 'From R3.5')).parentRevisionId).toBe(first.revisionId);
    expect(await headBody()).toBe('From R3.5');
  });

  it('lets an older release replace a head whose source was yanked', async () => {
    selected(await generate(r3, 'From R3'));
    await yank(r3);
    expect(await generate(r3, 'Again R3')).toEqual({ status: 'rejected', reason: 'source_unusable' });
    selected(await generate(r2, 'Fallback R2'));
    expect(await headBody()).toBe('Fallback R2');
  });

  it('leaves a human correction and a hidden entry alone', async () => {
    const agent = selected(await generate(r3, 'From R3'));
    const hidden = await testDatabase.execute((database) => setWikiEntryVisibility(database, {
      operationId: randomUUID(), entryId, base: agent.revisionId, actorProfileId: editor, visibility: 'hidden',
    }));
    expect(hidden.status).toBe('selected');
    const r31 = await withReplicaFixtureWrites(testDatabase.database, () => (
      fixtures.insertRelease(packageRecordId, '3.1.0', [entryId])
    ));
    expect(await generate(r31, 'From R3.1')).toEqual({ status: 'superseded', reason: 'hidden' });

    const republished = await testDatabase.execute((database) => setWikiEntryVisibility(database, {
      operationId: randomUUID(),
      entryId,
      base: hidden.status === 'selected' ? hidden.revision.revisionId : null,
      actorProfileId: editor,
      visibility: 'listed',
    }));
    // Republished Agent content is open to automatic updates again.
    const updated = selected(await generate(r31, 'From R3.1'));
    expect(republished.status).toBe('selected');

    const corrected = await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: updated.revisionId, actorProfileId: editor, content: lore('By hand'),
    }));
    expect(corrected.status).toBe('selected');
    await withReplicaFixtureWrites(testDatabase.database, () => fixtures.insertRelease(packageRecordId, '4.0.0', [entryId]));
    expect(await generate(r31, 'Again')).toEqual({ status: 'superseded', reason: 'human' });
    expect(await headBody()).toBe('By hand');
  });

  it('rewrites an Agent page of the same release only when asked, and never a newer or a human one', async () => {
    selected(await generate(r3, 'From R3'));
    expect(await generate(r3, 'Again R3')).toEqual({ status: 'superseded', reason: 'newer_source' });
    selected(await generate(r3, 'Rewritten R3', { rewrite: true }));
    expect(await headBody()).toBe('Rewritten R3');
    // A rewrite never reaches back past the head's newer release.
    expect(await generate(r2, 'Older R2', { rewrite: true })).toEqual({ status: 'superseded', reason: 'newer_source' });

    const head = await testDatabase.execute((database) => readWikiEntryEditorState(database, entryId));
    const hidden = await testDatabase.execute((database) => setWikiEntryVisibility(database, {
      operationId: randomUUID(), entryId, base: head!.head!.revisionId, actorProfileId: editor, visibility: 'hidden',
      reason: 'Spoils the ending',
    }));
    expect(hidden.status).toBe('selected');
    expect(await generate(r3, 'Hidden R3', { rewrite: true })).toEqual({ status: 'superseded', reason: 'hidden' });
    const [stored] = (await fixtures.query(
      'select visibility_reason from workshop_wiki_entry_revisions where revision_id = $1',
      [hidden.status === 'selected' ? hidden.revision.revisionId : null],
    )).rows as { visibility_reason: string | null }[];
    expect(stored?.visibility_reason).toBe('Spoils the ending');
  });

  it('finds the revision a replayed operation committed and refuses another kind or entry', async () => {
    const runId = randomUUID();
    const first = selected(await generate(r3, 'From R3', { runId }));
    // The replay carries other content, as a re-answered group does; the committed revision stands.
    expect(selected(await generate(r3, 'Changed', { runId })).revisionId).toBe(first.revisionId);
    expect(await headBody()).toBe('From R3');
    expect(await testDatabase.execute((database) => readCommittedWikiRevisionIds(database, [first.revisionId, randomUUID()])))
      .toEqual([first.revisionId]);

    expect(await generate(r3, 'x', {
      content: { kind: 'character', title: 'T', aliases: [], keywords: [], summary: 's', body: 'b', facets: {}, extras: {} },
    })).toEqual({ status: 'rejected', reason: 'kind_mismatch' });
    expect(await generate(r3, 'x', { runId, entryId: randomUUID() })).toEqual({ status: 'not_found' });
  });
});

describe('readWikiGenerationTargets', () => {
  it('lists the highest available release with what the automatic rule says of each head', async () => {
    selected(await generate(r3, 'From R3'));
    const other = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const id = await fixtures.insertEntry(packageRecordId);
      await fixtures.insertRelease(packageRecordId, '3.1.0', [entryId, id]);
      return id;
    });
    const found = await targets();
    expect(found).toMatchObject({ packageId: PACKAGE_ID, withdrawn: false });
    // The head trails the release, so a result would replace it; the new entry has no head.
    expect(found?.releases).toEqual([{
      releaseId: expect.any(String),
      version: '3.1.0',
      fallback: false,
      entries: [
        { entryId, refusal: null, headFromRelease: false, inProgress: false },
        { entryId: other, refusal: null, headFromRelease: false, inProgress: false },
      ],
    }]);

    selected(await generate(found!.releases[0]!.releaseId, 'From R3.1'));
    expect((await targets())?.releases[0]?.entries[0]).toEqual({
      entryId, refusal: 'newer_source', headFromRelease: true, inProgress: false,
    });
  });

  it('lists no replacement, which has no Wiki document of its own', async () => {
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      const replacement = await fixtures.insertEntry(packageRecordId);
      await fixtures.insertRelease(packageRecordId, '3.1.0', [entryId], { replacements: [replacement] });
    });
    expect((await targets())?.releases).toMatchObject([{
      version: '3.1.0',
      entries: [{ entryId }],
    }]);
    expect((await targets())?.releases[0]?.entries).toHaveLength(1);
  });

  it('falls back to the next release once the highest is yanked, and knows no unknown package', async () => {
    selected(await generate(r3, 'From R3'));
    await yank(r3);
    expect((await targets())?.releases).toMatchObject([{
      releaseId: r2,
      version: '2.0.0',
      fallback: false,
      // The head's source is gone, so the older release may replace it.
      entries: [{ entryId, refusal: null }],
    }]);
    expect(await testDatabase.execute((database) => readWikiGenerationTargets(database, 'dlc:daoyuan.none'))).toBeNull();
  });

  describe('past a release that omits the entry', () => {
    /** R4 holds the entry and R3.5 omits it; both sit between R3 and nothing higher. */
    let r35: string;
    let r4: string;
    let kept: string;
    let yankedSourceRevisionId: string;

    async function publicEntryIds() {
      return (await testDatabase.execute(readWikiPublicationSelections)).entries.map((entry) => entry.entryId);
    }

    function editorState() {
      return testDatabase.execute((database) => readWikiEntryEditorState(database, entryId));
    }

    /** Yanks a release at a moment after every fixture release was published. */
    function yankAt(releaseId: string, at: string) {
      return withReplicaFixtureWrites(testDatabase.database, () => fixtures.query(
        `update workshop_package_releases
           set yanked_at = $1, availability_updated_at = $1, yanked_by_profile_id = $2 where release_id = $3`,
        [at, editor, releaseId],
      ));
    }

    beforeEach(async () => {
      await withReplicaFixtureWrites(testDatabase.database, async () => {
        kept = await fixtures.insertEntry(packageRecordId);
        r35 = await fixtures.insertRelease(packageRecordId, '3.5.0', [kept]);
        r4 = await fixtures.insertRelease(packageRecordId, '4.0.0', [entryId, kept]);
      });
      yankedSourceRevisionId = selected(await generate(r4, 'From R4')).revisionId;
    });

    it('falls back to the highest release that holds the entry, and publishes its result', async () => {
      await yankAt(r4, '2026-03-01T00:00:00.000Z');
      // The head's source is yanked, so nothing is public until the fallback is selected.
      expect(await publicEntryIds()).toEqual([]);
      expect((await targets())?.releases).toEqual([
        { releaseId: r35, version: '3.5.0', fallback: false, entries: [{ entryId: kept, refusal: null, headFromRelease: false, inProgress: false }] },
        { releaseId: r3, version: '3.0.0', fallback: true, entries: [{ entryId, refusal: null, headFromRelease: false, inProgress: false }] },
      ]);

      selected(await generate(r3, 'From R3'));
      expect(await headBody()).toBe('From R3');
      expect(await editorState()).toMatchObject({ public: true, latestRelease: { version: '3.5.0', containsEntry: false } });
      // The fallback is written; a rerun leaves it alone.
      expect((await targets())?.releases[1]?.entries).toEqual([
        { entryId, refusal: 'newer_source', headFromRelease: true, inProgress: false },
      ]);
      expect(await testDatabase.execute((database) => pruneWikiHistory(database, {
        runIds: [], revisionIds: [yankedSourceRevisionId], apply: true,
      }))).toMatchObject({
        applied: false, blockers: [{ kind: 'yank_fallback', id: yankedSourceRevisionId }],
      });
      expect(await publicEntryIds()).toEqual([entryId]);
    });

    it('removes the entry when the omitting release was published after the yank', async () => {
      await yankAt(r4, '2026-03-01T00:00:00.000Z');
      await withReplicaFixtureWrites(testDatabase.database, () => fixtures.query(
        'update workshop_package_releases set published_at = $1, availability_updated_at = $1 where release_id = $2',
        ['2026-04-01T00:00:00.000Z', r35],
      ));
      expect((await targets())?.releases.map(({ version }) => version)).toEqual(['3.5.0']);
      // A result from an older release may still be selected, but the omission keeps it out.
      selected(await generate(r3, 'From R3'));
      expect(await publicEntryIds()).toEqual([]);
      expect(await editorState()).toMatchObject({ public: false });
    });

    it('removes the entry when a release that supersedes the yanked one omits it', async () => {
      await withReplicaFixtureWrites(testDatabase.database, () => (
        fixtures.insertRelease(packageRecordId, '5.0.0', [kept])
      ));
      await yankAt(r4, '2026-03-01T00:00:00.000Z');
      expect((await targets())?.releases.map(({ version }) => version)).toEqual(['5.0.0']);
      selected(await generate(r3, 'From R3'));
      expect(await publicEntryIds()).toEqual([]);
    });

    it('keeps a human correction of the yanked release removed', async () => {
      const head = (await editorState())!.head!;
      const saved = await testDatabase.execute((database) => saveWikiEntryRevision(database, {
        operationId: randomUUID(), entryId, base: head.revisionId, actorProfileId: editor, content: lore('Corrected'),
      }));
      expect(saved.status).toBe('selected');
      await yankAt(r4, '2026-03-01T00:00:00.000Z');
      // The fallback release is planned, and the automatic rule keeps the correction.
      expect((await targets())?.releases[1]).toMatchObject({
        version: '3.0.0', fallback: true, entries: [{ entryId, refusal: 'human' }],
      });
      expect(await generate(r3, 'From R3')).toEqual({ status: 'superseded', reason: 'human' });
      expect(await publicEntryIds()).toEqual([]);
    });
  });

  it('names the package a release publication committed', async () => {
    const [row] = (await fixtures.query(
      'select release_publication_id as id from workshop_package_releases where release_id = $1',
      [r3],
    )).rows as { id: string }[];
    expect(await testDatabase.execute((database) => runPromise(readWikiPackageOfReleasePublication(database, row!.id))))
      .toBe(PACKAGE_ID);
    expect(await testDatabase.execute((database) => runPromise(readWikiPackageOfReleasePublication(database, randomUUID()))))
      .toBeNull();
  });
});

describe('releases that keep an entry\'s content', () => {
  /** The listed Agent page, written from R3 (content "A"). */
  let page: string;

  /** Inserts a release of the package whose listed entries keep the content they have in `from`. */
  function release(version: string, entries: readonly string[], keep: Readonly<Record<string, string>> = {}) {
    return withReplicaFixtureWrites(testDatabase.database, () => fixtures.insertRelease(packageRecordId, version, entries, {
      contentHashes: Object.fromEntries(Object.entries(keep).map(([id, from]) => [id, contentHash(from, id)])),
    }));
  }

  function refusals() {
    return targets().then((found) => Object.fromEntries(
      (found?.releases[0]?.entries ?? []).map((entry) => [entry.entryId, entry.refusal]),
    ));
  }

  beforeEach(async () => {
    page = selected(await generate(r3, 'From R3')).revisionId;
  });

  it('keeps the page of an entry a metadata-only release leaves unchanged', async () => {
    await release('4.0.0', [entryId], { [entryId]: r3 });
    expect((await targets())?.releases).toMatchObject([{
      version: '4.0.0', entries: [{ entryId, refusal: 'unchanged_source', headFromRelease: false, inProgress: false }],
    }]);
    // The page stays public, with its own source, on the new release.
    expect((await testDatabase.execute(readWikiPublicationSelections)).entries)
      .toMatchObject([{ entryId, revisionId: page, sourceReleaseId: r3 }]);
  });

  it('discards a result that describes an unchanged entry again', async () => {
    const r4 = await release('4.0.0', [entryId], { [entryId]: r3 });
    expect(await generate(r4, 'From R4')).toEqual({ status: 'superseded', reason: 'unchanged_source' });
    expect(await headBody()).toBe('From R3');
  });

  it('plans only the missing and changed entries of a mixed release, and keeps human and hidden pages', async () => {
    const [changed, human, hidden, fresh] = await withReplicaFixtureWrites(testDatabase.database, () => Promise.all(
      Array.from({ length: 4 }, () => fixtures.insertEntry(packageRecordId)),
    ));
    const r31 = await release('3.1.0', [entryId, changed!, human!, hidden!], { [entryId]: r3 });
    for (const id of [changed!, human!, hidden!]) {
      selected(await generate(r31, `From R3.1 ${id}`, { entryId: id }));
    }
    const humanHead = (await testDatabase.execute((database) => readWikiEntryEditorState(database, human!)))!.head!;
    selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(), entryId: human!, base: humanHead.revisionId, actorProfileId: editor, content: lore('By hand'),
    })));
    const hiddenHead = (await testDatabase.execute((database) => readWikiEntryEditorState(database, hidden!)))!.head!;
    selected(await testDatabase.execute((database) => setWikiEntryVisibility(database, {
      operationId: randomUUID(), entryId: hidden!, base: hiddenHead.revisionId, actorProfileId: editor, visibility: 'hidden',
    })));

    await release('4.0.0', [entryId, changed!, human!, hidden!, fresh!], { [entryId]: r3, [human!]: r31, [hidden!]: r31 });
    expect(await refusals()).toEqual({
      [entryId]: 'unchanged_source', [changed!]: null, [human!]: 'human', [hidden!]: 'hidden', [fresh!]: null,
    });
  });

  it('repairs a page whose generation for an intervening release never landed', async () => {
    // 4.0.0 changed the entry and its run failed; 5.0.0 keeps 4.0.0's content.
    const r4 = await release('4.0.0', [entryId]);
    const r5 = await release('5.0.0', [entryId], { [entryId]: r4 });
    expect(await refusals()).toEqual({ [entryId]: null });
    selected(await generate(r5, 'From R5'));
    expect(await headBody()).toBe('From R5');
  });

  it('keeps A when a late result of B arrives after a release restored A', async () => {
    const r4 = await release('4.0.0', [entryId]);
    await release('5.0.0', [entryId], { [entryId]: r3 });
    expect(await refusals()).toEqual({ [entryId]: 'unchanged_source' });
    expect(await generate(r4, 'Late R4')).toEqual({ status: 'superseded', reason: 'changed_source' });
    expect(await headBody()).toBe('From R3');
  });

  it('writes the page again once its unchanged source is yanked', async () => {
    const r4 = await release('4.0.0', [entryId], { [entryId]: r3 });
    await yank(r3);
    expect(await refusals()).toEqual({ [entryId]: null });
    selected(await generate(r4, 'From R4'));
    expect(await headBody()).toBe('From R4');
  });

  describe('racing a selection that read the releases before the restoring one committed', () => {
    let r4: string;

    /** Commits an R4 head as a selection does whose release read predates R5. */
    async function commitStaleSelection(): Promise<void> {
      const revisionId = randomUUID();
      await withReplicaFixtureWrites(testDatabase.database, async () => {
        await fixtures.query(`
          insert into workshop_wiki_entry_revisions (
            revision_id, entry_id, parent_revision_id, source_release_id, document, content_author,
            content_model, content_writing_rule_revision, visibility
          ) values ($1, $2, $3, $4, $5::jsonb, 'agent', $6, $7, 'listed')
        `, [revisionId, entryId, page, r4, JSON.stringify({ revisionId }), MODEL, SDK_REVISION]);
        await fixtures.query('update workshop_wiki_entries set head_revision_id = $1 where entry_id = $2', [revisionId, entryId]);
      });
    }

    beforeEach(async () => {
      r4 = await release('4.0.0', [entryId]);
      await release('5.0.0', [entryId], { [entryId]: r3 });
    });

    it('plans the entry when the selection commits after the planning snapshot', async () => {
      const found = await testDatabase.execute((database) => {
        let snapshots = 0;
        // The selection commits between the snapshot and its confirmation.
        const racing = new Proxy(database, {
          get(target, property, receiver) {
            if (property !== 'transaction') return Reflect.get(target, property, receiver) as unknown;
            return async (...input: Parameters<typeof target.transaction>) => {
              const result = await target.transaction(...input);
              if ((snapshots += 1) === 1) await commitStaleSelection();
              return result;
            };
          },
        });
        return readWikiGenerationTargets(racing, PACKAGE_ID);
      });
      expect(found?.releases[0]?.entries).toMatchObject([{ entryId, refusal: null }]);
    });
  });
});
