import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import * as workshopSchema from '@/platform/database/schema';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';
import { drizzle } from 'drizzle-orm/pglite';

import { createDrizzleWorkshopRegistryPersistence } from './drizzle-persistence';

const publisherA = `pub_v1_${'a'.repeat(32)}`;
const publisherB = `pub_v1_${'b'.repeat(32)}`;
const packageA = `mod:${publisherA}.snow`;
const packageB = 'dlc:daoyuan.rain';

function uuid(value: number): string {
  return `019b1022-8a8e-7a86-96e8-${value.toString(16).padStart(12, '0')}`;
}

const ids = {
  profileA: uuid(1),
  profileB: uuid(2),
  packageA: uuid(10),
  packageB: uuid(11),
  deletedPackage: uuid(12),
  unpublishedPackage: uuid(13),
  releaseA1: uuid(20),
  releaseA2: uuid(21),
  releaseB: uuid(22),
  releaseDeleted: uuid(23),
  releaseUnpublished: uuid(24),
  entry: uuid(30),
  asset: uuid(31),
} as const;

let testDatabase: WorkshopPGliteTestDatabase;
const persistence = createDrizzleWorkshopRegistryPersistence();

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

function snapshot(input: Readonly<{
  releaseId: string;
  packageRecordId: string;
  sourceSubmissionId: string;
  sourceContentHash: string;
  displayName: string;
  summary: string;
}>): unknown {
  return {
    schemaVersion: 1,
    data: {
      releaseId: input.releaseId,
      packageRecordId: input.packageRecordId,
      sourceSubmissionId: input.sourceSubmissionId,
      sourceContentHash: input.sourceContentHash,
      content: {
        schemaVersion: 1,
        data: {
          package: { displayName: input.displayName },
          summary: input.summary,
        },
      },
    },
  };
}

async function seedRelease(input: Readonly<{
  releaseId: string;
  packageRecordId: string;
  packageId: string;
  version: string;
  displayName: string;
  summary: string;
  publishedAt: string;
}>): Promise<void> {
  try {
    const unique = input.releaseId.slice(-12);
    const sourceSubmissionId = uuid(Number.parseInt(unique.slice(-4), 16) + 900);
    const sourceContentHash = 'b'.repeat(64);
    await testDatabase.database.query(`
    insert into workshop_package_releases (
      release_id, release_publication_id, build_id, approval_decision_id,
      submission_id, package_record_id, work_item_id, snapshot_id,
      snapshot_hash, validation_run_id, ruleset_version,
      ruleset_manifest_hash, report_hash, content_hash, package_id, version,
      environment, build_plan_envelope, build_plan_hash, build_envelope,
      build_hash, build_profile_hash, authoring_snapshot_hash,
      manifest_envelope, manifest_hash, manifest_byte_length,
      signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
      artifact_store_identity, artifact_pathname, artifact_url,
      artifact_download_url, artifact_etag, artifact_sha256,
      artifact_byte_length, artifact_content_type, published_at,
      display_name, summary
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8,
      $9, $10, 'rules-v1', $11, $12, $13, $14, $15,
      'preview', '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb, $16,
      '{"schemaVersion":1,"data":{}}'::jsonb, $17, $18, $19,
      '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
      $20, 1, 'Ed25519', 'preview-key', 'preview', $21,
      'workshop-preview-blob-public', $22, $23, $24, 'etag', $25,
      4096, 'application/octet-stream', $26, $27, $28
    )
    `, [
    input.releaseId,
    uuid(Number.parseInt(unique.slice(-4), 16) + 100),
    uuid(Number.parseInt(unique.slice(-4), 16) + 200),
    uuid(Number.parseInt(unique.slice(-4), 16) + 300),
    uuid(Number.parseInt(unique.slice(-4), 16) + 400),
    input.packageRecordId,
    uuid(Number.parseInt(unique.slice(-4), 16) + 500),
    uuid(Number.parseInt(unique.slice(-4), 16) + 600),
    '1'.repeat(64),
    uuid(Number.parseInt(unique.slice(-4), 16) + 700),
    '2'.repeat(64),
    '3'.repeat(64),
    '4'.repeat(64),
    input.packageId,
    input.version,
    '5'.repeat(64),
    '6'.repeat(64),
    '7'.repeat(64),
    '8'.repeat(64),
    '9'.repeat(64),
    uuid(Number.parseInt(unique.slice(-4), 16) + 800),
    `packages/${input.packageRecordId}/releases/${input.version}/artifact.dymod`,
    `https://public.example/packages/${input.packageRecordId}/releases/${input.version}/artifact.dymod`,
    `https://public.example/packages/${input.packageRecordId}/releases/${input.version}/artifact.dymod?download=1`,
    'a'.repeat(64),
    input.publishedAt,
    input.displayName,
    input.summary,
    ]);
    await testDatabase.database.query(`
    insert into workshop_package_release_authoring_snapshots (
      release_id, package_record_id, source_submission_id, source_content_hash,
      snapshot_envelope, snapshot_hash
    ) values ($1, $2, $3, $4, $5::jsonb, $6)
    `, [
    input.releaseId,
    input.packageRecordId,
    sourceSubmissionId,
    sourceContentHash,
    JSON.stringify(snapshot({
      releaseId: input.releaseId,
      packageRecordId: input.packageRecordId,
      sourceSubmissionId,
      sourceContentHash,
      displayName: input.displayName,
      summary: input.summary,
    })),
    'c'.repeat(64),
    ]);
  } catch (error) {
    throw new Error(`Failed to seed Registry release ${input.releaseId}`, { cause: error });
  }
}

