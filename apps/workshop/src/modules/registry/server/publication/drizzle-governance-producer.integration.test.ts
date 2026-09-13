import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@/modules/dymod/domain';
import { registrySnapshotPublicationSourceCodec } from '@/modules/registry/domain';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createDrizzleRegistryAvailabilityAuthorityPersistence } from './drizzle-governance-producer';
import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';

const ids = {
  profile: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac37102',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac37103',
  release: '019b1022-8a8e-7a86-96e8-3d458ac37104',
  request: '019b1022-8a8e-7a86-96e8-3d458ac37105',
  releaseDocument: '019b1022-8a8e-7a86-96e8-3d458ac37106',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac37107',
  indexObject: '019b1022-8a8e-7a86-96e8-3d458ac37108',
  build: '019b1022-8a8e-7a86-96e8-3d458ac37109',
  approval: '019b1022-8a8e-7a86-96e8-3d458ac37110',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac37111',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac37112',
  authoringSnapshot: '019b1022-8a8e-7a86-96e8-3d458ac37113',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac37114',
  artifactObject: '019b1022-8a8e-7a86-96e8-3d458ac37115',
  ambiguousRequest: '019b1022-8a8e-7a86-96e8-3d458ac37116',
} as const;

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.authority_fixture`;
const version = '1.0.0';
const publishedAt = '2026-07-20T01:00:00.000Z';
const yankedAt = '2026-07-20T02:00:00.000Z';
const publisherChangedAt = '2026-07-20T02:30:00.000Z';
const packageRestoredAt = '2026-07-20T03:00:00.000Z';
const releaseDocumentSha256 = 'b'.repeat(64);
const artifactSha256 = 'c'.repeat(64);
const indexSha256 = 'd'.repeat(64);
const artifactPathname =
  `packages/${ids.packageRecord}/releases/${version}/artifact.dymod`;

const frozenPublisher = {
  publisherId,
  currentDisplayName: 'Original Publisher',
  currentAvatarUrl: null,
} as const;

const frozenRelease = {
  version,
  availability: 'available',
  displayName: 'Authority Fixture',
  summary: 'A frozen release used to rebuild Registry authority.',
  tags: ['utility'] as ['utility'],
  publishedAt,
  counts: {
    openingPresets: 0,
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
  thumbnail: null,
  releaseDocument: {
    pathname:
      `packages/${ids.packageRecord}/releases/${version}/release-document.json`,
    sha256: releaseDocumentSha256,
    byteLength: 256,
    mediaType: 'application/json',
  },
  artifact: {
    sha256: artifactSha256,
    byteLength: 1_024,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
} as const;

const releaseSourceEnvelope = registrySnapshotPublicationSourceCodec.encode({
  kind: 'release_published',
  releasePublicationId: ids.publication,
  plannedReleaseId: ids.release,
  package: {
    packageRecordId: ids.packageRecord,
    packageId,
    type: 'mod',
    publisher: frozenPublisher,
  },
  release: frozenRelease,
  targetPackage: {
    packageId,
    type: 'mod',
    availability: 'available',
    publisher: frozenPublisher,
    releases: [frozenRelease],
  },
  publisherAuthority: {
    type: 'mod',
    publisher: {
      publisherId,
      publicProjectionRevision: 0,
      publicProjectionChangedAt: publishedAt,
    },
  },
});

const releaseSourceHash = createHash('sha256')
  .update(requireCanonicalJson(releaseSourceEnvelope), 'utf8')
  .digest('hex');

const descriptorEnvelope = {
  schemaVersion: 1,
  trustDomain: 'preview',
  generation: '1',
  createdAt: '2026-07-20T01:30:00.000Z',
  expiresAt: '2026-07-27T01:30:00.000Z',
  contentBaseUrl: 'https://preview.example/',
  indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
  indexSha256,
  indexByteLength: 512,
  signature: {
    algorithm: 'Ed25519',
    keyId: 'preview-key',
    value: 'A'.repeat(86),
  },
} as const;

let testDatabase: WorkshopPGliteTestDatabase;
const publication = createDrizzleRegistryPublicationPersistence();
const authority = createDrizzleRegistryAvailabilityAuthorityPersistence(
  'preview',
  publication,
);

async function inTransaction<Value>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Value>,
): Promise<Value> {
  return testDatabase.execute((database) => database.transaction(operation));
}

async function withReplicaRole(operation: () => Promise<void>): Promise<void> {
  await testDatabase.database.exec('set session_replication_role = replica');
  try {
    await operation();
  } finally {
    await testDatabase.database.exec('set session_replication_role = origin');
  }
}

async function seedSuccessfulReleaseLedger(): Promise<void> {
  await withReplicaRole(async () => {
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name,
        public_projection_revision, public_projection_changed_at,
        identity_snapshot_observed_at, created_at, updated_at, last_seen_at
      ) values (
        $1, $2, $3, 'original-publisher', 'Original Publisher',
        'Original Publisher', 0, $4, $4, $4, $4, $4
      )
    `, [
      ids.profile,
      `dsk_v1_${'e'.repeat(64)}`,
      publisherId,
      publishedAt,
    ]);
    await testDatabase.database.query(`
      update workshop_publisher_profiles
      set last_known_username = 'current-publisher',
        last_known_display_name = 'Current Publisher',
        public_display_name = 'Current Publisher',
        public_avatar_url = 'https://cdn.discordapp.com/avatars/123/abcdef.webp?size=128',
        public_projection_revision = 1,
        public_projection_changed_at = $2,
        identity_snapshot_observed_at = $2,
        updated_at = $2,
        last_seen_at = $2
      where profile_id = $1
    `, [ids.profile, publisherChangedAt]);
    await testDatabase.database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, availability_revision,
        availability_updated_at, created_at, updated_at
      ) values (
        $1, 'mod', 'authority_fixture', $2, $3, $2, $4, 2, $5, $4, $5
      )
    `, [
      ids.packageRecord,
      ids.profile,
      publisherId,
      publishedAt,
      packageRestoredAt,
    ]);
    await testDatabase.database.query(`
      insert into workshop_release_publication_objects (
        object_id, release_publication_id, ordinal, build_plan_hash,
        object_inventory_hash, package_record_id, version, kind, environment,
        store, store_identity, public_origin, pathname, sha256, byte_length,
        mime_type, status, url, download_url, etag, content_type,
        updated_by_attempt_id, updated_by_generation, updated_by_workflow_run_id,
        written_at, verified_at
      ) values (
        $1, $2, 0, $3, $4, $5, $6, 'artifact', 'preview', 'private',
        'workshop-preview-blob-private', 'https://preview.example', $7, $8, 1024,
        $10, 'verified', $9, null,
        'artifact-etag', $10, $11, 1,
        'authority-fixture-workflow', statement_timestamp(), statement_timestamp()
      )
    `, [
      ids.artifactObject,
      ids.publication,
      '5'.repeat(64),
      '6'.repeat(64),
      ids.packageRecord,
      version,
      artifactPathname,
      artifactSha256,
      `https://account.r2.cloudflarestorage.com/daoyuan-workshop-preview-private/${artifactPathname}`,
      DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      ids.approval,
    ]);
    await testDatabase.database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at, yanked_at, yanked_by_profile_id,
        availability_revision, availability_updated_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $10, 1, 'Ed25519', 'preview-key', 'preview', $11,
        $12, $13, $14, 1, $13
      )
    `, [
      ids.release,
      ids.publication,
      ids.build,
      ids.packageRecord,
      '4'.repeat(64),
      version,
      frozenRelease.displayName,
      frozenRelease.summary,
      frozenRelease.tags,
      '9'.repeat(64),
      ids.artifactObject,
      publishedAt,
      yankedAt,
      ids.profile,
    ]);
    await testDatabase.database.query(`
      insert into workshop_registry_publication_requests (
        request_id, environment, trust_domain, kind, idempotency_key,
        package_record_id, release_publication_id, planned_release_id,
        source_availability_revision, source_changed_at, source_envelope,
        source_hash, status, allocated_generation, completed_at
      ) values (
        $1, 'preview', 'preview', 'release_published', $2, $3, $4, $5,
        0, $6, $7::jsonb, $8, 'succeeded', 1, $9
      )
    `, [
      ids.request,
      `release:${ids.publication}`,
      ids.packageRecord,
      ids.publication,
      ids.release,
      publishedAt,
      JSON.stringify(releaseSourceEnvelope),
      releaseSourceHash,
      '2026-07-20T01:30:00.000Z',
    ]);
    await testDatabase.database.query(`
      insert into workshop_registry_objects (
        object_id, environment, trust_domain, store_identity, kind,
        release_publication_id, planned_release_id, pathname,
        canonical_sha256, canonical_byte_length, representation_sha256,
        representation_byte_length, media_type, status, url, etag,
        written_at, verified_at
      ) values (
        $1, 'preview', 'preview', 'workshop-preview-blob-public',
        'release_document', $2, $3, $4, $5, 256, $5, 256,
        'application/json', 'verified', $6, 'document-etag', $7, $7
      )
    `, [
      ids.releaseDocument,
      ids.publication,
      ids.release,
      frozenRelease.releaseDocument.pathname,
      releaseDocumentSha256,
      `https://preview.example/${frozenRelease.releaseDocument.pathname}`,
      '2026-07-20T01:20:00.000Z',
    ]);
    await testDatabase.database.query(`
      insert into workshop_registry_snapshots (
        snapshot_id, request_id, environment, trust_domain, generation,
        source_hash, index_object_id, index_pathname, index_sha256,
        index_byte_length, status, descriptor_envelope, descriptor_hash,
        published_pointer_etag, objects_verified_at, published_at, recorded_at,
        updated_at
      ) values (
        $1, $2, 'preview', 'preview', 1, $3, $4, $5, $6, 512,
        'published', $7::jsonb, $8, 'current-etag', $9, $9, $10, $9
      )
    `, [
      ids.snapshot,
      ids.request,
      releaseSourceHash,
      ids.indexObject,
      descriptorEnvelope.indexPath,
      indexSha256,
      JSON.stringify(descriptorEnvelope),
      'a'.repeat(64),
      descriptorEnvelope.createdAt,
      '2026-07-20T01:10:00.000Z',
    ]);
    await testDatabase.database.query(`
      insert into workshop_registry_heads (trust_domain, snapshot_id, revision)
      values ('preview', $1, 0)
    `, [ids.snapshot]);
  });
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Registry availability authority', () => {
  it('rebuilds a restore target from successful history and current authority', async () => {
    await seedSuccessfulReleaseLedger();

    const base = await inTransaction((transaction) => (
      authority.readCurrentReleasePackageAuthorityBase(
        transaction,
        ids.packageRecord,
      )
    ));
    const target = await inTransaction((transaction) => (
      authority.readCurrentPackageAvailabilityTarget(
        transaction,
        ids.packageRecord,
      )
    ));

    expect(base).toMatchObject({
      package: {
        packageRecordId: ids.packageRecord,
        packageId,
        publisher: {
          publisherId,
          currentDisplayName: 'Current Publisher',
          currentAvatarUrl: 'https://cdn.discordapp.com/avatars/123/abcdef.webp?size=128',
        },
      },
      availability: 'available',
      availabilityRevision: 2,
      publisherAuthority: {
        type: 'mod',
        publisher: {
          publisherId,
          publicProjectionRevision: 1,
          publicProjectionChangedAt: publisherChangedAt,
        },
      },
      releases: [{
        version,
        availability: 'yanked',
        artifact: {
          sha256: artifactSha256,
          byteLength: 1_024,
          mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
        },
      }],
    });
    expect(base.releases[0]?.artifact).not.toHaveProperty('pathname');
    expect(target).toMatchObject({
      sourceChangedAt: packageRestoredAt,
      source: {
        kind: 'package_restored',
        packageRecordId: ids.packageRecord,
        availabilityRevision: 2,
        availabilityUpdatedAt: packageRestoredAt,
        package: {
          packageId,
          availability: 'available',
          publisher: {
            publisherId,
            currentDisplayName: 'Current Publisher',
          currentAvatarUrl: 'https://cdn.discordapp.com/avatars/123/abcdef.webp?size=128',
          },
          releases: [{ version, availability: 'yanked' }],
        },
      },
    });
  });

  it('fails closed when the successful request has no published snapshot', async () => {
    await seedSuccessfulReleaseLedger();
    await withReplicaRole(async () => {
      await testDatabase.database.query(`
        delete from workshop_registry_snapshots where snapshot_id = $1
      `, [ids.snapshot]);
    });

    await expect(inTransaction((transaction) => (
      authority.readCurrentPackageAvailabilityTarget(
        transaction,
        ids.packageRecord,
      )
    ))).rejects.toMatchObject({ code: 'data_integrity' });
  });

  it('fails closed when succeeded request history is ambiguous', async () => {
    await seedSuccessfulReleaseLedger();
    await withReplicaRole(async () => {
      await testDatabase.database.query(`
        insert into workshop_registry_publication_requests (
          request_id, environment, trust_domain, kind, idempotency_key,
          package_record_id, release_publication_id, planned_release_id,
          source_availability_revision, source_changed_at, source_envelope,
          source_hash, status, allocated_generation, completed_at
        ) values (
          $1, 'preview', 'preview', 'release_published', $2, $3, $4, $5,
          0, $6, $7::jsonb, $8, 'succeeded', 2, $9
        )
      `, [
        ids.ambiguousRequest,
        `release-duplicate:${ids.publication}`,
        ids.packageRecord,
        ids.publication,
        ids.release,
        publishedAt,
        JSON.stringify(releaseSourceEnvelope),
        releaseSourceHash,
        '2026-07-20T01:31:00.000Z',
      ]);
    });

    await expect(inTransaction((transaction) => (
      authority.readCurrentReleasePackageAuthorityBase(
        transaction,
        ids.packageRecord,
      )
    ))).rejects.toMatchObject({ code: 'data_integrity' });
  });

  it('fails closed when the ReleaseDocument object is not verified', async () => {
    await seedSuccessfulReleaseLedger();
    await withReplicaRole(async () => {
      await testDatabase.database.query(`
        update workshop_registry_objects
        set status = 'written', verified_at = null
        where object_id = $1
      `, [ids.releaseDocument]);
    });

    await expect(inTransaction((transaction) => (
      authority.readCurrentReleasePackageAuthorityBase(
        transaction,
        ids.packageRecord,
      )
    ))).rejects.toMatchObject({ code: 'data_integrity' });
  });

  it('fails closed when the verified ReleaseDocument ledger diverges', async () => {
    await seedSuccessfulReleaseLedger();
    await withReplicaRole(async () => {
      await testDatabase.database.query(`
        update workshop_registry_objects
        set representation_sha256 = $2
        where object_id = $1
      `, [ids.releaseDocument, 'f'.repeat(64)]);
    });

    await expect(inTransaction((transaction) => (
      authority.readCurrentReleasePackageAuthorityBase(
        transaction,
        ids.packageRecord,
      )
    ))).rejects.toMatchObject({ code: 'data_integrity' });
  });

  it('fails closed when persisted release tags diverge from the frozen source', async () => {
    await seedSuccessfulReleaseLedger();
    await withReplicaRole(async () => {
      await testDatabase.database.query(`
        update workshop_package_releases
        set tags = array['visual']::text[]
        where release_id = $1
      `, [ids.release]);
    });

    await expect(inTransaction((transaction) => (
      authority.readCurrentReleasePackageAuthorityBase(
        transaction,
        ids.packageRecord,
      )
    ))).rejects.toMatchObject({ code: 'data_integrity' });
  });

  it('fails closed when private artifact storage metadata is not canonical', async () => {
    await seedSuccessfulReleaseLedger();
    await withReplicaRole(async () => {
      await testDatabase.database.query(`
        update workshop_release_publication_objects
        set content_type = $2
        where object_id = $1
      `, [ids.artifactObject, DYMOD_ARTIFACT_MEDIA_TYPE]);
    });

    await expect(inTransaction((transaction) => (
      authority.readCurrentReleasePackageAuthorityBase(
        transaction,
        ids.packageRecord,
      )
    ))).rejects.toMatchObject({ code: 'data_integrity' });
  });

  it('accepts the ownerless authority shape of a published DLC', async () => {
    await seedSuccessfulReleaseLedger();
    const dlcPackageId = 'dlc:daoyuan.authority_fixture';
    await withReplicaRole(async () => {
      await testDatabase.database.query(`
        update workshop_packages
        set type = 'dlc', owner_profile_id = null, publisher_id = null
        where package_record_id = $1
      `, [ids.packageRecord]);
    });

    await expect(inTransaction((transaction) => (
      authority.readCurrentReleaseAvailabilityTarget(transaction, {
        packageRecordId: ids.packageRecord,
        releaseId: ids.release,
      })
    ))).resolves.toMatchObject({
      packageRecordId: ids.packageRecord,
      source: {
        kind: 'release_yanked',
        packageId: dlcPackageId,
        releaseId: ids.release,
      },
    });
  });
});
