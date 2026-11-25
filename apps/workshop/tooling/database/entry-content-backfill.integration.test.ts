import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  EntryContentBackfillCapacityError,
  storeBackfillEntryContentResources,
} from '@daoyuan/assets/server/drizzle-entry-content-backfill';
import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import { createMemoryBlobPlatform } from '@daoyuan/assets/testing/memory-blob-platform';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import { WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES } from '@daoyuan/domain/assets';
import { materializeWorkshopEntries, WORKSHOP_ENTRY_CONTENT_MAX_BYTES } from '@daoyuan/domain/entry-content/resource';
import { authoringDraftEnvelopeSchemaV3, legacyAuthoringDraftCodecV3 } from '@daoyuan/domain/mod-content/draft';
import { legacySubmissionContentCodecV3, submissionContentEnvelopeSchemaV3 } from '@daoyuan/domain/submission/content';
import { reconstructLegacyEntryContentRecord } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { materializeSubmissionContent } from '@daoyuan/domain/submission/materialize';
import { packageReleaseAuthoringSnapshotCodec } from '@daoyuan/domain/submission/published-authoring-snapshot';
import { createValidValidationSnapshot } from '@daoyuan/domain/submission/testing/validation-fixtures';
import { materializeAuthoringDraftFromStorage } from '@daoyuan/editor/drafts/draft-slice-storage';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import type { EntryContentBackfillProgress } from '@daoyuan/app-manifest/provisions';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { v7 as uuidV7 } from 'uuid';

import {
  applyEntryContentBackfill,
  planEntryContentBackfill,
  verifyEntryContentBackfill,
  type EntryContentBackfillDependencies,
} from './entry-content-backfill';

const ids = {
  owner: '019b1022-8a8e-7a86-96e8-3d458ac38001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac38002',
  publishedWorkItem: '019b1022-8a8e-7a86-96e8-3d458ac38003',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac38004',
  publishedDraft: '019b1022-8a8e-7a86-96e8-3d458ac38005',
  draft: '019b1022-8a8e-7a86-96e8-3d458ac38006',
  release: '019b1022-8a8e-7a86-96e8-3d458ac38007',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac38008',
};
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const regexEntryId = 'entry_3fa85f64-5717-7462-b3fc-2c963f66afa6';
const scriptEntryId = 'entry_3fa85f64-5717-7462-b3fc-2c963f66afa7';
const regex = {
  id: '3fa85f64-5717-4562-b3fc-2c963f66afa6', scriptName: '示例正则', disabled: false, runOnEdit: true,
  findRegex: '/门派/(.*)/', trimStrings: [], replaceString: '$1', placement: [1], substituteRegex: 0,
  minDepth: null, maxDepth: 0, markdownOnly: false, promptOnly: true,
};
const script = {
  name: '示例脚本', enabled: true, content: 'export {}', info: '', button: { enabled: false, buttons: [] },
  data: {}, export_with: { data: true, button: true },
};

// A shipped v1 Draft base and a v3 slice that replaces its Regex body.
const draftBase = {
  schemaVersion: 1,
  data: {
    version: '1.1.0', displayName: '示例 MOD', summary: '一个用于夹具的最小 MOD', tags: ['story'],
    dependencies: {}, conflicts: {},
    entries: { [regexEntryId]: { type: 'regex', content: regex } },
    ordering: { worldbookOrder: [], regexOrder: [regexEntryId], styleOrder: [] },
    readme: null, styles: {}, assets: {},
  },
};
const editedRegex = { ...regex, replaceString: '$2' };
const draftSlice = {
  schemaVersion: 3,
  data: { present: true, value: { contentVersion: 1, type: 'regex', content: editedRegex } },
};

