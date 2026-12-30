import { beforeEach, describe, expect, it } from 'vitest';

import { withReplicaFixtureWrites } from '@daoyuan/database/testing/workshop/pglite';
import { shareWorkshopPGliteDatabaseAcrossFile } from '@daoyuan/database/testing/workshop/file-database';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import { wikiSourceFixtures, type WikiSourceFixtures } from './testing/source-fixtures';

type WikiTestDatabase = WorkshopPGliteTestDatabase;

import {
  readWikiContentEquivalentVersions,
  readWikiPublicationEntries,
  readWikiPublicationFingerprint,
  readWikiPublicationSelections,
} from '@daoyuan/wiki-authoring/server/publication-source';
import { planWikiPublication, wikiSelectionFingerprint } from '../publication/projection';
import { pruneWikiHistory } from './history';

let testDatabase: WikiTestDatabase;
let fixtures: WikiSourceFixtures;
const insertPackage: WikiSourceFixtures['insertPackage'] = (...input) => fixtures.insertPackage(...input);
const insertRelease: WikiSourceFixtures['insertRelease'] = (...input) => fixtures.insertRelease(...input);
const insertEntry: WikiSourceFixtures['insertEntry'] = (...input) => fixtures.insertEntry(...input);
const selectRevision: WikiSourceFixtures['selectRevision'] = (...input) => fixtures.selectRevision(...input);
function query(sql: string, parameters: unknown[] = []) {
  return testDatabase.database.query(sql, parameters);
}

function read(packageIds?: readonly string[]) {
  return testDatabase.execute((database) => readWikiPublicationSelections(database, packageIds));
}

const fileDatabase = shareWorkshopPGliteDatabaseAcrossFile();

beforeEach(async () => {
  testDatabase = await fileDatabase.reset();
  fixtures = wikiSourceFixtures(testDatabase);
});

