import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import type { RegistryAvailablePackageReleaseV6 } from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import {
  inRowCountedTransaction,
  type ReturnedRowsEntry,
} from '@daoyuan/database/testing/workshop/query-log';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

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

/** The second release's own ledger rows, distinct in every unique column. */
const nextIds = {
  publication: '019b1022-8a8e-7a86-96e8-3d458ac37117',
  release: '019b1022-8a8e-7a86-96e8-3d458ac37118',
  request: '019b1022-8a8e-7a86-96e8-3d458ac37119',
  releaseDocument: '019b1022-8a8e-7a86-96e8-3d458ac37120',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac37121',
  indexObject: '019b1022-8a8e-7a86-96e8-3d458ac37122',
  build: '019b1022-8a8e-7a86-96e8-3d458ac37123',
  approval: '019b1022-8a8e-7a86-96e8-3d458ac37124',
  artifactObject: '019b1022-8a8e-7a86-96e8-3d458ac37125',
} as const;

/** A planned release ID below the first release's, though published after it. */
const earlierPlannedReleaseId = '019b1022-8a8e-7a86-96e8-3d458ac37100';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.authority_fixture`;
const version = '1.0.0';
const nextVersion = '1.1.0';
const publishedAt = '2026-07-20T01:00:00.000Z';
const yankedAt = '2026-07-20T02:00:00.000Z';
// 1.1.0 is prepared while 1.0.0 is yanked, so its target freezes that yank.
const nextPublishedAt = '2026-07-20T02:15:00.000Z';
const publisherChangedAt = '2026-07-20T02:30:00.000Z';
const packageRestoredAt = '2026-07-20T03:00:00.000Z';
const releaseDocumentSha256 = 'b'.repeat(64);
const artifactSha256 = 'c'.repeat(64);
const indexSha256 = 'd'.repeat(64);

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
  contentVersion: 1,
  counts: {
    openingPresets: 0,
    dependencies: 1,
    conflicts: 0,
    worldbookEntries: 1,
    characterEntries: 0,
    regexEntries: 0,
    scriptEntries: 0,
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

const nextRelease = {
  ...frozenRelease,
  version: nextVersion,
  publishedAt: nextPublishedAt,
  releaseDocument: {
    ...frozenRelease.releaseDocument,
    pathname:
      `packages/${ids.packageRecord}/releases/${nextVersion}/release-document.json`,
    sha256: '7'.repeat(64),
  },
  artifact: { ...frozenRelease.artifact, sha256: '8'.repeat(64) },
} as const;

type PublishedReleaseIds = Readonly<Record<
  | 'publication'
  | 'release'
  | 'request'
  | 'releaseDocument'
  | 'snapshot'
  | 'indexObject'
  | 'build'
  | 'approval'
  | 'artifactObject',
  string
>>;

function canonicalSha256(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

/** A current release source whose target carries `history` after the release. */
function releaseSource(
  releaseIds: PublishedReleaseIds,
  release: RegistryAvailablePackageReleaseV6,
  history: readonly RegistryAvailablePackageReleaseV6[],
): unknown {
  return registrySnapshotPublicationSourceCodec.encode({
    kind: 'release_published',
    releasePublicationId: releaseIds.publication,
    plannedReleaseId: releaseIds.release,
    package: {
      packageRecordId: ids.packageRecord,
      packageId,
      type: 'mod',
      publisher: frozenPublisher,
    },
    release,
    targetPackage: {
      packageId,
      type: 'mod',
      availability: 'available',
      publisher: frozenPublisher,
      releases: [release, ...history],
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
}

/** Source v1 counts predate opening presets, script entries and content versions. */
const countsJsonV1 = '{"dependencies":1,"conflicts":0,"worldbookEntries":1,"characterEntries":0,"regexEntries":0,"styles":0,"assets":0}';
/** Source v3 counts add opening presets, still before script entries. */
const countsJsonV3 = '{"openingPresets":0,"dependencies":1,"conflicts":0,"worldbookEntries":1,"characterEntries":0,"regexEntries":0,"styles":0,"assets":0}';

/** A release as the source v1 and v3 writers froze it, with no content version. */
function historicalReleaseJson(
  release: RegistryAvailablePackageReleaseV6,
  availability: 'available' | 'yanked',
  countsJson: string,
): string {
  return `{"version":"${release.version}","availability":"${availability}","displayName":"${release.displayName}","summary":"${release.summary}","tags":["utility"],"publishedAt":"${release.publishedAt}","counts":${countsJson},"dependencies":{"daoyuan.core":">=5.2.0 <6.0.0"},"conflicts":{},"thumbnail":null,"releaseDocument":{"pathname":"${release.releaseDocument.pathname}","sha256":"${release.releaseDocument.sha256}","byteLength":256,"mediaType":"application/json"},"artifact":{"sha256":"${release.artifact.sha256}","byteLength":1024,"mediaType":"application/vnd.daoyuan.dymod+zip"}}`;
}

/** A source v1 or v3 release envelope; `releases` starts with its own release. */
function historicalReleaseSource(
  schemaVersion: 1 | 3,
  releaseIds: PublishedReleaseIds,
  releases: readonly [string, ...string[]],
): unknown {
  const publisherJson = `{"publisherId":"${publisherId}","currentDisplayName":"Original Publisher","currentAvatarUrl":null}`;
  return JSON.parse(`{"schemaVersion":${schemaVersion},"data":{"kind":"release_published","releasePublicationId":"${releaseIds.publication}","plannedReleaseId":"${releaseIds.release}","package":{"packageRecordId":"${ids.packageRecord}","packageId":"${packageId}","type":"mod","publisher":${publisherJson}},"release":${releases[0]},"targetPackage":{"packageId":"${packageId}","type":"mod","availability":"available","publisher":${publisherJson},"releases":[${releases.join(',')}]},"publisherAuthority":{"type":"mod","publisher":{"publisherId":"${publisherId}","publicProjectionRevision":0,"publicProjectionChangedAt":"${publishedAt}"}}}}`);
}

const releaseSourceEnvelope = releaseSource(ids, frozenRelease, []);
const releaseSourceHash = canonicalSha256(releaseSourceEnvelope);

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

type PublishedReleaseFixture = Readonly<{
  ids: PublishedReleaseIds;
  /** The frozen facts its rows record. */
  release: RegistryAvailablePackageReleaseV6;
  yankedAt: string | null;
  generation: number;
  sourceEnvelope: unknown;
}>;

const firstPublishedRelease: PublishedReleaseFixture = {
  ids,
  release: frozenRelease,
  yankedAt,
  generation: 1,
  sourceEnvelope: releaseSourceEnvelope,
};

/** 1.1.0 at generation 2; by default its source carries the yanked 1.0.0. */
function nextPublishedRelease(
  sourceEnvelope = releaseSource(nextIds, nextRelease, [
    { ...frozenRelease, availability: 'yanked' },
  ]),
): PublishedReleaseFixture {
  return {
    ids: nextIds,
    release: nextRelease,
    yankedAt: null,
    generation: 2,
    sourceEnvelope,
  };
}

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

function readAuthorityBase() {
  return inTransaction((transaction) => (
    authority.readCurrentReleasePackageAuthorityBase(
      transaction,
      ids.packageRecord,
    )
  ));
}

/** Request rows whose source envelope a statement transferred. */
function requestSourceRowsRead(entries: readonly ReturnedRowsEntry[]): number {
  return entries
    .filter(({ query }) => (
      query.startsWith('select ')
      && query.includes('"workshop_registry_publication_requests"')
      && query.includes('"source_envelope"')
    ))
    .reduce((total, { rowCount }) => total + rowCount, 0);
}

async function seedPackageAuthority(): Promise<void> {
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
}

/**
 * One succeeded release: its artifact object, release row, request,
 * ReleaseDocument object and published snapshot.
 */
async function seedPublishedRelease({
  ids: releaseIds,
  release,
  yankedAt: releaseYankedAt,
  generation,
  sourceEnvelope,
}: PublishedReleaseFixture): Promise<void> {
  const minutesAfterPublication = (minutes: number) => new Date(
    Date.parse(release.publishedAt) + minutes * 60_000,
  ).toISOString();
  const artifactPathname =
    `packages/${ids.packageRecord}/releases/${release.version}/artifact.dymod`;
  const sourceHash = canonicalSha256(sourceEnvelope);
  const descriptor = { ...descriptorEnvelope, generation: String(generation) };
  await testDatabase.database.query(`
    insert into workshop_release_publication_objects (
      object_id, release_publication_id, ordinal, build_plan_hash,
      object_inventory_hash, package_record_id, version, kind, environment,
      store, store_identity, public_origin, pathname, sha256, byte_length,
      mime_type, status, url, download_url, etag, content_type,
      updated_by_attempt_id,
      written_at, verified_at
    ) values (
      $1, $2, 0, $3, $4, $5, $6, 'artifact', 'preview', 'private',
      'workshop-preview-blob-private', 'https://preview.example', $7, $8, $9,
      $11, 'verified', $10, null,
      'artifact-etag', $11, $12,
      statement_timestamp(), statement_timestamp()
    )
  `, [
    releaseIds.artifactObject,
    releaseIds.publication,
    '5'.repeat(64),
    '6'.repeat(64),
    ids.packageRecord,
    release.version,
    artifactPathname,
    release.artifact.sha256,
    release.artifact.byteLength,
    `https://account.r2.cloudflarestorage.com/daoyuan-workshop-preview-private/${artifactPathname}`,
    DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
    releaseIds.approval,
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
      $12, $13, $14, $15, $16
    )
  `, [
    releaseIds.release,
    releaseIds.publication,
    releaseIds.build,
    ids.packageRecord,
    '4'.repeat(64),
    release.version,
    release.displayName,
    release.summary,
    release.tags,
    '9'.repeat(64),
    releaseIds.artifactObject,
    release.publishedAt,
    releaseYankedAt,
    releaseYankedAt === null ? null : ids.profile,
    releaseYankedAt === null ? 0 : 1,
    releaseYankedAt ?? release.publishedAt,
  ]);
  await testDatabase.database.query(`
    insert into workshop_registry_publication_requests (
      request_id, environment, trust_domain, kind, idempotency_key,
      package_record_id, release_publication_id, planned_release_id,
      source_availability_revision, source_changed_at, source_envelope,
      source_hash, status, allocated_generation, completed_at
    ) values (
      $1, 'preview', 'preview', 'release_published', $2, $3, $4, $5,
      0, $6, $7::jsonb, $8, 'succeeded', $9, $10
    )
  `, [
    releaseIds.request,
    `release:${releaseIds.publication}`,
    ids.packageRecord,
    releaseIds.publication,
    releaseIds.release,
    release.publishedAt,
    JSON.stringify(sourceEnvelope),
    sourceHash,
    generation,
    minutesAfterPublication(30),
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
      'release_document', $2, $3, $4, $5, $6, $5, $6,
      'application/json', 'verified', $7, 'document-etag', $8, $8
    )
  `, [
    releaseIds.releaseDocument,
    releaseIds.publication,
    releaseIds.release,
    release.releaseDocument.pathname,
    release.releaseDocument.sha256,
    release.releaseDocument.byteLength,
    `https://preview.example/${release.releaseDocument.pathname}`,
    minutesAfterPublication(20),
  ]);
  await testDatabase.database.query(`
    insert into workshop_registry_snapshots (
      snapshot_id, request_id, environment, trust_domain, generation,
      source_hash, index_object_id, status, descriptor_envelope, descriptor_hash,
      published_pointer_etag, objects_verified_at, published_at, recorded_at,
      updated_at
    ) values (
      $1, $2, 'preview', 'preview', $3, $4, $5,
      'published', $6::jsonb, $7, 'current-etag', $8, $8, $9, $8
    )
  `, [
    releaseIds.snapshot,
    releaseIds.request,
    generation,
    sourceHash,
    releaseIds.indexObject,
    JSON.stringify(descriptor),
    canonicalSha256(descriptor),
    minutesAfterPublication(30),
    minutesAfterPublication(10),
  ]);
}