// A shipped v3 release authoring snapshot holding Regex and script bodies.
const releasedContent = submissionContentEnvelopeSchemaV3.parse({ schemaVersion: 3, data: {
  contentVersion: 2,
  package: { type: 'mod', id: packageId, name: `${publisherId}.snow`, version: '1.0.0', displayName: '示例 MOD', publisherId },
  summary: '一个用于夹具的最小 MOD', tags: ['story'], dependencies: { 'daoyuan.core': '^1.0.0' }, conflicts: {},
  entries: {
    [regexEntryId]: { type: 'regex', content: regex },
    [scriptEntryId]: { type: 'script', content: script },
  },
  ordering: { worldbookOrder: [], regexOrder: [regexEntryId], scriptOrder: [scriptEntryId], styleOrder: [], openingPresetOrder: [] },
  openingPresets: {}, readme: null, styles: {}, assets: {},
} });
const releaseSnapshot = {
  schemaVersion: 3,
  data: {
    releaseId: ids.release,
    packageRecordId: ids.packageRecord,
    packageId,
    version: '1.0.0',
    sourceSubmissionId: ids.submission,
    sourceContentHash: canonicalJsonIdentity(releasedContent).sha256,
    environment: 'preview',
    content: releasedContent,
  },
};

let testDatabase: Awaited<ReturnType<typeof createWorkshopPGliteTestDatabase>>;
let blobs: ReturnType<typeof createMemoryBlobPlatform>;
let dependencies: EntryContentBackfillDependencies;

