import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';

import { wikiEntryDocumentCodec } from '@daoyuan/content/wiki-dataset';
import type { WikiEntryContent } from '@daoyuan/content/wiki-dataset/entry-content';
import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import {
  readWikiEntryEditor,
  readWikiEntryEditorState,
  readWikiEntryRevision,
  readWikiPackageEntries,
} from '@daoyuan/wiki-authoring/server/entry-editor';
import {
  restoreWikiEntryRevision,
  saveWikiEntryRevision,
  setWikiEntryVisibility,
  type WikiRevisionOutcome,
} from '@daoyuan/wiki-authoring/server/entry-revisions';
import { readWikiPublicationSelections } from '@daoyuan/wiki-authoring/server/publication-source';

import { wikiSourceFixtures, type WikiSourceFixtures } from './testing/source-fixtures';

type WikiTestDatabase = WorkshopPGliteTestDatabase;

let testDatabase: WikiTestDatabase;
let fixtures: WikiSourceFixtures;
let editor: string;
let packageRecordId: string;
let entryId: string;
let releaseId: string;

const image = {
  url: 'https://content.example/packages/p/releases/1.0.0/assets/a.png',
  theme: 'default',
  tags: [],
  width: 512,
  height: 768,
  blurDataURL: 'data:image/webp;base64,AAAA',
  og: {
    url: 'https://content.example/packages/p/releases/1.0.0/assets/a.og-512w-q88.jpg',
    width: 512,
    height: 768,
  },
};

function lore(body: string, overrides: Partial<Extract<WikiEntryContent, { kind: 'lore' }>> = {}): Extract<WikiEntryContent, { kind: 'lore' }> {
  return {
    kind: 'lore',
    title: 'Sect',
    aliases: [],
    keywords: ['sect'],
    summary: 'A sect.',
    body,
    category: 'factions',
    ...overrides,
  };
}

function selected(outcome: WikiRevisionOutcome) {
  if (outcome.status !== 'selected') throw new Error(`Expected a selection, got ${JSON.stringify(outcome)}`);
  return outcome.revision;
}


/** Saves the first revision and returns its ID. */
async function start(body = 'First'): Promise<string> {
  return selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
    operationId: randomUUID(),
    entryId,
    base: null,
    actorProfileId: editor,
    content: lore(body),
    initial: { releaseId, images: [image] },
  }))).revisionId;
}

async function revisionCount(): Promise<number> {
  const result = await fixtures.query('select count(*)::int as count from workshop_wiki_entry_revisions');
  return (result.rows[0] as { count: number }).count;
}

async function documentOf(revisionId: string) {
  const revision = await testDatabase.execute(
    (database) => readWikiEntryRevision(database, entryId, revisionId),
  );
  return wikiEntryDocumentCodec.decode(revision?.document).data;
}

function packageEntries() {
  return testDatabase.execute((database) => database.transaction((transaction) => (
    readWikiPackageEntries(transaction, packageRecordId)
  )));
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  fixtures = wikiSourceFixtures(testDatabase);
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    editor = await fixtures.insertProfile();
    packageRecordId = await fixtures.insertPackage('pack');
    entryId = await fixtures.insertEntry(packageRecordId);
    releaseId = await fixtures.insertRelease(packageRecordId, '1.0.0', [entryId]);
  });
});

