import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

const profileId = '01890d57-02d8-7cc1-98a1-123456789c01';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789c02';
const releaseId = '01890d57-02d8-7cc1-98a1-123456789c03';
const publicationId = '01890d57-02d8-7cc1-98a1-123456789c04';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.registry`;
const version = '1.0.0';
const genericSourceEnvelope = '{"schemaVersion":1,"data":{"source":"test"}}';
const governanceSourceChangedAt = '2026-07-21T04:30:00.000Z';
const approvalDecisionId = '01890d57-02d8-7cc1-98a1-123456789c06';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789c07';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789c08';
const authoringSnapshotId = '01890d57-02d8-7cc1-98a1-123456789c09';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789c10';
const descriptorSignatureValue = 'A'.repeat(86);

function createPublisherProfileSourceEnvelope(input: Readonly<{
  schemaVersion: 1 | 2;
  includeRevision?: boolean;
  includeChangedAt?: boolean;
}>): string {
  return JSON.stringify({
    schemaVersion: input.schemaVersion,
    data: {
      kind: 'publisher_profile_changed',
      publisherId,
      publisher: {
        publisherId,
        currentDisplayName: 'Registry Publisher',
        currentAvatarUrl: null,
      },
      ...(input.schemaVersion === 2 && input.includeRevision !== false
        ? { publicProjectionRevision: 3 }
        : {}),
      ...(input.schemaVersion === 2 && input.includeChangedAt !== false
        ? { publicProjectionChangedAt: governanceSourceChangedAt }
        : {}),
    },
  });
}

function createReleaseAvailabilitySourceEnvelope(input: Readonly<{
  kind: 'release_yanked' | 'release_restored';
  availabilityRevision: number;
  schemaVersion?: 1 | 2;
  includeUpdatedAt?: boolean;
}>): string {
  const schemaVersion = input.schemaVersion ?? 2;
  return JSON.stringify({
    schemaVersion,
    data: {
      kind: input.kind,
      packageId,
      version,
      releaseId,
      availabilityRevision: input.availabilityRevision,
      ...(schemaVersion === 1 || input.includeUpdatedAt === false
        ? {}
        : { availabilityUpdatedAt: governanceSourceChangedAt }),
      ...(input.kind === 'release_restored'
        ? {
            artifactPathname:
              `packages/${packageRecordId}/releases/${version}/artifact.dymod`,
          }
        : {}),
    },
  });
}

type ReleasePublishedSourceOverrides = Readonly<{
  releasePublicationId?: string;
  plannedReleaseId?: string;
  packageRecordId?: string;
  packageId?: string;
  version?: string;
  artifactSha256?: string;
  availability?: 'available' | 'yanked';
}>;

function createReleasePublishedSourceEnvelope(
  overrides: ReleasePublishedSourceOverrides = {},
): string {
  const sourcePackageRecordId = overrides.packageRecordId ?? packageRecordId;
  const sourceVersion = overrides.version ?? version;
  return JSON.stringify({
    schemaVersion: 1,
    data: {
      kind: 'release_published',
      releasePublicationId: overrides.releasePublicationId ?? publicationId,
      plannedReleaseId: overrides.plannedReleaseId ?? releaseId,
      package: {
        packageRecordId: sourcePackageRecordId,
        packageId: overrides.packageId ?? packageId,
        type: 'mod',
        publisher: {
          publisherId,
          currentDisplayName: 'Registry Publisher',
          currentAvatarUrl: null,
        },
      },
      release: {
        version: sourceVersion,
        availability: overrides.availability ?? 'available',
        displayName: 'Registry release',
        summary: 'Registry summary',
        publishedAt: '2026-07-20T00:00:00.000Z',
        counts: {
          dependencies: 1,
          conflicts: 0,
          worldbookEntries: 1,
          characterEntries: 0,
          regexEntries: 0,
          styles: 0,
          assets: 0,
        },
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
        releaseDocument: {
          pathname:
            `packages/${sourcePackageRecordId}/releases/${sourceVersion}/release-document.json`,
          sha256: 'f'.repeat(64),
          byteLength: 128,
          mediaType: 'application/json',
        },
        artifact: {
          pathname:
            `packages/${sourcePackageRecordId}/releases/${sourceVersion}/artifact.dymod`,
          sha256: overrides.artifactSha256 ?? 'a'.repeat(64),
          byteLength: 1_024,
          mediaType: 'application/vnd.daoyuan.dymod+zip',
        },
      },
    },
  });
}

const releasePublishedSourceEnvelope = createReleasePublishedSourceEnvelope();

const publicationInputEnvelope = JSON.stringify({
  schemaVersion: 2,
  data: {
    configuration: 'configured',
    plannedReleaseId: releaseId,
    sourceLineage: {
      releasePublicationId: publicationId,
      approvalDecisionId,
      submissionId,
      packageRecordId,
      workItemId,
      snapshotId: authoringSnapshotId,
      snapshotHash: '1'.repeat(64),
      validationRunId,
      rulesetVersion: 'workshop-v1',
      rulesetManifestHash: '2'.repeat(64),
      reportHash: '3'.repeat(64),
      contentHash: '4'.repeat(64),
      packageId,
      version,
      baseReleaseId: null,
    },
    environment: 'preview',
    trustDomain: 'preview',
    keyId: 'preview-key',
    buildProfile: { contentCompiler: {}, archive: {} },
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin: 'https://preview.example',
    approvalCatalog: { schemaVersion: 1, data: { packages: [] } },
    approvalCatalogHash: 'b'.repeat(64),
    frozenAt: '2026-07-20T00:00:00.000Z',
  },
});

let database: PGlite;
let testDatabase: WorkshopPGliteTestDatabase;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
});

afterEach(async () => {
  await testDatabase.close();
});

async function seedReleasePublication(): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    await database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values (
        '${profileId}', 'dsk_v1_${'b'.repeat(64)}', '${publisherId}',
        'registry', 'Registry Publisher'
      );
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id
      ) values (
        '${packageRecordId}', 'mod', 'registry', '${profileId}', '${publisherId}',
        '${profileId}'
      );
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, work_item_id, snapshot_id, snapshot_hash,
        validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, planned_release_id,
        execution_schema_version, input_envelope, input_hash
      ) values (
        '${publicationId}', '${approvalDecisionId}', '${submissionId}',
        '${packageRecordId}', '${workItemId}', '${authoringSnapshotId}',
        '${'1'.repeat(64)}', '${validationRunId}', 'workshop-v1',
        '${'2'.repeat(64)}', '${'3'.repeat(64)}', '${'4'.repeat(64)}',
        '${packageId}', '${version}', '${releaseId}', 2,
        '${publicationInputEnvelope}', '${'5'.repeat(64)}'
      );
    `);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

