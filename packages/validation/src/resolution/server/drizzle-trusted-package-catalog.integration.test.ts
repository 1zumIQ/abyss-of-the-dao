import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
} from '@daoyuan/domain/dymod/build-profile';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/domain/submission/published-authoring-snapshot';
import {
  packageReleaseCodec,
  publicationBuildCodec,
  type PackageReleasePrivateData,
} from '@daoyuan/publication/domain';
import {
  publicationBuildPlanCodec,
  type FrozenPublicationPlanV1,
} from '@daoyuan/publication/domain/build-plan';
import {
  releaseArtifactPathname,
} from '@daoyuan/publication/domain/shared';
import { submissionContentCodec } from '@daoyuan/domain/submission/content';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { WorkshopTrustedPackageCatalogIntegrityError } from '@daoyuan/validation/resolution/server/trusted-package-catalog';
import { createDrizzleWorkshopValidationCatalogPort } from '@daoyuan/validation/server/drizzle-catalog';
import { encodeValidationSnapshot } from '@daoyuan/validation/server/canonical';
import { validationSnapshotCodec } from '@daoyuan/domain/submission/validation-snapshot';
import { createValidStoredValidationSnapshot } from '@daoyuan/domain/submission/testing/validation-fixtures';
import { inLoggedTransaction, type QueryLogEntry } from '@daoyuan/database/testing/workshop/query-log';
import { freezeWorkshopMigrationLineage } from '@daoyuan/database/tooling/workshop/current-lineage-verifier';
import { workshopMigrationsFolder } from '@daoyuan/database/tooling/workshop/migration-contract';
import { createWorkshopCatalogManifest, readWorkshopCatalog } from '@daoyuan/database/tooling/workshop/database-catalog';
import { workshopDatabaseCatalogManifestSha256 } from '@daoyuan/database/tooling/workshop/deployment-compatibility';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

// Each PGlite database is its own catalog cache scope; in production the
// provider derives the namespace from its database binding.
const testCacheNamespace = (
  environment: Readonly<Record<string, string | undefined>>,
) => environment.WORKSHOP_TEST_DATABASE_NAMESPACE!;

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const profileId = '01890d57-02d8-7cc1-98a1-123456789a00';
const publishedAt = '2026-07-19T00:12:00.000Z';
const builtAt = '2026-07-19T00:11:00.000Z';
const frozenAt = '2026-07-19T00:00:00.000Z';
const publicOrigin = 'https://workshop-assets.example';

const records = {
  available: '01890d57-02d8-7cc1-98a1-123456789a01',
  deleted: '01890d57-02d8-7cc1-98a1-123456789a02',
  unpublished: '01890d57-02d8-7cc1-98a1-123456789a03',
} as const;

function uuid(suffix: number): string {
  return `01890d57-02d8-7cc1-98a1-${suffix.toString(16).padStart(12, '0')}`;
}

function canonicalJson(value: unknown): string {
  return canonicalizeJson(value);
}

function canonicalHash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

function packageId(slug: string): `mod:${string}` {
  return `mod:${publisherId}.${slug}`;
}

function worldbook() {
  return {
    ...createDymodTestWorldbook(),
    comment: 'Catalog fixture',
  };
}