async function seedUnrelatedPublicReleases(count: number): Promise<void> {
  await testDatabase.database.exec('set session_replication_role = replica');
  try {
    await testDatabase.database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, deleted_at,
        deleted_by_profile_id, availability_revision,
        availability_updated_at, created_at, updated_at
      )
      select
        (
          '019b1022-8a8e-7a86-96e8-'
          || lpad(to_hex(100000 + sequence), 12, '0')
        )::uuid,
        'mod',
        'unrelated_' || sequence,
        $1,
        $2,
        $1,
        '2026-07-18T00:00:00Z',
        null,
        null,
        0,
        '2026-07-18T00:00:00Z',
        '2026-07-18T00:00:00Z',
        '2026-07-18T00:00:00Z'
      from generate_series(1, $3::integer) as sequence
    `, [ids.profileA, publisherA, count]);
    await testDatabase.database.query(`
      with unrelated_packages as (
        select
          package_record_id,
          package_id,
          substring(slug from 11)::integer as sequence
        from workshop_packages
        where slug like 'unrelated_%'
      )
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, approval_decision_id,
        submission_id, package_record_id, work_item_id, snapshot_id,
        snapshot_hash, validation_run_id, ruleset_version,
        ruleset_manifest_hash, report_hash, content_hash, package_id, version,
        environment, build_plan_envelope, build_plan_hash, build_envelope,
        build_hash, build_profile_hash, authoring_snapshot_hash,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        artifact_store_identity, artifact_pathname, artifact_url,
        artifact_download_url, artifact_etag, artifact_sha256,
        artifact_byte_length, artifact_content_type, published_at,
        display_name, summary
      )
      select
        (
          '019b1023-8a8e-7a86-96e8-'
          || lpad(to_hex(1000000 + sequence), 12, '0')
        )::uuid,
        (
          '019b1023-8a8e-7a86-96e8-'
          || lpad(to_hex(2000000 + sequence), 12, '0')
        )::uuid,
        (
          '019b1023-8a8e-7a86-96e8-'
          || lpad(to_hex(3000000 + sequence), 12, '0')
        )::uuid,
        (
          '019b1023-8a8e-7a86-96e8-'
          || lpad(to_hex(4000000 + sequence), 12, '0')
        )::uuid,
        (
          '019b1023-8a8e-7a86-96e8-'
          || lpad(to_hex(5000000 + sequence), 12, '0')
        )::uuid,
        package_record_id,
        (
          '019b1023-8a8e-7a86-96e8-'
          || lpad(to_hex(6000000 + sequence), 12, '0')
        )::uuid,
        (
          '019b1023-8a8e-7a86-96e8-'
          || lpad(to_hex(7000000 + sequence), 12, '0')
        )::uuid,
        repeat('1', 64),
        (
          '019b1023-8a8e-7a86-96e8-'
          || lpad(to_hex(8000000 + sequence), 12, '0')
        )::uuid,
        'rules-v1',
        repeat('2', 64),
        repeat('3', 64),
        repeat('4', 64),
        package_id,
        '1.0.0',
        'preview',
        '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb,
        repeat('5', 64),
        '{"schemaVersion":1,"data":{}}'::jsonb,
        repeat('6', 64),
        repeat('7', 64),
        repeat('8', 64),
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        repeat('9', 64),
        1,
        'Ed25519',
        'preview-key',
        'preview',
        (
          '019b1023-8a8e-7a86-96e8-'
          || lpad(to_hex(9000000 + sequence), 12, '0')
        )::uuid,
        'workshop-preview-blob-public',
        'packages/' || package_record_id::text || '/releases/1.0.0/artifact.dymod',
        'https://public.example/unrelated/' || sequence || '/artifact.dymod',
        'https://public.example/unrelated/' || sequence || '/artifact.dymod?download=1',
        'etag-' || sequence,
        repeat('a', 64),
        4096,
        'application/octet-stream',
        '2026-07-18T10:00:00Z',
        'Unrelated ' || sequence,
        'Unrelated release ' || sequence
      from unrelated_packages
    `);
  } finally {
    await testDatabase.database.exec('set session_replication_role = origin');
  }
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await testDatabase.database.exec('set session_replication_role = replica');
  try {
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values
        ($1, $2, $3, 'snow', 'Author 100%_Snow'),
        ($4, $5, $6, 'rain', 'Rain Author')
    `, [
      ids.profileA,
      `dsk_v1_${'a'.repeat(64)}`,
      publisherA,
      ids.profileB,
      `dsk_v1_${'b'.repeat(64)}`,
      publisherB,
    ]);
    await testDatabase.database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, deleted_at,
        deleted_by_profile_id, availability_revision,
        availability_updated_at, created_at, updated_at
      ) values
        ($1, 'mod', 'snow', $2, $3, $2, '2026-07-18T00:00:00Z', null, null,
          0, '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z',
          '2026-07-18T00:00:00Z'),
        ($4, 'dlc', 'rain', null, null, $2, '2026-07-18T00:00:00Z', null, null,
          0, '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z',
          '2026-07-18T00:00:00Z'),
        ($5, 'mod', 'deleted', $2, $3, $2, '2026-07-18T00:00:00Z',
          '2026-07-19T00:00:00Z', $2, 1, '2026-07-19T00:00:00Z',
          '2026-07-18T00:00:00Z', '2026-07-19T00:00:00Z'),
        ($6, 'mod', 'unpublished', $2, $3, $2, null, null, null,
          0, '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z',
          '2026-07-18T00:00:00Z')
    `, [
      ids.packageA,
      ids.profileA,
      publisherA,
      ids.packageB,
      ids.deletedPackage,
      ids.unpublishedPackage,
    ]);
    await seedRelease({
      releaseId: ids.releaseA1,
      packageRecordId: ids.packageA,
      packageId: packageA,
      version: '1.0.0',
      displayName: 'Snow old',
      summary: 'Old snow',
      publishedAt: '2026-07-18T10:00:00.000123Z',
    });
    await seedRelease({
      releaseId: ids.releaseA2,
      packageRecordId: ids.packageA,
      packageId: packageA,
      version: '2.0.0',
      displayName: 'Snow 100%',
      summary: 'Latest snow',
      publishedAt: '2026-07-20T10:00:00.000456Z',
    });
    await seedRelease({
      releaseId: ids.releaseB,
      packageRecordId: ids.packageB,
      packageId: packageB,
      version: '1.0.0',
      displayName: 'Rain 100X',
      summary: 'Official rain',
      publishedAt: '2026-07-19T10:00:00.000123Z',
    });
    await seedRelease({
      releaseId: ids.releaseDeleted,
      packageRecordId: ids.deletedPackage,
      packageId: `mod:${publisherA}.deleted`,
      version: '1.0.0',
      displayName: 'Deleted',
      summary: 'Hidden',
      publishedAt: '2026-07-21T10:00:00Z',
    });
    await seedRelease({
      releaseId: ids.releaseUnpublished,
      packageRecordId: ids.unpublishedPackage,
      packageId: `mod:${publisherA}.unpublished`,
      version: '1.0.0',
      displayName: 'Unpublished',
      summary: 'Hidden',
      publishedAt: '2026-07-22T10:00:00Z',
    });
    try {
      await testDatabase.database.query(`
      insert into workshop_package_release_relations (
        release_id, package_record_id, relation_kind, target_kind,
        target_id, target_package_record_id, version_range
      ) values ($1, $2, 'dependency', 'component', 'daoyuan.core', null, '^5.2.0')
    `, [ids.releaseA2, ids.packageA]);
      await testDatabase.database.query(`
      insert into workshop_package_release_entries (
        release_id, package_record_id, entry_id, kind, order_group, ordinal,
        archive_path, default_enabled, content_hash, byte_length
      ) values (
        $1, $2, $3, 'worldbook', 'worldbook', 0,
        $4, true, $5, 100
      )
    `, [
      ids.releaseA2,
      ids.packageA,
      ids.entry,
      `worldbooks/entry_${ids.entry}.json`,
      'd'.repeat(64),
    ]);
      await testDatabase.database.query(`
      insert into workshop_package_release_assets (
        release_id, package_record_id, asset_id, object_id, label,
        virtual_path, blob_id, sha256, normalizer_version, mime_type,
        width, height, byte_length, blur_data_url, store_identity, pathname, url,
        download_url, etag
      ) values (
        $1, $2, $3, $4, 'Snow image', 'assets/snow.webp', $5, $6,
        'sharp-static-webp-v1', 'image/webp', 64, 64, 128,
        'data:image/webp;base64,AAAA',
        'workshop-preview-blob-public', 'packages/image.webp',
        'https://public.example/image.webp',
        'https://public.example/image.webp?download=1', 'asset-etag'
      )
    `, [
      ids.releaseA2,
      ids.packageA,
      ids.asset,
      uuid(1_000),
      `sha256:${'e'.repeat(64)}`,
      'e'.repeat(64),
    ]);
    } catch (error) {
      throw new Error('Failed to seed Registry release children', { cause: error });
    }
  } finally {
    await testDatabase.database.exec('set session_replication_role = origin');
  }
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Workshop Registry persistence', () => {
  it('lists only public latest releases with stable keyset ordering', async () => {
    const first = await inTransaction((transaction) => persistence.listLatestReleases(
      transaction,
      { query: null, type: 'all', publisherId: null, after: null, limit: 1 },
    ));
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ packageId: packageA, version: '2.0.0' });
    expect(first[0]?.publishedAt).toBe('2026-07-20T10:00:00.000456Z');

    const second = await inTransaction((transaction) => persistence.listLatestReleases(
      transaction,
      {
        query: null,
        type: 'all',
        publisherId: null,
        after: {
          latestPublishedAt: first[0]?.publishedAt ?? '',
          packageId: packageA,
        },
        limit: 10,
      },
    ));
    expect(second.map(({ packageId }) => packageId)).toEqual([packageB]);
  });

  it('escapes ILIKE wildcards and scopes publisher queries without N+1 reads', async () => {
    const literalPercent = await inTransaction((transaction) => (
      persistence.listLatestReleases(transaction, {
        query: '%',
        type: 'all',
        publisherId: null,
        after: null,
        limit: 10,
      })
    ));
    expect(literalPercent.map(({ packageId }) => packageId)).toEqual([packageA]);

    const publisherRows = await inTransaction((transaction) => (
      persistence.listLatestReleases(transaction, {
        query: '_',
        type: 'mod',
        publisherId: publisherA,
        after: null,
        limit: 10,
      })
    ));
    expect(publisherRows.map(({ packageId }) => packageId)).toEqual([packageA]);
  });

  it('searches target packages in deterministic pages and bounds versions per target', async () => {
    const first = await inTransaction((transaction) => persistence.searchTargetPackages(
      transaction,
      { query: '100', afterTargetId: null, limit: 1, versionLimit: 1 },
    ));
    expect(first).toEqual([expect.objectContaining({
      packageId: packageB,
      releases: [expect.objectContaining({ version: '1.0.0' })],
    })]);

    const second = await inTransaction((transaction) => persistence.searchTargetPackages(
      transaction,
      { query: '100', afterTargetId: packageB, limit: 1, versionLimit: 1 },
    ));
    expect(second).toEqual([expect.objectContaining({
      packageId: packageA,
      releases: [expect.objectContaining({ version: '2.0.0' })],
    })]);

    const literalPercent = await inTransaction((transaction) => (
      persistence.searchTargetPackages(transaction, {
        query: '%',
        afterTargetId: null,
        limit: 10,
        versionLimit: 2,
      })
    ));
    expect(literalPercent.map(({ packageId }) => packageId)).toEqual([packageA]);
    expect(literalPercent[0]?.releases.map(({ version }) => version))
      .toEqual(['2.0.0', '1.0.0']);

    const summaryOnly = await inTransaction((transaction) => (
      persistence.searchTargetPackages(transaction, {
        query: 'Official',
        afterTargetId: null,
        limit: 10,
        versionLimit: 2,
      })
    ));
    expect(summaryOnly.map(({ packageId }) => packageId)).toEqual([packageB]);

    await expect(inTransaction((transaction) => (
      persistence.readLatestTargetDependencyNodes(transaction, [packageA])
    ))).resolves.toEqual([{
      packageId: packageA,
      type: 'mod',
      version: '2.0.0',
      dependencies: { 'daoyuan.core': '^5.2.0' },
    }]);
  });

  it('targets only deduplicated public package IDs with more than 10,000 unrelated releases', async () => {
    await seedUnrelatedPublicReleases(10_001);
    const unrelatedReleaseCount = await testDatabase.database.query<{
      count: number;
    }>(`
      select count(*)::integer as count
      from workshop_package_releases
      where package_id like $1
    `, [`mod:${publisherA}.unrelated_%`]);
    expect(unrelatedReleaseCount.rows).toEqual([{ count: 10_001 }]);

    const queries: Array<Readonly<{ sql: string; parameters: unknown[] }>> = [];
    const database = drizzle(testDatabase.database, {
      schema: workshopSchema,
      logger: {
        logQuery(sql, parameters) {
          queries.push({ sql, parameters });
        },
      },
    });
    const requestedIds = [
      `mod:${publisherA}.unpublished`,
      packageA,
      `mod:${publisherA}.deleted`,
      packageA,
    ];
    const result = await persistence.readAvailableTargetPackageIds(
      database as unknown as WorkshopDatabaseTransaction,
      requestedIds,
    );

    expect(result).toEqual([packageA]);
    expect(queries).toHaveLength(1);
    expect(queries[0]?.sql).toContain('from "workshop_packages"');
    expect(queries[0]?.sql).not.toContain('workshop_package_releases');
    expect(queries[0]?.parameters).toEqual([...new Set(requestedIds)].sort());
  });

  it('serves list, history, and targets without reading authoring snapshots', async () => {
    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      await testDatabase.database.query(`
        update workshop_package_release_authoring_snapshots
        set snapshot_envelope = jsonb_set(
              snapshot_envelope,
              '{data,content}',
              '{"schemaVersion":999,"data":{}}'::jsonb
            ),
            snapshot_hash = $2
        where release_id = $1
      `, [ids.releaseA2, 'f'.repeat(64)]);
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }

    const { listed, history, targets, selectedFields } = await inTransaction(
      async (transaction) => {
        const selectedFields: string[][] = [];
        const inspected = new Proxy(transaction, {
          get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver);
            if (property !== 'select' || typeof value !== 'function') return value;
            return (...args: unknown[]) => {
              const selection = args[0];
              selectedFields.push(
                selection !== null && typeof selection === 'object'
                  ? Object.keys(selection)
                  : [],
              );
              return Reflect.apply(value, target, args);
            };
          },
        });
        const [listed, history, targets] = await Promise.all([
          persistence.listLatestReleases(inspected, {
            query: 'Latest snow',
            type: 'all',
            publisherId: null,
            after: null,
            limit: 10,
          }),
          persistence.readReleaseSummaries(inspected, ids.packageA, 10),
          persistence.searchTargetPackages(inspected, {
            query: 'Snow',
            afterTargetId: null,
            limit: 10,
            versionLimit: 33,
          }),
        ]);
        return { listed, history, targets, selectedFields };
      },
    );

    expect(listed[0]).toMatchObject({
      packageId: packageA,
      displayName: 'Snow 100%',
      summary: 'Latest snow',
    });
    expect(history).toEqual(expect.arrayContaining([
      expect.objectContaining({ version: '2.0.0', summary: 'Latest snow' }),
    ]));
    expect(targets).toEqual([expect.objectContaining({
      packageId: packageA,
      releases: [
        expect.objectContaining({ version: '2.0.0' }),
        expect.objectContaining({ version: '1.0.0' }),
      ],
    })]);
    expect(listed[0]).not.toHaveProperty('snapshotEnvelope');
    expect(history[0]).not.toHaveProperty('snapshotEnvelope');
    expect(targets[0]?.releases[0]).not.toHaveProperty('snapshotEnvelope');
    const forbiddenFields = new Set([
      'snapshotEnvelope',
      'snapshotEnvelopeHash',
      'buildEnvelope',
      'manifestEnvelope',
    ]);
    expect(selectedFields.flat().filter((field) => forbiddenFields.has(field))).toEqual([]);
  });

  it('reads exact release children and public publisher visibility in bounded queries', async () => {
    const visible = await inTransaction((transaction) => (
      persistence.readVisiblePackage(transaction, packageA)
    ));
    expect(visible).toMatchObject({ packageRecordId: ids.packageA, packageId: packageA });
    await expect(inTransaction((transaction) => persistence.readVisiblePackage(
      transaction,
      `mod:${publisherA}.deleted`,
    ))).resolves.toBeNull();

    const exact = await inTransaction((transaction) => persistence.readExactRelease(
      transaction,
      ids.packageA,
      '2.0.0',
    ));
    expect(exact?.relations).toHaveLength(1);
    expect(exact?.entries).toEqual([expect.objectContaining({ entryId: ids.entry })]);
    expect(exact?.assets).toEqual([expect.objectContaining({ assetId: ids.asset })]);

    await expect(inTransaction((transaction) => persistence.readPublicPublisher(
      transaction,
      publisherA,
    ))).resolves.toEqual({
      publisherId: publisherA,
      currentDisplayName: 'Author 100%_Snow',
    });
    await expect(inTransaction((transaction) => persistence.readPublicPublisher(
      transaction,
      publisherB,
    ))).resolves.toBeNull();
  });
});