async function insertPublishedRelease(
  publishedAtSql = "statement_timestamp() - interval '12 hours'",
): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    await database.exec(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, approval_decision_id,
        submission_id, package_record_id, work_item_id, snapshot_id,
        snapshot_hash, validation_run_id, ruleset_version, ruleset_manifest_hash,
        report_hash, content_hash, package_id, version, display_name, summary,
        environment, build_plan_envelope, build_plan_hash, build_envelope,
        build_hash, build_profile_hash, authoring_snapshot_hash,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        artifact_store_identity, artifact_pathname, artifact_url,
        artifact_download_url, artifact_etag, artifact_sha256,
        artifact_byte_length, artifact_content_type, published_at
      ) values (
        '${releaseId}', '${publicationId}',
        '01890d57-02d8-7cc1-98a1-123456789c05',
        '${approvalDecisionId}', '${submissionId}', '${packageRecordId}',
        '${workItemId}', '${authoringSnapshotId}', '${'1'.repeat(64)}',
        '${validationRunId}', 'workshop-v1',
        '${'2'.repeat(64)}', '${'3'.repeat(64)}', '${'4'.repeat(64)}',
        '${packageId}', '${version}', 'Registry release', 'Registry summary',
        'preview', '{"schemaVersion":2,"data":{"configuration":"configured"}}',
        '${'5'.repeat(64)}', '{"schemaVersion":1,"data":{}}',
        '${'6'.repeat(64)}', '${'7'.repeat(64)}', '${'8'.repeat(64)}',
        '{"schemaVersion":1,"payload":{},"signature":{}}', '${'9'.repeat(64)}',
        512, 'Ed25519', 'preview-key', 'preview',
        '01890d57-02d8-7cc1-98a1-123456789c11',
        'workshop-preview-blob-public',
        'packages/${packageRecordId}/releases/${version}/artifact.dymod',
        'https://preview.example/packages/${packageRecordId}/releases/${version}/artifact.dymod',
        'https://preview.example/packages/${packageRecordId}/releases/${version}/artifact.dymod?download=1',
        'artifact-etag', '${'a'.repeat(64)}', 1024,
        'application/vnd.daoyuan.dymod',
        ${publishedAtSql}
      );
    `);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

async function seedPublishedRelease(
  publishedAtSql = "statement_timestamp() - interval '12 hours'",
): Promise<void> {
  await seedReleasePublication();
  await insertPublishedRelease(publishedAtSql);
}

async function rewritePublishedReleaseFacts(setClause: string): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    await database.exec(`
      update workshop_package_releases
      set ${setClause}
      where release_id = '${releaseId}'
    `);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

async function createRequest(
  requestId: string,
  idempotencyKey: string,
  kind: 'card_manifests_changed' | 'snapshot_renewal' = 'card_manifests_changed',
): Promise<string> {
  await database.exec(`
    insert into workshop_registry_publication_requests (
      request_id, environment, trust_domain, kind, idempotency_key,
      source_changed_at, source_envelope, source_hash
    ) values (
      '${requestId}', 'preview', 'preview', '${kind}',
      '${idempotencyKey}', statement_timestamp(), '${genericSourceEnvelope}',
      '${'c'.repeat(64)}'
    )
  `);
  const result = await database.query<{ generation: string }>(`
    update workshop_registry_publication_requests
    set status = 'running',
        allocated_generation = nextval('workshop_registry_generation_seq'),
        attempt_count = 1,
        claim_token = '01890d57-02d8-7cc1-98a1-123456789c29',
        claimed_by = 'registry-test',
        lease_expires_at = created_at + interval '1 minute',
        updated_at = created_at + interval '1 second'
    where request_id = '${requestId}'
    returning allocated_generation::text as generation
  `);
  const generation = result.rows[0]?.generation;
  if (!generation) throw new Error('Expected an allocated Registry generation');
  return generation;
}

async function createReleasePublishedRequest(
  requestId: string,
  idempotencyKey: string,
  sourceEnvelope = releasePublishedSourceEnvelope,
): Promise<string> {
  await database.exec(`
    insert into workshop_registry_publication_requests (
      request_id, environment, trust_domain, kind, idempotency_key,
      package_record_id, release_publication_id, planned_release_id,
      source_availability_revision, source_changed_at, source_envelope, source_hash
    ) values (
      '${requestId}', 'preview', 'preview', 'release_published',
      '${idempotencyKey}', '${packageRecordId}', '${publicationId}', '${releaseId}',
      0, statement_timestamp(), '${sourceEnvelope}', '${'c'.repeat(64)}'
    )
  `);
  const result = await database.query<{ generation: string }>(`
    update workshop_registry_publication_requests
    set status = 'running',
        allocated_generation = nextval('workshop_registry_generation_seq'),
        attempt_count = 1,
        claim_token = '01890d57-02d8-7cc1-98a1-123456789c29',
        claimed_by = 'registry-test',
        lease_expires_at = created_at + interval '1 minute',
        updated_at = created_at + interval '1 second'
    where request_id = '${requestId}'
    returning allocated_generation::text as generation
  `);
  const generation = result.rows[0]?.generation;
  if (!generation) throw new Error('Expected an allocated Registry generation');
  return generation;
}

async function createRegistryObject(input: Readonly<{
  objectId: string;
  kind: 'index' | 'release_document';
  releasePublicationId?: string;
  plannedReleaseId?: string;
  pathname: string;
  hash: string;
}>): Promise<void> {
  await database.exec(`
    insert into workshop_registry_objects (
      object_id, environment, trust_domain, store_identity, kind,
      release_publication_id, planned_release_id,
      pathname, canonical_sha256, canonical_byte_length,
      representation_sha256, representation_byte_length
    ) values (
      '${input.objectId}', 'preview', 'preview', 'workshop-preview-blob-public',
      '${input.kind}',
      ${input.releasePublicationId ? `'${input.releasePublicationId}'` : 'null'},
      ${input.plannedReleaseId ? `'${input.plannedReleaseId}'` : 'null'},
      '${input.pathname}', '${input.hash}', 128, '${input.hash}', 96
    );
  `);
}

async function markSnapshotReady(
  snapshotId: string,
  descriptorHash: string,
): Promise<void> {
  await database.exec(`
    update workshop_registry_snapshots
    set status = 'ready',
        descriptor_envelope = jsonb_build_object(
          'schemaVersion', 1,
          'trustDomain', trust_domain,
          'generation', generation::text,
          'createdAt', to_char(
            (recorded_at + interval '1 second') at time zone 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          ),
          'expiresAt', to_char(
            (recorded_at + interval '7 days 1 second') at time zone 'UTC',
            'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
          ),
          'contentBaseUrl', 'https://preview.example/',
          'indexPath', index_pathname,
          'indexSha256', index_sha256,
          'indexByteLength', index_byte_length,
          'signature', jsonb_build_object(
            'algorithm', 'Ed25519', 'keyId', 'preview-key',
            'value', '${descriptorSignatureValue}'
          )
        ),
        descriptor_hash = '${descriptorHash}',
        signature_algorithm = 'Ed25519',
        signing_key_id = 'preview-key',
        descriptor_created_at = recorded_at + interval '1 second',
        descriptor_expires_at = recorded_at + interval '7 days 1 second',
        objects_verified_at = recorded_at + interval '1 second',
        updated_at = recorded_at + interval '1 second'
    where snapshot_id = '${snapshotId}';
  `);
}

async function verifyRegistryObject(objectId: string): Promise<void> {
  await database.exec(`
    update workshop_registry_objects
    set status = 'written',
        url = 'https://preview.example/${objectId}',
        etag = 'etag-${objectId}',
        written_at = created_at + interval '1 second',
        updated_at = created_at + interval '1 second'
    where object_id = '${objectId}';
    update workshop_registry_objects
    set status = 'verified',
        verified_at = written_at + interval '1 second',
        updated_at = updated_at + interval '1 second'
    where object_id = '${objectId}';
  `);
}

describe('Workshop Registry persistence migration', () => {
  it('deletes only pending pre-publication reservations in strict FK order', async () => {
    await seedReleasePublication();
    const requestId = '01890d57-02d8-7cc1-98a1-123456789c50';
    const objectId = '01890d57-02d8-7cc1-98a1-123456789c51';
    const cleanupBatchId = '01890d57-02d8-7cc1-98a1-123456789c56';
    const cleanupItemId = '01890d57-02d8-7cc1-98a1-123456789c57';
    const pathname = `packages/${packageRecordId}/releases/${version}/release-document.json`;
    await database.exec(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope, source_hash
      ) values (
        '${requestId}', 'preview', 'preview', 'release_published',
        'release:cleanup-pending', '${packageRecordId}', '${publicationId}',
        '${releaseId}', 0, statement_timestamp(), '${releasePublishedSourceEnvelope}',
        '${'c'.repeat(64)}'
      )
    `);
    await createRegistryObject({
      objectId,
      kind: 'release_document',
      releasePublicationId: publicationId,
      plannedReleaseId: releaseId,
      pathname,
      hash: 'd'.repeat(64),
    });

    await expect(database.exec(`
      delete from workshop_registry_publication_requests where request_id = '${requestId}'
    `)).rejects.toThrow('Workshop Registry publication request history is immutable');
    await expect(database.exec(`
      delete from workshop_registry_objects where object_id = '${objectId}'
    `)).rejects.toThrow('requires a durable cleanup handoff');
    await database.exec(`
      begin;
      insert into workshop_blob_cleanup_batches (
        cleanup_batch_id, source_package_record_id, environment, store_identity,
        status, source_publication_count, item_count, run_count
      ) values (
        '${cleanupBatchId}', '${packageRecordId}', 'preview',
        'workshop-preview-blob-public', 'pending', 1, 1, 0
      );
      insert into workshop_blob_cleanup_sources (
        cleanup_batch_id, source_release_publication_id
      ) values ('${cleanupBatchId}', '${publicationId}');
      insert into workshop_blob_cleanup_items (
        cleanup_item_id, cleanup_batch_id, source_release_publication_id,
        source_object_id, source_object_status, ordinal, owner_package_record_id,
        owner_package_id, owner_version, kind, environment, store, store_identity,
        public_origin, pathname, sha256, byte_length, mime_type
      ) values (
        '${cleanupItemId}', '${cleanupBatchId}', '${publicationId}', '${objectId}',
        'planned', 101, '${packageRecordId}', '${packageId}', '${version}',
        'registry_release_document', 'preview', 'public',
        'workshop-preview-blob-public', 'https://preview.example', '${pathname}',
        '${'d'.repeat(64)}', 96, 'application/json'
      );
      delete from workshop_registry_objects where object_id = '${objectId}';
      delete from workshop_registry_publication_requests where request_id = '${requestId}';
      delete from workshop_packages where package_record_id = '${packageRecordId}';
      commit
    `);
  });

  it('requires an exact BlobCleanup handoff before deleting a written ReleaseDocument', async () => {
    await seedReleasePublication();
    const requestId = '01890d57-02d8-7cc1-98a1-123456789c52';
    const objectId = '01890d57-02d8-7cc1-98a1-123456789c53';
    const cleanupBatchId = '01890d57-02d8-7cc1-98a1-123456789c54';
    const cleanupItemId = '01890d57-02d8-7cc1-98a1-123456789c55';
    const pathname = `packages/${packageRecordId}/releases/${version}/release-document.json`;
    const url = `https://preview.example/${pathname}`;
    await database.exec(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope, source_hash
      ) values (
        '${requestId}', 'preview', 'preview', 'release_published',
        'release:cleanup-written', '${packageRecordId}', '${publicationId}',
        '${releaseId}', 0, statement_timestamp(), '${releasePublishedSourceEnvelope}',
        '${'c'.repeat(64)}'
      );
      insert into workshop_registry_objects (
        object_id, environment, trust_domain, store_identity, kind,
        release_publication_id, planned_release_id, pathname,
        canonical_sha256, canonical_byte_length, representation_sha256,
        representation_byte_length
      ) values (
        '${objectId}', 'preview', 'preview', 'workshop-preview-blob-public',
        'release_document', '${publicationId}', '${releaseId}', '${pathname}',
        '${'d'.repeat(64)}', 128, '${'d'.repeat(64)}', 128
      );
      update workshop_registry_objects
      set status = 'written', url = '${url}', etag = 'registry-etag',
          written_at = created_at + interval '1 second',
          updated_at = created_at + interval '1 second'
      where object_id = '${objectId}';
    `);

    await expect(database.exec(`
      delete from workshop_registry_objects where object_id = '${objectId}'
    `)).rejects.toThrow('requires a durable cleanup handoff');

    await database.exec(`
      begin;
      insert into workshop_blob_cleanup_batches (
        cleanup_batch_id, source_package_record_id, environment, store_identity,
        status, source_publication_count, item_count, run_count
      ) values (
        '${cleanupBatchId}', '${packageRecordId}', 'preview',
        'workshop-preview-blob-public', 'pending', 1, 1, 0
      );
      insert into workshop_blob_cleanup_sources (
        cleanup_batch_id, source_release_publication_id
      ) values ('${cleanupBatchId}', '${publicationId}');
      insert into workshop_blob_cleanup_items (
        cleanup_item_id, cleanup_batch_id, source_release_publication_id,
        source_object_id, source_object_status, ordinal, owner_package_record_id,
        owner_package_id, owner_version, kind, environment, store, store_identity,
        public_origin, pathname, url, download_url, etag, sha256, byte_length,
        mime_type, content_type
      ) values (
        '${cleanupItemId}', '${cleanupBatchId}', '${publicationId}', '${objectId}',
        'written', 101, '${packageRecordId}', '${packageId}', '${version}',
        'registry_release_document', 'preview', 'public',
        'workshop-preview-blob-public', 'https://preview.example', '${pathname}',
        '${url}', '${url}?download=1', 'registry-etag', '${'d'.repeat(64)}', 128,
        'application/json', 'application/json'
      );
      delete from workshop_registry_objects where object_id = '${objectId}';
      delete from workshop_registry_publication_requests where request_id = '${requestId}';
      delete from workshop_packages where package_record_id = '${packageRecordId}';
      commit;
    `);
    const cleanup = await database.query<{ kind: string }>(`
      select kind::text from workshop_blob_cleanup_items
      where cleanup_item_id = '${cleanupItemId}'
    `);
    expect(cleanup.rows).toEqual([{ kind: 'registry_release_document' }]);
  });

  it('keeps the global generation exact beyond JavaScript safe integers', async () => {
    await database.exec(`
      select setval('workshop_registry_generation_seq', 9007199254740991, true)
    `);
    const result = await database.query<{ generation: string }>(`
      select nextval('workshop_registry_generation_seq')::text as generation
    `);
    expect(result.rows).toEqual([{ generation: '9007199254740992' }]);
  });

  it('enforces outbox source shape and environment-scoped idempotency', async () => {
    const requestId = '01890d57-02d8-7cc1-98a1-123456789c20';
    await createRequest(
      requestId,
      'card-manifests:test',
    );
    await expect(createRequest(
      '01890d57-02d8-7cc1-98a1-123456789c21',
      'card-manifests:test',
    )).rejects.toThrow('workshop_registry_requests_environment_idempotency_unique');

    await expect(database.exec(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        source_envelope, source_hash
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c22', 'preview', 'preview',
        'snapshot_renewal', 'renewal:missing-time', '${genericSourceEnvelope}',
        '${'d'.repeat(64)}'
      )
    `)).rejects.toThrow('workshop_registry_requests_source_shape');

    const secondRequestId = '01890d57-02d8-7cc1-98a1-123456789c23';
    await database.exec(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        source_changed_at, source_envelope, source_hash
      ) values (
        '${secondRequestId}', 'preview', 'preview', 'snapshot_renewal',
        'renewal:queued', statement_timestamp(), '${genericSourceEnvelope}',
        '${'d'.repeat(64)}'
      )
    `);
    const publisherRequestId = '01890d57-02d8-7cc1-98a1-123456789c24';
    await database.exec(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        source_changed_at, source_envelope, source_hash
      ) values (
        '${publisherRequestId}', 'preview', 'preview',
        'publisher_profile_changed', 'publisher-profile:test',
        '${governanceSourceChangedAt}',
        '${createPublisherProfileSourceEnvelope({ schemaVersion: 1 })}',
        '${'e'.repeat(64)}'
      )
    `);
    const queued = await database.query<{
      follows_previous: boolean | null;
      queue_ordinal: string;
      request_id: string;
    }>(`
      select request_id, queue_ordinal::text,
        queue_ordinal = lag(queue_ordinal) over (order by queue_ordinal) + 1
          as follows_previous
      from workshop_registry_publication_requests
      where request_id in ('${secondRequestId}', '${publisherRequestId}')
      order by queue_ordinal
    `);
    expect(queued.rows).toEqual([
      {
        request_id: secondRequestId,
        queue_ordinal: expect.any(String),
        follows_previous: null,
      },
      {
        request_id: publisherRequestId,
        queue_ordinal: expect.any(String),
        follows_previous: true,
      },
    ]);
    await expect(database.exec(`
      update workshop_registry_publication_requests
      set status = 'running',
          allocated_generation = nextval('workshop_registry_generation_seq'),
          attempt_count = 1,
          claim_token = '01890d57-02d8-7cc1-98a1-123456789c28',
          claimed_by = 'registry-test-2',
          lease_expires_at = created_at + interval '1 minute',
          updated_at = created_at + interval '1 second'
      where request_id = '${secondRequestId}'
    `)).rejects.toThrow('workshop_registry_requests_running_unique');

    await database.exec(`
      update workshop_registry_publication_requests
      set status = 'succeeded',
          claim_token = null,
          claimed_by = null,
          lease_expires_at = null,
          completed_at = updated_at + interval '1 second',
          updated_at = updated_at + interval '1 second'
      where request_id = '${requestId}'
    `);
    await database.exec(`
      update workshop_registry_publication_requests
      set status = 'running',
          allocated_generation = nextval('workshop_registry_generation_seq'),
          attempt_count = 1,
          claim_token = '01890d57-02d8-7cc1-98a1-123456789c28',
          claimed_by = 'registry-test-2',
          lease_expires_at = created_at + interval '1 minute',
          updated_at = created_at + interval '1 second'
      where request_id = '${secondRequestId}'
    `);
    await expect(database.exec(`
      update workshop_registry_publication_requests
      set completed_at = completed_at + interval '1 second',
          updated_at = updated_at + interval '1 second'
      where request_id = '${requestId}'
    `)).rejects.toThrow('Invalid Workshop Registry publication request transition');
  });

  it('fails closed on incomplete V2 governance source envelopes', async () => {
    await seedPublishedRelease();

    const insertReleaseAvailabilityRequest = async (input: Readonly<{
      requestId: string;
      idempotencyKey: string;
      kind: 'release_yanked' | 'release_restored';
      availabilityRevision: number;
      sourceEnvelope: string;
    }>): Promise<void> => {
      await database.exec(`
        insert into workshop_registry_publication_requests (
          request_id, environment, trust_domain, kind, idempotency_key,
          package_record_id, release_id, source_availability_revision,
          source_changed_at, source_envelope, source_hash
        ) values (
          '${input.requestId}', 'preview', 'preview', '${input.kind}',
          '${input.idempotencyKey}', '${packageRecordId}', '${releaseId}',
          ${input.availabilityRevision}, '${governanceSourceChangedAt}',
          '${input.sourceEnvelope}', '${'6'.repeat(64)}'
        )
      `);
    };

    await insertReleaseAvailabilityRequest({
      requestId: '01890d57-02d8-7cc1-98a1-123456789c60',
      idempotencyKey: 'release:yanked:v2',
      kind: 'release_yanked',
      availabilityRevision: 1,
      sourceEnvelope: createReleaseAvailabilitySourceEnvelope({
        kind: 'release_yanked',
        availabilityRevision: 1,
      }),
    });
    await insertReleaseAvailabilityRequest({
      requestId: '01890d57-02d8-7cc1-98a1-123456789c61',
      idempotencyKey: 'release:restored:v2',
      kind: 'release_restored',
      availabilityRevision: 2,
      sourceEnvelope: createReleaseAvailabilitySourceEnvelope({
        kind: 'release_restored',
        availabilityRevision: 2,
      }),
    });

    await expect(insertReleaseAvailabilityRequest({
      requestId: '01890d57-02d8-7cc1-98a1-123456789c62',
      idempotencyKey: 'release:yanked:missing-time',
      kind: 'release_yanked',
      availabilityRevision: 3,
      sourceEnvelope: createReleaseAvailabilitySourceEnvelope({
        kind: 'release_yanked',
        availabilityRevision: 3,
        includeUpdatedAt: false,
      }),
    })).rejects.toThrow('workshop_registry_requests_source_shape');
    await expect(insertReleaseAvailabilityRequest({
      requestId: '01890d57-02d8-7cc1-98a1-123456789c63',
      idempotencyKey: 'release:restored:missing-time',
      kind: 'release_restored',
      availabilityRevision: 4,
      sourceEnvelope: createReleaseAvailabilitySourceEnvelope({
        kind: 'release_restored',
        availabilityRevision: 4,
        includeUpdatedAt: false,
      }),
    })).rejects.toThrow('workshop_registry_requests_source_shape');
    await expect(insertReleaseAvailabilityRequest({
      requestId: '01890d57-02d8-7cc1-98a1-123456789c64',
      idempotencyKey: 'release:yanked:missing-lineage',
      kind: 'release_yanked',
      availabilityRevision: 5,
      sourceEnvelope: JSON.stringify({
        schemaVersion: 2,
        data: { kind: 'release_yanked' },
      }),
    })).rejects.toThrow('workshop_registry_requests_source_shape');

    const insertPublisherProfileRequest = async (input: Readonly<{
      requestId: string;
      idempotencyKey: string;
      sourceEnvelope: string;
    }>): Promise<void> => {
      await database.exec(`
        insert into workshop_registry_publication_requests (
          request_id, environment, trust_domain, kind, idempotency_key,
          source_changed_at, source_envelope, source_hash
        ) values (
          '${input.requestId}', 'preview', 'preview',
          'publisher_profile_changed', '${input.idempotencyKey}',
          '${governanceSourceChangedAt}', '${input.sourceEnvelope}',
          '${'7'.repeat(64)}'
        )
      `);
    };

    await insertPublisherProfileRequest({
      requestId: '01890d57-02d8-7cc1-98a1-123456789c65',
      idempotencyKey: 'publisher-profile:v2',
      sourceEnvelope: createPublisherProfileSourceEnvelope({ schemaVersion: 2 }),
    });
    await expect(insertPublisherProfileRequest({
      requestId: '01890d57-02d8-7cc1-98a1-123456789c66',
      idempotencyKey: 'publisher-profile:missing-revision',
      sourceEnvelope: createPublisherProfileSourceEnvelope({
        schemaVersion: 2,
        includeRevision: false,
      }),
    })).rejects.toThrow('workshop_registry_requests_source_shape');
    await expect(insertPublisherProfileRequest({
      requestId: '01890d57-02d8-7cc1-98a1-123456789c67',
      idempotencyKey: 'publisher-profile:missing-time',
      sourceEnvelope: createPublisherProfileSourceEnvelope({
        schemaVersion: 2,
        includeChangedAt: false,
      }),
    })).rejects.toThrow('workshop_registry_requests_source_shape');
  });

  it('permits only availability CAS updates on immutable PackageRelease facts', async () => {
    await seedPublishedRelease();

    await database.exec(`
      update workshop_package_releases
      set yanked_at = availability_updated_at + interval '1 second',
          yanked_by_profile_id = '${profileId}',
          availability_revision = 1,
          availability_updated_at = availability_updated_at + interval '1 second'
      where release_id = '${releaseId}'
    `);
    await database.exec(`
      update workshop_package_releases
      set yanked_at = null,
          yanked_by_profile_id = null,
          availability_revision = 2,
          availability_updated_at = availability_updated_at + interval '1 second'
      where release_id = '${releaseId}'
    `);

    await expect(database.exec(`
      update workshop_package_releases
      set yanked_at = availability_updated_at + interval '1 second',
          yanked_by_profile_id = '${profileId}',
          availability_revision = 1,
          availability_updated_at = availability_updated_at + interval '1 second'
      where release_id = '${releaseId}'
    `)).rejects.toThrow('Invalid Workshop PackageRelease availability transition');

    await expect(database.exec(`
      update workshop_package_releases
      set display_name = 'Rewritten release',
          yanked_at = availability_updated_at + interval '1 second',
          yanked_by_profile_id = '${profileId}',
          availability_revision = 3,
          availability_updated_at = availability_updated_at + interval '1 second'
      where release_id = '${releaseId}'
    `)).rejects.toThrow('Workshop PackageRelease facts are immutable');

    await expect(database.exec(`
      delete from workshop_package_releases where release_id = '${releaseId}'
    `)).rejects.toThrow('Workshop PackageRelease rows are immutable');
  });

  it('binds yank and restore requests to one PackageRelease lineage', async () => {
    await seedPublishedRelease();
    const otherPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789c12';
    await database.exec('set session_replication_role = replica');
    try {
      await database.exec(`
        insert into workshop_packages (
          package_record_id, type, slug, owner_profile_id, publisher_id,
          created_by_profile_id
        ) values (
          '${otherPackageRecordId}', 'mod', 'registry_other', '${profileId}',
          'pub_v1_${'a'.repeat(32)}', '${profileId}'
        )
      `);
    } finally {
      await database.exec('set session_replication_role = origin');
    }

    await expect(database.exec(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_id, source_availability_revision,
        source_changed_at, source_envelope, source_hash
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c13', 'preview', 'preview',
        'release_yanked', 'release:yank:wrong-lineage', '${otherPackageRecordId}',
        '${releaseId}', 1, statement_timestamp(),
        '${createReleaseAvailabilitySourceEnvelope({
          kind: 'release_yanked',
          availabilityRevision: 1,
          schemaVersion: 1,
        })}',
        '${'d'.repeat(64)}'
      )
    `)).rejects.toThrow('workshop_registry_requests_release_fk');
  });

  it('keeps legacy available inserts compatible without timestamp dual-write', async () => {
    await seedPublishedRelease("statement_timestamp() + interval '1 day'");
    const result = await database.query<{
      available: boolean;
      revision: number;
    }>(`
      select yanked_at is null as available,
        availability_revision::int as revision
      from workshop_package_releases
      where release_id = '${releaseId}'
    `);
    expect(result.rows).toEqual([{ available: true, revision: 0 }]);
  });

  it('keeps planned publication facts private until CAS reconciliation', async () => {
    await seedReleasePublication();
    const requestId = '01890d57-02d8-7cc1-98a1-123456789c30';
    const snapshotId = '01890d57-02d8-7cc1-98a1-123456789c31';
    const indexObjectId = '01890d57-02d8-7cc1-98a1-123456789c32';
    const releaseDocumentObjectId = '01890d57-02d8-7cc1-98a1-123456789c33';
    const indexHash = 'e'.repeat(64);
    const documentHash = 'f'.repeat(64);

    await expect(database.exec(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope, source_hash
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c39', 'preview', 'preview',
        'release_published', 'release:source-drift', '${packageRecordId}',
        '${publicationId}', '${releaseId}', 0, statement_timestamp(),
        '${createReleasePublishedSourceEnvelope({
          plannedReleaseId: '01890d57-02d8-7cc1-98a1-123456789c98',
        })}', '${'c'.repeat(64)}'
      )
    `)).rejects.toThrow(
      'Workshop Registry release request source does not match its relational lineage',
    );

    await expect(database.exec(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope, source_hash
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c37', 'preview', 'preview',
        'release_published', 'release:wrong-package',
        '01890d57-02d8-7cc1-98a1-123456789cff', '${publicationId}',
        '${releaseId}', 0, statement_timestamp(),
        '${createReleasePublishedSourceEnvelope({
          packageRecordId: '01890d57-02d8-7cc1-98a1-123456789cff',
        })}',
        '${'c'.repeat(64)}'
      )
    `)).rejects.toThrow(
      'Workshop Registry release request does not match its planned release lineage',
    );

    const generation = await createReleasePublishedRequest(
      requestId,
      'release:planned',
    );

    await expect(createRegistryObject({
      objectId: '01890d57-02d8-7cc1-98a1-123456789c34',
      kind: 'index',
      pathname: `workshop-static/registry/v1/indexes/${'1'.repeat(64)}.json`,
      hash: indexHash,
    })).rejects.toThrow('workshop_registry_objects_kind_shape');

    await createRegistryObject({
      objectId: indexObjectId,
      kind: 'index',
      pathname: `workshop-static/registry/v1/indexes/${indexHash}.json`,
      hash: indexHash,
    });
    await expect(createRegistryObject({
      objectId: '01890d57-02d8-7cc1-98a1-123456789c36',
      kind: 'release_document',
      releasePublicationId: publicationId,
      plannedReleaseId: releaseId,
      pathname:
        `packages/01890d57-02d8-7cc1-98a1-123456789cff/releases/${version}/release-document.json`,
      hash: '4'.repeat(64),
    })).rejects.toThrow(
      'Workshop ReleaseDocument pathname does not match its planned release identity',
    );
    await createRegistryObject({
      objectId: releaseDocumentObjectId,
      kind: 'release_document',
      releasePublicationId: publicationId,
      plannedReleaseId: releaseId,
      pathname: `packages/${packageRecordId}/releases/${version}/release-document.json`,
      hash: documentHash,
    });
    await verifyRegistryObject(indexObjectId);
    await verifyRegistryObject(releaseDocumentObjectId);

    const beforeCas = await database.query<{ releases: number }>(`
      select count(*)::int as releases
      from workshop_package_releases
      where release_id = '${releaseId}'
    `);
    expect(beforeCas.rows).toEqual([{ releases: 0 }]);

    await expect(database.exec(`
      update workshop_registry_objects
      set canonical_sha256 = '${'1'.repeat(64)}',
          updated_at = updated_at + interval '1 second'
      where object_id = '${indexObjectId}'
    `)).rejects.toThrow('Workshop Registry object identity is immutable');

    await expect(database.exec(`
      insert into workshop_registry_snapshots (
        snapshot_id, request_id, environment, trust_domain, generation,
        source_hash, index_object_id, index_pathname, index_sha256, index_byte_length
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c35', '${requestId}',
        'preview', 'preview', ${generation} + 1, '${'c'.repeat(64)}',
        '${indexObjectId}', 'workshop-static/registry/v1/indexes/${indexHash}.json',
        '${indexHash}', 128
      )
    `)).rejects.toThrow(
      'Workshop Registry snapshot does not match its publication request',
    );

    await expect(database.exec(`
      insert into workshop_registry_snapshots (
        snapshot_id, request_id, environment, trust_domain, generation,
        source_hash, index_object_id, index_pathname, index_sha256,
        index_byte_length, expected_head_revision
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c38', '${requestId}',
        'preview', 'preview', ${generation}, '${'c'.repeat(64)}',
        '${indexObjectId}', 'workshop-static/registry/v1/indexes/${indexHash}.json',
        '${indexHash}', 128, 0
      )
    `)).rejects.toThrow(
      'Workshop Registry bootstrap snapshot must not claim prior head lineage',
    );

    await database.exec(`
      insert into workshop_registry_snapshots (
        snapshot_id, request_id, environment, trust_domain, generation,
        source_hash, index_object_id, index_pathname, index_sha256, index_byte_length
      ) values (
        '${snapshotId}', '${requestId}', 'preview', 'preview', ${generation},
        '${'c'.repeat(64)}', '${indexObjectId}',
        'workshop-static/registry/v1/indexes/${indexHash}.json', '${indexHash}', 128
      )
    `);

    await expect(database.exec(`
      update workshop_registry_snapshots
      set status = 'ready',
          descriptor_envelope = jsonb_build_object(
            'schemaVersion', 2,
            'trustDomain', trust_domain,
            'generation', generation::text,
            'createdAt', to_char(
              (recorded_at + interval '1 second') at time zone 'UTC',
              'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
            ),
            'expiresAt', to_char(
              (recorded_at + interval '7 days 1 second') at time zone 'UTC',
              'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
            ),
            'contentBaseUrl', 'https://preview.example/',
            'indexPath', index_pathname,
            'indexSha256', index_sha256,
            'indexByteLength', index_byte_length,
            'signature', jsonb_build_object(
              'algorithm', 'Ed25519', 'keyId', 'preview-key',
              'value', '${descriptorSignatureValue}'
            )
          ),
          descriptor_hash = '${'3'.repeat(64)}',
          signature_algorithm = 'Ed25519',
          signing_key_id = 'preview-key',
          descriptor_created_at = recorded_at + interval '1 second',
          descriptor_expires_at = recorded_at + interval '7 days 1 second',
          objects_verified_at = recorded_at + interval '1 second',
          updated_at = recorded_at + interval '1 second'
      where snapshot_id = '${snapshotId}'
    `)).rejects.toThrow('workshop_registry_snapshots_descriptor_shape');

    await markSnapshotReady(snapshotId, '3'.repeat(64));

    await expect(database.exec(`
      insert into workshop_registry_heads (
        trust_domain, environment, snapshot_id, generation, index_pathname,
        index_sha256, descriptor_hash, current_etag
      ) values (
        'preview', 'preview', '${snapshotId}', ${generation},
        'workshop-static/registry/v1/indexes/${indexHash}.json', '${indexHash}',
        '${'3'.repeat(64)}', 'current-etag'
      )
    `)).rejects.toThrow('Workshop Registry head requires a current snapshot');

    await expect(database.exec(`
      insert into workshop_package_release_registry_states (
        release_id, package_record_id, release_document_object_id,
        first_visible_snapshot_id, first_visible_generation, first_visible_at
      ) values (
        '${releaseId}', '${packageRecordId}', '${releaseDocumentObjectId}',
        '${snapshotId}', ${generation}, statement_timestamp()
      )
    `)).rejects.toThrow(
      'Workshop PackageRelease first visibility requires a current snapshot',
    );

    await expect(database.exec(`
      update workshop_registry_snapshots
      set status = 'failed',
          descriptor_envelope = null,
          descriptor_hash = null,
          signature_algorithm = null,
          signing_key_id = null,
          descriptor_created_at = null,
          descriptor_expires_at = null,
          objects_verified_at = null,
          failed_at = updated_at + interval '1 second',
          failure_envelope = '{"schemaVersion":1,"data":{"code":"failed"}}',
          failure_hash = '${'4'.repeat(64)}',
          updated_at = updated_at + interval '1 second'
      where snapshot_id = '${snapshotId}'
    `)).rejects.toThrow(
      'Workshop Registry failure cannot rewrite verified snapshot facts',
    );

    await database.exec(`
      update workshop_registry_snapshots
      set status = 'current',
          current_etag = 'current-etag',
          pointer_switched_at = updated_at + interval '1 second',
          published_at = updated_at + interval '1 second',
          updated_at = updated_at + interval '1 second'
      where snapshot_id = '${snapshotId}'
    `);

    await expect(database.exec(`
      insert into workshop_package_release_registry_states (
        release_id, package_record_id, release_document_object_id,
        first_visible_snapshot_id, first_visible_generation, first_visible_at
      ) values (
        '${releaseId}', '${packageRecordId}', '${releaseDocumentObjectId}',
        '${snapshotId}', ${generation}, statement_timestamp()
      )
    `)).rejects.toThrow(
      'Workshop PackageRelease first visibility requires the current Registry head',
    );

    await database.exec(`
      insert into workshop_registry_heads (
        trust_domain, environment, snapshot_id, generation, index_pathname,
        index_sha256, descriptor_hash, current_etag
      ) values (
        'preview', 'preview', '${snapshotId}', ${generation},
        'workshop-static/registry/v1/indexes/${indexHash}.json', '${indexHash}',
        '${'3'.repeat(64)}', 'current-etag'
      )
    `);

    const afterPointerBeforeReconciliation =
      await database.query<{ releases: number }>(`
        select count(*)::int as releases
        from workshop_package_releases
        where release_id = '${releaseId}'
      `);
    expect(afterPointerBeforeReconciliation.rows).toEqual([{ releases: 0 }]);

    await insertPublishedRelease();

    await expect(database.exec(`
      insert into workshop_package_release_registry_states (
        release_id, package_record_id, release_document_object_id,
        first_visible_snapshot_id, first_visible_generation, first_visible_at
      ) values (
        '${releaseId}', '01890d57-02d8-7cc1-98a1-123456789cff',
        '${releaseDocumentObjectId}', '${snapshotId}', ${generation},
        statement_timestamp()
      )
    `)).rejects.toThrow(
      'Workshop PackageRelease first visibility requires its release publication request',
    );

    const firstVisibilityInsert = `
      insert into workshop_package_release_registry_states (
        release_id, package_record_id, release_document_object_id,
        first_visible_snapshot_id, first_visible_generation, first_visible_at
      ) values (
        '${releaseId}', '${packageRecordId}', '${releaseDocumentObjectId}',
        '${snapshotId}', ${generation}, statement_timestamp()
      )
    `;
    const releaseFactDrifts = [
      {
        apply: `package_id = 'mod:${publisherId}.registry_drift'`,
        restore: `package_id = '${packageId}'`,
      },
      {
        apply: `
          version = '1.0.1',
          artifact_pathname = 'packages/${packageRecordId}/releases/1.0.1/artifact.dymod'
        `,
        restore: `
          version = '${version}',
          artifact_pathname = 'packages/${packageRecordId}/releases/${version}/artifact.dymod'
        `,
      },
      {
        apply: `artifact_sha256 = '${'b'.repeat(64)}'`,
        restore: `artifact_sha256 = '${'a'.repeat(64)}'`,
      },
      {
        apply: `
          yanked_at = statement_timestamp(),
          yanked_by_profile_id = '${profileId}',
          availability_updated_at = statement_timestamp()
        `,
        restore: `
          yanked_at = null,
          yanked_by_profile_id = null,
          availability_updated_at = statement_timestamp()
        `,
      },
    ] as const;
    for (const drift of releaseFactDrifts) {
      await rewritePublishedReleaseFacts(drift.apply);
      await expect(database.exec(firstVisibilityInsert)).rejects.toThrow(
        'Workshop PackageRelease first visibility source does not match persisted release facts',
      );
      await rewritePublishedReleaseFacts(drift.restore);
    }

    await database.exec(firstVisibilityInsert);

    await expect(database.exec(`
      update workshop_registry_heads
      set updated_at = updated_at + interval '1 second'
      where trust_domain = 'preview'
    `)).rejects.toThrow('Invalid Workshop Registry head CAS transition');

    await expect(database.exec(`
      update workshop_package_release_registry_states
      set first_visible_at = first_visible_at + interval '1 second',
          updated_at = updated_at + interval '1 second'
      where release_id = '${releaseId}'
    `)).rejects.toThrow(
      'Invalid Workshop PackageRelease Registry visibility transition',
    );

    await database.exec(`
      update workshop_registry_publication_requests
      set status = 'succeeded',
          claim_token = null,
          claimed_by = null,
          lease_expires_at = null,
          completed_at = updated_at + interval '1 second',
          updated_at = updated_at + interval '1 second'
      where request_id = '${requestId}'
    `);

    const renewalRequestId = '01890d57-02d8-7cc1-98a1-123456789c40';
    const renewalSnapshotId = '01890d57-02d8-7cc1-98a1-123456789c41';
    const renewalGeneration = await createRequest(
      renewalRequestId,
      'renewal:reuse-index',
      'snapshot_renewal',
    );

    await expect(database.exec(`
      insert into workshop_registry_snapshots (
        snapshot_id, request_id, previous_snapshot_id, environment, trust_domain,
        generation, source_hash, index_object_id, index_pathname, index_sha256,
        index_byte_length, expected_current_etag, expected_head_revision
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c42', '${renewalRequestId}',
        '01890d57-02d8-7cc1-98a1-123456789c99', 'preview', 'preview',
        ${renewalGeneration}, '${'c'.repeat(64)}', '${indexObjectId}',
        'workshop-static/registry/v1/indexes/${indexHash}.json', '${indexHash}',
        128, 'current-etag', 0
      )
    `)).rejects.toThrow(
      'Workshop Registry snapshot does not match the claimed current head',
    );

    await expect(database.exec(`
      insert into workshop_registry_snapshots (
        snapshot_id, request_id, previous_snapshot_id, environment, trust_domain,
        generation, source_hash, index_object_id, index_pathname, index_sha256,
        index_byte_length, expected_current_etag, expected_head_revision
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c43', '${renewalRequestId}',
        '${snapshotId}', 'preview', 'preview', ${renewalGeneration},
        '${'c'.repeat(64)}', '${indexObjectId}',
        'workshop-static/registry/v1/indexes/${indexHash}.json', '${indexHash}',
        128, 'wrong-etag', 0
      )
    `)).rejects.toThrow(
      'Workshop Registry snapshot does not match the claimed current head',
    );

    await expect(database.exec(`
      insert into workshop_registry_snapshots (
        snapshot_id, request_id, previous_snapshot_id, environment, trust_domain,
        generation, source_hash, index_object_id, index_pathname, index_sha256,
        index_byte_length, expected_current_etag, expected_head_revision
      ) values (
        '01890d57-02d8-7cc1-98a1-123456789c44', '${renewalRequestId}',
        '${snapshotId}', 'preview', 'preview', ${renewalGeneration},
        '${'c'.repeat(64)}', '${indexObjectId}',
        'workshop-static/registry/v1/indexes/${indexHash}.json', '${indexHash}',
        128, 'current-etag', 1
      )
    `)).rejects.toThrow(
      'Workshop Registry snapshot does not match the claimed current head',
    );

    await database.exec(`
      insert into workshop_registry_snapshots (
        snapshot_id, request_id, previous_snapshot_id, environment, trust_domain,
        generation, source_hash, index_object_id, index_pathname, index_sha256,
        index_byte_length, expected_current_etag, expected_head_revision
      ) values (
        '${renewalSnapshotId}', '${renewalRequestId}', '${snapshotId}',
        'preview', 'preview', ${renewalGeneration}, '${'c'.repeat(64)}',
        '${indexObjectId}',
        'workshop-static/registry/v1/indexes/${indexHash}.json', '${indexHash}',
        128, 'current-etag', 0
      )
    `);
    await expect(database.exec(`
      update workshop_registry_snapshots
      set expected_head_revision = 1,
          updated_at = updated_at + interval '1 second'
      where snapshot_id = '${renewalSnapshotId}'
    `)).rejects.toThrow('Workshop Registry snapshot identity is immutable');
    await markSnapshotReady(renewalSnapshotId, '6'.repeat(64));

    await database.exec('set session_replication_role = replica');
    try {
      await database.exec(`
        update workshop_registry_heads
        set revision = 1
        where trust_domain = 'preview'
      `);
    } finally {
      await database.exec('set session_replication_role = origin');
    }
    await expect(database.exec(`
      update workshop_registry_snapshots
      set status = 'current',
          current_etag = 'renewal-etag',
          pointer_switched_at = updated_at + interval '1 second',
          published_at = updated_at + interval '1 second',
          updated_at = updated_at + interval '1 second'
      where snapshot_id = '${renewalSnapshotId}'
    `)).rejects.toThrow(
      'Workshop Registry current switch lost its head CAS lineage',
    );
    await database.exec('set session_replication_role = replica');
    try {
      await database.exec(`
        update workshop_registry_heads
        set revision = 0
        where trust_domain = 'preview'
      `);
    } finally {
      await database.exec('set session_replication_role = origin');
    }

    await database.exec('set session_replication_role = replica');
    try {
      await database.exec(`
        update workshop_registry_heads
        set current_etag = 'stale-etag'
        where trust_domain = 'preview'
      `);
    } finally {
      await database.exec('set session_replication_role = origin');
    }
    await expect(database.exec(`
      update workshop_registry_snapshots
      set status = 'current',
          current_etag = 'renewal-etag',
          pointer_switched_at = updated_at + interval '1 second',
          published_at = updated_at + interval '1 second',
          updated_at = updated_at + interval '1 second'
      where snapshot_id = '${renewalSnapshotId}'
    `)).rejects.toThrow(
      'Workshop Registry current switch lost its head CAS lineage',
    );
    await database.exec('set session_replication_role = replica');
    try {
      await database.exec(`
        update workshop_registry_heads
        set current_etag = 'current-etag'
        where trust_domain = 'preview'
      `);
    } finally {
      await database.exec('set session_replication_role = origin');
    }

    await database.exec(`
      begin;
      update workshop_registry_snapshots
      set status = 'superseded',
          superseded_at = updated_at + interval '1 second',
          updated_at = updated_at + interval '1 second'
      where snapshot_id = '${snapshotId}';
      update workshop_registry_snapshots
      set status = 'current',
          current_etag = 'renewal-etag',
          pointer_switched_at = updated_at + interval '1 second',
          published_at = updated_at + interval '1 second',
          updated_at = updated_at + interval '1 second'
      where snapshot_id = '${renewalSnapshotId}';
      update workshop_registry_heads
      set snapshot_id = '${renewalSnapshotId}',
          generation = ${renewalGeneration},
          descriptor_hash = '${'6'.repeat(64)}',
          current_etag = 'renewal-etag',
          revision = revision + 1,
          updated_at = updated_at + interval '1 second'
      where trust_domain = 'preview';
      commit;
    `);

    const reuse = await database.query<{
      objects: number;
      snapshots: number;
      distinctIndexes: number;
      membershipTableAbsent: boolean;
    }>(`
      select
        (select count(*)::int from workshop_registry_objects) as objects,
        (select count(*)::int from workshop_registry_snapshots) as snapshots,
        (
          select count(distinct index_object_id)::int
          from workshop_registry_snapshots
        ) as "distinctIndexes",
        to_regclass('workshop_registry_snapshot_releases') is null
          as "membershipTableAbsent"
    `);
    expect(reuse.rows).toEqual([{
      objects: 2,
      snapshots: 2,
      distinctIndexes: 1,
      membershipTableAbsent: true,
    }]);
  });
});