function createRelease(input: Readonly<{
  sequence: number;
  packageRecordId: string;
  slug: string;
  version: string;
}>): PackageReleasePrivateData {
  const id = (offset: number) => uuid(input.sequence * 32 + offset);
  const resolvedPackageId = packageId(input.slug);
  const entryUuid = id(11);
  const entryId = `entry_${entryUuid}`;
  const archivePath = `worldbooks/${entryId}.json`;
  const packageIdentity = {
    type: 'mod' as const,
    id: resolvedPackageId,
    name: `${publisherId}.${input.slug}`,
    version: input.version,
    displayName: input.slug,
    publisherId,
  };
  const dependencies = { 'daoyuan.core': '^5.2.0' };
  const content = submissionContentCodec.encode({
    contentVersion: dymodTestContentVersion,
    package: packageIdentity,
    summary: `A ${input.slug} package`,
    tags: ['utility'],
    dependencies,
    conflicts: {},
    entries: {
      [entryId]: {
        type: 'worldbook',
        operation: 'add',
        content: { displayName: input.slug, worldbook: worldbook(), images: [] },
      },
    },
    openingPresets: {},
    ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] },
    readme: `# ${input.slug}\n`,
    styles: {},
    assets: {},
  });
  const releasePublicationId = id(1);
  const releaseId = id(2);
  const sourceLineage = {
    releasePublicationId,
    approvalDecisionId: id(3),
    submissionId: id(4),
    packageRecordId: input.packageRecordId,
    workItemId: id(5),
    snapshotId: id(6),
    snapshotHash: '1'.repeat(64),
    validationRunId: id(7),
    rulesetVersion: 'workshop-ruleset-v1',
    reportHash: '3'.repeat(64),
    contentHash: '4'.repeat(64),
    packageId: resolvedPackageId,
    version: input.version,
    baseReleaseId: null,
  };
  const approvalCatalog = {
    schemaVersion: 1 as const,
    data: { cardManifests: [], packages: [] },
  };
  const planData: FrozenPublicationPlanV1 = {
    configuration: 'configured',
    plannedReleaseId: releaseId,
    sourceLineage,
    environment: 'preview',
    trustDomain: 'preview',
    keyId: 'workshop-preview-2026-01',
    buildProfile: {
      contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
      archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
    },
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin,
    approvalCatalog,
    approvalCatalogHash: canonicalHash(approvalCatalog),
    frozenAt,
  };
  const buildPlan = publicationBuildPlanCodec.encode(planData);
  const artifactPathname = releaseArtifactPathname(
    input.packageRecordId,
    input.version,
  );
  const manifest = {
    schemaVersion: 2 as const,
    payload: {
      package: packageIdentity,
      dependencies,
      conflicts: {},
      entries: {
        [entryId]: {
          type: 'worldbook' as const,
          path: archivePath,
          defaultEnabled: true,
        },
      },
      openingPresets: {},
    ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [], openingPresetOrder: [] },
      files: [{
        path: 'README.md',
        sha256: '5'.repeat(64),
        byteLength: 32,
      }, {
        path: archivePath,
        sha256: '8'.repeat(64),
        byteLength: 512,
      }],
      assets: {},
      blobs: [],
    },
    signature: {
      algorithm: 'Ed25519' as const,
      keyId: 'workshop-preview-2026-01',
      value: 'A'.repeat(86),
    },
  };
  const manifestHash = canonicalHash(manifest);
  const artifactSha256 = String(input.sequence).repeat(64).slice(0, 64);
  const artifactObjectId = id(8);
  const build = publicationBuildCodec.encode({
    buildId: id(9),
    releasePublicationId,
    buildPlan,
    buildPlanHash: canonicalHash(buildPlan),
    buildProfileHash: '6'.repeat(64),
    objectInventoryHash: '7'.repeat(64),
    artifactObjectId,
    assetObjectIds: [],
    signedManifest: {
      manifest,
      sha256: manifestHash,
      byteLength: Buffer.byteLength(canonicalJson(manifest), 'utf8'),
      signature: {
        algorithm: 'Ed25519',
        keyId: 'workshop-preview-2026-01',
        trustDomain: 'preview',
      },
    },
    artifact: { sha256: artifactSha256, byteLength: 4_096 },
    verification: 'hostile_reader_verified',
    builtAt,
  });
  const authoringSnapshot = packageReleaseAuthoringSnapshotCodec.encode({
    releaseId,
    packageRecordId: input.packageRecordId,
    packageId: resolvedPackageId,
    version: input.version,
    sourceSubmissionId: sourceLineage.submissionId,
    sourceContentHash: sourceLineage.contentHash,
    environment: 'preview',
    content,
  });
  return packageReleaseCodec.encode({
    contentVersion: dymodTestContentVersion,
    releaseId,
    releasePublicationId,
    sourceLineage,
    environment: 'preview',
    build,
    authoringSnapshot,
    authoringSnapshotHash: canonicalHash(authoringSnapshot),
    relations: [{
      relationKind: 'dependency',
      targetKind: 'component',
      targetId: 'daoyuan.core',
      targetPackageRecordId: null,
      versionRange: '^5.2.0',
    }],
    entries: [{
      entryId,
      kind: 'worldbook',
      operation: 'add',
      orderGroup: 'worldbook',
      ordinal: 0,
      archivePath,
      defaultEnabled: true,
      contentHash: '8'.repeat(64),
      byteLength: 512,
    }],
    artifact: {
      access: 'private',
      objectId: artifactObjectId,
      storeIdentity: 'workshop-preview-blob-private',
      pathname: artifactPathname,
      etag: `etag-${input.slug}`,
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
      sha256: artifactSha256,
      byteLength: 4_096,
    },
    assets: [],
    publishedAt,
  }).data;
}

let testDatabase: WorkshopPGliteTestDatabase;
let availableRelease: PackageReleasePrivateData;
let deletedRelease: PackageReleasePrivateData;
let catalogEnvironment: Readonly<Record<string, string>>;