describe('saveWikiEntryRevision', () => {
  it('starts an entry as a listed human revision that a publication selects', async () => {
    const revisionId = await start();

    expect(await documentOf(revisionId)).toEqual({
      ...lore('First'),
      id: `workshop:${entryId}`,
      images: [image],
      sources: [{ kind: 'workshop', releaseId, entryId, version: '1.0.0' }],
    });
    const state = await testDatabase.execute((database) => readWikiEntryEditorState(database, entryId));
    expect(state).toMatchObject({
      packageRecordId,
      packageId: 'dlc:daoyuan.pack',
      public: true,
      head: {
        revisionId,
        parentRevisionId: null,
        visibility: 'listed',
        contentAuthor: 'human',
        contentAuthorProfileId: editor,
        actorProfileId: editor,
        sourceVersion: '1.0.0',
        sourceAvailable: true,
      },
    });
    expect((await testDatabase.execute(readWikiPublicationSelections)).entries).toMatchObject([
      { entryId, revisionId, sourceReleaseId: releaseId },
    ]);
  });

  it('keeps identity, images, source and visibility when the text changes', async () => {
    const first = await start();
    const hidden = selected(await testDatabase.execute((database) => setWikiEntryVisibility(database, {
      operationId: randomUUID(), entryId, base: first, actorProfileId: editor, visibility: 'hidden',
    })));
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await fixtures.insertRelease(packageRecordId, '2.0.0', [entryId]);
    });

    const saved = selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(),
      entryId,
      base: hidden.revisionId,
      actorProfileId: editor,
      content: lore('Second', { title: 'Renamed' }),
    })));

    expect(saved).toMatchObject({
      parentRevisionId: hidden.revisionId,
      sourceReleaseId: releaseId,
      visibility: 'hidden',
    });
    expect(await documentOf(saved.revisionId)).toMatchObject({
      title: 'Renamed',
      body: 'Second',
      images: [image],
      sources: [{ kind: 'workshop', releaseId, entryId, version: '1.0.0' }],
    });
  });

  it('stores a character\'s facets normalized and its extras only when it has any', async () => {
    const character = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const id = await fixtures.insertEntry(packageRecordId);
      return { id, releaseId: await fixtures.insertRelease(packageRecordId, '1.1.0', [id], { kind: 'character' }) };
    });
    const text = { title: 'Lin', aliases: [], keywords: [], summary: '', body: 'Body' };
    const first = selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(),
      entryId: character.id,
      base: null,
      actorProfileId: editor,
      content: {
        ...text,
        kind: 'character',
        facets: { gender: '未知', world: ' 玄天界 ', realmTier: '金丹期', affiliation: '散修，散修/青云宗' },
        extras: {},
      },
      initial: { releaseId: character.releaseId, images: [] },
    })));
    const second = selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(),
      entryId: character.id,
      base: first.revisionId,
      actorProfileId: editor,
      content: { ...text, kind: 'character', facets: { realm: '金丹初期' }, extras: { 灵根: '木' } },
    })));
    const stored = async (revisionId: string) => wikiEntryDocumentCodec.decode((await testDatabase.execute(
      (database) => readWikiEntryRevision(database, character.id, revisionId),
    ))?.document).data;

    const firstDocument = await stored(first.revisionId);
    // "Unknown" leaves the facet out; builtin values keep their builtin spelling.
    expect(firstDocument.kind === 'character' && firstDocument.facets)
      .toEqual({ world: '玄天界', realmTier: '金丹期', affiliation: '散修、青云宗' });
    expect(firstDocument).not.toHaveProperty('extras');
    expect(await stored(second.revisionId)).toMatchObject({
      kind: 'character',
      facets: { realm: '金丹初期' },
      extras: { 灵根: '木' },
    });
  });

  it('rejects a save whose base is no longer the head and writes nothing', async () => {
    const first = await start();
    const second = selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: first, actorProfileId: editor, content: lore('Second'),
    })));

    const outcome = await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: first, actorProfileId: editor, content: lore('Late'),
    }));

    expect(outcome).toEqual({ status: 'conflict', headRevisionId: second.revisionId });
    expect(await revisionCount()).toBe(2);
  });

  it('returns the committed revision when its operation is retried', async () => {
    const first = await start();
    const operation = {
      operationId: randomUUID(), entryId, base: first, actorProfileId: editor, content: lore('Second'),
    };
    const committed = selected(
      await testDatabase.execute((database) => saveWikiEntryRevision(database, operation)),
    );
    // A later selection moves the head past the retried operation's base.
    await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      ...operation, operationId: randomUUID(), base: committed.revisionId, content: lore('Third'),
    }));

    expect(selected(
      await testDatabase.execute((database) => saveWikiEntryRevision(database, operation)),
    )).toEqual(committed);
    expect(await revisionCount()).toBe(3);
  });

  it('leaves no row behind when the first save is rejected', async () => {
    const rejected = [
      await testDatabase.execute((database) => saveWikiEntryRevision(database, {
        operationId: randomUUID(), entryId, base: null, actorProfileId: editor, content: lore('First'),
      })),
      await testDatabase.execute((database) => saveWikiEntryRevision(database, {
        operationId: randomUUID(),
        entryId,
        base: null,
        actorProfileId: editor,
        content: {
          kind: 'character', title: 'Sect', aliases: [], keywords: [], summary: '', body: 'First', facets: {}, extras: {},
        },
        initial: { releaseId, images: [] },
      })),
      await testDatabase.execute((database) => saveWikiEntryRevision(database, {
        operationId: randomUUID(),
        entryId,
        base: null,
        actorProfileId: editor,
        content: lore('First', { aliases: ['same', 'same'] }),
        initial: { releaseId, images: [] },
      })),
      await testDatabase.execute((database) => saveWikiEntryRevision(database, {
        operationId: randomUUID(), entryId: randomUUID(), base: null, actorProfileId: editor, content: lore('First'),
      })),
    ];

    expect(rejected).toEqual([
      { status: 'rejected', reason: 'source_required' },
      { status: 'rejected', reason: 'kind_mismatch' },
      { status: 'rejected', reason: 'document_invalid' },
      { status: 'not_found' },
    ]);
    expect(await revisionCount()).toBe(0);
    expect((await fixtures.query('select 1 from workshop_wiki_entries')).rows).toEqual([]);
  });

  it('does not start an entry from a yanked release or one that lacks it', async () => {
    const sources = await withReplicaFixtureWrites(testDatabase.database, async () => ({
      yanked: await fixtures.insertRelease(packageRecordId, '0.9.0', [entryId], { yanked: true }),
      without: await fixtures.insertRelease(packageRecordId, '0.8.0', []),
    }));

    for (const source of [sources.yanked, sources.without]) {
      expect(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
        operationId: randomUUID(),
        entryId,
        base: null,
        actorProfileId: editor,
        content: lore('First'),
        initial: { releaseId: source, images: [] },
      }))).toEqual({ status: 'rejected', reason: 'source_unusable' });
    }
  });
});

