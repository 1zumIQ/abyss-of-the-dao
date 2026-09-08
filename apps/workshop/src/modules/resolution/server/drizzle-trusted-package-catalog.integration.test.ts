import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
} from '@/modules/dymod/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  packageReleaseAuthoringSnapshotCodec,
  packageReleaseCodec,
  publicationBuildCodec,
  publicationBuildPlanCodec,
  releaseArtifactPathname,
  type FrozenPublicationPlanV1,
  type PackageReleasePrivateDataV2,
} from '@/modules/publication/domain';
import { submissionContentCodec } from '@/modules/validation/domain';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import { createDrizzleWorkshopTrustedPackageCatalogReadPort } from './drizzle-trusted-package-catalog';
import { WorkshopTrustedPackageCatalogIntegrityError } from './trusted-package-catalog';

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
  return requireCanonicalJson(value);
}

function canonicalHash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

function packageId(slug: string): `mod:${string}` {
  return `mod:${publisherId}.${slug}`;
}

function worldbook() {
  return {
    id: 7,
    keys: [],
    secondary_keys: [],
    comment: 'Catalog fixture',
    content: 'Snow falls over DaoYuan.',
    constant: false,
    selective: false,
    insertion_order: 100,
    enabled: true,
    position: 'before_char' as const,
    use_regex: true as const,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

function createRelease(input: Readonly<{
  sequence: number;
  packageRecordId: string;
  slug: string;
  version: string;
}>): PackageReleasePrivateDataV2 {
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
    package: packageIdentity,
    summary: `A ${input.slug} package`,
    tags: ['utility'],
    dependencies,
    conflicts: {},
    entries: {
      [entryId]: {
        type: 'worldbook',
        content: { displayName: input.slug, worldbook: worldbook(), images: [] },
      },
    },
    openingPresets: {},
    ordering: { worldbookOrder: [entryId], regexOrder: [], styleOrder: [], openingPresetOrder: [] },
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
let availableRelease: PackageReleasePrivateDataV2;
let deletedRelease: PackageReleasePrivateDataV2;

async function insertRelease(release: PackageReleasePrivateDataV2): Promise<void> {
  const lineage = release.sourceLineage;
  const build = release.build.data;
  const manifest = build.signedManifest;
  await testDatabase.database.query(`
    insert into workshop_release_publication_objects (
      object_id, release_publication_id, ordinal, build_plan_hash,
      object_inventory_hash, package_record_id, version, kind, environment,
      store, store_identity, public_origin, pathname, sha256, byte_length,
      mime_type, status, url, download_url, etag, content_type,
      updated_by_attempt_id, updated_by_generation, updated_by_workflow_run_id,
      created_at, written_at, verified_at, updated_at
    ) values (
      $1, $2, 0, $3, $4, $5, $6, 'artifact', $7, 'private', $8, $9,
      $10, $11, $12, $13, 'verified', $14, null, $15, $13,
      $16, $17, $18, $19, $19, $19, $19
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
    1,
    `trusted-catalog-fixture:${release.releaseId}`,
    builtAt,
  ]);
  await testDatabase.database.query(`
    insert into workshop_publication_builds (
      build_id, release_publication_id, planned_release_id, attempt_id,
      generation, workflow_run_id, artifact_object_id, build_plan_hash,
      build_profile_hash, object_inventory_hash, build_envelope, build_hash,
      built_at, created_at
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14
    )
  `, [
    build.buildId,
    release.releasePublicationId,
    release.releaseId,
    lineage.approvalDecisionId,
    1,
    `trusted-catalog-fixture:${release.releaseId}`,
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
    await testDatabase.database.query(`
      insert into workshop_package_release_entries (
        release_id, package_record_id, entry_id, kind, order_group, ordinal,
        archive_path, default_enabled, content_hash, byte_length
      ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `, [
      release.releaseId,
      lineage.packageRecordId,
      entry.entryId.replace(/^entry_/u, ''),
      entry.kind,
      entry.orderGroup,
      entry.ordinal,
      entry.archivePath,
      entry.defaultEnabled,
      entry.contentHash,
      entry.byteLength,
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
  await testDatabase.database.exec('set session_replication_role = replica');
  try {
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
  } finally {
    await testDatabase.database.exec('set session_replication_role = origin');
  }
}

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((database) => database.transaction(operation));
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await seedCatalog();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle trusted Workshop package catalog', () => {
  it('batch-loads published, soft-deleted, and unpublished package visibility', async () => {
    const port = createDrizzleWorkshopTrustedPackageCatalogReadPort();
    const result = await inTransaction(async (transaction) => {
      let selectCount = 0;
      const selectedFields: string[][] = [];
      const counted = new Proxy(transaction, {
        get(target, property, receiver) {
          const value = Reflect.get(target, property, receiver);
          if (property !== 'select' || typeof value !== 'function') return value;
          return (...args: unknown[]) => {
            selectCount += 1;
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
      const packages = await port.loadTrustedPackages(counted);
      return { packages, selectCount, selectedFields };
    });

    expect(result.selectCount).toBe(5);
    const forbiddenFields = new Set([
      'snapshotEnvelope',
      'buildPlanEnvelope',
      'buildEnvelope',
      'manifestEnvelope',
      'archivePath',
      'contentHash',
      'url',
    ]);
    expect(result.selectedFields.flat().filter((field) => (
      forbiddenFields.has(field)
    ))).toEqual([]);
    expect(result.packages).toEqual([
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
    const port = createDrizzleWorkshopTrustedPackageCatalogReadPort();
    const yankedAt = '2026-07-19T02:00:00.000Z';
    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      await testDatabase.database.query(`
        update workshop_package_releases
        set yanked_at = $2,
            yanked_by_profile_id = $3,
            availability_revision = 1,
            availability_updated_at = $2
        where release_id = $1
      `, [availableRelease.releaseId, yankedAt, profileId]);
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }

    const yanked = await inTransaction((transaction) => (
      port.loadTrustedPackages(transaction)
    ));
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

    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      await testDatabase.database.query(`
        update workshop_package_releases
        set yanked_at = null,
            yanked_by_profile_id = null,
            availability_revision = 2,
            availability_updated_at = $2
        where release_id = $1
      `, [availableRelease.releaseId, '2026-07-19T03:00:00.000Z']);
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }

    const restored = await inTransaction((transaction) => (
      port.loadTrustedPackages(transaction)
    ));
    expect(restored.find(({ id }) => id === packageId('available'))).toEqual(
      expect.objectContaining({
        releases: [expect.objectContaining({ availability: 'available' })],
      }),
    );
  });

  it('does not load authoring snapshots or build envelopes into resolver catalogs', async () => {
    const tamperedBuild = { ...availableRelease.build, unexpected: true };
    await testDatabase.database.exec('set session_replication_role = replica');
    try {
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
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }

    const port = createDrizzleWorkshopTrustedPackageCatalogReadPort();
    await expect(inTransaction((transaction) => (
      port.loadTrustedPackages(transaction)
    ))).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: packageId('available'),
        releases: [expect.objectContaining({ version: '1.0.0' })],
      }),
    ]));
  });

  it('fails closed when bounded resolver projection rows are invalid', async () => {
    await testDatabase.database.exec('set session_replication_role = replica');
    try {
      await testDatabase.database.query(`
        update workshop_package_release_relations
        set version_range = 'not-a-semver-range'
        where release_id = $1
      `, [availableRelease.releaseId]);
    } finally {
      await testDatabase.database.exec('set session_replication_role = origin');
    }

    const port = createDrizzleWorkshopTrustedPackageCatalogReadPort();
    await expect(inTransaction((transaction) => (
      port.loadTrustedPackages(transaction)
    ))).rejects.toBeInstanceOf(WorkshopTrustedPackageCatalogIntegrityError);
  });
});