describe('readWikiPublicationSelections', () => {
  it('keeps builtin references and reads the selected revision after the head moves', async () => {
    const selected = await withReplicaFixtureWrites(testDatabase.database, async () => {
      await query(
        'insert into workshop_wiki_builtin_datasets (dataset_id, manifest_revision) values ($1, $2)',
        ['builtin:v55', 'a'.repeat(64)],
      );
      const packageRecordId = await insertPackage('pack');
      const entryId = await insertEntry(packageRecordId);
      const releaseId = await insertRelease(packageRecordId, '1.0.0', [entryId]);
      await selectRevision(entryId, releaseId);
      const revisionId = await selectRevision(entryId, releaseId);
      return { entryId, releaseId, revisionId };
    });

    const frozen = await read();
    await withReplicaFixtureWrites(testDatabase.database, () => selectRevision(selected.entryId, selected.releaseId));
    const entries = await testDatabase.execute(database => readWikiPublicationEntries(database, frozen.entries));
    expect({ builtin: frozen.builtin, entries }).toEqual({
      builtin: [{ datasetId: 'builtin:v55', manifestRevision: 'a'.repeat(64) }],
      entries: [{
        entryId: selected.entryId,
        revisionId: selected.revisionId,
        sourceReleaseId: selected.releaseId,
        document: { revisionId: selected.revisionId },
        packageId: 'dlc:daoyuan.pack',
        packageTitle: 'Pack 1.0.0',
        editions: [],
      }],
    });
  });

  it('fails the batch when maintenance prunes one of its selected revisions', async () => {
    const { entryId, releaseId, revisionId } = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const pkg = await insertPackage('pack');
      const entryId = await insertEntry(pkg);
      const releaseId = await insertRelease(pkg, '1.0.0', [entryId]);
      return { entryId, releaseId, revisionId: await selectRevision(entryId, releaseId) };
    });
    const frozen = await read();
    await withReplicaFixtureWrites(testDatabase.database, () => selectRevision(entryId, releaseId));
    const pruned = await testDatabase.execute(database => pruneWikiHistory(database, {
      runIds: [], revisionIds: [revisionId], apply: true,
    }));
    expect(pruned.applied).toBe(true);
    await expect(testDatabase.execute(database => readWikiPublicationEntries(database, frozen.entries))).rejects.toThrow();
  });

  it('keeps an entry on its older source while the highest release still contains it', async () => {
    const selected = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const packageRecordId = await insertPackage('pack');
      const entryId = await insertEntry(packageRecordId);
      const sourceReleaseId = await insertRelease(packageRecordId, '1.9.0', [entryId]);
      await insertRelease(packageRecordId, '1.10.0', [entryId]);
      await selectRevision(entryId, sourceReleaseId);
      return { sourceReleaseId };
    });

    // 1.10.0 is higher than 1.9.0 by SemVer, not by text order.
    expect((await read()).entries).toMatchObject([
      { sourceReleaseId: selected.sourceReleaseId, packageTitle: 'Pack 1.10.0' },
    ]);
  });

  it('names the image that represents the highest release, and none for a release without images', async () => {
    const [cover, page, older] = ['c', 'a', 'b'].map((digit) => digit.repeat(64)) as [string, string, string];
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      for (const slug of ['covered', 'plain']) {
        const packageRecordId = await insertPackage(slug);
        const entryId = await insertEntry(packageRecordId);
        const source = await insertRelease(packageRecordId, '1.0.0', [entryId]);
        await fixtures.insertReleaseImage(source, 'assets/cover.webp', older);
        const highest = await insertRelease(packageRecordId, '2.0.0', [entryId]);
        if (slug === 'covered') {
          await fixtures.insertReleaseImage(highest, 'assets/page.webp', page, '00000000-0000-4000-8000-000000000001');
          await fixtures.insertReleaseImage(highest, 'assets/cover.webp', cover);
        }
        await selectRevision(entryId, source);
      }
    });

    const covers = new Map((await read()).entries.map((entry) => [entry.packageId, entry.packageCover]));
    expect(covers).toEqual(new Map([
      ['dlc:daoyuan.covered', { url: `https://blob.example/${cover}`, blurDataURL: 'data:image/webp;base64,AAAA' }],
      ['dlc:daoyuan.plain', undefined],
    ]));
  });

  it('excludes hidden, removed, yanked-source and withdrawn entries', async () => {
    const kept = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const packageRecordId = await insertPackage('pack');
      const [listed, hidden, removed, yankedSource] = await Promise.all(
        [1, 2, 3, 4].map(() => insertEntry(packageRecordId)),
      ) as [string, string, string, string];
      const yanked = await insertRelease(packageRecordId, '0.9.0', [yankedSource], { yanked: true });
      const first = await insertRelease(packageRecordId, '1.0.0', [listed, hidden, removed]);
      // The highest available release drops `removed` and still carries `yankedSource`.
      await insertRelease(packageRecordId, '2.0.0', [listed, hidden, yankedSource]);
      // A yanked release is never the highest available one.
      await insertRelease(packageRecordId, '3.0.0', [removed], { yanked: true });
      await selectRevision(listed, first);
      await selectRevision(hidden, first, 'hidden');
      await selectRevision(removed, first);
      await selectRevision(yankedSource, yanked);

      const withdrawn = await insertPackage('withdrawn', { withdrawn: true });
      const withdrawnEntry = await insertEntry(withdrawn);
      await selectRevision(withdrawnEntry, await insertRelease(withdrawn, '1.0.0', [withdrawnEntry]));
      return listed;
    });

    expect((await read()).entries.map(({ entryId }) => entryId)).toEqual([kept]);
  });

  it('returns the last listed revision of each earlier available release as an edition', async () => {
    let clock = 0;
    /** A revision whose creation time follows every earlier one's. */
    async function revise(entryId: string, releaseId: string, visibility: 'listed' | 'hidden' = 'listed') {
      const revisionId = await selectRevision(entryId, releaseId, visibility);
      clock += 1;
      await query(
        `update workshop_wiki_entry_revisions set created_at = timestamptz '2026-01-01' + $1 * interval '1 minute' where revision_id = $2`,
        [clock, revisionId],
      );
      return revisionId;
    }
    const selected = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const packageRecordId = await insertPackage('pack');
      const entryId = await insertEntry(packageRecordId);
      const yanked = await insertRelease(packageRecordId, '0.9.0', [entryId], { yanked: true });
      const first = await insertRelease(packageRecordId, '1.0.0', [entryId]);
      const unpublished = await insertRelease(packageRecordId, '1.1.0', [entryId]);
      const second = await insertRelease(packageRecordId, '1.2.0', [entryId]);
      const current = await insertRelease(packageRecordId, '2.0.0', [entryId]);
      const newer = await insertRelease(packageRecordId, '3.0.0', [entryId]);
      await revise(entryId, yanked);
      await revise(entryId, first);
      const firstEdition = await revise(entryId, first);
      await revise(entryId, unpublished);
      const hidden = await revise(entryId, unpublished, 'hidden');
      const secondEdition = await revise(entryId, second);
      await revise(entryId, current);
      // The head trails 3.0.0: its editor restored the text of 2.0.0.
      await revise(entryId, newer);
      const head = await revise(entryId, current);
      return { head, first, second, firstEdition, secondEdition, hidden };
    });

    const selections = await read();
    const entries = await testDatabase.execute(database => readWikiPublicationEntries(database, selections.entries));
    expect(entries).toMatchObject([{
      revisionId: selected.head,
      editions: [
        { revisionId: selected.secondEdition, sourceReleaseId: selected.second, document: { revisionId: selected.secondEdition } },
        { revisionId: selected.firstEdition, sourceReleaseId: selected.first, document: { revisionId: selected.firstEdition } },
      ],
    }]);
    expect(await testDatabase.execute((database) => pruneWikiHistory(database, {
      runIds: [], revisionIds: [selected.hidden, selected.secondEdition], apply: true,
    }))).toMatchObject({
      applied: false, blockers: expect.arrayContaining([
        { kind: 'published_edition', id: selected.hidden },
        { kind: 'published_edition', id: selected.secondEdition },
      ]),
    });
    // A fingerprint-only caller must work without SELECT access to revision documents.
    await testDatabase.database.exec(`
      create role fingerprint_reader;
      grant usage on schema public to fingerprint_reader;
      grant select on all tables in schema public to fingerprint_reader;
      revoke select on workshop_wiki_entry_revisions from fingerprint_reader;
      grant select (entry_id, revision_id, source_release_id, visibility, created_at, content_author)
        on workshop_wiki_entry_revisions to fingerprint_reader;
      set role fingerprint_reader;
    `);
    expect(await testDatabase.execute(readWikiPublicationFingerprint)).toBe(wikiSelectionFingerprint(selections));
  });

  it('returns no entry of a package whose releases are all yanked', async () => {
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      const packageRecordId = await insertPackage('pack');
      const entryId = await insertEntry(packageRecordId);
      const source = await insertRelease(packageRecordId, '1.0.0', [entryId], { yanked: true });
      await selectRevision(entryId, source);
    });

    expect(await read()).toEqual({ builtin: [], entries: [] });
  });

  it('names, for each published source, every release that holds the same content of its entry', async () => {
    const { same, changed, source } = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const packageRecordId = await insertPackage('pack');
      const [same, changed] = [await insertEntry(packageRecordId), await insertEntry(packageRecordId)];
      const source = await insertRelease(packageRecordId, '1.0.0', [same, changed]);
      await insertRelease(packageRecordId, '1.1.0', [same, changed], {
        contentHashes: { [same]: `hash-${source}-${same}` },
      });
      // A release that drops an entry holds no content of it.
      await insertRelease(packageRecordId, '1.2.0', [changed]);
      return { same, changed, source };
    });

    const versions = await testDatabase.execute((database) => readWikiContentEquivalentVersions(database, [
      { entryId: same, releaseId: source },
      { entryId: changed, releaseId: source },
    ]));
    expect(new Set(versions.get(same))).toEqual(new Set(['1.0.0', '1.1.0']));
    expect(versions.get(changed)).toEqual(['1.0.0']);
  });
});

