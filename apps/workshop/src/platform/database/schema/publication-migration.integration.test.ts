import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

const profileId = '01890d57-02d8-7cc1-98a1-123456789b01';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789b02';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789b03';
const publicationId = '01890d57-02d8-7cc1-98a1-123456789b04';
const initialAttemptId = '01890d57-02d8-7cc1-98a1-123456789b05';
const retryAttemptId = '01890d57-02d8-7cc1-98a1-123456789b06';
const plannedReleaseId = '01890d57-02d8-7cc1-98a1-123456789b07';
const artifactObjectId = '01890d57-02d8-7cc1-98a1-123456789b08';
const buildId = '01890d57-02d8-7cc1-98a1-123456789b09';
const entryUuid = '01890d57-02d8-7cc1-98a1-123456789b10';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789b11';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789b12';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789b13';
const decisionId = '01890d57-02d8-7cc1-98a1-123456789b14';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.publication`;
const version = '1.0.0';
const inputHash = '1'.repeat(64);
const inventoryHash = '2'.repeat(64);
const buildProfileHash = '3'.repeat(64);
const buildHash = '4'.repeat(64);
const artifactHash = '5'.repeat(64);
const manifestHash = '6'.repeat(64);
const snapshotHash = '7'.repeat(64);
const rulesetManifestHash = '8'.repeat(64);
const reportHash = '9'.repeat(64);
const contentHash = 'a'.repeat(64);
const approvalCatalogHash = 'b'.repeat(64);
const entryContentHash = 'c'.repeat(64);
const artifactPathname = `packages/${packageRecordId}/releases/${version}/artifact.dymod`;
const publicOrigin = 'https://preview.example';
const artifactUrl = `${publicOrigin}/${artifactPathname}`;
const artifactDownloadUrl = `${artifactUrl}?download=1`;
const entryId = `entry_${entryUuid}`;
const entryPath = `worldbooks/${entryId}.json`;

const sha = (character: string): string => character.repeat(64);

const sourceLineage = {
  releasePublicationId: publicationId,
  approvalDecisionId: decisionId,
  submissionId,
  packageRecordId,
  workItemId,
  snapshotId,
  snapshotHash,
  validationRunId,
  rulesetVersion: 'workshop-v1',
  rulesetManifestHash,
  reportHash,
  contentHash,
  packageId,
  version,
  baseReleaseId: null,
} as const;

const approvalCatalogV1 = {
  schemaVersion: 1,
  data: { packages: [] },
} as const;

const approvalCatalog = {
  schemaVersion: 2,
  data: { cardManifests: [], packages: [] },
} as const;

const buildPlan = {
  schemaVersion: 2,
  data: {
    configuration: 'configured',
    plannedReleaseId,
    sourceLineage,
    environment: 'preview',
    trustDomain: 'preview',
    keyId: 'key-1',
    buildProfile: { contentCompiler: {}, archive: {} },
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin,
    approvalCatalog,
    approvalCatalogHash,
    frozenAt: '2026-07-19T00:00:00.000Z',
  },
} as const;

const legacyBuildPlan = {
  schemaVersion: 1,
  data: {
    releasePublicationId: publicationId,
    approvalDecisionId: decisionId,
    submissionId,
    packageRecordId,
    workItemId,
    snapshotId,
    snapshotHash,
    validationRunId,
    rulesetVersion: 'workshop-v1',
    rulesetManifestHash,
    reportHash,
    contentHash,
    packageId,
    version,
  },
} as const;

const manifestPackage = {
  id: packageId,
  type: 'mod',
  version,
  displayName: 'Publication fixture',
} as const;
const ordering = {
  worldbookOrder: [entryId],
  regexOrder: [],
  styleOrder: [],
} as const;
const manifest = {
  schemaVersion: 1,
  payload: {
    package: manifestPackage,
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [entryId]: {
        type: 'worldbook',
        path: entryPath,
        defaultEnabled: true,
      },
    },
    assets: {},
    files: [{ path: entryPath, sha256: entryContentHash, byteLength: 128 }],
    blobs: [],
    ordering,
  },
  signature: { algorithm: 'Ed25519', keyId: 'key-1', trustDomain: 'preview' },
} as const;

function publicationBuild(attemptId = initialAttemptId, generation = 1) {
  return {
    schemaVersion: 1,
    data: {
      buildId,
      releasePublicationId: publicationId,
      attemptId,
      generation,
      buildPlan,
      buildPlanHash: inputHash,
      buildProfileHash,
      objectInventoryHash: inventoryHash,
      artifactObjectId,
      assetObjectIds: [],
      signedManifest: {
        manifest,
        sha256: manifestHash,
        byteLength: 512,
        signature: { algorithm: 'Ed25519', keyId: 'key-1', trustDomain: 'preview' },
      },
      artifact: { sha256: artifactHash, byteLength: 1024 },
      verification: 'hostile_reader_verified',
      builtAt: '2026-07-19T00:01:00.000Z',
    },
  } as const;
}

const authoringSnapshot = {
  schemaVersion: 1,
  data: {
    releaseId: plannedReleaseId,
    packageRecordId,
    packageId,
    version,
    sourceSubmissionId: submissionId,
    sourceContentHash: contentHash,
    environment: 'preview',
    content: {
      schemaVersion: 1,
      data: {
        package: manifestPackage,
        summary: 'Fixture',
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: { [entryId]: { type: 'worldbook', content: {} } },
        ordering,
        readme: null,
        styles: {},
        assets: {},
      },
    },
  },
} as const;

const supersededFailure = {
  schemaVersion: 1,
  data: {
    code: 'PUBLICATION_ATTEMPT_SUPERSEDED',
    classification: 'publication_terminated',
    retryable: false,
    safeMessage: 'The unclaimed publication run was superseded by a manual retry',
  },
} as const;

const retryableFailure = {
  schemaVersion: 1,
  data: {
    code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
    classification: 'infrastructure',
    retryable: true,
    safeMessage: 'Publication infrastructure is temporarily unavailable',
  },
} as const;

let database: PGlite;
let testDatabase: WorkshopPGliteTestDatabase;

async function seedConfiguredPublication(): Promise<void> {
  await database.exec('set session_replication_role = replica');
  try {
    await database.exec(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values (
        '${profileId}', 'dsk_v1_${'d'.repeat(64)}', '${publisherId}', 'owner', 'Owner'
      );
      insert into workshop_profile_usage (profile_id) values ('${profileId}');
      insert into workshop_packages (
        package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
      ) values (
        '${packageRecordId}', 'mod', 'publication', '${profileId}', '${publisherId}', '${profileId}'
      );
      insert into workshop_package_version_workflows (
        work_item_id, package_record_id, status, created_by_profile_id
      ) values ('${workItemId}', '${packageRecordId}', 'publishing', '${profileId}');
      insert into workshop_package_entry_identities (entry_id, package_record_id)
      values ('${entryUuid}', '${packageRecordId}');
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id, draft_id, revision,
        snapshot_id, snapshot_hash, validation_run_id, ruleset_version,
        ruleset_manifest_hash, report_hash, content_envelope, content_hash,
        payload_bytes, review_queue_summary_envelope, version, submitted_by_profile_id
      ) values (
        '${submissionId}', '${packageRecordId}', '${packageId}', '${workItemId}',
        '01890d57-02d8-7cc1-98a1-123456789b18', 0,
        '${snapshotId}', '${snapshotHash}', '${validationRunId}', 'workshop-v1',
        '${rulesetManifestHash}', '${reportHash}', '{"schemaVersion":1,"data":{}}',
        '${contentHash}', 29,
        '{"schemaVersion":1,"data":{"packageId":"${packageId}","packageType":"mod","version":"${version}","displayName":"Publication"}}',
        '${version}', '${profileId}'
      );
    `);
    await database.query(`
      insert into workshop_release_publications (
        release_publication_id, approval_decision_id, submission_id,
        package_record_id, work_item_id, snapshot_id, snapshot_hash,
        validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, planned_release_id,
        execution_schema_version, input_envelope, input_hash
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, 'workshop-v1', $9, $10,
        $11, $12, $13, $14, 2, $15::jsonb, $16
      )
    `, [
      publicationId,
      decisionId,
      submissionId,
      packageRecordId,
      workItemId,
      snapshotId,
      snapshotHash,
      validationRunId,
      rulesetManifestHash,
      reportHash,
      contentHash,
      packageId,
      version,
      plannedReleaseId,
      JSON.stringify(buildPlan),
      inputHash,
    ]);
    await database.query(`
      insert into workshop_publication_attempts (
        attempt_id, release_publication_id, reason, initiated_by_profile_id
      ) values ($1, $2, 'initial', $3)
    `, [initialAttemptId, publicationId, profileId]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
}