describe('restoreWikiEntryRevision', () => {
  it('selects a new human revision with the earlier document and source', async () => {
    const first = await start('Original');
    const second = selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: first, actorProfileId: editor, content: lore('Edited'),
    })));
    const other = await withReplicaFixtureWrites(testDatabase.database, () => fixtures.insertProfile('Other'));

    const restored = selected(await testDatabase.execute((database) => restoreWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: second.revisionId, actorProfileId: other, revisionId: first,
    })));

    expect(restored).toMatchObject({
      parentRevisionId: second.revisionId,
      sourceReleaseId: releaseId,
      contentAuthor: 'human',
      contentAuthorProfileId: other,
      actorProfileId: other,
      visibility: 'listed',
    });
    expect((await documentOf(restored.revisionId)).body).toBe('Original');
    const view = await testDatabase.execute((database) => database.transaction((transaction) => (
      readWikiEntryEditor(transaction, entryId)
    )));
    expect(view?.state.head?.revisionId).toBe(restored.revisionId);
    expect(view?.history.map(({ revisionId, actorName, title }) => ({ revisionId, actorName, title })))
      .toEqual([
        { revisionId: restored.revisionId, actorName: 'Other', title: 'Sect' },
        { revisionId: second.revisionId, actorName: 'Editor', title: 'Sect' },
        { revisionId: first, actorName: 'Editor', title: 'Sect' },
      ]);
  });

  it('finds no revision of another entry', async () => {
    const first = await start();
    const other = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const otherEntry = await fixtures.insertEntry(packageRecordId);
      return { entryId: otherEntry, releaseId: await fixtures.insertRelease(packageRecordId, '1.1.0', [entryId, otherEntry]) };
    });
    const foreign = selected(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: randomUUID(),
      entryId: other.entryId,
      base: null,
      actorProfileId: editor,
      content: lore('Other'),
      initial: { releaseId: other.releaseId, images: [] },
    })));

    expect(await testDatabase.execute((database) => restoreWikiEntryRevision(database, {
      operationId: randomUUID(), entryId, base: first, actorProfileId: editor, revisionId: foreign.revisionId,
    }))).toEqual({ status: 'not_found' });
    expect(await testDatabase.execute((database) => saveWikiEntryRevision(database, {
      operationId: foreign.revisionId, entryId, base: first, actorProfileId: editor, content: lore('Reused'),
    }))).toEqual({ status: 'rejected', reason: 'operation_reused' });
  });
});