async function insertRelease(release: PackageReleasePrivateData): Promise<void> {
  const lineage = release.sourceLineage;
  const build = release.build.data;
  const manifest = build.signedManifest;
  await testDatabase.database.query(`
    insert into workshop_release_publication_objects (
      object_id, release_publication_id, ordinal, build_plan_hash,
      object_inventory_hash, package_record_id, version, kind, environment,
      store, store_identity, public_origin, pathname, sha256, byte_length,
      mime_type, status, url, download_url, etag, content_type,
      updated_by_attempt_id, created_at, written_at, verified_at, updated_at
    ) values (
      $1, $2, 0, $3, $4, $5, $6, 'artifact', $7, 'private', $8, $9,
      $10, $11, $12, $13, 'verified', $14, null, $15, $13,
      $16, $17, $17, $17, $17
    )
  `, [
    release.artifact.objectId,
    release.releasePublicationId,
    build.buildPlanHash,
    build.objectInventoryHash,
    lineage.packageRecordId,
    lineage.version,
    release.environment,
    release.artifact.storeIdentity,
    publicOrigin,
    release.artifact.pathname,
    release.artifact.sha256,
    release.artifact.byteLength,
    release.artifact.contentType,
    `https://private-workshop-store.example/${release.artifact.pathname}`,
    release.artifact.etag,
    lineage.approvalDecisionId,
    builtAt,
  ]);
  await testDatabase.database.query(`
    insert into workshop_publication_builds (
      build_id, release_publication_id, planned_release_id, attempt_id,
      artifact_object_id, build_plan_hash,
      build_profile_hash, object_inventory_hash, build_envelope, build_hash,
      built_at, created_at
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12
    )
  `, [
    build.buildId,
    release.releasePublicationId,
    release.releaseId,
    lineage.approvalDecisionId,
    release.artifact.objectId,
    build.buildPlanHash,
    build.buildProfileHash,
    build.objectInventoryHash,
    JSON.stringify(release.build),
    canonicalHash(release.build),
    builtAt,
    frozenAt,
  ]);
  await testDatabase.database.query(`
    insert into workshop_package_releases (
      release_id, release_publication_id, build_id, package_record_id,
      content_hash, version, display_name, summary, tags, base_release_id,
      environment, manifest_envelope, manifest_hash, manifest_byte_length,
      signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
      published_at
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10, $11, $12::jsonb, $13,
      $14, $15, $16, $17, $18, $19
    )
  `, [
    release.releaseId,
    release.releasePublicationId,
    build.buildId,
    lineage.packageRecordId,
    lineage.contentHash,
    lineage.version,
    release.authoringSnapshot.data.content.data.package.displayName,
    release.authoringSnapshot.data.content.data.summary,
    release.authoringSnapshot.data.content.data.tags,
    lineage.baseReleaseId,
    release.environment,
    JSON.stringify(manifest.manifest),
    manifest.sha256,
    manifest.byteLength,
    manifest.signature.algorithm,
    manifest.signature.keyId,
    manifest.signature.trustDomain,
    release.artifact.objectId,
    release.publishedAt,
  ]);
  await testDatabase.database.query(`
    insert into workshop_package_release_authoring_snapshots (
      release_id, source_submission_id, source_content_hash,
      snapshot_envelope, snapshot_hash
    ) values ($1, $2, $3, $4::jsonb, $5)
  `, [
    release.releaseId,
    lineage.submissionId,
    lineage.contentHash,
    JSON.stringify(release.authoringSnapshot),
    release.authoringSnapshotHash,
  ]);
  for (const relation of release.relations) {
    await testDatabase.database.query(`
      insert into workshop_package_release_relations (
        release_id, package_record_id, relation_kind, target_kind, target_id,
        target_package_record_id, version_range
      ) values ($1, $2, $3, $4, $5, $6, $7)
    `, [
      release.releaseId,
      lineage.packageRecordId,
      relation.relationKind,
      relation.targetKind,
      relation.targetId,
      relation.targetPackageRecordId,
      relation.versionRange,
    ]);
  }
  for (const entry of release.entries) {
    const added = entry.operation === 'replace' ? null : entry;
    const replaced = entry.operation === 'replace' ? entry : null;
    await testDatabase.database.query(`
      insert into workshop_package_release_entries (
        release_id, package_record_id, entry_id, kind, order_group, ordinal,
        archive_path, default_enabled, content_hash, byte_length,
        operation, target_owner_id, target_entry_id
      ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
    `, [
      release.releaseId,
      lineage.packageRecordId,
      entry.entryId.replace(/^entry_/u, ''),
      entry.kind,
      added?.orderGroup ?? null,
      added?.ordinal ?? null,
      entry.archivePath,
      added?.defaultEnabled ?? null,
      entry.contentHash,
      entry.byteLength,
      entry.operation,
      replaced?.target.packageId ?? null,
      replaced?.target.entryId ?? null,
    ]);
  }
}