async function claimAttempt(
  attemptId = initialAttemptId,
  workflowRunId = 'workflow-run-1',
  generation = 1,
): Promise<void> {
  await database.exec('begin');
  try {
    await database.query(`
      update workshop_publication_attempts
      set status = 'running', workflow_run_id = $2, generation = $3,
          lease_acquired_at = '2000-01-01', lease_renewed_at = '2000-01-01',
          lease_expires_at = '2000-01-01', started_at = '2000-01-01'
      where attempt_id = $1
    `, [attemptId, workflowRunId, generation]);
    await database.query(`
      update workshop_release_publications
      set status = 'running', lease_generation = $2,
          active_attempt_id = $3, active_workflow_run_id = $4,
          lease_acquired_at = '2000-01-01', lease_renewed_at = '2000-01-01',
          lease_expires_at = '2000-01-01'
      where release_publication_id = $1
    `, [publicationId, generation, attemptId, workflowRunId]);
    await database.query(`
      update workshop_package_version_workflows
      set status = 'publishing', updated_at = statement_timestamp()
      where package_record_id = $1 and work_item_id = $2
        and status = 'publish_failed'
    `, [packageRecordId, workItemId]);
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
}

async function insertArtifactPlan(ordinal = 0): Promise<void> {
  await database.query(`
    insert into workshop_release_publication_objects (
      object_id, release_publication_id, ordinal, build_plan_hash,
      object_inventory_hash, package_record_id, package_id, version,
      kind, environment, store, store_identity, public_origin, pathname,
      mime_type, updated_by_attempt_id, updated_by_generation,
      updated_by_workflow_run_id
    ) values (
      $1, $2, $3, $4, $5, $6, $7, $8,
      'artifact', 'preview', 'public', 'workshop-preview-blob-public', $9, $10,
      'application/octet-stream', $11, 1, 'workflow-run-1'
    )
  `, [
    artifactObjectId,
    publicationId,
    ordinal,
    inputHash,
    inventoryHash,
    packageRecordId,
    packageId,
    version,
    publicOrigin,
    artifactPathname,
    initialAttemptId,
  ]);
}

async function sealPlan(): Promise<void> {
  await database.query(`
    update workshop_release_publications
    set object_plan_count = 1, object_plan_hash = $2,
        object_plan_sealed_at = statement_timestamp()
    where release_publication_id = $1
  `, [publicationId, inventoryHash]);
}

async function freezeBuildAndVerifyArtifact(): Promise<void> {
  const build = publicationBuild();
  await database.exec('begin');
  try {
    await database.query(`
      update workshop_release_publication_objects
      set sha256 = $2, byte_length = 1024, updated_at = statement_timestamp()
      where object_id = $1
    `, [artifactObjectId, artifactHash]);
    await database.query(`
      insert into workshop_publication_builds (
        build_id, release_publication_id, planned_release_id,
        attempt_id, generation, workflow_run_id, artifact_object_id,
        build_plan_hash, build_profile_hash, object_inventory_hash,
        build_envelope, build_hash, built_at, created_at
      ) values (
        $1, $2, $3, $4, 1, 'workflow-run-1', $5,
        $6, $7, $8, $9::jsonb, $10,
        ($9::jsonb #>> '{data,builtAt}')::timestamp with time zone,
        ($9::jsonb #>> '{data,builtAt}')::timestamp with time zone
      )
    `, [
      buildId,
      publicationId,
      plannedReleaseId,
      initialAttemptId,
      artifactObjectId,
      inputHash,
      buildProfileHash,
      inventoryHash,
      JSON.stringify(build),
      buildHash,
    ]);
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
  await database.query(`
    update workshop_release_publication_objects
    set status = 'written', url = $2, download_url = $3, etag = 'etag-1',
        content_type = 'application/octet-stream', written_at = statement_timestamp(),
        updated_at = statement_timestamp()
    where object_id = $1
  `, [artifactObjectId, artifactUrl, artifactDownloadUrl]);
  await database.query(`
    update workshop_release_publication_objects
    set status = 'verified', verified_at = statement_timestamp(),
        updated_at = statement_timestamp()
    where object_id = $1
  `, [artifactObjectId]);
}

async function finalizePublication(
  winningAttemptId = initialAttemptId,
): Promise<Date> {
  const build = publicationBuild();
  await database.exec('begin');
  try {
    const clock = await database.query<{ now: Date }>('select statement_timestamp() as now');
    const publishedAt = clock.rows[0]!.now;
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, approval_decision_id,
        submission_id, package_record_id, work_item_id, snapshot_id, snapshot_hash,
        validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
        content_hash, package_id, version, display_name, summary,
        base_release_id, environment,
        build_plan_envelope, build_plan_hash, build_envelope, build_hash,
        build_profile_hash, authoring_snapshot_hash, manifest_envelope, manifest_hash,
        manifest_byte_length, signature_algorithm, signing_key_id, trust_domain,
        artifact_object_id, artifact_store_identity, artifact_pathname,
        artifact_url, artifact_download_url, artifact_etag, artifact_sha256,
        artifact_byte_length, artifact_content_type, published_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'workshop-v1', $11, $12,
        $13, $14, $15, 'Publication fixture', 'Fixture',
        null, 'preview', $16::jsonb, $17, $18::jsonb, $19,
        $20, $21, $22::jsonb, $23, 512, 'Ed25519', 'key-1', 'preview',
        $24, 'workshop-preview-blob-public', $25, $26, $27, 'etag-1', $28,
        1024, 'application/octet-stream', $29
      )
    `, [
      plannedReleaseId, publicationId, buildId, decisionId, submissionId,
      packageRecordId, workItemId, snapshotId, snapshotHash, validationRunId,
      rulesetManifestHash, reportHash, contentHash, packageId, version,
      JSON.stringify(buildPlan), inputHash, JSON.stringify(build), buildHash,
      buildProfileHash, sha('f'), JSON.stringify(manifest), manifestHash,
      artifactObjectId, artifactPathname, artifactUrl, artifactDownloadUrl,
      artifactHash, publishedAt,
    ]);
    await database.query(`
      insert into workshop_package_release_authoring_snapshots (
        release_id, package_record_id, source_submission_id, source_content_hash,
        snapshot_envelope, snapshot_hash, created_at
      ) values ($1, $2, $3, $4, $5::jsonb, $6, $7)
    `, [
      plannedReleaseId, packageRecordId, submissionId, contentHash,
      JSON.stringify(authoringSnapshot), sha('f'), publishedAt,
    ]);
    await database.query(`
      insert into workshop_package_release_relations (
        release_id, package_record_id, relation_kind, target_kind,
        target_id, target_package_record_id, version_range
      ) values ($1, $2, 'dependency', 'component', 'daoyuan.core', null, '^5.2.0')
    `, [plannedReleaseId, packageRecordId]);
    await database.query(`
      insert into workshop_package_release_entries (
        release_id, package_record_id, entry_id, kind, order_group,
        ordinal, archive_path, default_enabled, content_hash, byte_length
      ) values ($1, $2, $3, 'worldbook', 'worldbook', 0, $4, true, $5, 128)
    `, [plannedReleaseId, packageRecordId, entryUuid, entryPath, entryContentHash]);
    await database.query(`
      update workshop_packages
      set first_published_at = $2, updated_at = $2
      where package_record_id = $1
    `, [packageRecordId, publishedAt]);
    await database.query(`
      update workshop_publication_attempts set status = 'succeeded'
      where attempt_id = $1
    `, [winningAttemptId]);
    await database.query(`
      update workshop_release_publications set status = 'succeeded'
      where release_publication_id = $1
    `, [publicationId]);
    await database.query(`
      update workshop_package_version_workflows
      set status = 'published', completed_at = $2, updated_at = $2
      where work_item_id = $1
    `, [workItemId, publishedAt]);
    await database.exec('commit');
    return publishedAt;
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await seedConfiguredPublication();
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Workshop durable publication migration', () => {
  it('accepts known approval catalogs and rejects malformed or future versions', async () => {
    const historicalBuildPlan = {
      ...buildPlan,
      data: { ...buildPlan.data, approvalCatalog: approvalCatalogV1 },
    };
    const futureBuildPlan = {
      ...buildPlan,
      data: {
        ...buildPlan.data,
        approvalCatalog: { ...approvalCatalog, schemaVersion: 3 },
      },
    };
    const stringVersionBuildPlan = {
      ...buildPlan,
      data: {
        ...buildPlan.data,
        approvalCatalog: { ...approvalCatalog, schemaVersion: '2' },
      },
    };

    await database.exec('set session_replication_role = replica');
    try {
      await expect(database.query(`
        update workshop_release_publications
        set input_envelope = $2::jsonb
        where release_publication_id = $1
      `, [publicationId, JSON.stringify(historicalBuildPlan)]))
        .resolves.toBeDefined();
      await expect(database.query(`
        update workshop_release_publications
        set input_envelope = $2::jsonb
        where release_publication_id = $1
      `, [publicationId, JSON.stringify(futureBuildPlan)]))
        .rejects.toThrow('workshop_release_publications_execution_schema');
      await expect(database.query(`
        update workshop_release_publications
        set input_envelope = $2::jsonb
        where release_publication_id = $1
      `, [publicationId, JSON.stringify(stringVersionBuildPlan)]))
        .rejects.toThrow('workshop_release_publications_execution_schema');
    } finally {
      await database.exec('set session_replication_role = origin');
    }
  });

  it('allows only an atomic side-effect-free legacy configuration', async () => {
    await database.exec('set session_replication_role = replica');
    try {
      await database.query(
        'delete from workshop_publication_attempts where attempt_id = $1',
        [initialAttemptId],
      );
      await database.query(`
        update workshop_package_version_workflows
        set status = 'approved'
        where work_item_id = $1
      `, [workItemId]);
      await database.query(`
        update workshop_release_publications
        set execution_schema_version = null, planned_release_id = null,
          input_envelope = $2::jsonb, input_hash = $3
        where release_publication_id = $1
      `, [publicationId, JSON.stringify(legacyBuildPlan), inputHash]);
    } finally {
      await database.exec('set session_replication_role = origin');
    }

    await database.exec('begin');
    await database.query(`
      update workshop_release_publications
      set execution_schema_version = 2, planned_release_id = $2,
        input_envelope = $3::jsonb, input_hash = $4
      where release_publication_id = $1
    `, [publicationId, plannedReleaseId, JSON.stringify(buildPlan), inputHash]);
    await expect(database.exec('commit')).rejects.toThrow(
      'requires one dispatchable initial attempt',
    );
    await database.exec('rollback');

    await database.exec('begin');
    try {
      await database.query(`
        update workshop_release_publications
        set execution_schema_version = 2, planned_release_id = $2,
          input_envelope = $3::jsonb, input_hash = $4
        where release_publication_id = $1
      `, [publicationId, plannedReleaseId, JSON.stringify(buildPlan), inputHash]);
      await database.query(`
        insert into workshop_publication_attempts (
          attempt_id, release_publication_id, reason, initiated_by_profile_id
        ) values ($1, $2, 'initial', $3)
      `, [initialAttemptId, publicationId, profileId]);
      await database.exec('commit');
    } catch (error) {
      await database.exec('rollback');
      throw error;
    }

    const configured = await database.query<{
      execution_schema_version: number;
      planned_release_id: string;
      initial_attempt_count: number;
    }>(`
      select publication.execution_schema_version,
        publication.planned_release_id,
        (select count(*)::int from workshop_publication_attempts attempt
          where attempt.release_publication_id = publication.release_publication_id
            and attempt.reason = 'initial' and attempt.status = 'pending')
          initial_attempt_count
      from workshop_release_publications publication
      where publication.release_publication_id = $1
    `, [publicationId]);
    expect(configured.rows).toEqual([{
      execution_schema_version: 2,
      planned_release_id: plannedReleaseId,
      initial_attempt_count: 1,
    }]);

    await expect(database.query(`
      update workshop_release_publications
      set planned_release_id = $2
      where release_publication_id = $1
    `, [publicationId, retryAttemptId])).rejects.toThrow(
      'identity and frozen build plan are immutable',
    );
  });

  it('registers a pending Workflow run once and claims with database-clock leases', async () => {
    await database.query(`
      update workshop_publication_attempts
      set workflow_run_id = 'workflow-run-1'
      where attempt_id = $1
    `, [initialAttemptId]);
    await expect(database.query(`
      update workshop_publication_attempts
      set workflow_run_id = 'workflow-run-2'
      where attempt_id = $1
    `, [initialAttemptId])).rejects.toThrow('exactly once before claim');
    await claimAttempt();
    const rows = await database.query<{
      attempt_acquired: Date;
      attempt_renewed: Date;
      attempt_expires: Date;
      publication_acquired: Date;
      publication_renewed: Date;
      publication_expires: Date;
    }>(`
      select attempt.lease_acquired_at as attempt_acquired,
             attempt.lease_renewed_at as attempt_renewed,
             attempt.lease_expires_at as attempt_expires,
             publication.lease_acquired_at as publication_acquired,
             publication.lease_renewed_at as publication_renewed,
             publication.lease_expires_at as publication_expires
      from workshop_publication_attempts as attempt
      join workshop_release_publications as publication
        on publication.release_publication_id = attempt.release_publication_id
      where attempt.attempt_id = $1
    `, [initialAttemptId]);
    const row = rows.rows[0];
    expect(row).toBeDefined();
    expect(row?.publication_acquired).toEqual(row?.attempt_acquired);
    expect(row?.publication_renewed).toEqual(row?.attempt_renewed);
    expect(row?.publication_expires).toEqual(row?.attempt_expires);
    expect(row?.attempt_acquired.toISOString()).not.toContain('2000-01-01');
    expect(row?.attempt_expires.getTime() - row!.attempt_renewed.getTime()).toBe(600_000);
  });

  it('fences publication generations inside the positive JavaScript integer boundary', async () => {
    await claimAttempt();
    await database.exec('set session_replication_role = replica');
    try {
      await expect(database.query(`
        update workshop_publication_attempts
        set generation = 0
        where attempt_id = $1
      `, [initialAttemptId])).rejects.toThrow(
        'workshop_publication_attempts_execution_shape',
      );
      await database.query(`
        update workshop_publication_attempts
        set generation = 9007199254740991
        where attempt_id = $1
      `, [initialAttemptId]);
      await database.query(`
        update workshop_release_publications
        set lease_generation = 9007199254740991
        where release_publication_id = $1
      `, [publicationId]);
      const safeBoundary = await database.query<{
        attempt_generation: number;
        lease_generation: number;
      }>(`
        select attempt.generation as attempt_generation,
               publication.lease_generation
        from workshop_publication_attempts as attempt
        join workshop_release_publications as publication
          on publication.release_publication_id = attempt.release_publication_id
        where attempt.attempt_id = $1
      `, [initialAttemptId]);
      expect(safeBoundary.rows).toEqual([{
        attempt_generation: Number.MAX_SAFE_INTEGER,
        lease_generation: Number.MAX_SAFE_INTEGER,
      }]);
      await expect(database.query(`
        update workshop_publication_attempts
        set generation = 9007199254740992
        where attempt_id = $1
      `, [initialAttemptId])).rejects.toThrow(
        'workshop_publication_attempts_execution_shape',
      );
      await expect(database.query(`
        update workshop_release_publications
        set lease_generation = 9007199254740992
        where release_publication_id = $1
      `, [publicationId])).rejects.toThrow(
        'workshop_release_publications_lease_shape',
      );
    } finally {
      await database.exec('set session_replication_role = origin');
    }
  });

  it('supersedes a registered unclaimed run and permanently rejects its late claim', async () => {
    await database.query(`
      update workshop_publication_attempts set workflow_run_id = 'workflow-run-old'
      where attempt_id = $1
    `, [initialAttemptId]);
    await database.query(`
      update workshop_publication_attempts
      set status = 'failed', failure_envelope = $2::jsonb,
          failure_hash = $3
      where attempt_id = $1
    `, [initialAttemptId, JSON.stringify(supersededFailure), sha('d')]);
    await database.query(`
      insert into workshop_publication_attempts (
        attempt_id, release_publication_id, reason, initiated_by_profile_id
      ) values ($1, $2, 'manual_retry', $3)
    `, [retryAttemptId, publicationId, profileId]);
    await expect(database.query(`
      update workshop_publication_attempts
      set status = 'running', generation = 1,
          lease_acquired_at = statement_timestamp(),
          lease_renewed_at = statement_timestamp(),
          lease_expires_at = statement_timestamp() + interval '10 minutes',
          started_at = statement_timestamp()
      where attempt_id = $1
    `, [initialAttemptId])).rejects.toThrow('Invalid Workshop publication attempt state transition');
    await claimAttempt(retryAttemptId, 'workflow-run-new', 1);
  });

  it('requires a sealed continuous planned ledger and freezes artifact identity with its build', async () => {
    await claimAttempt();
    await insertArtifactPlan(1);
    await expect(sealPlan()).rejects.toThrow('complete canonical ledger');

    await database.exec('set session_replication_role = replica');
    await database.query('delete from workshop_release_publication_objects where object_id = $1', [
      artifactObjectId,
    ]);
    await database.exec('set session_replication_role = origin');
    await insertArtifactPlan(0);
    await expect(database.query(`
      update workshop_release_publication_objects
      set status = 'written', sha256 = $2, byte_length = 1024,
          url = $3, download_url = $4, etag = 'etag-1',
          content_type = 'application/octet-stream', written_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where object_id = $1
    `, [artifactObjectId, artifactHash, artifactUrl, artifactDownloadUrl])).rejects.toThrow(
      'must be frozen before write',
    );
    await sealPlan();
    await freezeBuildAndVerifyArtifact();
    await expect(database.query(`
      update workshop_release_publication_objects
      set sha256 = $2, byte_length = 2048, updated_at = statement_timestamp()
      where object_id = $1
    `, [artifactObjectId, sha('e')])).rejects.toThrow();
  });

  it('rejects a cleanup handoff that commits without deleting its package root', async () => {
    const cleanupBatchId = '01890d57-02d8-7cc1-98a1-123456789b25';
    await database.exec('begin');
    await database.query(`
      insert into workshop_blob_cleanup_batches (
        cleanup_batch_id, source_package_record_id, environment, store,
        store_identity, status, source_publication_count, item_count, run_count
      ) values (
        $1, $2, 'preview', 'public', 'workshop-preview-blob-public',
        'pending', 1, 0, 0
      )
    `, [cleanupBatchId, packageRecordId]);
    await database.query(`
      insert into workshop_blob_cleanup_sources (
        cleanup_batch_id, source_release_publication_id
      ) values ($1, $2)
    `, [cleanupBatchId, publicationId]);
    await expect(database.exec('commit')).rejects.toThrow(
      'cleanup handoff must commit with its package hard deletion',
    );
  });

  it('rejects a first-published marker without its exact PackageRelease', async () => {
    await database.exec('begin');
    await database.query(`
      update workshop_packages
      set first_published_at = statement_timestamp(), updated_at = statement_timestamp()
      where package_record_id = $1
    `, [packageRecordId]);
    await expect(database.exec('commit')).rejects.toThrow(
      'first publication time requires its exact PackageRelease',
    );
  });

  it('hands off an asset and registered run before package-root cascade deletion', async () => {
    const assetId = '01890d57-02d8-7cc1-98a1-123456789b20';
    const objectId = '01890d57-02d8-7cc1-98a1-123456789b21';
    const cleanupBatchId = '01890d57-02d8-7cc1-98a1-123456789b22';
    const cleanupItemId = '01890d57-02d8-7cc1-98a1-123456789b23';
    const cleanupRunId = '01890d57-02d8-7cc1-98a1-123456789b24';
    const assetHash = sha('e');
    const assetPathname = `packages/${packageRecordId}/releases/${version}/assets/${assetHash}.webp`;
    await claimAttempt();
    await database.query(`
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ($1, $2)
    `, [assetId, packageRecordId]);
    await database.query(`
      insert into workshop_release_publication_objects (
        object_id, release_publication_id, ordinal, build_plan_hash,
        object_inventory_hash, package_record_id, package_id, version,
        kind, asset_id, environment, store, store_identity, public_origin,
        pathname, blob_id, sha256, byte_length, normalizer_version, mime_type,
        width, height, blur_data_url, updated_by_attempt_id, updated_by_generation,
        updated_by_workflow_run_id
      ) values (
        $1, $2, 0, $3, $4, $5, $6, $7,
        'asset', $8, 'preview', 'public', 'workshop-preview-blob-public', $9,
        $10, $11, $12, 256, 'sharp-static-webp-v1', 'image/webp',
        16, 16, 'data:image/webp;base64,AAAA', $13, 1, 'workflow-run-1'
      )
    `, [
      objectId, publicationId, inputHash, inventoryHash, packageRecordId, packageId,
      version, assetId, publicOrigin, assetPathname, `sha256:${assetHash}`, assetHash,
      initialAttemptId,
    ]);
    await expect(database.query(
      'delete from workshop_package_asset_identities where asset_id = $1',
      [assetId],
    )).rejects.toThrow('only be deleted with their unpublished package root');
    await database.exec('begin');
    try {
      await database.query(`
        insert into workshop_blob_cleanup_batches (
          cleanup_batch_id, source_package_record_id, environment, store,
          store_identity, status, source_publication_count, item_count, run_count
        ) values (
          $1, $2, 'preview', 'public', 'workshop-preview-blob-public',
          'waiting_for_workflows', 1, 1, 1
        )
      `, [cleanupBatchId, packageRecordId]);
      await database.query(`
        insert into workshop_blob_cleanup_sources (
          cleanup_batch_id, source_release_publication_id
        ) values ($1, $2)
      `, [cleanupBatchId, publicationId]);
      await database.query(`
        insert into workshop_blob_cleanup_items (
          cleanup_item_id, cleanup_batch_id, source_release_publication_id,
          source_object_id, source_object_status, ordinal, build_plan_hash,
          object_inventory_hash, owner_package_record_id, owner_package_id,
          owner_version, kind, asset_id, environment, store, store_identity,
          public_origin, pathname, blob_id, sha256, byte_length,
          normalizer_version, mime_type, width, height
        ) values (
          $1, $2, $3, $4, 'planned', 0, $5, $6, $7, $8, $9,
          'asset', $10, 'preview', 'public', 'workshop-preview-blob-public',
          $11, $12, $13, $14, 256, 'sharp-static-webp-v1', 'image/webp', 16, 16
        )
      `, [
        cleanupItemId, cleanupBatchId, publicationId, objectId, inputHash,
        inventoryHash, packageRecordId, packageId, version, assetId, publicOrigin,
        assetPathname, `sha256:${assetHash}`, assetHash,
      ]);
      await database.query(`
        insert into workshop_blob_cleanup_runs (
          cleanup_run_id, cleanup_batch_id, source_release_publication_id,
          source_attempt_id, workflow_run_id
        ) values ($1, $2, $3, $4, 'workflow-run-1')
      `, [cleanupRunId, cleanupBatchId, publicationId, initialAttemptId]);
      await database.query('delete from workshop_packages where package_record_id = $1', [
        packageRecordId,
      ]);
      await database.exec('commit');
    } catch (error) {
      await database.exec('rollback');
      throw error;
    }
    const cleanup = await database.query<{
      item_count: number;
      run_count: number;
      package_count: number;
      item_normalizer: string;
    }>(`
      select batch.item_count, batch.run_count,
             (select count(*)::int from workshop_packages
               where package_record_id = $2) as package_count,
             item.normalizer_version as item_normalizer
      from workshop_blob_cleanup_batches as batch
      join workshop_blob_cleanup_items as item
        on item.cleanup_batch_id = batch.cleanup_batch_id
      where batch.cleanup_batch_id = $1
    `, [cleanupBatchId, packageRecordId]);
    expect(cleanup.rows).toEqual([{
      item_count: 1,
      run_count: 1,
      package_count: 0,
      item_normalizer: 'sharp-static-webp-v1',
    }]);

    await database.exec('begin');
    await database.query(`
      update workshop_blob_cleanup_runs
      set status = 'terminal', terminal_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where cleanup_run_id = $1
    `, [cleanupRunId]);
    await database.query(`
      update workshop_blob_cleanup_batches
      set status = 'pending', terminated_run_count = 1,
          updated_at = statement_timestamp()
      where cleanup_batch_id = $1
    `, [cleanupBatchId]);
    await database.exec('commit');
    await database.query(`
      update workshop_blob_cleanup_batches
      set status = 'running', started_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where cleanup_batch_id = $1
    `, [cleanupBatchId]);
    await database.query(`
      update workshop_blob_cleanup_items
      set url = $2, download_url = $3, etag = 'cleanup-etag',
          content_type = 'image/webp', updated_at = statement_timestamp()
      where cleanup_item_id = $1
    `, [cleanupItemId, `${publicOrigin}/${assetPathname}`, `${publicOrigin}/${assetPathname}?download=1`]);
    await database.query(`
      update workshop_blob_cleanup_items
      set status = 'deleted', attempt_count = 1,
          deleted_at = statement_timestamp(), updated_at = statement_timestamp()
      where cleanup_item_id = $1
    `, [cleanupItemId]);
    const laggingCounter = await database.query<{ deleted_item_count: number }>(`
      select deleted_item_count
      from workshop_blob_cleanup_batches
      where cleanup_batch_id = $1
    `, [cleanupBatchId]);
    expect(laggingCounter.rows).toEqual([{ deleted_item_count: 0 }]);
    await database.query(`
      update workshop_blob_cleanup_batches
      set status = 'succeeded', deleted_item_count = 1,
          finished_at = statement_timestamp(), updated_at = statement_timestamp()
      where cleanup_batch_id = $1
    `, [cleanupBatchId]);
  });

  it('finalizes a retry from the immutable build frozen by its failed predecessor', async () => {
    await claimAttempt();
    await insertArtifactPlan();
    await sealPlan();
    await freezeBuildAndVerifyArtifact();

    await database.exec('begin');
    try {
      await database.query(`
        update workshop_release_publications
        set status = 'failed'
        where release_publication_id = $1
      `, [publicationId]);
      await database.query(`
        update workshop_publication_attempts
        set status = 'failed', failure_envelope = $2::jsonb,
            failure_hash = $3
        where attempt_id = $1
      `, [initialAttemptId, JSON.stringify(retryableFailure), sha('e')]);
      await database.query(`
        update workshop_package_version_workflows
        set status = 'publish_failed', updated_at = statement_timestamp()
        where package_record_id = $1 and work_item_id = $2
      `, [packageRecordId, workItemId]);
      await database.exec('commit');
    } catch (error) {
      await database.exec('rollback');
      throw error;
    }

    await database.query(`
      insert into workshop_publication_attempts (
        attempt_id, release_publication_id, reason, initiated_by_profile_id
      ) values ($1, $2, 'manual_retry', $3)
    `, [retryAttemptId, publicationId, profileId]);
    await claimAttempt(retryAttemptId, 'workflow-run-2', 2);
    await finalizePublication(retryAttemptId);

    const closure = await database.query<{
      release_count: number;
      build_count: number;
      build_attempt_id: string;
      build_generation: number;
      initial_status: string;
      retry_status: string;
      publication_status: string;
      lease_generation: number;
    }>(`
      select
        (select count(*)::int from workshop_package_releases) as release_count,
        (select count(*)::int from workshop_publication_builds) as build_count,
        build.attempt_id as build_attempt_id,
        build.generation::int as build_generation,
        initial.status::text as initial_status,
        retry.status::text as retry_status,
        publication.status::text as publication_status,
        publication.lease_generation::int as lease_generation
      from workshop_publication_builds as build
      join workshop_publication_attempts as initial
        on initial.attempt_id = $1
      join workshop_publication_attempts as retry
        on retry.attempt_id = $2
      join workshop_release_publications as publication
        on publication.release_publication_id = build.release_publication_id
    `, [initialAttemptId, retryAttemptId]);
    expect(closure.rows).toEqual([{
      release_count: 1,
      build_count: 1,
      build_attempt_id: initialAttemptId,
      build_generation: 1,
      initial_status: 'failed',
      retry_status: 'succeeded',
      publication_status: 'succeeded',
      lease_generation: 2,
    }]);
  });

  it('commits one exact PackageRelease projection and rejects same-count substitution', async () => {
    await claimAttempt();
    await insertArtifactPlan();
    await sealPlan();
    await freezeBuildAndVerifyArtifact();
    await finalizePublication();
    const releases = await database.query<{ count: number }>(
      'select count(*)::int as count from workshop_package_releases',
    );
    expect(releases.rows).toEqual([{ count: 1 }]);
    await expect(database.query(`
      update workshop_package_release_entries
      set entry_id = '01890d57-02d8-7cc1-98a1-123456789b19'
      where release_id = $1
    `, [plannedReleaseId])).rejects.toThrow('PackageRelease projections are immutable');
  });
});