async function seedLegacyPackage(): Promise<void> {
  const database = testDatabase.database;
  const base = canonicalJsonIdentity(draftBase);
  const slice = canonicalJsonIdentity(draftSlice);
  const legacyDraft = legacyAuthoringDraftCodecV3.decode(draftBase).data;
  const materialized = canonicalJsonIdentity(authoringDraftEnvelopeSchemaV3.parse({
    schemaVersion: 3,
    data: { ...legacyDraft, entries: { [regexEntryId]: { type: 'regex', content: editedRegex } } },
  }));
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id, last_known_username, last_known_display_name, public_display_name
      ) values ($1, $2, $3, 'owner', 'Owner', 'Owner')
    `, [ids.owner, `dsk_v1_${'a'.repeat(64)}`, publisherId]);
    await database.query(
      'insert into workshop_profile_usage (profile_id, unpublished_content_bytes) values ($1, $2)',
      [ids.owner, materialized.payloadBytes],
    );
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id, first_published_at
      ) values ($1, 'mod', 'snow', $2, $3, $2, '2026-07-18T00:00:00Z')
    `, [ids.packageRecord, ids.owner, publisherId]);
    await database.query(`
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, created_by_profile_id, status, completed_at, created_at
      ) values ($1, $3, $4, 'published', '2026-07-18T00:00:00Z', '2026-07-17T00:00:00Z'),
        ($2, $3, $4, 'draft', null, '2026-07-19T00:00:00Z')
    `, [ids.publishedWorkItem, ids.workItem, ids.packageRecord, ids.owner]);
    await database.query(`
      insert into workshop_authoring_drafts (
        draft_id, work_item_id, revision, content_envelope, content_hash, payload_bytes,
        base_content_hash, base_payload_bytes, created_by_profile_id, updated_by_profile_id, created_at
      ) values ($1, $2, 2, $3::jsonb, $4, $5, $6, $7, $8, $8, '2026-07-19T00:00:00Z')
    `, [ids.draft, ids.workItem, JSON.stringify(draftBase), materialized.sha256, materialized.payloadBytes,
      base.sha256, base.payloadBytes, ids.owner]);
    await database.query(`
      insert into workshop_authoring_draft_slices (
        draft_id, kind, item_key, draft_revision, value_envelope, value_hash, value_bytes, updated_at
      ) values ($1, 'entry', $2, 2, $3::jsonb, $4, $5, '2026-07-19T00:00:00Z')
    `, [ids.draft, regexEntryId, JSON.stringify(draftSlice), slice.sha256, slice.payloadBytes]);
    await database.query(`
      insert into workshop_unpublished_quota_allocations (
        package_record_id, work_item_id, content_owner_profile_id, content_bytes
      ) values ($1, $2, $3, $4)
    `, [ids.packageRecord, ids.workItem, ids.owner, materialized.payloadBytes]);
    for (const entryId of [regexEntryId, scriptEntryId]) {
      await database.query(
        'insert into workshop_package_entry_identities (entry_id, package_record_id) values ($1, $2)',
        [entryId.slice('entry_'.length), ids.packageRecord],
      );
    }
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id, content_hash, version,
        display_name, summary, tags, environment, manifest_envelope, manifest_hash,
        manifest_byte_length, signature_algorithm, signing_key_id, trust_domain, artifact_object_id, published_at
      ) values (
        $1, $2, $3, $4, $5, '1.0.0', '示例 MOD', 'Release', array['story']::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb, $6, 1,
        'Ed25519', 'preview-key', 'preview', $7, '2026-07-18T00:00:00Z'
      )
    `, [ids.release, uuidV7(), uuidV7(), ids.packageRecord, releaseSnapshot.data.sourceContentHash, '7'.repeat(64), uuidV7()]);
    await database.query(`
      insert into workshop_package_release_authoring_snapshots (
        release_id, source_submission_id, source_content_hash, snapshot_envelope, snapshot_hash
      ) values ($1, $2, $3, $4::jsonb, $5)
    `, [ids.release, ids.submission, releaseSnapshot.data.sourceContentHash, JSON.stringify(releaseSnapshot),
      canonicalJsonIdentity(releaseSnapshot).sha256]);
  });
}

async function query<Row>(text: string, values: unknown[] = []): Promise<Row[]> {
  return (await testDatabase.database.query<Row>(text, values)).rows;
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  blobs = createMemoryBlobPlatform();
  dependencies = {
    execute: testDatabase.execute,
    privateStore: blobs.platform.privateStore,
    environment: 'preview',
    generateId: () => uuidV7(),
  };
  await seedLegacyPackage();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('entry-content maintenance backfill', () => {
  it('moves inline bodies to resources while frozen identities and native content survive', async () => {
    const progress: EntryContentBackfillProgress[] = [];
    const plan = await planEntryContentBackfill(dependencies, { onProgress: (event) => progress.push(event) });
    expect(plan.packageCount).toBe(1);
    expect(plan.locations.draft).toMatchObject({ rows: 1, entries: 1 });
    expect(plan.locations.draft_slice).toMatchObject({ rows: 1, entries: 1 });
    expect(plan.locations.release_authoring_snapshot).toMatchObject({ rows: 1, entries: 2 });
    expect(plan.capacity).toMatchObject({ quotaBytes: WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES, passed: true, overCapacityOwners: [] });
    expect(progress).toMatchObject([{
      phase: 'preflight', packageRecordId: ids.packageRecord, completedPackages: 1, totalPackages: 1, status: 'passed',
    }]);

    progress.length = 0;
    const receipt = await applyEntryContentBackfill(dependencies, { maxPackages: 10, onProgress: (event) => progress.push(event) });
    expect(receipt.failedPackages).toEqual([]);
    expect(receipt.convertedPackages).toEqual([ids.packageRecord]);
    expect(receipt.remainingPackageCount).toBe(0);
    expect(progress).toMatchObject([
      { phase: 'preflight', packageRecordId: ids.packageRecord, completedPackages: 1, totalPackages: 1, status: 'passed' },
      { phase: 'conversion', packageRecordId: ids.packageRecord, completedPackages: 1, totalPackages: 1, status: 'passed' },
    ]);
    // The Draft base (EC 1), its slice and the release's two EC 2 bodies differ.
    expect(receipt.objects).toMatchObject({ created: 4, reused: 0 });
    // Fixture bodies are smaller than their markers; the receipt records both sizes.
    expect(receipt.locations.release_authoring_snapshot).toMatchObject({ rows: 1, entries: 2 });
    expect(receipt.locations.release_authoring_snapshot.bytesBefore).toBeGreaterThan(0);
    await expect(verifyEntryContentBackfill(dependencies)).resolves.toMatchObject({ verified: true });

    // The Draft reads as references and its effective body is the slice's.
    const [draftRow] = await query<Record<string, unknown>>(`
      select content_envelope as "contentEnvelope", content_hash as "contentHash", payload_bytes as "payloadBytes",
        base_content_hash as "baseContentHash", base_payload_bytes as "basePayloadBytes", revision
      from workshop_authoring_drafts where draft_id = $1
    `, [ids.draft]);
    const slices = await query<Record<string, unknown>>(`
      select draft_id as "draftId", kind, item_key as "itemKey", draft_revision as "draftRevision",
        value_envelope as "valueEnvelope", value_hash as "valueHash", value_bytes as "valueBytes"
      from workshop_authoring_draft_slices where draft_id = $1
    `, [ids.draft]);
    const draft = materializeAuthoringDraftFromStorage(
      { ...draftRow, revision: Number(draftRow!.revision), payloadBytes: Number(draftRow!.payloadBytes), basePayloadBytes: Number(draftRow!.basePayloadBytes) } as never,
      slices.map((slice) => ({ ...slice, draftRevision: Number(slice.draftRevision), valueBytes: Number(slice.valueBytes) })) as never,
    );
    expect(draft.data.entries[regexEntryId]).toMatchObject({ type: 'regex', name: '示例正则', source: { kind: 'draft_private' } });
    const resolver = createEntryContentResolver({ privateStore: blobs.platform.privateStore, packageRecordId: ids.packageRecord });
    const materializedDraft = await materializeWorkshopEntries(draft.data.entries, draft.data.contentVersion, resolver);
    expect(materializedDraft[regexEntryId]).toEqual({ type: 'regex', content: editedRegex });

    // The release keeps its recorded identity: its reconstruction is the original.
    const [release] = await query<{ snapshot_envelope: unknown; snapshot_hash: string }>(
      'select snapshot_envelope, snapshot_hash from workshop_package_release_authoring_snapshots where release_id = $1',
      [ids.release],
    );
    expect(release!.snapshot_hash).toBe(canonicalJsonIdentity(releaseSnapshot).sha256);
    const reconstructed = await reconstructLegacyEntryContentRecord(release!.snapshot_envelope, resolver);
    expect(requireCanonicalJson(reconstructed)).toBe(requireCanonicalJson(releaseSnapshot));

    // Narrow readers see inherited references; compilation input is unchanged.
    const read = vi.spyOn(blobs.platform.privateStore, 'get');
    const decoded = packageReleaseAuthoringSnapshotCodec.decode(release!.snapshot_envelope).data;
    expect(read).not.toHaveBeenCalled();
    expect(decoded.content.data.entries[scriptEntryId]).toMatchObject({
      type: 'script', source: { kind: 'inherited_release', releaseId: ids.release },
    });
    const compiled = await materializeSubmissionContent(decoded.content.data, resolver);
    expect(requireCanonicalJson(compiled.entries))
      .toBe(requireCanonicalJson(legacySubmissionContentCodecV3.decode(releasedContent).data.entries));

    // Only the shadowed base body lost every reference and entered GC.
    const objects = await query<{ state: string; reference_count: number }>(`
      select state, reference_count from workshop_private_image_objects
      where resource_kind <> 'image' order by reference_count, state
    `);
    expect(objects.map(({ state, reference_count }) => [state, Number(reference_count)]))
      .toEqual([['pending_delete', 0], ['active', 1], ['active', 1], ['active', 1]]);

    // A rerun finds nothing left to convert.
    const rerun = await applyEntryContentBackfill(dependencies, { maxPackages: 10 });
    expect(rerun).toMatchObject({ convertedPackages: [], failedPackages: [], objects: { created: 0, reused: 0 } });
  });

  it('reports a converted Draft that lost all its references', async () => {
    await applyEntryContentBackfill(dependencies, { maxPackages: 10 });
    await expect(verifyEntryContentBackfill(dependencies)).resolves.toMatchObject({ verified: true });
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(
      'delete from workshop_draft_entry_content_references where draft_id = $1',
      [ids.draft],
    ));
    await expect(verifyEntryContentBackfill(dependencies)).resolves.toMatchObject({
      verified: false,
      draftReferenceGaps: 1,
    });
  });

  it('converts a soft-deleted package and attaches its day-long synthetic uploads', async () => {
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(
        "update workshop_packages set deleted_at = now(), deleted_by_profile_id = owner_profile_id, availability_revision = availability_revision + 1, availability_updated_at = now(), updated_at = now() where package_record_id = $1",
        [ids.packageRecord],
      );
    });

    const receipt = await applyEntryContentBackfill(dependencies, { maxPackages: 10 });
    expect(receipt.failedPackages).toEqual([]);
    expect(receipt.convertedPackages).toEqual([ids.packageRecord]);
    await expect(verifyEntryContentBackfill(dependencies)).resolves.toMatchObject({ verified: true });

    const intents = await query<{ state: string; open_hours: number }>(`
      select state, extract(epoch from upload_deadline_at - created_at)::integer / 3600 as open_hours
      from workshop_image_upload_intents where resource_kind <> 'image'
    `);
    expect(intents).toHaveLength(4);
    expect(intents.map(({ state, open_hours }) => [state, Number(open_hours)]))
      .toEqual(Array.from({ length: 4 }, () => ['attached', 24]));
  });

  it('does not treat a physical snapshot row reorder during upload as a content change', async () => {
    const snapshot = createValidValidationSnapshot({ draft: legacyAuthoringDraftCodecV3.decode(draftBase).data });
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      // Heap order starts opposite to primary-key order.
      for (const revision of [2, 1]) {
        const envelope = {
          schemaVersion: 3,
          data: {
            ...snapshot,
            packageRecordId: ids.packageRecord,
            packageId,
            workItemId: ids.workItem,
            draftId: ids.draft,
            revision,
          },
        };
        const identity = canonicalJsonIdentity(envelope);
        await testDatabase.database.query(`
          insert into workshop_validation_snapshots (
            snapshot_id, package_record_id, work_item_id, draft_id, revision,
            source_draft_hash, snapshot_hash, content_envelope, payload_bytes, created_by_profile_id
          ) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
        `, [`019b1022-8a8e-7a86-96e8-3d458ac3810${revision}`, ids.packageRecord, ids.workItem, ids.draft,
          revision, snapshot.sourceDraftHash, identity.sha256, JSON.stringify(envelope), identity.payloadBytes, ids.owner]);
      }
    });
    await testDatabase.database.exec('set enable_indexscan = off; set enable_bitmapscan = off');
    let reordered = false;
    const receipt = await applyEntryContentBackfill({
      ...dependencies,
      privateStore: {
        async put(input) {
          if (!reordered) {
            reordered = true;
            // Rewrites physical storage without changing any selected value.
            await testDatabase.database.exec('cluster workshop_validation_snapshots using workshop_validation_snapshots_pkey');
          }
          return blobs.platform.privateStore.put(input);
        },
      },
    }, { maxPackages: 10 });

    expect(receipt.failedPackages).toEqual([]);
    await expect(verifyEntryContentBackfill(dependencies)).resolves.toMatchObject({ verified: true });
  });

  it.each([
    ['Draft revision', 'update workshop_authoring_drafts set revision = revision + 1 where draft_id = $1', ids.draft],
    ['slice identity', "update workshop_authoring_draft_slices set value_hash = repeat('f', 64) where draft_id = $1", ids.draft],
    ['frozen identity', "update workshop_package_release_authoring_snapshots set snapshot_hash = repeat('f', 64) where release_id = $1", ids.release],
  ])('keeps legacy rows when the %s changes during upload', async (_label, statement, id) => {
    let changed = false;
    const receipt = await applyEntryContentBackfill({
      ...dependencies,
      privateStore: {
        async put(input) {
          if (!changed) {
            changed = true;
            await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(statement, [id]));
          }
          return blobs.platform.privateStore.put(input);
        },
      },
    }, { maxPackages: 1 });

    expect(receipt.convertedPackages).toEqual([]);
    expect(receipt.failedPackages).toEqual([{
      packageRecordId: ids.packageRecord,
      reason: expect.stringContaining('changed during the backfill'),
    }]);
    expect(receipt.remainingPackageCount).toBe(1);
    expect(receipt.locations.draft.rows).toBe(0);
    await expect(query('select 1 from workshop_draft_entry_content_references')).resolves.toEqual([]);
    const [draft] = await query<{ content_envelope: unknown }>('select content_envelope from workshop_authoring_drafts where draft_id = $1', [ids.draft]);
    expect(draft!.content_envelope).toEqual(draftBase);
  });

  it('preflights only the selected batch and leaves later packages for the next run', async () => {
    const laterPackage = uuidV7();
    const workItem = uuidV7();
    const draftId = uuidV7();
    const base = canonicalJsonIdentity(draftBase);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        insert into workshop_packages (package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id)
        values ($1, 'mod', 'later', $2, $3, $2)
      `, [laterPackage, ids.owner, publisherId]);
      await testDatabase.database.query(`
        insert into workshop_package_version_workflows (work_item_id, package_record_id, created_by_profile_id)
        values ($1, $2, $3)
      `, [workItem, laterPackage, ids.owner]);
      await testDatabase.database.query(`
        insert into workshop_authoring_drafts (
          draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
          base_content_hash, base_payload_bytes, created_by_profile_id, updated_by_profile_id
        ) values ($1, $2, $3::jsonb, $4, $5, $4, $5, $6, $6)
      `, [draftId, workItem, JSON.stringify(draftBase), 'f'.repeat(64), base.payloadBytes, ids.owner]);
    });

    // The complete plan still diagnoses an unreadable later package.
    const plan = await planEntryContentBackfill(dependencies);
    expect(plan.packageCount).toBe(2);
    expect(plan.capacity.unreadablePackages).toEqual([{
      packageRecordId: laterPackage, reason: expect.stringContaining('recorded identity'),
    }]);

    const receipt = await applyEntryContentBackfill(dependencies, { maxPackages: 1 });
    expect(receipt.capacity.unreadablePackages).toEqual([]);
    expect(receipt.convertedPackages).toEqual([ids.packageRecord]);
    expect(receipt.failedPackages).toEqual([]);
    expect(receipt.remainingPackageCount).toBe(1);

    const resumed = await applyEntryContentBackfill(dependencies, { maxPackages: 1 });
    expect(resumed.failedPackages).toEqual(plan.capacity.unreadablePackages);
    expect(resumed.objects).toMatchObject({ created: 0, reused: 0 });
  });

  it('attaches synthetic uploads to an untouched revision-zero Draft', async () => {
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      // A new-version Draft nobody has edited yet: no slices, revision 0.
      await testDatabase.database.query('delete from workshop_authoring_draft_slices where draft_id = $1', [ids.draft]);
      await testDatabase.database.query(`
        update workshop_authoring_drafts
        set revision = 0, content_hash = base_content_hash, payload_bytes = base_payload_bytes
        where draft_id = $1
      `, [ids.draft]);
      await testDatabase.database.query(`
        with draft as (select base_payload_bytes as bytes from workshop_authoring_drafts where draft_id = $1)
        update workshop_unpublished_quota_allocations set content_bytes = (select bytes from draft)
        where work_item_id = $2
      `, [ids.draft, ids.workItem]);
      await testDatabase.database.query(`
        update workshop_profile_usage set unpublished_content_bytes = (
          select base_payload_bytes from workshop_authoring_drafts where draft_id = $1
        ) where profile_id = $2
      `, [ids.draft, ids.owner]);
    });

    const receipt = await applyEntryContentBackfill(dependencies, { maxPackages: 10 });
    expect(receipt.failedPackages).toEqual([]);
    expect(receipt.convertedPackages).toEqual([ids.packageRecord]);
    const intents = await query<{ state: string; attached_draft_revision: string }>(`
      select state, attached_draft_revision from workshop_image_upload_intents where resource_kind <> 'image'
    `);
    expect(intents.length).toBeGreaterThan(0);
    expect(intents.map(({ state, attached_draft_revision }) => [state, Number(attached_draft_revision)]))
      .toEqual(intents.map(() => ['attached', 0]));
  });

  it('reports a body above the entry-content limit as a package failure and changes nothing', async () => {
    const oversized = {
      ...draftSlice,
      data: { ...draftSlice.data, value: { ...draftSlice.data.value, content: { ...editedRegex, replaceString: 'x'.repeat(WORKSHOP_ENTRY_CONTENT_MAX_BYTES) } } },
    };
    const identity = canonicalJsonIdentity(oversized);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(
        'update workshop_authoring_draft_slices set value_envelope = $2::jsonb, value_hash = $3, value_bytes = $4 where draft_id = $1',
        [ids.draft, JSON.stringify(oversized), identity.sha256, identity.payloadBytes],
      );
    });

    const progress: EntryContentBackfillProgress[] = [];
    const receipt = await applyEntryContentBackfill(dependencies, { maxPackages: 10, onProgress: (event) => progress.push(event) });
    expect(receipt.convertedPackages).toEqual([]);
    expect(receipt.failedPackages).toEqual([{
      packageRecordId: ids.packageRecord,
      reason: expect.stringMatching(new RegExp(`^Entry ${regexEntryId} regex resource is \\d+ bytes, above the ${WORKSHOP_ENTRY_CONTENT_MAX_BYTES}-byte entry-content limit`)),
    }]);
    expect(receipt.objects).toEqual({ created: 0, reused: 0, createdBytes: 0 });
    expect(receipt.remainingPackageCount).toBe(1);
    expect(progress).toMatchObject([
      { phase: 'preflight', packageRecordId: ids.packageRecord, status: 'failed', reason: receipt.failedPackages[0]!.reason },
      { phase: 'conversion', packageRecordId: ids.packageRecord, completedPackages: 1, totalPackages: 1, status: 'failed', reason: receipt.failedPackages[0]!.reason },
    ]);
    await expect(query("select 1 from workshop_image_upload_intents where resource_kind <> 'image'")).resolves.toEqual([]);
    const [slice] = await query<{ value_hash: string }>('select value_hash from workshop_authoring_draft_slices where draft_id = $1', [ids.draft]);
    expect(slice!.value_hash).toBe(identity.sha256);
  });

  it('refuses to start when an owner\'s historical resources exceed the private-blob allowance', async () => {
    await setPrivateBlobBytes(WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES - 100);

    const plan = await planEntryContentBackfill(dependencies);
    expect(plan.capacity.passed).toBe(false);
    expect(plan.capacity.overCapacityOwners).toHaveLength(1);
    const [owner] = plan.capacity.overCapacityOwners;
    // The Draft base, its slice and the release's two bodies are four distinct objects.
    expect(owner).toMatchObject({
      ownerProfileId: ids.owner,
      chargedBytes: WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES - 100,
      newObjectCount: 4,
      packageRecordIds: [ids.packageRecord],
    });
    expect(owner!.projectedBytes).toBe(owner!.chargedBytes + owner!.newObjectBytes);
    expect(owner!.projectedBytes).toBeGreaterThan(WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES);

    const receipt = await applyEntryContentBackfill(dependencies, { maxPackages: 10 });
    expect(receipt).toMatchObject({
      capacity: { passed: false, overCapacityOwners: [owner] },
      convertedPackages: [],
      failedPackages: [],
      remainingPackageCount: 1,
      objects: { created: 0, reused: 0, createdBytes: 0 },
    });
    await expect(query("select 1 from workshop_image_upload_intents where resource_kind <> 'image'")).resolves.toEqual([]);
    await expect(query("select 1 from workshop_private_image_objects where resource_kind <> 'image'")).resolves.toEqual([]);
    expect(blobs.pathnames()).toEqual([]);
  });

  it('raises a named capacity error instead of charging past the allowance', async () => {
    await setPrivateBlobBytes(WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES - 5);
    const canonicalBytes = Buffer.from(requireCanonicalJson({ contentVersion: 1, type: 'regex', content: regex }), 'utf8');

    const stored = storeBackfillEntryContentResources({
      runTransaction: (operation) => testDatabase.execute((database) => database.transaction(operation)),
      privateStore: blobs.platform.privateStore,
      environment: 'preview',
      now: () => new Date(),
      generateId: () => uuidV7(),
    }, {
      packageRecordId: ids.packageRecord,
      ownerProfileId: ids.owner,
      draftId: ids.draft,
      resources: [{ type: 'regex', canonicalBytes, sha256: canonicalJsonIdentity({ contentVersion: 1, type: 'regex', content: regex }).sha256, contentVersion: 1 }],
    });
    await expect(stored).rejects.toBeInstanceOf(EntryContentBackfillCapacityError);
    await expect(stored).rejects.toMatchObject({
      ownerProfileId: ids.owner,
      chargedBytes: WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES - 5,
      requestedBytes: canonicalBytes.byteLength,
    });
    await expect(query("select 1 from workshop_image_upload_intents where resource_kind <> 'image'")).resolves.toEqual([]);
    const [usage] = await query<{ bytes: string }>(
      'select unpublished_private_blob_bytes as bytes from workshop_profile_usage where profile_id = $1',
      [ids.owner],
    );
    expect(Number(usage!.bytes)).toBe(WORKSHOP_PRIVATE_BLOB_QUOTA_BYTES - 5);
  });

  it.each([
    ['before', 'the object write fails'],
    ['after', 'the object is written but its activation never commits'],
  ] as const)('resumes a planned object without waiting for its expiry when %s: %s', async (failWrite, _scenario) => {
    // The backfill's R2 store overwrites its content-addressed path; the memory store is immutable.
    let failures = 1;
    const privateStore: EntryContentBackfillDependencies['privateStore'] = {
      async put(input) {
        await blobs.platform.privateStore.delete(input.pathname);
        if (failures > 0 && failWrite === 'before') {
          failures -= 1;
          throw new Error('simulated R2 write failure');
        }
        const written = await blobs.platform.privateStore.put(input);
        if (failures > 0) {
          failures -= 1;
          throw new Error('simulated lost activation');
        }
        return written;
      },
    };
    const failingDependencies = { ...dependencies, privateStore };

    const failed = await applyEntryContentBackfill(failingDependencies, { maxPackages: 10 });
    expect(failed.convertedPackages).toEqual([]);
    expect(failed.failedPackages).toEqual([{ packageRecordId: ids.packageRecord, reason: expect.stringContaining('simulated') }]);
    const stranded = await query<{ state: string; intent_state: string }>(`
      select object.state, intent.state as intent_state from workshop_private_image_objects as object
      join workshop_image_upload_intents as intent on intent.upload_intent_id = object.source_upload_intent_id
      where object.resource_kind <> 'image'
    `);
    expect(stranded).toEqual(Array.from({ length: 4 }, () => ({ state: 'planned', intent_state: 'processing' })));
    const chargedBeforeRerun = await privateBlobBytes();

    const rerun = await applyEntryContentBackfill(failingDependencies, { maxPackages: 10 });
    expect(rerun.failedPackages).toEqual([]);
    expect(rerun.convertedPackages).toEqual([ids.packageRecord]);
    expect(rerun.objects).toMatchObject({ created: 4, reused: 0 });
    await expect(verifyEntryContentBackfill(dependencies)).resolves.toMatchObject({ verified: true });
    const intents = await query<{ state: string }>("select state from workshop_image_upload_intents where resource_kind <> 'image'");
    expect(intents.map(({ state }) => state)).toEqual(['attached', 'attached', 'attached', 'attached']);

    // The resumed object was charged once, when it was planned.
    const [{ bytes } = { bytes: '0' }] = await query<{ bytes: string }>(`
      select coalesce(sum(byte_length), 0) as bytes from workshop_private_image_objects
      where resource_kind <> 'image' and state in ('planned', 'active', 'pending_delete') and quota_released_at is null
    `);
    expect(chargedBeforeRerun).toBeGreaterThan(0);
    expect(await privateBlobBytes()).toBe(Number(bytes));
  });
});

async function setPrivateBlobBytes(bytes: number): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(
      'update workshop_profile_usage set unpublished_private_blob_bytes = $2 where profile_id = $1',
      [ids.owner, bytes],
    );
  });
}

async function privateBlobBytes(): Promise<number> {
  const [usage] = await query<{ bytes: string }>(
    'select unpublished_private_blob_bytes as bytes from workshop_profile_usage where profile_id = $1',
    [ids.owner],
  );
  return Number(usage!.bytes);
}