async function seedCatalog(): Promise<void> {
  availableRelease = createRelease({
    sequence: 1,
    packageRecordId: records.available,
    slug: 'available',
    version: '1.0.0',
  });
  deletedRelease = createRelease({
    sequence: 2,
    packageRecordId: records.deleted,
    slug: 'deleted',
    version: '2.0.0',
  });
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, deleted_at,
        deleted_by_profile_id, availability_revision,
        availability_updated_at, created_at, updated_at
      ) values
        ($1, 'mod', 'available', $4, $5, $4, $6, null, null,
          0, $6, $6, $6),
        ($2, 'mod', 'deleted', $4, $5, $4, $6, $7, $4,
          1, $7, $6, $7),
        ($3, 'mod', 'unpublished', $4, $5, $4, null, null, null,
          0, $6, $6, $6)
    `, [
      records.available,
      records.deleted,
      records.unpublished,
      profileId,
      publisherId,
      publishedAt,
      '2026-07-19T01:00:00.000Z',
    ]);
    await insertRelease(availableRelease);
    await insertRelease(deletedRelease);
  });
}

/** A package published after the first read, with its release committed together. */
async function publishPackage(sequence: number, slug: string): Promise<PackageReleasePrivateData> {
  const packageRecordId = uuid(sequence * 32 + 31);
  const release = createRelease({ sequence, packageRecordId, slug, version: '1.0.0' });
  await withReplicaFixtureWrites(testDatabase.database, async () => {
    await testDatabase.database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id,
        created_by_profile_id, first_published_at, deleted_at,
        deleted_by_profile_id, availability_revision,
        availability_updated_at, created_at, updated_at
      ) values ($1, 'mod', $2, $3, $4, $3, $5, null, null, 0, $5, $5, $5)
    `, [packageRecordId, slug, profileId, publisherId, publishedAt]);
    await insertRelease(release);
  });
  return release;
}

const yankAvailableRelease = `update workshop_package_releases
  set yanked_at = '2026-07-19T02:00:00Z', yanked_by_profile_id = '${profileId}',
    availability_revision = 1, availability_updated_at = '2026-07-19T02:00:00Z'
  where package_record_id = '${records.available}'`;
const withdrawAvailablePackage = `update workshop_packages
  set deleted_at = '2026-07-19T02:00:00Z', deleted_by_profile_id = '${profileId}',
    availability_revision = 1, availability_updated_at = '2026-07-19T02:00:00Z',
    updated_at = '2026-07-19T02:00:00Z'
  where package_record_id = '${records.available}'`;

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  catalogEnvironment = {
    WORKSHOP_TEST_DATABASE_NAMESPACE: randomUUID(),
  };
  await seedCatalog();
});

afterEach(async () => {
  await testDatabase.close();
});

/** Reads every catalog row: a new cache scope holds nothing to reuse. */
function uncachedCatalogPort() {
  return createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, {
    WORKSHOP_TEST_DATABASE_NAMESPACE: randomUUID(),
  });
}

describe('Drizzle trusted Workshop package catalog', () => {
  async function readPackages() {
    const catalog = await inTransaction((transaction) => uncachedCatalogPort().readCurrent(transaction));
    return catalog.envelope.data.packages;
  }

  it('batch-loads published, soft-deleted, and unpublished package visibility', async () => {
    const result = await readPackages();
    expect(result).toEqual([
      {
        availability: 'available',
        id: packageId('available'),
        type: 'mod',
        releases: [{
          availability: 'available',
          version: '1.0.0',
          artifactSha256: availableRelease.artifact.sha256,
          blobIds: [],
          dependencies: { 'daoyuan.core': '^5.2.0' },
          conflicts: {},
          contentVersion: 1,
          entries: [{
            entryId: availableRelease.entries[0]?.entryId,
            kind: 'worldbook',
            defaultEnabled: true,
          }],
        }],
      },
      {
        availability: 'unavailable',
        id: packageId('deleted'),
        type: 'mod',
        reason: 'soft_deleted',
        releases: [{
          availability: 'available',
          version: '2.0.0',
          artifactSha256: deletedRelease.artifact.sha256,
          blobIds: [],
          dependencies: { 'daoyuan.core': '^5.2.0' },
          conflicts: {},
          contentVersion: 1,
          entries: [{
            entryId: deletedRelease.entries[0]?.entryId,
            kind: 'worldbook',
            defaultEnabled: true,
          }],
        }],
      },
      {
        availability: 'unavailable',
        id: packageId('unpublished'),
        type: 'mod',
        reason: 'not_published',
        releases: [],
      },
    ]);
  });

  it('projects release yank and restore without dropping immutable facts', async () => {
    const yankedAt = '2026-07-19T02:00:00.000Z';
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_package_releases
        set yanked_at = $2,
            yanked_by_profile_id = $3,
            availability_revision = 1,
            availability_updated_at = $2
        where release_id = $1
      `, [availableRelease.releaseId, yankedAt, profileId]);
    });

    const yanked = await readPackages();
    expect(yanked.find(({ id }) => id === packageId('available'))).toEqual(
      expect.objectContaining({
        availability: 'available',
        releases: [expect.objectContaining({
          availability: 'yanked',
          version: '1.0.0',
          dependencies: { 'daoyuan.core': '^5.2.0' },
          entries: [expect.objectContaining({
            entryId: availableRelease.entries[0]?.entryId,
          })],
        })],
      }),
    );

    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_package_releases
        set yanked_at = null,
            yanked_by_profile_id = null,
            availability_revision = 2,
            availability_updated_at = $2
        where release_id = $1
      `, [availableRelease.releaseId, '2026-07-19T03:00:00.000Z']);
    });

    const restored = await readPackages();
    expect(restored.find(({ id }) => id === packageId('available'))).toEqual(
      expect.objectContaining({
        releases: [expect.objectContaining({ availability: 'available' })],
      }),
    );
  });

  it('does not load authoring snapshots or build envelopes into resolver catalogs', async () => {
    const tamperedBuild = { ...availableRelease.build, unexpected: true };
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_publication_builds
        set build_envelope = $2::jsonb, build_hash = $3
        where planned_release_id = $1
      `, [
        availableRelease.releaseId,
        JSON.stringify(tamperedBuild),
        canonicalHash(tamperedBuild),
      ]);
      await testDatabase.database.query(`
        update workshop_package_release_authoring_snapshots
        set snapshot_envelope = jsonb_set(
              snapshot_envelope,
              '{data,content}',
              '{"schemaVersion":999,"data":{}}'::jsonb
            ),
            snapshot_hash = $2
        where release_id = $1
      `, [availableRelease.releaseId, 'f'.repeat(64)]);
    });

    await expect(readPackages()).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: packageId('available'),
        releases: [expect.objectContaining({ version: '1.0.0' })],
      }),
    ]));
  });

  it('rejects invalid resolver facts at the catalog composition boundary', async () => {
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        update workshop_package_release_relations
        set version_range = 'not-a-semver-range'
        where release_id = $1
      `, [availableRelease.releaseId]);
    });

    await expect(inTransaction((transaction) => uncachedCatalogPort().readCurrent(transaction)))
      .rejects.toMatchObject({ code: 'CATALOG_SNAPSHOT_FAILED' });
  });
});