describe('setWikiEntryVisibility', () => {
  it('hides and republishes without changing content authorship', async () => {
    const first = await start();
    // Agent content, as generation will select it.
    const agent = randomUUID();
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await fixtures.query(`
        insert into workshop_wiki_entry_revisions (
          revision_id, entry_id, parent_revision_id, source_release_id, document,
          content_author, content_model, content_writing_rule_revision, visibility
        ) select $1, entry_id, revision_id, source_release_id, document, 'agent', 'model', 'rules', 'listed'
        from workshop_wiki_entry_revisions where revision_id = $2
      `, [agent, first]);
      await fixtures.query('update workshop_wiki_entries set head_revision_id = $1', [agent]);
    });

    const hidden = selected(await testDatabase.execute((database) => setWikiEntryVisibility(database, {
      operationId: randomUUID(), entryId, base: agent, actorProfileId: editor, visibility: 'hidden',
    })));
    expect(hidden).toMatchObject({
      contentAuthor: 'agent',
      contentAuthorProfileId: null,
      contentModel: 'model',
      contentWritingRuleRevision: 'rules',
      actorProfileId: editor,
      visibility: 'hidden',
    });
    expect((await testDatabase.execute(readWikiPublicationSelections)).entries).toEqual([]);
    expect((await testDatabase.execute((database) => readWikiEntryEditorState(database, entryId)))?.public)
      .toBe(false);

    const listed = selected(await testDatabase.execute((database) => setWikiEntryVisibility(database, {
      operationId: randomUUID(), entryId, base: hidden.revisionId, actorProfileId: editor, visibility: 'listed',
    })));
    expect(listed).toMatchObject({ contentAuthor: 'agent', contentModel: 'model', visibility: 'listed' });
    expect((await testDatabase.execute(readWikiPublicationSelections)).entries)
      .toMatchObject([{ revisionId: listed.revisionId }]);

    expect(await testDatabase.execute((database) => setWikiEntryVisibility(database, {
      operationId: randomUUID(), entryId, base: listed.revisionId, actorProfileId: editor, visibility: 'listed',
    }))).toEqual({ status: 'rejected', reason: 'visibility_unchanged' });
  });
});

describe('readWikiEntryEditorState', () => {
  it('agrees with the publication on which heads are public', async () => {
    const first = await start();
    const states = async () => ({
      public: (await testDatabase.execute((database) => readWikiEntryEditorState(database, entryId)))?.public,
      published: (await testDatabase.execute(readWikiPublicationSelections)).entries.length === 1,
    });
    expect(await states()).toEqual({ public: true, published: true });

    // The highest available release drops the entry.
    const dropping = await withReplicaFixtureWrites(
      testDatabase.database,
      () => fixtures.insertRelease(packageRecordId, '2.0.0', []),
    );
    expect(await states()).toEqual({ public: false, published: false });
    expect(await testDatabase.execute((database) => readWikiEntryEditorState(database, entryId)))
      .toMatchObject({
        latestRelease: { releaseId: dropping, containsEntry: false },
        initialSource: { releaseId, kind: 'lore' },
      });

    const yank = (release: string) => withReplicaFixtureWrites(testDatabase.database, () => fixtures.query(
      'update workshop_package_releases set yanked_at = published_at, yanked_by_profile_id = $1 where release_id = $2',
      [editor, release],
    ));
    await yank(dropping);
    expect(await states()).toEqual({ public: true, published: true });

    // The source release is yanked.
    await yank(releaseId);
    expect(await states()).toEqual({ public: false, published: false });
    expect((await testDatabase.execute((database) => readWikiEntryEditorState(database, entryId)))?.head)
      .toMatchObject({ revisionId: first, sourceAvailable: false });
  });

  it('lists a package\'s character and Worldbook entries with their heads', async () => {
    const first = await start();
    const added = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const character = await fixtures.insertEntry(packageRecordId);
      const regex = await fixtures.insertEntry(packageRecordId);
      const release = await fixtures.insertRelease(packageRecordId, '1.1.0', [entryId]);
      await fixtures.query(`
        insert into workshop_package_release_entries (
          release_id, package_record_id, entry_id, kind, order_group, ordinal,
          archive_path, default_enabled, content_hash, byte_length
        ) values
          ($1, $2, $3, 'character', 'worldbook', 1, $4, true, 'hash', 1),
          ($1, $2, $5, 'regex', 'regex', 0, $6, true, 'hash', 1)
      `, [
        release, packageRecordId, character, `characters/entry_${character}.json`,
        regex, `regex/entry_${regex}.json`,
      ]);
      return { character, release };
    });

    expect(await packageEntries())
      .toEqual({
        release: { releaseId: added.release, version: '1.1.0', displayName: 'Pack 1.1.0' },
        entries: [
          {
            entryId,
            kind: 'lore',
            head: {
              revisionId: first,
              title: 'Sect',
              visibility: 'listed',
              contentAuthor: 'human',
              sourceCurrent: false,
            },
          },
          { entryId: added.character, kind: 'character', head: null },
        ],
      });
  });

  it('counts a head current when the listed release keeps its source content', async () => {
    await start();
    await withReplicaFixtureWrites(testDatabase.database, () => fixtures.insertRelease(
      packageRecordId, '1.1.0', [entryId], { contentHashes: { [entryId]: `hash-${releaseId}-${entryId}` } },
    ));
    expect((await packageEntries()).entries)
      .toMatchObject([{ entryId, head: { sourceCurrent: true } }]);
  });
});
