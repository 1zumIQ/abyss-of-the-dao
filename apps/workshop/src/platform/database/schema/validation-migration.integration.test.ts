import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  authoringDraftCodec,
  authoringDraftDataSchemaV1,
  type AuthoringDraftDataV1,
} from '@/modules/content/domain';
import {
  planAuthoringDraftSliceWrites,
} from '@/modules/content/server';
import {
  trustedCatalogSnapshotCodec,
} from '@/modules/resolution/domain';
import {
  projectValidationSnapshotToSubmissionContent,
  validationSnapshotDataSchemaV1,
  type ValidationAssetSourceV1,
  type ValidationSnapshotDataV1,
} from '@/modules/validation/domain';
import {
  createValidationRulesetDescriptor,
  encodeSubmissionContent,
  encodeSubmissionReviewQueueSummary,
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
  sha256CanonicalJson,
} from '@/modules/validation/server';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789ac0';
const duplicateSnapshotId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789ac2';
const competingRunId = '01890d57-02d8-7cc1-98a1-123456789ac3';
const retryRunId = '01890d57-02d8-7cc1-98a1-123456789ac4';
const claimToken = '01890d57-02d8-7cc1-98a1-123456789ac5';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789ac7';
const inheritedSnapshotId = '01890d57-02d8-7cc1-98a1-123456789ac8';
const inheritedReleaseId = '01890d57-02d8-7cc1-98a1-123456789ac9';
const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789ad0';
const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ad1';
const assetId = '01890d57-02d8-7cc1-98a1-123456789ad2';
const normalizationLeaseId = '01890d57-02d8-7cc1-98a1-123456789ad3';
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789ad4';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const ruleId = 'package.identity';
const ruleVersion = 'v1';
const rulesetVersion = 'workshop-v1';
const ruleDefinitionHash = 'd'.repeat(64);
const catalogHashFallback = 'b'.repeat(64);
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ad5';
const inheritedAssetId = `asset_${assetId}`;
const inheritedAssetSha256 = 'e'.repeat(64);
const inheritedAssetBlobId = `sha256:${inheritedAssetSha256}`;