describe('current trusted catalog identity and reuse', () => {
  async function allowCatalogFixtureMutations(): Promise<void> {
    // Fixtures omit the full workflow ancestry. Keep the real catalog revision
    // triggers active while fixture-only writes bypass those ancestry guards.
    for (const table of [
      'workshop_packages', 'workshop_package_releases',
      'workshop_package_release_relations', 'workshop_package_release_entries',
      'workshop_package_release_assets', 'workshop_release_publication_objects',
    ]) {
      await testDatabase.database.exec(
        `alter table ${table} enable always trigger workshop_trusted_catalog_changed`,
      );
    }
  }

  function readCatalog(port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment)) {
    return inTransaction((transaction) => port.readCurrent(transaction));
  }

  // Change real rows between statement results, without changing any returned
  // rows. This deterministic schedule exposes a reader that mixes SQL snapshots.
  function readWithChangesBetweenStatements(
    port: ReturnType<typeof createDrizzleWorkshopValidationCatalogPort>,
    afterRead: (transaction: Transaction, readNumber: number) => Promise<void>,
  ) {
    let readNumber = 0;
    const client = new Proxy(testDatabase.database, {
      get(target, property) {
        if (property === 'transaction') {
          return <Result>(operation: (transaction: Transaction) => Promise<Result>) => (
            target.transaction((transaction) => operation(new Proxy(transaction, {
              get(inner, key) {
                if (key === 'query') {
                  return async (...args: Parameters<Transaction['query']>) => {
                    const result = await inner.query(...args);
                    if (args[0].startsWith('select ')) await afterRead(inner, ++readNumber);
                    return result;
                  };
                }
                const value: unknown = Reflect.get(inner, key, inner);
                return typeof value === 'function' ? value.bind(inner) : value;
              },
            })))
          );
        }
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    return drizzle(client).transaction((transaction) => (
      port.readCurrent(transaction as unknown as WorkshopDatabaseTransaction)
    ));
  }

  it('keeps a coherent catalog when publication facts change between statements', async () => {
    await allowCatalogFixtureMutations();
    const initial = await readCatalog();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, {
      WORKSHOP_TEST_DATABASE_NAMESPACE: randomUUID(),
    });
    const observed = await readWithChangesBetweenStatements(port, async (transaction, readNumber) => {
      if (readNumber !== 2) return;
      await transaction.exec('set local session_replication_role = replica');
      await transaction.exec(withdrawAvailablePackage);
      await transaction.exec(yankAvailableRelease);
    });

    expect(observed).toEqual(initial);
    const current = await readCatalog(port);
    expect(current.catalogHash).not.toBe(initial.catalogHash);
    expect(current.envelope.data.packages.find(({ id }) => id === packageId('available')))
      .toMatchObject({
        availability: 'unavailable',
        reason: 'soft_deleted',
        releases: [{ availability: 'yanked' }],
      });
    expect(await readCatalog(port)).toBe(current);
  });

  it('reads one complete statement when a write lands between the statements of a reuse', async () => {
    await allowCatalogFixtureMutations();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
    await readCatalog(port);
    // A release the cache lacks makes the reuse read its facts in a second statement.
    await publishPackage(3, 'later');
    // Reads: the identity, the current state, the new release's facts, then the complete statement.
    const observed = await readWithChangesBetweenStatements(port, async (transaction, readNumber) => {
      if (readNumber !== 2) return;
      await transaction.exec('set local session_replication_role = replica');
      await transaction.exec(yankAvailableRelease);
    });

    const uncached = uncachedCatalogPort();
    expect(observed).toEqual(await readCatalog(uncached));
    expect(observed.envelope.data.packages.find(({ id }) => id === packageId('available'))
      ?.releases).toMatchObject([{ availability: 'yanked' }]);
  });

  it('reads only the facts of releases the cached catalog lacks and keeps unchanged packages', async () => {
    await allowCatalogFixtureMutations();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
    const initial = await readCatalog(port);
    const later = await publishPackage(3, 'later');

    const queries: QueryLogEntry[] = [];
    const current = await inLoggedTransaction(testDatabase.database, queries,
      (transaction) => port.readCurrent(transaction));

    const uncached = uncachedCatalogPort();
    expect(current).toEqual(await readCatalog(uncached));
    const reads = queries.filter(({ query }) => query.startsWith('select'));
    expect(reads).toHaveLength(3);
    // The state read names no release fact; the facts read names the new release alone.
    expect(reads[1]!.query).not.toContain('workshop_package_release_entries');
    expect(reads[2]!.params).toContain(`{${later.releaseId}}`);
    const unchanged = (catalog: typeof initial) => catalog.envelope.data.packages
      .find(({ id }) => id === packageId('available'));
    expect(unchanged(current)).toBe(unchanged(initial));

    // Availability changes read the current state only and reuse every release fact.
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.exec(yankAvailableRelease));
    queries.length = 0;
    const yanked = await inLoggedTransaction(testDatabase.database, queries,
      (transaction) => port.readCurrent(transaction));
    expect(yanked).toEqual(await readCatalog(uncachedCatalogPort()));
    expect(queries.filter(({ query }) => query.startsWith('select'))).toHaveLength(2);
    expect(unchanged(yanked)?.releases).toMatchObject([{ availability: 'yanked' }]);
  });

  it('reads every row again when reused release facts disagree with the current rows', async () => {
    await allowCatalogFixtureMutations();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
    await readCatalog(port);
    // Guards reject both writes; a maintenance rewrite past them must not leave a broken catalog.
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`update workshop_packages
        set first_published_at = '2026-07-19T00:13:00Z' where package_record_id = $1`,
      [records.available]);
      await testDatabase.database.query(`update workshop_package_releases
        set published_at = '2026-07-19T00:13:00Z' where release_id = $1`,
      [availableRelease.releaseId]);
    });

    const uncached = uncachedCatalogPort();
    const reported = vi.fn();
    installWorkshopFailureReporter(reported);
    expect(await readCatalog(port)).toEqual(await readCatalog(uncached));
    expect(reported).toHaveBeenCalledExactlyOnceWith(
      expect.any(WorkshopTrustedPackageCatalogIntegrityError),
      expect.objectContaining({ operation: 'reuse_trusted_catalog', level: 'warning' }),
      undefined,
    );
  });

  it('gives snapshots the bytes of a complete serialization across catalog revisions', async () => {
    await allowCatalogFixtureMutations();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
    const { trustedCatalog: _catalog, catalogHash: _hash, ...facts } = createValidStoredValidationSnapshot();
    await readCatalog(port);
    await publishPackage(3, 'later');
    const catalog = await readCatalog(port);

    const encoded = encodeValidationSnapshot(facts, catalog);
    const envelope = validationSnapshotCodec.encode({
      ...facts, catalogHash: canonicalHash(catalog.envelope), trustedCatalog: catalog.envelope,
    });
    expect(encoded.snapshotHash).toBe(canonicalHash(envelope));
    expect(encoded.payloadBytes).toBe(Buffer.byteLength(canonicalJson(envelope)));
  });

  it('returns the catalog while no-op statements keep advancing its revision', async () => {
    await allowCatalogFixtureMutations();
    const initial = await readCatalog();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, {
      WORKSHOP_TEST_DATABASE_NAMESPACE: randomUUID(),
    });
    const observed = await readWithChangesBetweenStatements(port, async (transaction) => {
      await transaction.exec(`update workshop_packages
        set first_published_at = first_published_at where false`);
    });

    expect(observed).toEqual(initial);
    expect((await readCatalog(port)).catalogHash).toBe(initial.catalogHash);
  });

  it('preserves the complete catalog hash and uses one scalar read for an unchanged catalog', async () => {
    const queries: QueryLogEntry[] = [];
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
    const uncached = uncachedCatalogPort();
    const expected = await readCatalog(uncached);
    const initial = await readCatalog(port);
    expect(initial).toEqual(expected);

    const current = await inLoggedTransaction(testDatabase.database, queries,
      (transaction) => port.readCurrent(transaction));

    expect(current).toBe(initial);
    expect(queries.filter(({ query }) => query.startsWith('select'))).toHaveLength(1);
  });

  it.each([
    ['withdrawal', withdrawAvailablePackage],
    ['yank', yankAvailableRelease],
  ])('invalidates the frozen result after a committed %s change', async (_name, query) => {
    await allowCatalogFixtureMutations();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
    const initial = await readCatalog(port);

    await withReplicaFixtureWrites(testDatabase.database,
      () => testDatabase.database.exec(query));

    const current = await readCatalog(port);
    expect(current.catalogHash).not.toBe(initial.catalogHash);
    expect(await readCatalog(port)).toBe(current);
  });

  it('does not invalidate on unrelated publication progress or changes with identical catalog content', async () => {
    await allowCatalogFixtureMutations();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
    const initial = await readCatalog(port);
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_release_publication_objects set updated_at = statement_timestamp()
      where object_id = $1
    `, [availableRelease.artifact.objectId]));
    expect(await readCatalog(port)).toBe(initial);

    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_package_release_entries set default_enabled = default_enabled
      where release_id = $1
    `, [availableRelease.releaseId]));
    const reloaded = await readCatalog(port);
    expect(reloaded.catalogHash).toBe(initial.catalogHash);
  });

  it('projects asset membership and the blob identity joined from publication objects', async () => {
    await allowCatalogFixtureMutations();
    // Asset rows commit with their release, so a reuse never rereads them; read each state cold.
    const readCold = () => readCatalog(createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, {
      WORKSHOP_TEST_DATABASE_NAMESPACE: randomUUID(),
    }));
    const initial = await readCold();
    const assetObjectId = uuid(901);
    const assetId = uuid(902);
    const hash = 'c'.repeat(64);
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await testDatabase.database.query(`
        insert into workshop_release_publication_objects (
          object_id, release_publication_id, ordinal, build_plan_hash, object_inventory_hash,
          package_record_id, version, kind, asset_id, environment, store, store_identity,
          public_origin, pathname, blob_id, sha256, byte_length, normalizer_version,
          mime_type, width, height, blur_data_url, status, url, download_url, etag, content_type,
          updated_by_attempt_id, created_at, written_at, verified_at, updated_at
        ) select $1, release_publication_id, 1, build_plan_hash, object_inventory_hash,
          package_record_id, version, 'asset', $2, environment, 'public',
          'workshop-preview-blob-public', public_origin,
          'packages/' || package_record_id::text || '/releases/' || version || '/assets/' || $3 || '.webp',
          'sha256:' || $3, $3, 128, 'static-lossless-webp-v3', 'image/webp', 2, 2,
          'data:image/webp;base64,AAAA', status, url, url, 'asset-etag', 'image/webp',
          updated_by_attempt_id, created_at, written_at, verified_at, updated_at
        from workshop_release_publication_objects where object_id = $4
      `, [assetObjectId, assetId, hash, availableRelease.artifact.objectId]);
      await testDatabase.database.query(`insert into workshop_package_release_assets
        (release_id, package_record_id, asset_id, object_id, label, virtual_path)
        values ($1, $2, $3, $4, 'Catalog asset', 'assets/catalog.webp')`,
      [availableRelease.releaseId, records.available, assetId, assetObjectId]);
    });
    const withAsset = await readCold();
    expect(withAsset.catalogHash).not.toBe(initial.catalogHash);
    expect(withAsset.envelope.data.packages.find(({ id }) => id === packageId('available'))
      ?.releases[0]?.blobIds).toEqual([`sha256:${hash}`]);

    const updatedHash = 'd'.repeat(64);
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      update workshop_release_publication_objects set sha256 = $2, blob_id = 'sha256:' || $2,
        pathname = 'packages/' || package_record_id::text || '/releases/' || version || '/assets/' || $2 || '.webp'
      where object_id = $1
    `, [assetObjectId, updatedHash]));
    const changedBlob = await readCold();
    expect(changedBlob.catalogHash).not.toBe(withAsset.catalogHash);
    expect(changedBlob.envelope.data.packages.find(({ id }) => id === packageId('available'))
      ?.releases[0]?.blobIds).toEqual([`sha256:${updatedHash}`]);

    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(`
      delete from workshop_package_release_assets where asset_id = $1
    `, [assetId]));
    expect((await readCold()).catalogHash).toBe(initial.catalogHash);
  });

  it('tracks package deletion', async () => {
    await allowCatalogFixtureMutations();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
    const initial = await readCatalog(port);
    await withReplicaFixtureWrites(testDatabase.database, () => testDatabase.database.query(
      'delete from workshop_packages where package_record_id = $1', [records.unpublished],
    ));
    const deleted = await readCatalog(port);
    expect(deleted.catalogHash).not.toBe(initial.catalogHash);
    expect(deleted.envelope.data.packages).toHaveLength(2);
  });

  it('cannot reuse uncommitted catalog data after rollback and a later commit', async () => {
    await allowCatalogFixtureMutations();
    const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
    const initial = await readCatalog(port);
    let rolledBackHash: string | undefined;
    const rollback = new Error('rollback fixture');
    await withReplicaFixtureWrites(testDatabase.database, async () => {
      await expect(inTransaction(async (transaction) => {
        await transaction.execute(sql.raw(yankAvailableRelease));
        rolledBackHash = (await port.readCurrent(transaction)).catalogHash;
        throw rollback;
      })).rejects.toBe(rollback);
    });
    expect(rolledBackHash).not.toBe(initial.catalogHash);
    expect((await readCatalog(port)).catalogHash).toBe(initial.catalogHash);

    await withReplicaFixtureWrites(testDatabase.database,
      () => testDatabase.database.exec(withdrawAvailablePackage));
    const committed = await readCatalog(port);
    expect(committed.catalogHash).not.toBe(rolledBackHash);
    expect(committed.catalogHash).not.toBe(initial.catalogHash);
    expect(committed.envelope.data.packages.find(({ id }) => id === packageId('available')))
      .toMatchObject({ availability: 'unavailable', releases: [{ availability: 'available' }] });
  });

  it('isolates database clones that copied the same persisted identity', async () => {
    const initial = await readCatalog();
    const clone = await createWorkshopPGliteTestDatabase();
    try {
      const identity = await testDatabase.database.query<{ database_id: string; revision: string }>(
        'select database_id, revision::text from workshop_trusted_catalog_identity',
      );
      const row = identity.rows[0]!;
      await clone.database.query(`update workshop_trusted_catalog_identity
        set database_id = $1, revision = $2`, [row.database_id, row.revision]);
      const clonePort = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, {
        WORKSHOP_TEST_DATABASE_NAMESPACE: 'clone',
      });
      const cloned = await clone.execute((database) => database.transaction(
        (transaction) => clonePort.readCurrent(transaction),
      ));

      expect(cloned.envelope.data.packages).toEqual([]);
      expect(cloned.catalogHash).not.toBe(initial.catalogHash);
    } finally {
      await clone.close();
    }
  });

  it('requires the forward migrations before the catalog is read or reused', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'workshop-catalog-upgrade-'));
    const previousDatabase = new PGlite();
    try {
      const prefix = await freezeWorkshopMigrationLineage(directory, 12);
      await migrate(drizzle(previousDatabase), {
        migrationsFolder: prefix.folder,
        migrationsSchema: 'drizzle', migrationsTable: '__workshop_migrations',
      });
      const port = createDrizzleWorkshopValidationCatalogPort(testCacheNamespace, catalogEnvironment);
      const uncachedReader = uncachedCatalogPort();
      // The reader needs the release-entry operation columns and the cache
      // its identity trigger; neither runs before the lineage completes.
      await expect(inLoggedTransaction(previousDatabase, [],
        (transaction) => port.readCurrent(transaction))).rejects.toMatchObject({
        code: 'CATALOG_SNAPSHOT_FAILED',
      });
      await expect(inLoggedTransaction(previousDatabase, [],
        (transaction) => uncachedReader.readCurrent(transaction))).rejects.toMatchObject({
        code: 'CATALOG_SNAPSHOT_FAILED',
      });

      for (const count of [13, 14]) {
        const phase = await freezeWorkshopMigrationLineage(directory, count);
        await migrate(drizzle(previousDatabase), {
          migrationsFolder: phase.folder,
          migrationsSchema: 'drizzle', migrationsTable: '__workshop_migrations',
        });
        const partialManifest = createWorkshopCatalogManifest(await readWorkshopCatalog(
          previousDatabase,
        ));
        // Deployment compatibility rejects the new application until the
        // lineage completes.
        expect(createHash('sha256').update(JSON.stringify(partialManifest)).digest('hex'))
          .not.toBe(workshopDatabaseCatalogManifestSha256);
      }

      await migrate(drizzle(previousDatabase), {
        migrationsFolder: workshopMigrationsFolder,
        migrationsSchema: 'drizzle', migrationsTable: '__workshop_migrations',
      });
      const uncached = await inLoggedTransaction(previousDatabase, [],
        (transaction) => uncachedReader.readCurrent(transaction));
      const current = await inLoggedTransaction(previousDatabase, [],
        (transaction) => port.readCurrent(transaction));

      expect(current.catalogHash).toBe(uncached.catalogHash);
      expect(await previousDatabase.query('select revision from workshop_trusted_catalog_identity'))
        .toMatchObject({ rows: [{ revision: 1 }] });
    } finally {
      await previousDatabase.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