/** Seeds one package whose releases published in the given generation order. */
async function seedSuccessfulReleaseLedger(
  releases: readonly [PublishedReleaseFixture, ...PublishedReleaseFixture[]] = [
    firstPublishedRelease,
  ],
): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await seedPackageAuthority();
    for (const release of releases) await seedPublishedRelease(release);
    await testDatabase.database.query(`
      insert into workshop_registry_heads (trust_domain, snapshot_id, revision)
      values ('preview', $1, 0)
    `, [releases[releases.length - 1]!.ids.snapshot]);
  });
}

/** Replaces one member of a stored source and keeps its stored hash. */
async function rewriteStoredSource(
  requestId: string,
  path: string,
  value: string,
): Promise<void> {
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      update workshop_registry_publication_requests
      set source_envelope = jsonb_set(source_envelope, $2::text[], $3::jsonb)
      where request_id = $1
    `, [requestId, path, value]);
  });
}

/** Breaks a stored source so it neither decodes nor matches its stored hash. */
function breakStoredSource(requestId: string): Promise<void> {
  return rewriteStoredSource(requestId, '{data,targetPackage}', 'null');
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
    await withReplicaFixtureWrites(testDatabase.database, async () => {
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
    await withReplicaFixtureWrites(testDatabase.database, async () => {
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

  it.each([
    {
      corruption: 'unverified ReleaseDocument',
      query: `update workshop_registry_objects set status = 'written', verified_at = null
        where object_id = $1`,
      params: [ids.releaseDocument],
    },
    {
      corruption: 'divergent ReleaseDocument representation hash',
      query: `update workshop_registry_objects set representation_sha256 = $2
        where object_id = $1`,
      params: [ids.releaseDocument, 'f'.repeat(64)],
    },
    {
      corruption: 'release tags outside the frozen source',
      query: `update workshop_package_releases set tags = array['visual']::text[]
        where release_id = $1`,
      params: [ids.release],
    },
    {
      corruption: 'noncanonical private artifact content type',
      query: `update workshop_release_publication_objects set content_type = $2
        where object_id = $1`,
      params: [ids.artifactObject, DYMOD_ARTIFACT_MEDIA_TYPE],
    },
  ])('fails authority closed for $corruption', async ({ query, params }) => {
    await seedSuccessfulReleaseLedger();
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(query, params);
    });
    await expect(inTransaction((transaction) => (
      authority.readCurrentReleasePackageAuthorityBase(transaction, ids.packageRecord)
    ))).rejects.toMatchObject({ code: 'data_integrity' });
  });

  it('projects every release of a multi-release package', async () => {
    await seedSuccessfulReleaseLedger([
      firstPublishedRelease,
      nextPublishedRelease(),
    ]);

    const base = await readAuthorityBase();
    const target = await inTransaction((transaction) => (
      authority.readCurrentPackageAvailabilityTarget(
        transaction,
        ids.packageRecord,
      )
    ));

    expect(base.releases).toMatchObject([
      { version: nextVersion, availability: 'available' },
      { version, availability: 'yanked', counts: { dependencies: 1 } },
    ]);
    expect(target).toMatchObject({
      source: {
        kind: 'package_restored',
        package: { releases: [{ version: nextVersion }, { version }] },
      },
    });
  });

  it.each([
    { schemaVersion: 1 as const, countsJson: countsJsonV1 },
    { schemaVersion: 3 as const, countsJson: countsJsonV3 },
  ])('projects carried releases from a frozen v$schemaVersion newest source', async ({
    schemaVersion,
    countsJson,
  }) => {
    await seedSuccessfulReleaseLedger([
      {
        ...firstPublishedRelease,
        sourceEnvelope: historicalReleaseSource(schemaVersion, ids, [
          historicalReleaseJson(frozenRelease, 'available', countsJson),
        ]),
      },
      nextPublishedRelease(historicalReleaseSource(schemaVersion, nextIds, [
        historicalReleaseJson(nextRelease, 'available', countsJson),
        historicalReleaseJson(frozenRelease, 'yanked', countsJson),
      ])),
    ]);
    // Only the carried historical copy can project 1.0.0.
    await breakStoredSource(ids.request);

    // Historical releases are entry-content 1 with zero preset and script counts.
    const normalized = {
      contentVersion: 1,
      counts: { openingPresets: 0, scriptEntries: 0, dependencies: 1 },
    };
    await expect(readAuthorityBase()).resolves.toMatchObject({
      releases: [
        { version: nextVersion, ...normalized },
        { version, availability: 'yanked', ...normalized },
      ],
    });
  });

  it.each([
    { planning: 'follows publication order', releaseIds: nextIds },
    {
      planning: 'precedes the earlier release',
      releaseIds: { ...nextIds, release: earlierPlannedReleaseId },
    },
  ])('rebuilds carried releases without reading their own sources when the newest release ID $planning', async ({
    releaseIds,
  }) => {
    await seedSuccessfulReleaseLedger([
      firstPublishedRelease,
      {
        ...nextPublishedRelease(releaseSource(releaseIds, nextRelease, [
          { ...frozenRelease, availability: 'yanked' },
        ])),
        ids: releaseIds,
      },
    ]);
    await breakStoredSource(ids.request);
    const statements: ReturnedRowsEntry[] = [];

    const base = await inRowCountedTransaction(
      testDatabase.database,
      statements,
      (transaction) => authority.readCurrentReleasePackageAuthorityBase(
        transaction,
        ids.packageRecord,
      ),
    );

    expect(base).toMatchObject({
      releases: [{ version: nextVersion }, { version, availability: 'yanked' }],
    });
    // Only the newest source crosses the wire; the carried one's stays put.
    expect(requestSourceRowsRead(statements)).toBe(1);
  });

  it.each([
    { carried: 'available' as const, rowYankedAt: yankedAt, availability: 'yanked' },
    { carried: 'yanked' as const, rowYankedAt: null, availability: 'available' },
  ])('takes a carried $carried release\'s availability from its row', async ({
    carried,
    rowYankedAt,
    availability,
  }) => {
    await seedSuccessfulReleaseLedger([
      { ...firstPublishedRelease, yankedAt: rowYankedAt },
      nextPublishedRelease(releaseSource(nextIds, nextRelease, [
        { ...frozenRelease, availability: carried },
      ])),
    ]);
    // Only the carried copy can project 1.0.0.
    await breakStoredSource(ids.request);

    await expect(readAuthorityBase()).resolves.toMatchObject({
      releases: [{ version: nextVersion }, { version, availability }],
    });
  });

  it('fails closed when the newest release source is outside its stored hash', async () => {
    await seedSuccessfulReleaseLedger([
      firstPublishedRelease,
      nextPublishedRelease(),
    ]);
    // The carried copy still decodes and no row checks its counts, so only
    // the stored source hash rejects it.
    await rewriteStoredSource(
      nextIds.request,
      '{data,targetPackage,releases,1,counts,assets}',
      '1',
    );

    await expect(readAuthorityBase()).rejects.toMatchObject({
      code: 'data_integrity',
    });
  });

  it('reads a release from its own source when the newest source does not carry it', async () => {
    await seedSuccessfulReleaseLedger([
      firstPublishedRelease,
      nextPublishedRelease(releaseSource(nextIds, nextRelease, [])),
    ]);

    await expect(readAuthorityBase()).resolves.toMatchObject({
      releases: [
        { version: nextVersion, availability: 'available' },
        { version, availability: 'yanked', displayName: frozenRelease.displayName },
      ],
    });
  });

  it.each([
    { corruption: 'no longer decodes', path: '{data,targetPackage}', value: 'null' },
    {
      // It still decodes and no row checks the frozen publisher revision, so
      // only the stored source hash rejects it.
      corruption: 'decodes outside its stored hash',
      path: '{data,publisherAuthority,publisher,publicProjectionRevision}',
      value: '5',
    },
  ])('fails closed when an uncarried release\'s own source $corruption', async ({
    path,
    value,
  }) => {
    await seedSuccessfulReleaseLedger([
      firstPublishedRelease,
      nextPublishedRelease(releaseSource(nextIds, nextRelease, [])),
    ]);
    await rewriteStoredSource(ids.request, path, value);

    await expect(readAuthorityBase()).rejects.toMatchObject({
      code: 'data_integrity',
    });
  });

  it('fails closed when a carried release diverges from its release row', async () => {
    await seedSuccessfulReleaseLedger([
      firstPublishedRelease,
      nextPublishedRelease(releaseSource(nextIds, nextRelease, [
        { ...frozenRelease, availability: 'yanked', displayName: 'Renamed Fixture' },
      ])),
    ]);

    await expect(readAuthorityBase()).rejects.toMatchObject({
      code: 'data_integrity',
    });
  });

  it('accepts the ownerless authority shape of a published DLC', async () => {
    await seedSuccessfulReleaseLedger();
    const dlcPackageId = 'dlc:daoyuan.authority_fixture';
    await withReplicaFixtureWrites(testDatabase.database, async () => {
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