function createValidValidationDraft(): AuthoringDraftDataV1 {
  return authoringDraftDataSchemaV1.parse({
    version: '1.0.0',
    displayName: 'Snow',
    summary: 'A small Workshop database test package.',
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [entryId]: {
        type: 'worldbook',
        content: {
          id: 0,
          keys: [],
          secondary_keys: [],
          comment: 'Snow',
          content: 'A quiet field of snow.',
          constant: false,
          selective: false,
          insertion_order: 100,
          enabled: true,
          position: 'before_char',
          use_regex: true,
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
        },
      },
    },
    ordering: {
      worldbookOrder: [entryId],
      regexOrder: [],
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
}

function createValidTrustedCatalog() {
  return {
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [],
  };
}

function privateAssetSource(
  options: Readonly<{
    privateObjectId: string;
    sha256: string;
    byteLength: number;
  }>,
): ValidationAssetSourceV1 {
  return {
    kind: 'draft_private',
    environment: 'preview',
    privateObjectId: options.privateObjectId,
    blobId: `sha256:${options.sha256}`,
    sha256: options.sha256,
    mimeType: 'image/webp',
    normalizerVersion: 'sharp-static-webp-v1',
    width: 64,
    height: 64,
    byteLength: options.byteLength,
  };
}

type EncodedSnapshot = ReturnType<typeof encodeValidationSnapshot> & Readonly<{
  data: ValidationSnapshotDataV1;
}>;

async function writeCurrentDraftRevision(
  previous: AuthoringDraftDataV1,
  proposed: AuthoringDraftDataV1,
): Promise<ReturnType<typeof encodeCurrentDraft>> {
  const encoded = encodeCurrentDraft(proposed);
  const writes = planAuthoringDraftSliceWrites(previous, previous, proposed);
  await database.query(`
    update workshop_authoring_drafts
    set revision = revision + 1,
        content_hash = $2,
        payload_bytes = $3,
        updated_at = updated_at + interval '1 millisecond'
    where draft_id = $1
  `, [draftId, encoded.hash, encoded.payloadBytes]);
  for (const { address, encoded: slice } of writes) {
    await database.query(`
      insert into workshop_authoring_draft_slices (
        draft_id, draft_revision, kind, item_key, value_envelope,
        value_hash, value_bytes, updated_at
      )
      select draft_id, revision, $2, $3, $4::jsonb, $5, $6, updated_at
      from workshop_authoring_drafts
      where draft_id = $1
      on conflict (draft_id, kind, item_key) do update set
        draft_revision = excluded.draft_revision,
        value_envelope = excluded.value_envelope,
        value_hash = excluded.value_hash,
        value_bytes = excluded.value_bytes,
        updated_at = excluded.updated_at
    `, [
      draftId,
      address.kind,
      address.itemKey,
      JSON.stringify(slice.envelope),
      slice.contentHash,
      slice.payloadBytes,
    ]);
  }
  return encoded;
}

let database: PGlite;
let testDatabase: WorkshopPGliteTestDatabase;
let currentDraft: AuthoringDraftDataV1;
let currentDraftEnvelope: ReturnType<typeof authoringDraftCodec.encode>;
let currentDraftHash: string;

function canonicalPayloadBytes(canonicalJson: string): number {
  return new TextEncoder().encode(canonicalJson).byteLength;
}

function encodeCurrentDraft(draft: AuthoringDraftDataV1) {
  const envelope = authoringDraftCodec.encode(draft);
  const encoded = sha256CanonicalJson(envelope);
  return {
    envelope,
    hash: encoded.sha256,
    payloadBytes: canonicalPayloadBytes(encoded.canonicalJson),
  } as const;
}

function createSnapshot(
  id: string,
  revision: number,
  assetSources: Readonly<Record<string, ValidationAssetSourceV1>> = {},
  baseRelease: ValidationSnapshotDataV1['baseRelease'] = null,
  trustedCatalogVersion: 1 | 2 = 1,
): EncodedSnapshot {
  const trustedCatalog = trustedCatalogVersion === 1
    ? { schemaVersion: 1 as const, data: createValidTrustedCatalog() }
    : trustedCatalogSnapshotCodec.encode(createValidTrustedCatalog());
  const data = validationSnapshotDataSchemaV1.parse({
    packageRecordId,
    packageId,
    packageType: 'mod',
    workItemId,
    draftId,
    revision,
    sourceDraftHash: currentDraftHash,
    baseRelease,
    draft: currentDraftEnvelope,
    assetSources,
    catalogHash: sha256CanonicalJson(trustedCatalog).sha256,
    trustedCatalog,
  });
  const encoded = encodeValidationSnapshot(data);
  return { ...encoded, data, snapshotId: id } as EncodedSnapshot & { snapshotId: string };
}

async function installInheritedReleaseDraft(): Promise<ValidationAssetSourceV1> {
  const previousDraft = currentDraft;
  currentDraft = authoringDraftDataSchemaV1.parse({
    ...createValidValidationDraft(),
    version: '1.0.1',
    readme: '![Snow](assets/snow.webp)\n',
    assets: {
      [inheritedAssetId]: {
        label: 'Snow',
        path: 'assets/snow.webp',
        blobId: inheritedAssetBlobId,
        source: {
          kind: 'inherited_release',
          releaseId: inheritedReleaseId,
          assetId: inheritedAssetId,
          blobId: inheritedAssetBlobId,
        },
      },
    },
  });
  const encodedDraft = encodeCurrentDraft(currentDraft);
  currentDraftEnvelope = encodedDraft.envelope;
  currentDraftHash = encodedDraft.hash;

  await database.exec('set session_replication_role = replica');
  try {
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, approval_decision_id, submission_id,
        package_record_id, work_item_id, snapshot_id, snapshot_hash, validation_run_id,
        ruleset_version, ruleset_manifest_hash, report_hash, content_hash, package_id,
        version, display_name, summary, environment,
        build_plan_envelope, build_plan_hash, build_envelope,
        build_hash, build_profile_hash, authoring_snapshot_hash, manifest_envelope,
        manifest_hash, manifest_byte_length, signature_algorithm, signing_key_id,
        trust_domain, artifact_object_id, artifact_store_identity, artifact_pathname,
        artifact_url, artifact_download_url, artifact_etag, artifact_sha256,
        artifact_byte_length, artifact_content_type, published_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'rules-v1', $11, $12, $13,
        $14, '1.0.0', 'Snow', 'Inherited release fixture.', 'preview',
        '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb,
        $15, '{"schemaVersion":1,"data":{}}'::jsonb, $16, $17, $18,
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb, $19, 1,
        'Ed25519', 'preview-key', 'preview', $20, 'workshop-preview-blob-public',
        $21, 'https://public.example/artifact',
        'https://public.example/artifact?download=1', 'artifact-etag', $22, 1,
        'application/vnd.daoyuan.dymod+zip', statement_timestamp()
      )
    `, [
      inheritedReleaseId,
      '01890d57-02d8-7cc1-98a1-123456789ae0',
      '01890d57-02d8-7cc1-98a1-123456789ae1',
      '01890d57-02d8-7cc1-98a1-123456789ae2',
      submissionId,
      packageRecordId,
      '01890d57-02d8-7cc1-98a1-123456789ae3',
      '01890d57-02d8-7cc1-98a1-123456789ae4',
      '1'.repeat(64),
      '01890d57-02d8-7cc1-98a1-123456789ae5',
      '2'.repeat(64),
      '3'.repeat(64),
      '4'.repeat(64),
      packageId,
      '5'.repeat(64),
      '6'.repeat(64),
      '7'.repeat(64),
      '8'.repeat(64),
      '9'.repeat(64),
      '01890d57-02d8-7cc1-98a1-123456789ae6',
      `packages/${packageRecordId}/releases/1.0.0/artifact.dymod`,
      'a'.repeat(64),
    ]);
    await database.query(`
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ($1, $2)
    `, [assetId, packageRecordId]);
    await database.query(`
      insert into workshop_package_release_assets (
        release_id, package_record_id, asset_id, object_id, label, virtual_path,
        blob_id, sha256, normalizer_version, mime_type, width, height, byte_length,
        blur_data_url, store_identity, pathname, url, download_url, etag
      ) values (
        $1, $2, $3, $4, 'Snow', 'assets/snow.webp', $5, $6,
        'sharp-static-webp-v1', 'image/webp', 64, 64, 4096,
        'data:image/webp;base64,AAAA',
        'workshop-preview-blob-public', $7, 'https://public.example/snow.webp',
        'https://public.example/snow.webp?download=1', 'snow-etag'
      )
    `, [
      inheritedReleaseId,
      packageRecordId,
      assetId,
      '01890d57-02d8-7cc1-98a1-123456789ae7',
      inheritedAssetBlobId,
      inheritedAssetSha256,
      `packages/${packageRecordId}/releases/1.0.0/assets/${inheritedAssetSha256}.webp`,
    ]);
    await database.query(`
      update workshop_package_version_workflows
      set base_release_id = $1
      where work_item_id = $2
    `, [inheritedReleaseId, workItemId]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
  await database.exec('begin');
  try {
    await writeCurrentDraftRevision(previousDraft, currentDraft);
    await database.query(`
      update workshop_profile_usage set mutable_draft_bytes = $2 where profile_id = $1
    `, [profileId, encodedDraft.payloadBytes]);
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback').catch(() => undefined);
    throw error;
  }

  return {
    kind: 'inherited_release',
    environment: 'preview',
    releaseId: inheritedReleaseId,
    assetId: inheritedAssetId,
    blobId: inheritedAssetBlobId,
    sha256: inheritedAssetSha256,
    mimeType: 'image/webp',
    normalizerVersion: 'sharp-static-webp-v1',
    width: 64,
    height: 64,
    byteLength: 4096,
  };
}

async function insertSnapshot(
  encoded: EncodedSnapshot,
  id: string,
  contentEnvelope: unknown = encoded.envelope,
): Promise<void> {
  await database.query(`
    insert into workshop_validation_snapshots (
      snapshot_id, package_record_id, work_item_id, draft_id, revision,
      source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
      created_by_profile_id
    ) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
  `, [
    id,
    packageRecordId,
    workItemId,
    draftId,
    encoded.data.revision,
    encoded.data.sourceDraftHash,
    encoded.snapshotHash,
    JSON.stringify(contentEnvelope),
    canonicalPayloadBytes(encoded.canonicalJson),
    profileId,
  ]);
}

function createRulesetDescriptor(
  descriptorRulesetVersion: string = rulesetVersion,
  definitionHash: string = ruleDefinitionHash,
) {
  return createValidationRulesetDescriptor({
    rulesetVersion: descriptorRulesetVersion,
    rules: [{
      ordinal: 0,
      ruleId,
      ruleVersion,
      definitionHash,
      severity: 'error',
      target: 'snapshot',
    }],
  });
}

async function insertRuleset(
  descriptor: ReturnType<typeof createRulesetDescriptor>,
  descriptorEnvelope: unknown = { schemaVersion: 1, data: descriptor },
): Promise<void> {
  await database.query(`
    insert into workshop_validation_rulesets (
      ruleset_version, manifest_hash, descriptor_envelope
    ) values ($1, $2, $3::jsonb)
  `, [
    descriptor.rulesetVersion,
    descriptor.manifestHash,
    JSON.stringify(descriptorEnvelope),
  ]);
}

async function installSealedRuleset(
  descriptor: ReturnType<typeof createRulesetDescriptor> = createRulesetDescriptor(),
  descriptorEnvelope: unknown = { schemaVersion: 1, data: descriptor },
): Promise<string> {
  await database.query(`
    insert into workshop_validation_rules (rule_id, rule_version, definition_hash)
    values ($1, $2, $3)
  `, [ruleId, ruleVersion, ruleDefinitionHash]);
  await insertRuleset(descriptor, descriptorEnvelope);
  await database.query(`
    insert into workshop_validation_ruleset_rules (
      ruleset_version, ordinal, rule_id, rule_version, severity, target
    ) values ($1, 0, $2, $3, 'error', 'snapshot')
  `, [descriptor.rulesetVersion, ruleId, ruleVersion]);
  await database.query(`
    update workshop_validation_rulesets
    set sealed_at = statement_timestamp()
    where ruleset_version = $1
  `, [descriptor.rulesetVersion]);
  return descriptor.manifestHash;
}

async function insertQueuedRun(
  runId: string,
  encoded: EncodedSnapshot,
  manifestHash: string,
): Promise<void> {
  await database.query(`
    insert into workshop_validation_runs (
      validation_run_id, snapshot_id, package_record_id, work_item_id, draft_id,
      revision, snapshot_hash, ruleset_version, ruleset_manifest_hash,
      created_by_profile_id
    ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
  `, [
    runId,
    snapshotId,
    packageRecordId,
    workItemId,
    draftId,
    encoded.data.revision,
    encoded.snapshotHash,
    rulesetVersion,
    manifestHash,
    profileId,
  ]);
}

async function claimRun(runId: string, token: string): Promise<void> {
  await database.query(`
    update workshop_validation_runs
    set status = 'running', workflow_run_id = 'validation:migration-fixture',
        claim_token = $2, claim_generation = 1, attempt_count = 1,
        claim_acquired_at = statement_timestamp(),
        claim_expires_at = statement_timestamp() + interval '45 seconds',
        started_at = statement_timestamp(), updated_at = statement_timestamp()
    where validation_run_id = $1
  `, [runId, token]);
}

function createReport(
  runId: string,
  encoded: EncodedSnapshot,
  status: 'completed' | 'failed',
) {
  const base = {
    validationRunId: runId,
    snapshotId,
    draftId,
    revision: encoded.data.revision,
    sourceDraftHash: encoded.data.sourceDraftHash,
    snapshotHash: encoded.snapshotHash,
    catalogHash: encoded.data.catalogHash ?? catalogHashFallback,
    rulesetVersion,
    rulesetManifestHash: '',
  };
  return status === 'completed'
    ? { ...base, status, findings: [], summary: {
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      gate: 'passed' as const,
    } }
    : { ...base, status, failure: {
      code: 'rule_execution_failed' as const,
      message: 'Validation worker failed safely.',
      retryable: true,
    } };
}

async function finalizeRun(
  runId: string,
  token: string,
  encoded: EncodedSnapshot,
  manifestHash: string,
  status: 'completed' | 'failed',
): Promise<ReturnType<typeof encodeValidationExecutionReport>> {
  const report = encodeValidationExecutionReport({
    ...createReport(runId, encoded, status),
    rulesetManifestHash: manifestHash,
  });
  const projection = status === 'completed'
    ? projectValidationSnapshotToSubmissionContent(encoded.data)
    : null;
  if (projection !== null && !projection.success) {
    throw new Error('Expected a strict submission candidate for a passing report');
  }
  const candidate = projection?.success
    ? encodeSubmissionContent(projection.data)
    : null;
  await database.query(`
    update workshop_validation_runs
    set status = $2::workshop_validation_run_status,
        claim_expires_at = null, report_envelope = $3::jsonb,
        report_hash = $4,
        error_count = case when $2::text = 'completed' then 0 else null end,
        warning_count = case when $2::text = 'completed' then 0 else null end,
        info_count = case when $2::text = 'completed' then 0 else null end,
        submission_candidate_envelope = $5::jsonb,
        submission_content_hash = $6,
        submission_payload_bytes = $7,
        completed_at = statement_timestamp(), updated_at = statement_timestamp()
    where validation_run_id = $1 and claim_token = $8
  `, [
    runId,
    status,
    JSON.stringify(report.envelope),
    report.reportHash,
    candidate === null ? null : JSON.stringify(candidate.envelope),
    candidate?.contentHash ?? null,
    candidate?.payloadBytes ?? null,
    token,
  ]);
  return report;
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  currentDraft = createValidValidationDraft();
  const encodedDraft = encodeCurrentDraft(currentDraft);
  currentDraftEnvelope = encodedDraft.envelope;
  currentDraftHash = encodedDraft.hash;

  await database.exec(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values (
      '${profileId}', 'dsk_v1_${'b'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
    );
    insert into workshop_profile_usage (profile_id, mutable_draft_bytes)
    values ('${profileId}', ${encodedDraft.payloadBytes});
    insert into workshop_packages (
      package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
    ) values (
      '${packageRecordId}', 'mod', 'snow', '${profileId}', '${publisherId}', '${profileId}'
    );
    insert into workshop_package_version_workflows (
      work_item_id, package_record_id, created_by_profile_id
    ) values ('${workItemId}', '${packageRecordId}', '${profileId}');
  `);
  await database.query(`
    insert into workshop_authoring_drafts (
      draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
      base_content_hash, base_payload_bytes,
      created_by_profile_id, updated_by_profile_id
    ) values ($1, $2, $3::jsonb, $4, $5, $4, $5, $6, $6)
  `, [
    draftId,
    workItemId,
    JSON.stringify(currentDraftEnvelope),
    currentDraftHash,
    encodedDraft.payloadBytes,
    profileId,
  ]);
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Workshop validation and submission migration', () => {
  it('enforces validation snapshot byte and retained-count quotas in the database', async () => {
    const encoded = createSnapshot(snapshotId, 0);
    const insertQuotaFixture = (
      id: string,
      hash: string,
      payloadBytes: number,
    ) => database.query(`
      insert into workshop_validation_snapshots (
        snapshot_id, package_record_id, work_item_id, draft_id, revision,
        source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
        created_by_profile_id
      ) values ($1, $2, $3, $4, 0, $5, $6, $7::jsonb, $8, $9)
    `, [
      id,
      packageRecordId,
      workItemId,
      draftId,
      currentDraftHash,
      hash,
      JSON.stringify(encoded.envelope),
      payloadBytes,
      profileId,
    ]);
    await database.exec(`
      alter table workshop_validation_snapshots
        disable trigger workshop_validation_snapshots_validate_insert;
      alter table workshop_validation_snapshots
        disable trigger workshop_validation_snapshots_sources_complete;
    `);
    try {
      await expect(insertQuotaFixture(
        '01890d57-02d8-7cc1-98a1-000000000ffe',
        'f'.repeat(64),
        16 * 1024 * 1024 + 1,
      )).rejects.toThrow('snapshot retention quota exceeded');

      for (let index = 0; index < 32; index += 1) {
        await insertQuotaFixture(
          `01890d57-02d8-7cc1-98a1-${(0x1000 + index)
            .toString(16)
            .padStart(12, '0')}`,
          index.toString(16).padStart(64, '0'),
          1,
        );
      }
      await expect(insertQuotaFixture(
        '01890d57-02d8-7cc1-98a1-000000001020',
        'e'.repeat(64),
        1,
      )).rejects.toThrow('snapshot retention quota exceeded');

      await database.exec('delete from workshop_validation_snapshots');
      for (let index = 0; index < 16; index += 1) {
        await insertQuotaFixture(
          `01890d57-02d8-7cc1-98a1-${(0x2000 + index)
            .toString(16)
            .padStart(12, '0')}`,
          (0x100 + index).toString(16).padStart(64, '0'),
          16 * 1024 * 1024,
        );
      }
      await expect(insertQuotaFixture(
        '01890d57-02d8-7cc1-98a1-000000002010',
        'd'.repeat(64),
        1,
      )).rejects.toThrow('snapshot retention quota exceeded');
    } finally {
      await database.exec(`
        alter table workshop_validation_snapshots
          enable trigger workshop_validation_snapshots_validate_insert;
        alter table workshop_validation_snapshots
          enable trigger workshop_validation_snapshots_sources_complete;
      `);
    }
  });

  it('accepts current trusted catalogs and rejects unknown future versions', async () => {
    const encoded = createSnapshot(snapshotId, 0, {}, null, 2);
    const futureEvidence = structuredClone(encoded.envelope) as unknown as {
      data: { trustedCatalog: { schemaVersion: number } };
    };
    futureEvidence.data.trustedCatalog.schemaVersion = 3;
    const stringVersionEvidence = structuredClone(encoded.envelope) as unknown as {
      data: { trustedCatalog: { schemaVersion: number | string } };
    };
    stringVersionEvidence.data.trustedCatalog.schemaVersion = '2';

    await expect(insertSnapshot(
      encoded,
      duplicateSnapshotId,
      futureEvidence,
    )).rejects.toThrow('Workshop validation snapshot is not an exact Draft projection');
    await expect(insertSnapshot(
      encoded,
      duplicateSnapshotId,
      stringVersionEvidence,
    )).rejects.toThrow('Workshop validation snapshot is not an exact Draft projection');
    await expect(insertSnapshot(encoded, snapshotId)).resolves.toBeUndefined();
  });

  it('rejects incompatible ruleset envelopes without poisoning an identity', async () => {
    await expect(database.query(`
      insert into workshop_validation_rulesets (
        ruleset_version, manifest_hash, descriptor_envelope
      ) values ($1, $2, '{}'::jsonb)
    `, [rulesetVersion, 'a'.repeat(64)])).rejects.toThrow(
      'descriptor does not match its identity',
    );
    await expect(database.query(`
      insert into workshop_validation_rulesets (
        ruleset_version, manifest_hash, descriptor_envelope
      ) values ($1, $2, $3::jsonb)
    `, [
      rulesetVersion,
      'a'.repeat(64),
      JSON.stringify({ data: {} }),
    ])).rejects.toThrow('descriptor does not match its identity');
    await expect(database.query(`
      insert into workshop_validation_rulesets (
        ruleset_version, manifest_hash, descriptor_envelope
      ) values ($1, $2, $3::jsonb)
    `, [
      rulesetVersion,
      'a'.repeat(64),
      JSON.stringify({ schemaVersion: 1 }),
    ])).rejects.toThrow('descriptor does not match its identity');
    await expect(database.query(`
      insert into workshop_validation_rulesets (
        ruleset_version, manifest_hash, descriptor_envelope
      ) values ($1, $2, $3::jsonb)
    `, [
      rulesetVersion,
      'a'.repeat(64),
      JSON.stringify({ schemaVersion: 1, data: {} }),
    ])).rejects.toThrow('descriptor does not match its identity');

    const manifestHash = await installSealedRuleset();
    expect(manifestHash).toMatch(/^[0-9a-f]{64}$/u);

    const futureDescriptor = createRulesetDescriptor('workshop-future');
    await expect(insertRuleset(futureDescriptor, {
      schemaVersion: 2,
      data: futureDescriptor,
    })).rejects.toThrow('descriptor does not match its identity');

    const extendedMemberDescriptor = createRulesetDescriptor('workshop-member-extension');
    await expect(insertRuleset(extendedMemberDescriptor, {
      schemaVersion: 1,
      data: {
        ...extendedMemberDescriptor,
        rules: [{
          ...extendedMemberDescriptor.rules[0],
          memberExtension: 'members-remain-strict',
        }],
      },
    })).rejects.toThrow('descriptor contains an invalid rule identity');

    const malformedMemberHashDescriptor = createRulesetDescriptor('workshop-member-hash');
    await expect(insertRuleset(malformedMemberHashDescriptor, {
      schemaVersion: 1,
      data: {
        ...malformedMemberHashDescriptor,
        rules: [{
          ...malformedMemberHashDescriptor.rules[0],
          definitionHash: 'not-a-sha256',
        }],
      },
    })).rejects.toThrow('descriptor contains an invalid rule identity');

    const mismatchedManifestDescriptor = createRulesetDescriptor('workshop-manifest-mismatch');
    await expect(insertRuleset(mismatchedManifestDescriptor, {
      schemaVersion: 1,
      data: {
        ...mismatchedManifestDescriptor,
        manifestHash: 'f'.repeat(64),
      },
    })).rejects.toThrow('descriptor does not match its identity');

    const unknownRuleDescriptor = createRulesetDescriptor(
      'workshop-recovered',
      'f'.repeat(64),
    );
    await expect(insertRuleset(unknownRuleDescriptor)).rejects.toThrow(
      'descriptor references an unknown rule identity',
    );

    const recoveredDescriptor = createRulesetDescriptor('workshop-recovered');
    await expect(insertRuleset(recoveredDescriptor)).resolves.toBeUndefined();

    await expect(database.query(`
      update workshop_authoring_drafts
      set content_envelope = '{}'::jsonb,
          content_hash = $2,
          revision = revision + 1
      where draft_id = $1
    `, [draftId, 'a'.repeat(64)])).rejects.toThrow(
      'Workshop draft base storage is immutable',
    );
    await database.exec('set session_replication_role = replica');
    try {
      await expect(database.query(`
        update workshop_authoring_drafts
        set content_envelope = '{}'::jsonb
        where draft_id = $1
      `, [draftId])).rejects.toThrow(
        'workshop_authoring_drafts_content_envelope',
      );
    } finally {
      await database.exec('set session_replication_role = origin');
    }
    await expect(database.query(`
      insert into workshop_package_audit_events (
        event_id, package_record_id, event_type, details_envelope
      ) values ('01890d57-02d8-7cc1-98a1-123456789ae1', $1, 'test', '{}'::jsonb)
    `, [packageRecordId])).rejects.toThrow(
      'workshop_package_audit_events_details_envelope',
    );
    await expect(database.query(`
      insert into workshop_security_audit_events (
        event_id, event_type, details_envelope
      ) values ('01890d57-02d8-7cc1-98a1-123456789ae2', 'test', '{}'::jsonb)
    `)).rejects.toThrow('workshop_security_audit_events_details_envelope');
  });

  it('seals exact code rulesets and keeps rule history append-only', async () => {
    const descriptor = createRulesetDescriptor();
    const manifestHash = await installSealedRuleset(descriptor, {
      schemaVersion: 1,
      transportExtension: 'same-version-root-extension',
      data: {
        ...descriptor,
        displayExtension: 'same-version-data-extension',
      },
    });
    const sealed = await database.query<{
      data_extension: string;
      embedded_manifest_hash: string;
      manifest_hash: string;
      root_extension: string;
      sealed: boolean;
    }>(`
      select
        manifest_hash,
        descriptor_envelope #>> '{data,manifestHash}' as embedded_manifest_hash,
        descriptor_envelope ->> 'transportExtension' as root_extension,
        descriptor_envelope #>> '{data,displayExtension}' as data_extension,
        sealed_at is not null as sealed
      from workshop_validation_rulesets
      where ruleset_version = $1
    `, [rulesetVersion]);
    expect(sealed.rows).toEqual([{
      data_extension: 'same-version-data-extension',
      embedded_manifest_hash: manifestHash,
      manifest_hash: manifestHash,
      root_extension: 'same-version-root-extension',
      sealed: true,
    }]);

    await expect(database.query(`
      update workshop_validation_rulesets
      set descriptor_envelope = descriptor_envelope || '{"late":true}'::jsonb
      where ruleset_version = $1
    `, [rulesetVersion])).rejects.toThrow('ruleset identity is immutable');

    await expect(database.query(`
      update workshop_validation_ruleset_rules
      set severity = 'warning'
      where ruleset_version = $1 and ordinal = 0
    `, [rulesetVersion])).rejects.toThrow('membership is immutable');
    await expect(database.query(`
      insert into workshop_validation_ruleset_rules (
        ruleset_version, ordinal, rule_id, rule_version, severity, target
      ) values ($1, 1, 'package.secondary', 'v1', 'warning', 'package')
    `, [rulesetVersion])).rejects.toThrow('Sealed Workshop validation rulesets are immutable');
    await expect(database.query(`
      update workshop_validation_rules set definition_hash = $3
      where rule_id = $1 and rule_version = $2
    `, [ruleId, ruleVersion, 'e'.repeat(64)])).rejects.toThrow('rule identities are immutable');

    const mismatchedDescriptor = createValidationRulesetDescriptor({
      rulesetVersion: 'workshop-v2',
      rules: [{
        ordinal: 0,
        ruleId,
        ruleVersion,
        definitionHash: ruleDefinitionHash,
        severity: 'error',
        target: 'snapshot',
      }],
    });
    await database.query(`
      insert into workshop_validation_rulesets (
        ruleset_version, manifest_hash, descriptor_envelope
      ) values ('workshop-v2', $1, $2::jsonb)
    `, [
      mismatchedDescriptor.manifestHash,
      JSON.stringify({ schemaVersion: 1, data: mismatchedDescriptor }),
    ]);
    await database.exec(`
      insert into workshop_validation_ruleset_rules (
        ruleset_version, ordinal, rule_id, rule_version, severity, target
      ) values ('workshop-v2', 0, '${ruleId}', '${ruleVersion}', 'warning', 'snapshot')
    `);
    await expect(database.exec(`
      update workshop_validation_rulesets
      set sealed_at = statement_timestamp()
      where ruleset_version = 'workshop-v2'
    `)).rejects.toThrow('descriptor and rows disagree');
  });

  it('binds reusable snapshots to fenced terminal validation reports', async () => {
    const manifestHash = await installSealedRuleset();
    const encoded = createSnapshot(snapshotId, 0);
    const incompleteEvidence = structuredClone(encoded.envelope);
    delete (incompleteEvidence.data as Partial<ValidationSnapshotDataV1>).catalogHash;
    await expect(insertSnapshot(
      encoded,
      duplicateSnapshotId,
      incompleteEvidence,
    )).rejects.toThrow('workshop_validation_snapshots_frozen_evidence');
    await insertSnapshot(encoded, snapshotId);
    await expect(insertSnapshot(encoded, duplicateSnapshotId)).rejects.toThrow(
      'workshop_validation_snapshots_draft_revision_hash_unique',
    );

    const inherited = createSnapshot(inheritedSnapshotId, 0, {}, {
      releaseId: inheritedReleaseId,
      version: '1.0.0',
    });
    await expect(insertSnapshot(inherited, inheritedSnapshotId)).rejects.toThrow(
      'First-release validation cannot inherit release assets',
    );

    await insertQueuedRun(validationRunId, encoded, manifestHash);
    await expect(insertQueuedRun(competingRunId, encoded, manifestHash)).rejects.toThrow(
      'workshop_validation_runs_reusable_unique',
    );
    await expect(database.query(`
      update workshop_validation_runs
      set status = 'running', workflow_run_id = 'validation:migration-fixture',
          claim_token = $2, claim_generation = 1, attempt_count = 1,
          claim_acquired_at = statement_timestamp(),
          claim_expires_at = statement_timestamp() + interval '46 seconds',
          started_at = statement_timestamp(), updated_at = statement_timestamp()
      where validation_run_id = $1
    `, [validationRunId, claimToken])).rejects.toThrow(
      'Workshop validation run claim is invalid',
    );
    await claimRun(validationRunId, claimToken);

    const validReport = encodeValidationExecutionReport({
      ...createReport(validationRunId, encoded, 'completed'),
      rulesetManifestHash: manifestHash,
    });
    const invalidReport = structuredClone(validReport.envelope);
    if (invalidReport.data.status !== 'completed') {
      throw new Error('Expected a completed validation report fixture');
    }
    invalidReport.data.summary.warningCount = 1;
    await expect(database.query(`
      update workshop_validation_runs
      set status = 'completed', claim_expires_at = null,
          report_envelope = $2::jsonb, report_hash = $3,
          error_count = 0, warning_count = 0, info_count = 0,
          completed_at = statement_timestamp(), updated_at = statement_timestamp()
      where validation_run_id = $1
    `, [validationRunId, JSON.stringify(invalidReport), 'a'.repeat(64)]))
      .rejects.toThrow('findings do not match the sealed ruleset');

    const catalogDriftReport = structuredClone(validReport.envelope);
    catalogDriftReport.data.catalogHash = 'e'.repeat(64);
    await expect(database.query(`
      update workshop_validation_runs
      set status = 'completed', claim_expires_at = null,
          report_envelope = $2::jsonb, report_hash = $3,
          error_count = 0, warning_count = 0, info_count = 0,
          completed_at = statement_timestamp(), updated_at = statement_timestamp()
      where validation_run_id = $1
    `, [validationRunId, JSON.stringify(catalogDriftReport), 'b'.repeat(64)]))
      .rejects.toThrow('report identity does not match its run');

    await expect(database.query(`
      update workshop_validation_runs
      set status = 'completed', claim_generation = 2, attempt_count = 2,
          claim_expires_at = null, report_envelope = $2::jsonb, report_hash = $3,
          error_count = 0, warning_count = 0, info_count = 0,
          completed_at = statement_timestamp(), updated_at = statement_timestamp()
      where validation_run_id = $1
    `, [validationRunId, JSON.stringify(validReport.envelope), validReport.reportHash]))
      .rejects.toThrow('lost its claim fence');

    const report = await finalizeRun(
      validationRunId,
      claimToken,
      encoded,
      manifestHash,
      'completed',
    );
    const terminal = await database.query<{
      status: string;
      claim_token: string;
      claim_generation: number;
      claim_expires_at: Date | null;
      report_hash: string;
    }>(`
      select status, claim_token, claim_generation, claim_expires_at, report_hash
      from workshop_validation_runs where validation_run_id = $1
    `, [validationRunId]);
    expect(terminal.rows).toEqual([{
      status: 'completed',
      claim_token: claimToken,
      claim_generation: 1,
      claim_expires_at: null,
      report_hash: report.reportHash,
    }]);
    await expect(database.query(`
      update workshop_validation_runs set updated_at = clock_timestamp()
      where validation_run_id = $1
    `, [validationRunId])).rejects.toThrow('Terminal Workshop validation runs are immutable');
    await expect(database.query(`
      delete from workshop_validation_snapshots where snapshot_id = $1
    `, [snapshotId])).resolves.toMatchObject({ affectedRows: 1 });
  });

  it('rejects validation lineage outside the JavaScript integer boundary', async () => {
    const manifestHash = await installSealedRuleset();
    const encoded = createSnapshot(snapshotId, 0);
    await insertSnapshot(encoded, snapshotId);
    await insertQueuedRun(validationRunId, encoded, manifestHash);

    await database.exec('set session_replication_role = replica');
    try {
      await expect(database.query(`
        update workshop_validation_snapshots
        set revision = 9007199254740992
        where snapshot_id = $1
      `, [snapshotId])).rejects.toThrow('workshop_validation_snapshots_revision');
      await expect(database.query(`
        update workshop_validation_runs
        set revision = 9007199254740992
        where validation_run_id = $1
      `, [validationRunId])).rejects.toThrow('workshop_validation_runs_revision');
      await expect(database.query(`
        update workshop_validation_snapshots
        set payload_bytes = 9007199254740992
        where snapshot_id = $1
      `, [snapshotId])).rejects.toThrow('workshop_validation_snapshots_payload_bytes');
    } finally {
      await database.exec('set session_replication_role = origin');
    }
  });

  it('accepts exact inherited evidence only for a same-package base release', async () => {
    const inheritedSource = await installInheritedReleaseDraft();
    const inherited = createSnapshot(
      inheritedSnapshotId,
      1,
      { [inheritedAssetId]: inheritedSource },
      { releaseId: inheritedReleaseId, version: '1.0.0' },
    );

    await expect(insertSnapshot(inherited, inheritedSnapshotId)).resolves.toBeUndefined();
    await expect(database.query(`
      select content_envelope #>> '{data,baseRelease,releaseId}' as release_id,
        content_envelope #>> $2::text[] as asset_release_id,
        content_envelope #>> $3::text[] as asset_blob_id
      from workshop_validation_snapshots where snapshot_id = $1
    `, [
      inheritedSnapshotId,
      ['data', 'assetSources', inheritedAssetId, 'releaseId'],
      ['data', 'assetSources', inheritedAssetId, 'blobId'],
    ])).resolves.toMatchObject({
      rows: [{
        release_id: inheritedReleaseId,
        asset_release_id: inheritedReleaseId,
        asset_blob_id: inheritedAssetBlobId,
      }],
    });
  });

  it('retries infrastructure failures as a new immutable run', async () => {
    const manifestHash = await installSealedRuleset();
    const encoded = createSnapshot(snapshotId, 0);
    await insertSnapshot(encoded, snapshotId);
    await insertQueuedRun(validationRunId, encoded, manifestHash);
    await claimRun(validationRunId, claimToken);
    await finalizeRun(validationRunId, claimToken, encoded, manifestHash, 'failed');

    await insertQueuedRun(retryRunId, encoded, manifestHash);
    const attempts = await database.query<{ validation_run_id: string; status: string }>(`
      select validation_run_id, status
      from workshop_validation_runs
      where snapshot_id = $1
      order by created_at, validation_run_id
    `, [snapshotId]);
    expect(attempts.rows).toEqual(expect.arrayContaining([
      { validation_run_id: validationRunId, status: 'failed' },
      { validation_run_id: retryRunId, status: 'queued' },
    ]));
    await expect(database.query(`
      delete from workshop_validation_runs where validation_run_id = $1
    `, [validationRunId])).rejects.toThrow('Workshop validation run history is immutable');
  });

  it('keeps submitted transient until the same transaction reaches review', async () => {
    const manifestHash = await installSealedRuleset();
    const encoded = createSnapshot(snapshotId, 0);
    await insertSnapshot(encoded, snapshotId);
    await insertQueuedRun(validationRunId, encoded, manifestHash);
    await claimRun(validationRunId, claimToken);
    const report = await finalizeRun(
      validationRunId,
      claimToken,
      encoded,
      manifestHash,
      'completed',
    );
    const projection = projectValidationSnapshotToSubmissionContent(encoded.data);
    if (!projection.success) throw new Error('Expected a strict submission projection');
    const content = encodeSubmissionContent(projection.data);
    const encodedQueueSummary = encodeSubmissionReviewQueueSummary(projection.data);

    await database.exec('begin');
    await database.query(`
      update workshop_authoring_drafts
      set frozen_at = statement_timestamp()
      where draft_id = $1
    `, [draftId]);
    await database.query(`
      update workshop_package_version_workflows
      set status = 'submitted', updated_at = statement_timestamp()
      where work_item_id = $1
    `, [workItemId]);
    await database.query(`
      update workshop_profile_usage
      set mutable_draft_bytes = 0, updated_at = statement_timestamp()
      where profile_id = $1
    `, [profileId]);
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id, draft_id, revision,
        snapshot_id, snapshot_hash, validation_run_id, ruleset_version,
        ruleset_manifest_hash, report_hash, content_envelope, content_hash,
        payload_bytes, review_queue_summary_envelope, version, submitted_by_profile_id
      ) values (
        $1, $2, $3, $4, $5, 0, $6, $7, $8, $9, $10, $11,
        $12::jsonb, $13, $14, $15::jsonb, '1.0.0', $16
      )
    `, [
      submissionId,
      packageRecordId,
      packageId,
      workItemId,
      draftId,
      snapshotId,
      encoded.snapshotHash,
      validationRunId,
      rulesetVersion,
      manifestHash,
      report.reportHash,
      JSON.stringify(content.envelope),
      content.contentHash,
      content.payloadBytes,
      JSON.stringify(encodedQueueSummary.envelope),
      profileId,
    ]);
    await expect(database.exec('commit')).rejects.toThrow(
      'submission promotion is not atomic',
    );
    await database.exec('rollback');
  });

  it('promotes private image retention atomically and preserves root cascade deletion', async () => {
    const sha256 = 'f'.repeat(64);
    const blobId = `sha256:${sha256}`;
    await database.exec(`
      begin;
      update workshop_profile_usage
      set private_blob_reserved_bytes = 8392704
      where profile_id = '${profileId}';
      insert into workshop_image_upload_intents (
        upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
        environment, state, quarantine_pathname, declared_byte_length, reserved_bytes,
        uploaded_byte_length, uploaded_content_type, uploaded_etag, uploaded_at,
        private_object_id, lease_id, lease_acquired_at, lease_expires_at, attempt_count,
        upload_token_expires_at, expires_at, raw_reconcile_until_at
      ) values (
        '${uploadIntentId}', '${clientRequestId}', '${profileId}', '${packageRecordId}',
        '${draftId}', 'preview', 'processing', 'quarantine/${uploadIntentId}/source',
        4096, 8392704, 4096, 'image/png', 'raw-etag-m9', statement_timestamp(),
        '${privateObjectId}', '${normalizationLeaseId}', statement_timestamp(),
        statement_timestamp() + interval '5 minutes', 1,
        statement_timestamp() + interval '5 minutes',
        statement_timestamp() + interval '5 hours',
        statement_timestamp() + interval '5 hours'
      );
      commit;
      insert into workshop_private_image_objects (
        private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
        environment, pathname, blob_id, sha256, mime_type,
        normalizer_version, width, height, byte_length, blur_data_url
      ) values (
        '${privateObjectId}', '${uploadIntentId}', '${profileId}', '${packageRecordId}',
        'preview',
        'packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${sha256}.webp',
        '${blobId}', '${sha256}', 'image/webp', 'sharp-static-webp-v1', 64, 64, 4096
        , 'data:image/webp;base64,AAAA'
      );
      begin;
      update workshop_profile_usage
      set private_blob_reserved_bytes = 4096, private_blob_bytes = 4096
      where profile_id = '${profileId}';
      update workshop_private_image_objects
      set state = 'active', blob_url = 'https://private.example/${privateObjectId}',
          etag = 'etag-m9', unreferenced_at = statement_timestamp(),
          updated_at = statement_timestamp()
      where private_object_id = '${privateObjectId}';
      update workshop_image_upload_intents
      set state = 'ready', reserved_bytes = 4096,
          lease_id = null, lease_acquired_at = null, lease_expires_at = null,
          ready_at = statement_timestamp(),
          cleanup_next_attempt_at = upload_token_expires_at + interval '3 minutes',
          updated_at = statement_timestamp()
      where upload_intent_id = '${uploadIntentId}';
      commit;
      insert into workshop_package_asset_identities (asset_id, package_record_id)
      values ('${assetId}', '${packageRecordId}');
    `);

    const assetKey = `asset_${assetId}`;
    const assetSource = privateAssetSource({ privateObjectId, sha256, byteLength: 4096 });
    const previousDraft = currentDraft;
    currentDraft = authoringDraftDataSchemaV1.parse({
      ...currentDraft,
      assets: {
        [assetKey]: {
          label: 'Snow cover',
          path: 'assets/snow.webp',
          blobId,
          source: { kind: 'draft_private', privateObjectId, blobId },
        },
      },
    });
    const encodedDraft = encodeCurrentDraft(currentDraft);
    currentDraftEnvelope = encodedDraft.envelope;
    currentDraftHash = encodedDraft.hash;
    await database.exec('begin');
    await writeCurrentDraftRevision(previousDraft, currentDraft);
    await database.query(`
      update workshop_profile_usage
      set mutable_draft_bytes = $1, updated_at = statement_timestamp()
      where profile_id = $2
    `, [encodedDraft.payloadBytes, profileId]);
    await database.query(`
      insert into workshop_draft_private_image_references (
        draft_id, asset_id, private_object_id, package_record_id
      ) values ($1, $2, $3, $4)
    `, [
      draftId,
      assetId,
      privateObjectId,
      packageRecordId,
    ]);
    await database.exec('commit');

    const encoded = createSnapshot(snapshotId, 1, { [assetKey]: assetSource });
    const missingSource = structuredClone(encoded.envelope);
    missingSource.data.assetSources = {};
    await expect(insertSnapshot(
      encoded,
      duplicateSnapshotId,
      missingSource,
    )).rejects.toThrow('asset sources do not exactly cover its Draft');
    await database.exec('begin');
    await insertSnapshot(encoded, snapshotId);
    await database.query(`
      insert into workshop_validation_snapshot_private_image_sources (
        snapshot_id, package_record_id, asset_id, private_object_id, blob_id
      ) values ($1, $2, $3, $4, $5)
    `, [snapshotId, packageRecordId, assetId, privateObjectId, blobId]);
    await database.exec('commit');

    const manifestHash = await installSealedRuleset();
    await insertQueuedRun(validationRunId, encoded, manifestHash);
    await claimRun(validationRunId, claimToken);
    const report = await finalizeRun(
      validationRunId,
      claimToken,
      encoded,
      manifestHash,
      'completed',
    );
    const projection = projectValidationSnapshotToSubmissionContent(encoded.data);
    if (!projection.success) throw new Error('Expected a strict submission projection');
    const content = encodeSubmissionContent(projection.data);
    const encodedQueueSummary = encodeSubmissionReviewQueueSummary(projection.data);

    await database.exec('begin');
    await database.query(`
      update workshop_authoring_drafts
      set frozen_at = statement_timestamp()
      where draft_id = $1
    `, [draftId]);
    await database.query(`
      update workshop_package_version_workflows
      set status = 'submitted', updated_at = statement_timestamp()
      where work_item_id = $1
    `, [workItemId]);
    await database.query(`
      update workshop_profile_usage
      set mutable_draft_bytes = 0, updated_at = statement_timestamp()
      where profile_id = $1
    `, [profileId]);
    await database.query(`
      insert into workshop_submissions (
        submission_id, package_record_id, package_id, work_item_id, draft_id, revision,
        snapshot_id, snapshot_hash, validation_run_id, ruleset_version,
        ruleset_manifest_hash, report_hash, content_envelope, content_hash,
        payload_bytes, review_queue_summary_envelope, version, submitted_by_profile_id
      ) values (
        $1, $2, $3, $4, $5, 1, $6, $7, $8, $9, $10, $11,
        $12::jsonb, $13, $14, $15::jsonb, '1.0.0', $16
      )
    `, [
      submissionId,
      packageRecordId,
      packageId,
      workItemId,
      draftId,
      snapshotId,
      encoded.snapshotHash,
      validationRunId,
      rulesetVersion,
      manifestHash,
      report.reportHash,
      JSON.stringify(content.envelope),
      content.contentHash,
      content.payloadBytes,
      JSON.stringify(encodedQueueSummary.envelope),
      profileId,
    ]);
    await database.query(`
      insert into workshop_submission_private_image_references (
        submission_id, snapshot_id, package_record_id, asset_id, private_object_id, blob_id
      ) values ($1, $2, $3, $4, $5, $6)
    `, [
      submissionId,
      snapshotId,
      packageRecordId,
      assetId,
      privateObjectId,
      blobId,
    ]);
    const retained = await database.query<{
      reference_count: number;
      mutable_reference_count: number;
    }>(`
      select reference_count::int, mutable_reference_count::int
      from workshop_private_image_objects where private_object_id = $1
    `, [privateObjectId]);
    expect(retained.rows).toEqual([{ reference_count: 2, mutable_reference_count: 1 }]);

    await database.query(`
      delete from workshop_draft_private_image_references
      where draft_id = $1 and asset_id = $2
    `, [draftId, assetId]);
    await database.query(`
      update workshop_package_version_workflows
      set status = 'awaiting_review', updated_at = statement_timestamp()
      where work_item_id = $1
    `, [workItemId]);
    const promoted = await database.query<{
      reference_count: number;
      mutable_reference_count: number;
      private_blob_bytes: number;
      quota_released_at: Date | null;
      unreferenced_at: Date | null;
    }>(`
      select object.reference_count::int, object.mutable_reference_count::int,
             usage.private_blob_bytes::int, object.quota_released_at,
             object.unreferenced_at
      from workshop_private_image_objects as object
      join workshop_profile_usage as usage on usage.profile_id = object.owner_profile_id
      where object.private_object_id = $1
    `, [privateObjectId]);
    expect(promoted.rows).toEqual([{
      reference_count: 1,
      mutable_reference_count: 0,
      private_blob_bytes: 0,
      quota_released_at: expect.any(Date),
      unreferenced_at: null,
    }]);
    await database.exec('commit');

    const queueSummary = await database.query<{
      display_name: string;
      package_id: string;
      package_type: string;
      payload_bytes: number;
      schema_version: number;
      version: string;
    }>(`
      select
        (review_queue_summary_envelope ->> 'schemaVersion')::int schema_version,
        review_queue_summary_envelope #>> '{data,packageId}' package_id,
        review_queue_summary_envelope #>> '{data,packageType}' package_type,
        review_queue_summary_envelope #>> '{data,version}' version,
        review_queue_summary_envelope #>> '{data,displayName}' display_name,
        octet_length(review_queue_summary_envelope::text)::int payload_bytes
      from workshop_submissions
      where submission_id = $1
    `, [submissionId]);
    expect(queueSummary.rows).toMatchObject([{
      schema_version: 1,
      package_id: packageId,
      package_type: 'mod',
      version: '1.0.0',
      display_name: 'Snow',
    }]);
    expect(queueSummary.rows[0]?.payload_bytes).toBeLessThanOrEqual(1_024);

    await expect(database.query(`
      update workshop_submissions set version = '1.0.1' where submission_id = $1
    `, [submissionId])).rejects.toThrow('Workshop submissions are immutable');
    await expect(database.query(`
      delete from workshop_submission_private_image_references
      where submission_id = $1 and asset_id = $2
    `, [submissionId, assetId])).rejects.toThrow(
      'Workshop submission private image references are immutable',
    );
    const awaitingReview = await database.query<{ status: string }>(`
      select status from workshop_package_version_workflows where work_item_id = $1
    `, [workItemId]);
    expect(awaitingReview.rows).toEqual([{ status: 'awaiting_review' }]);
    await expect(database.exec(`
      update workshop_package_version_workflows
      set status = 'approved', updated_at = statement_timestamp()
      where work_item_id = '${workItemId}'
    `)).rejects.toThrow('matching immutable decision');
    await expect(database.query(`
      delete from workshop_validation_snapshots where snapshot_id = $1
    `, [snapshotId])).rejects.toThrow('Workshop validation snapshots are immutable');

    await database.query('delete from workshop_packages where package_record_id = $1', [
      packageRecordId,
    ]);
    const cascaded = await database.query<{
      submissions: number;
      runs: number;
      snapshots: number;
      submission_references: number;
      snapshot_sources: number;
      object_package_record_id: string | null;
      reference_count: number;
      mutable_reference_count: number;
      quota_released_at: Date | null;
    }>(`
      select
        (select count(*)::int from workshop_submissions) as submissions,
        (select count(*)::int from workshop_validation_runs) as runs,
        (select count(*)::int from workshop_validation_snapshots) as snapshots,
        (select count(*)::int from workshop_submission_private_image_references)
          as submission_references,
        (select count(*)::int from workshop_validation_snapshot_private_image_sources)
          as snapshot_sources,
        object.package_record_id as object_package_record_id,
        object.reference_count::int,
        object.mutable_reference_count::int,
        object.quota_released_at
      from workshop_private_image_objects as object
      where object.private_object_id = $1
    `, [privateObjectId]);
    expect(cascaded.rows).toEqual([{
      submissions: 0,
      runs: 0,
      snapshots: 0,
      submission_references: 0,
      snapshot_sources: 0,
      object_package_record_id: null,
      reference_count: 0,
      mutable_reference_count: 0,
      quota_released_at: expect.any(Date),
    }]);
  });
});