describe('readWikiPublicationSelections of named packages', () => {
  /** Entries in ID order, as Datasets are planned. */
  const sorted = <Entry extends Readonly<{ entryId: string }>>(entries: readonly Entry[]) => (
    [...entries].sort((left, right) => left.entryId.localeCompare(right.entryId))
  );

  /**
   * The fingerprint a run that reads only `packageIds` computes, carrying
   * every other Dataset's selection hash from the plan of `served`.
   */
  async function scopedFingerprint(served: Awaited<ReturnType<typeof read>>, packageIds: readonly string[]) {
    const scope = new Set(packageIds.map((packageId) => `workshop:${packageId}`));
    const carried = planWikiPublication(served).workshop
      .filter(({ datasetId }) => !scope.has(datasetId))
      .map(({ datasetId, selection }) => ({ datasetId, selection, manifest: 'a'.repeat(64), projection: 'b'.repeat(64) }));
    return planWikiPublication(await read(packageIds), carried).fingerprint;
  }

  it('reads what a full read selects of each package, and converges on the full fingerprint after each event', async () => {
    const { packages, events } = await withReplicaFixtureWrites(testDatabase.database, async () => {
      await query(
        'insert into workshop_wiki_builtin_datasets (dataset_id, manifest_revision) values ($1, $2)',
        ['builtin:v55', 'a'.repeat(64)],
      );
      // A package with an edition, one whose release has no Wiki document, and one with a single public entry.
      const edited = await insertPackage('edited');
      const editedEntry = await insertEntry(edited);
      const earlier = await insertRelease(edited, '1.0.0', [editedEntry]);
      const latest = await insertRelease(edited, '2.0.0', [editedEntry]);
      await selectRevision(editedEntry, earlier);
      await selectRevision(editedEntry, latest);
      const bare = await insertPackage('bare');
      await insertRelease(bare, '1.0.0', [await insertEntry(bare)]);
      const single = await insertPackage('single');
      const singleEntry = await insertEntry(single);
      const singleRelease = await insertRelease(single, '1.0.0', [singleEntry]);
      await selectRevision(singleEntry, singleRelease);
      return {
        packages: ['dlc:daoyuan.edited', 'dlc:daoyuan.bare', 'dlc:daoyuan.single', 'dlc:daoyuan.none'],
        events: [
          ['last entry hidden', 'dlc:daoyuan.single', () => selectRevision(singleEntry, singleRelease, 'hidden')],
          ['last entry listed again', 'dlc:daoyuan.single', () => selectRevision(singleEntry, singleRelease)],
          ['withdrawal', 'dlc:daoyuan.single', () => query(
            `update workshop_packages set deleted_at = now(), deleted_by_profile_id = created_by_profile_id,
              availability_revision = availability_revision + 1, availability_updated_at = now(), updated_at = now()
              where package_record_id = $1`,
            [single],
          )],
          ['restore', 'dlc:daoyuan.single', () => query(
            `update workshop_packages set deleted_at = null, deleted_by_profile_id = null,
              availability_revision = availability_revision + 1, availability_updated_at = now(), updated_at = now()
              where package_record_id = $1`,
            [single],
          )],
          ['yank of the highest release', 'dlc:daoyuan.edited', () => query(
            `update workshop_package_releases set yanked_at = now(), availability_updated_at = now(),
              yanked_by_profile_id = (select created_by_profile_id from workshop_packages where package_record_id = $2)
              where release_id = $1`,
            [latest, edited],
          )],
        ] as const,
      };
    });

    let served = await read();
    for (const packageId of packages) {
      expect({ packageId, entries: sorted((await read([packageId])).entries) })
        .toEqual({ packageId, entries: sorted(served.entries.filter((entry) => entry.packageId === packageId)) });
    }
    for (const [event, packageId, apply] of events) {
      await withReplicaFixtureWrites(testDatabase.database, async () => {
        await apply();
      });
      const full = await read();
      expect({ event, changed: wikiSelectionFingerprint(full) !== wikiSelectionFingerprint(served) })
        .toEqual({ event, changed: true });
      expect({ event, fingerprint: await scopedFingerprint(served, [packageId]) })
        .toEqual({ event, fingerprint: wikiSelectionFingerprint(full) });
      served = full;
    }
  });

  it('reads no entry of another package however much history it has', async () => {
    const named = await withReplicaFixtureWrites(testDatabase.database, async () => {
      const busy = await insertPackage('busy');
      const busyEntry = await insertEntry(busy);
      for (const version of ['1.0.0', '1.1.0', '1.2.0', '1.3.0']) {
        const release = await insertRelease(busy, version, [busyEntry]);
        await selectRevision(busyEntry, release);
        await selectRevision(busyEntry, release);
      }
      const quiet = await insertPackage('quiet');
      const quietEntry = await insertEntry(quiet);
      await selectRevision(quietEntry, await insertRelease(quiet, '1.0.0', [quietEntry]));
      return quietEntry;
    });

    expect((await read(['dlc:daoyuan.quiet'])).entries).toMatchObject([{ entryId: named, editions: [] }]);
  });
});
