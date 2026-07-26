import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const migrationDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../drizzle',
);
const preManagedImageMigrationNames = [
  '20260718045655_workshop_database_foundation.sql',
  '20260718054531_workshop_role_history_guards.sql',
  '20260718072621_workshop-package-slug-length.sql',
] as const;
const managedImageMigrationName = '20260718113737_workshop_managed_images.sql';
const validationMigrationName = '20260718130137_workshop_validation_submissions.sql';
const reviewMigrationName = '20260718163706_workshop_review_decisions.sql';
const reviewClaimLineageMigrationName =
  '20260718174804_workshop_review_claim_lineage.sql';
const publicationMigrationNames = [
  '20260719025902_workshop_durable_publication.sql',
] as const;
const finalDeliveryMigrationName = '20260719081820_workshop_v1_delivery.sql';
const finalIntegrityMigrationName = '20260719091938_workshop_v1_integrity.sql';
const rulesetEnvelopeCompatibilityMigrationName =
  '20260719105800_workshop_ruleset_envelope_compatibility.sql';
const identitySnapshotProvenanceMigrationName =
  '20260720162846_workshop_identity_snapshot_provenance.sql';
const registryPersistenceMigrationName =
  '20260720130258_white_dorian_gray.sql';
const registryGuardMigrationName =
  '20260720140444_eminent_susan_delgado.sql';
const trustedCatalogV2MigrationName =
  '20260720161134_workshop_trusted_catalog_v2.sql';
const registryQueueOrdinalMigrationName =
  '20260721020007_workshop_registry_queue_ordinal.sql';
const losslessImageMigrationName =
  '20260725123954_lethal_fallen_one.sql';
const postLosslessImageMigrationNames = [
  '20260725214403_broken_sister_grimm.sql',
  '20260725215911_previous_warbound.sql',
] as const;
const gcRetentionPolicyMigrationName =
  '20260726031029_graceful_paladin.sql';
const preLosslessImageMigrationNames = [
  ...preManagedImageMigrationNames,
  managedImageMigrationName,
  validationMigrationName,
  reviewMigrationName,
  reviewClaimLineageMigrationName,
  ...publicationMigrationNames,
  finalDeliveryMigrationName,
  finalIntegrityMigrationName,
  rulesetEnvelopeCompatibilityMigrationName,
  registryPersistenceMigrationName,
  registryGuardMigrationName,
  trustedCatalogV2MigrationName,
  identitySnapshotProvenanceMigrationName,
  registryQueueOrdinalMigrationName,
  '20260721025859_workshop_package_availability.sql',
  '20260721035809_spotty_ogun.sql',
  '20260721045306_yummy_mongu.sql',
  '20260722052912_workshop_operator_role_grants.sql',
  '20260723203553_workshop-private-artifacts.sql',
] as const;

async function applyMigration(database: PGlite, migrationName: string): Promise<void> {
  const migration = await readFile(resolve(migrationDirectory, migrationName), 'utf8');
  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim().length > 0) await database.exec(statement);
  }
}

describe('Workshop managed image migration upgrade', () => {
  it('upgrades an M5 authoring database as one cohesive forward migration', async () => {
    const database = new PGlite();
    const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
    const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
    const workItemId = '01890d57-02d8-7cc1-98a1-123456789abe';
    const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
    const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789ac0';
    const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ac1';
    const invalidUploadIntentId = '01890d57-02d8-7cc1-98a1-123456789ac2';
    const invalidPrivateObjectId = '01890d57-02d8-7cc1-98a1-123456789ac3';
    const assetId = '01890d57-02d8-7cc1-98a1-123456789ac6';
    const normalizationLeaseId = '01890d57-02d8-7cc1-98a1-123456789ac7';
    const snapshotId = '01890d57-02d8-7cc1-98a1-123456789ae0';
    const validationRunId = '01890d57-02d8-7cc1-98a1-123456789ae1';
    const validationClaimToken = '01890d57-02d8-7cc1-98a1-123456789ae2';
    const submissionId = '01890d57-02d8-7cc1-98a1-123456789ae3';
    const sha256 = 'f'.repeat(64);
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    const packageId = `mod:${publisherId}.snow`;

    try {
      for (const migrationName of preManagedImageMigrationNames) {
        await applyMigration(database, migrationName);
      }
      await database.exec(`
        insert into workshop_publisher_profiles (
          profile_id, discord_subject_key, publisher_id,
          last_known_username, last_known_display_name
        ) values (
          '${profileId}', 'dsk_v1_${'b'.repeat(64)}', '${publisherId}', 'snow', 'Snow'
        );
        insert into workshop_profile_usage (
          profile_id, mutable_draft_bytes, private_blob_bytes
        ) values ('${profileId}', 29, 0);
        insert into workshop_packages (
          package_record_id, type, slug, owner_profile_id, publisher_id, created_by_profile_id
        ) values (
          '${packageRecordId}', 'mod', 'snow', '${profileId}', '${publisherId}', '${profileId}'
        );
        insert into workshop_package_version_workflows (
          work_item_id, package_record_id, created_by_profile_id
        ) values ('${workItemId}', '${packageRecordId}', '${profileId}');
        insert into workshop_authoring_drafts (
          draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
          created_by_profile_id, updated_by_profile_id
        ) values (
          '${draftId}', '${workItemId}', '{"schemaVersion":1,"data":{}}',
          '${'c'.repeat(64)}', 29, '${profileId}', '${profileId}'
        );
      `);

      const preUpgradeColumns = await database.query<{ column_name: string }>(`
        select column_name
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'workshop_profile_usage'
          and column_name = 'private_blob_reserved_bytes'
      `);
      expect(preUpgradeColumns.rows).toEqual([]);

      await applyMigration(database, managedImageMigrationName);

      const usage = await database.query<{
        mutable_draft_bytes: number;
        private_blob_bytes: number;
        private_blob_reserved_bytes: number;
      }>(`
        select mutable_draft_bytes, private_blob_bytes, private_blob_reserved_bytes
        from workshop_profile_usage
        where profile_id = $1
      `, [profileId]);
      expect(usage.rows).toEqual([{
        mutable_draft_bytes: 29,
        private_blob_bytes: 0,
        private_blob_reserved_bytes: 0,
      }]);

      const managedTables = await database.query<{ table_name: string }>(`
        select table_name
        from information_schema.tables
        where table_schema = 'public'
          and table_name in (
            'workshop_image_upload_intents',
            'workshop_private_image_objects',
            'workshop_draft_private_image_references'
          )
        order by table_name
      `);
      expect(managedTables.rows.map(({ table_name }) => table_name)).toEqual([
        'workshop_draft_private_image_references',
        'workshop_image_upload_intents',
        'workshop_private_image_objects',
      ]);

      const workflowIndex = await database.query<{ indexname: string }>(`
        select indexname
        from pg_indexes
        where schemaname = 'public'
          and indexname = 'workshop_package_version_workflows_package_created_idx'
      `);
      expect(workflowIndex.rows).toEqual([{
        indexname: 'workshop_package_version_workflows_package_created_idx',
      }]);

      await database.exec(`
        begin;
        update workshop_profile_usage
        set private_blob_reserved_bytes = 18874368
        where profile_id = '${profileId}';
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, quarantine_pathname, declared_byte_length, reserved_bytes,
          private_object_id, upload_token_expires_at, expires_at, raw_reconcile_until_at
        ) values (
          '${uploadIntentId}', '01890d57-02d8-7cc1-98a1-123456789ac4', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview',
          'quarantine/${uploadIntentId}/source', 4096, 18874368,
          '${privateObjectId}', statement_timestamp() + interval '10 minutes',
          statement_timestamp() + interval '23 hours',
          statement_timestamp() + interval '23 hours'
        );
        commit;
      `);
      await expect(database.exec(`
        update workshop_image_upload_intents
        set declared_byte_length = 8192
        where upload_intent_id = '${uploadIntentId}'
      `)).rejects.toThrow(/immutable/u);

      await expect(database.exec(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, quarantine_pathname, declared_byte_length, reserved_bytes,
          private_object_id, upload_token_expires_at, expires_at, raw_reconcile_until_at
        ) values (
          '${invalidUploadIntentId}', '01890d57-02d8-7cc1-98a1-123456789ac5', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview',
          'quarantine/${invalidUploadIntentId}/source', 4096, 1,
          '${invalidPrivateObjectId}', statement_timestamp() + interval '10 minutes',
          statement_timestamp() + interval '23 hours',
          statement_timestamp() + interval '23 hours'
        )
      `)).rejects.toThrow('workshop_upload_intents_reserved_bytes_range');

      await database.exec(`
        begin;
        update workshop_profile_usage
        set private_blob_reserved_bytes = 37748736
        where profile_id = '${profileId}';
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id, draft_id,
          environment, state, quarantine_pathname, declared_byte_length, reserved_bytes,
          uploaded_byte_length, uploaded_content_type, uploaded_etag, uploaded_at,
          private_object_id, lease_id, lease_acquired_at, lease_expires_at, attempt_count,
          upload_token_expires_at, expires_at, raw_reconcile_until_at
        ) values (
          '${invalidUploadIntentId}', '01890d57-02d8-7cc1-98a1-123456789ac5', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview', 'processing',
          'quarantine/${invalidUploadIntentId}/source', 4096, 18874368,
          4096, 'image/png', 'raw-etag-upgrade', statement_timestamp(),
          '${invalidPrivateObjectId}', '${normalizationLeaseId}', statement_timestamp(),
          statement_timestamp() + interval '5 minutes', 1,
          statement_timestamp() + interval '5 minutes',
          statement_timestamp() + interval '24 hours',
          statement_timestamp() + interval '24 hours'
        );
        commit;
        insert into workshop_private_image_objects (
          private_object_id, source_upload_intent_id, owner_profile_id, package_record_id,
          environment, pathname, blob_id, sha256, mime_type,
          normalizer_version, width, height, byte_length
        ) values (
          '${invalidPrivateObjectId}', '${invalidUploadIntentId}', '${profileId}',
          '${packageRecordId}', 'preview',
          'packages/${packageRecordId}/drafts/${draftId}/assets/${invalidPrivateObjectId}/${sha256}.webp',
          'sha256:${sha256}', '${sha256}', 'image/webp', 'sharp-static-webp-v1',
          512, 512, 4096
        );
        begin;
        update workshop_profile_usage
        set private_blob_reserved_bytes = 29360128, private_blob_bytes = 4096
        where profile_id = '${profileId}';
        update workshop_private_image_objects
        set state = 'active', blob_url = 'https://private.example/${invalidPrivateObjectId}',
            etag = 'etag-upgrade', unreferenced_at = statement_timestamp(),
            updated_at = statement_timestamp()
        where private_object_id = '${invalidPrivateObjectId}';
        update workshop_image_upload_intents
        set state = 'ready', reserved_bytes = 10485760,
            lease_id = null, lease_acquired_at = null, lease_expires_at = null,
            ready_at = statement_timestamp(),
            cleanup_next_attempt_at = upload_token_expires_at + interval '3 minutes',
            updated_at = statement_timestamp()
        where upload_intent_id = '${invalidUploadIntentId}';
        commit;
        insert into workshop_package_asset_identities (asset_id, package_record_id)
        values ('${assetId}', '${packageRecordId}');
        insert into workshop_draft_private_image_references (
          draft_id, asset_id, private_object_id, package_record_id
        ) values ('${draftId}', '${assetId}', '${invalidPrivateObjectId}', '${packageRecordId}');
      `);

      await applyMigration(database, validationMigrationName);

      const initiallyBackfilledReference = await database.query<{
        reference_count: number;
        mutable_reference_count: number;
        quota_released_at: Date | null;
      }>(`
        select reference_count::int, mutable_reference_count::int, quota_released_at
        from workshop_private_image_objects
        where private_object_id = $1
      `, [invalidPrivateObjectId]);
      expect(initiallyBackfilledReference.rows).toEqual([{
        reference_count: 1,
        mutable_reference_count: 1,
        quota_released_at: null,
      }]);

      const upgradedDraftHash = '1'.repeat(64);
      const snapshotHash = '2'.repeat(64);
      const catalogHash = '3'.repeat(64);
      const rulesetManifestHash = '4'.repeat(64);
      const ruleDefinitionHash = '5'.repeat(64);
      const reportHash = '6'.repeat(64);
      const submissionContentHash = '7'.repeat(64);
      const upgradedDraftEnvelope = {
        schemaVersion: 1,
        data: { version: '1.0.0', assets: {} },
      };
      const validationSnapshotEnvelope = {
        schemaVersion: 1,
        data: {
          packageRecordId,
          packageId,
          packageType: 'mod',
          workItemId,
          draftId,
          revision: 1,
          sourceDraftHash: upgradedDraftHash,
          baseRelease: null,
          draft: upgradedDraftEnvelope,
          assetSources: {},
          catalogHash,
          trustedCatalog: { schemaVersion: 1, data: {} },
        },
      };
      const submissionEnvelope = {
        schemaVersion: 1,
        data: {
          package: { id: packageId, type: 'mod', version: '1.0.0' },
          entries: {},
          assets: {},
        },
      };
      const validationReportEnvelope = {
        schemaVersion: 1,
        data: {
          validationRunId,
          snapshotId,
          draftId,
          revision: 1,
          sourceDraftHash: upgradedDraftHash,
          snapshotHash,
          catalogHash,
          rulesetVersion: 'upgrade-v1',
          rulesetManifestHash,
          status: 'completed',
          findings: [],
          summary: {
            errorCount: 0,
            warningCount: 0,
            infoCount: 0,
            gate: 'passed',
          },
        },
      };
      const rulesetDescriptor = {
        schemaVersion: 1,
        data: {
          rulesetVersion: 'upgrade-v1',
          manifestHash: rulesetManifestHash,
          rules: [{
            ordinal: 0,
            ruleId: 'upgrade.rule',
            ruleVersion: 'v1',
            definitionHash: ruleDefinitionHash,
            severity: 'error',
            target: 'snapshot',
          }],
        },
      };

      await database.exec('begin');
      await database.query(`
        delete from workshop_draft_private_image_references
        where draft_id = $1
      `, [draftId]);
      await database.query(`
        update workshop_authoring_drafts
        set revision = 1, content_envelope = $2::jsonb, content_hash = $3,
            payload_bytes = 128, updated_at = statement_timestamp()
        where draft_id = $1
      `, [draftId, JSON.stringify(upgradedDraftEnvelope), upgradedDraftHash]);
      await database.query(`
        update workshop_profile_usage
        set mutable_draft_bytes = 128, updated_at = statement_timestamp()
        where profile_id = $1
      `, [profileId]);
      await database.exec('commit');

      await database.query(`
        insert into workshop_validation_rules (rule_id, rule_version, definition_hash)
        values ('upgrade.rule', 'v1', $1)
      `, [ruleDefinitionHash]);
      await database.query(`
        insert into workshop_validation_rulesets (
          ruleset_version, manifest_hash, descriptor_envelope
        ) values ('upgrade-v1', $1, $2::jsonb)
      `, [rulesetManifestHash, JSON.stringify(rulesetDescriptor)]);
      await database.exec(`
        insert into workshop_validation_ruleset_rules (
          ruleset_version, ordinal, rule_id, rule_version, severity, target
        ) values ('upgrade-v1', 0, 'upgrade.rule', 'v1', 'error', 'snapshot');
        update workshop_validation_rulesets
        set sealed_at = statement_timestamp()
        where ruleset_version = 'upgrade-v1';
      `);
      await database.query(`
        insert into workshop_validation_snapshots (
          snapshot_id, package_record_id, work_item_id, draft_id, revision,
          source_draft_hash, snapshot_hash, content_envelope, payload_bytes,
          created_by_profile_id
        ) values ($1, $2, $3, $4, 1, $5, $6, $7::jsonb, 256, $8)
      `, [
        snapshotId,
        packageRecordId,
        workItemId,
        draftId,
        upgradedDraftHash,
        snapshotHash,
        JSON.stringify(validationSnapshotEnvelope),
        profileId,
      ]);
      await database.query(`
        insert into workshop_validation_runs (
          validation_run_id, snapshot_id, package_record_id, work_item_id,
          draft_id, revision, snapshot_hash, ruleset_version,
          ruleset_manifest_hash, created_by_profile_id
        ) values ($1, $2, $3, $4, $5, 1, $6, 'upgrade-v1', $7, $8)
      `, [
        validationRunId,
        snapshotId,
        packageRecordId,
        workItemId,
        draftId,
        snapshotHash,
        rulesetManifestHash,
        profileId,
      ]);
      await database.query(`
        update workshop_validation_runs
        set status = 'running', claim_token = $2, claim_generation = 1,
            attempt_count = 1, claim_acquired_at = statement_timestamp(),
            claim_expires_at = statement_timestamp() + interval '45 seconds',
            started_at = statement_timestamp(), updated_at = statement_timestamp()
        where validation_run_id = $1
      `, [validationRunId, validationClaimToken]);
      await database.query(`
        update workshop_validation_runs
        set status = 'completed', claim_expires_at = null,
            report_envelope = $2::jsonb, report_hash = $3,
            error_count = 0, warning_count = 0, info_count = 0,
            submission_candidate_envelope = $4::jsonb,
            submission_content_hash = $5, submission_payload_bytes = 128,
            completed_at = statement_timestamp(), updated_at = statement_timestamp()
        where validation_run_id = $1
      `, [
        validationRunId,
        JSON.stringify(validationReportEnvelope),
        reportHash,
        JSON.stringify(submissionEnvelope),
        submissionContentHash,
      ]);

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
          submission_id, package_record_id, package_id, work_item_id, draft_id,
          revision, snapshot_id, snapshot_hash, validation_run_id,
          ruleset_version, ruleset_manifest_hash, report_hash, content_envelope,
          content_hash, payload_bytes, version, submitted_by_profile_id
        ) values (
          $1, $2, $3, $4, $5, 1, $6, $7, $8, 'upgrade-v1', $9, $10,
          $11::jsonb, $12, 128, '1.0.0', $13
        )
      `, [
        submissionId,
        packageRecordId,
        packageId,
        workItemId,
        draftId,
        snapshotId,
        snapshotHash,
        validationRunId,
        rulesetManifestHash,
        reportHash,
        JSON.stringify(submissionEnvelope),
        submissionContentHash,
        profileId,
      ]);
      await database.query(`
        update workshop_package_version_workflows
        set status = 'awaiting_review', updated_at = statement_timestamp()
        where work_item_id = $1
      `, [workItemId]);
      await database.exec('commit');

      const beforeReviewUpgrade = await database.query<{
        submission_id: string;
        validation_run_id: string;
        status: string;
      }>(`
        select submission.submission_id, submission.validation_run_id, workflow.status
        from workshop_submissions as submission
        join workshop_package_version_workflows as workflow
          on workflow.work_item_id = submission.work_item_id
        where submission.submission_id = $1
      `, [submissionId]);
      expect(beforeReviewUpgrade.rows).toEqual([{
        submission_id: submissionId,
        validation_run_id: validationRunId,
        status: 'awaiting_review',
      }]);

      await applyMigration(database, reviewMigrationName);
      await applyMigration(database, reviewClaimLineageMigrationName);

      const legacyPublicationId = '01890d57-02d8-7cc1-98a1-123456789ae4';
      const legacyDecisionId = '01890d57-02d8-7cc1-98a1-123456789ae5';
      const legacyPublicationInput = {
        schemaVersion: 1,
        data: {
          releasePublicationId: legacyPublicationId,
          approvalDecisionId: legacyDecisionId,
          submissionId,
          packageRecordId,
          workItemId,
          snapshotId,
          snapshotHash,
          validationRunId,
          rulesetVersion: 'upgrade-v1',
          rulesetManifestHash,
          reportHash,
          contentHash: submissionContentHash,
          packageId,
          version: '1.0.0',
        },
      };
      await database.exec('set session_replication_role = replica');
      try {
        await database.query(`
          insert into workshop_release_publications (
            release_publication_id, approval_decision_id, submission_id,
            package_record_id, work_item_id, snapshot_id, snapshot_hash,
            validation_run_id, ruleset_version, ruleset_manifest_hash, report_hash,
            content_hash, package_id, version, input_envelope, input_hash
          ) values (
            $1, $2, $3, $4, $5, $6, $7, $8, 'upgrade-v1', $9, $10,
            $11, $12, '1.0.0', $13::jsonb, $14
          )
        `, [
          legacyPublicationId,
          legacyDecisionId,
          submissionId,
          packageRecordId,
          workItemId,
          snapshotId,
          snapshotHash,
          validationRunId,
          rulesetManifestHash,
          reportHash,
          submissionContentHash,
          packageId,
          JSON.stringify(legacyPublicationInput),
          '8'.repeat(64),
        ]);
      } finally {
        await database.exec('set session_replication_role = origin');
      }

      for (const migrationName of publicationMigrationNames) {
        await applyMigration(database, migrationName);
      }
      await applyMigration(database, finalDeliveryMigrationName);
      await applyMigration(database, finalIntegrityMigrationName);
      await applyMigration(database, rulesetEnvelopeCompatibilityMigrationName);

      const reviewTables = await database.query<{ table_name: string }>(`
        select table_name
        from information_schema.tables
        where table_schema = 'public'
          and table_name in (
            'workshop_submission_review_claims',
            'workshop_review_decisions',
            'workshop_review_feedback',
            'workshop_release_publications'
          )
        order by table_name
      `);
      expect(reviewTables.rows.map(({ table_name }) => table_name)).toEqual([
        'workshop_release_publications',
        'workshop_review_decisions',
        'workshop_review_feedback',
        'workshop_submission_review_claims',
      ]);
      const reviewForeignKeys = await database.query<{
        conname: string;
        condeferrable: boolean;
        column_count: number;
      }>(`
        select conname, condeferrable, cardinality(conkey)::int as column_count
        from pg_constraint
        where conname in (
          'workshop_package_version_workflows_revised_submission_fk',
          'workshop_review_decisions_audit_fk',
          'workshop_submission_review_claims_submission_fk'
        )
        order by conname
      `);
      expect(reviewForeignKeys.rows).toEqual([
        {
          conname: 'workshop_package_version_workflows_revised_submission_fk',
          condeferrable: false,
          column_count: 2,
        },
        {
          conname: 'workshop_review_decisions_audit_fk',
          condeferrable: false,
          column_count: 3,
        },
        {
          conname: 'workshop_submission_review_claims_submission_fk',
          condeferrable: false,
          column_count: 7,
        },
      ]);
      const retainedSubmission = await database.query<{
        submission_id: string;
        validation_run_id: string;
        status: string;
        decision_count: number;
      }>(`
        select submission.submission_id, submission.validation_run_id, workflow.status,
               (select count(*)::int from workshop_review_decisions) as decision_count
        from workshop_submissions as submission
        join workshop_package_version_workflows as workflow
          on workflow.work_item_id = submission.work_item_id
        where submission.submission_id = $1
      `, [submissionId]);
      expect(retainedSubmission.rows).toEqual([{
        submission_id: submissionId,
        validation_run_id: validationRunId,
        status: 'awaiting_review',
        decision_count: 0,
      }]);
      const retainedPublication = await database.query<{
        release_publication_id: string;
        status: string;
        execution_schema_version: number | null;
        planned_release_id: string | null;
        input_schema_version: number;
      }>(`
        select release_publication_id, status, execution_schema_version,
               planned_release_id,
               (input_envelope ->> 'schemaVersion')::int as input_schema_version
        from workshop_release_publications
        where release_publication_id = $1
      `, [legacyPublicationId]);
      expect(retainedPublication.rows).toEqual([{
        release_publication_id: legacyPublicationId,
        status: 'pending',
        execution_schema_version: null,
        planned_release_id: null,
        input_schema_version: 1,
      }]);

      const upgradedProfile = await database.query<{ security_revision: number }>(`
        select security_revision
        from workshop_publisher_profiles
        where profile_id = $1
      `, [profileId]);
      expect(upgradedProfile.rows).toEqual([{ security_revision: 0 }]);
      await expect(database.exec(`
        update workshop_publisher_profiles
        set security_revision = -1
        where profile_id = '${profileId}'
      `)).rejects.toThrow('workshop_publisher_profiles_security_revision_range');
      await expect(database.exec(`
        update workshop_publisher_profiles
        set security_revision = 9007199254740992
        where profile_id = '${profileId}'
      `)).rejects.toThrow('workshop_publisher_profiles_security_revision_range');

      const configurationId = '01890d57-02d8-7cc1-98a1-123456789afa';
      await database.query(`
        insert into workshop_configurations (
          configuration_id, owner_profile_id, core_version, card_manifest_hash,
          root_intent_envelope, root_intent_hash, root_intent_bytes,
          last_valid_closure_envelope, closure_hash, closure_bytes, catalog_hash,
          enabled_component_count, active_package_count
        ) values (
          $1, $2, '5.2.0', $3,
          '{"schemaVersion":1,"data":{"cardDataName":"《道渊》v5.2.0"}}'::jsonb,
          $4, 65,
          '{"schemaVersion":1,"data":{"status":"resolved"}}'::jsonb,
          $5, 48, $6, 1, 0
        )
      `, [
        configurationId,
        profileId,
        `sha256:${'1'.repeat(64)}`,
        '2'.repeat(64),
        '3'.repeat(64),
        '4'.repeat(64),
      ]);
      const configuration = await database.query<{
        configuration_id: string;
        revision: number;
      }>(`
        select configuration_id, revision
        from workshop_configurations
        where configuration_id = $1
      `, [configurationId]);
      expect(configuration.rows).toEqual([{ configuration_id: configurationId, revision: 0 }]);

      const registryIndexes = await database.query<{
        indexname: string;
        indexdef: string;
      }>(`
        select indexname, indexdef
        from pg_indexes
        where indexname in (
          'workshop_packages_public_mod_publisher_idx',
          'workshop_package_releases_package_published_idx',
          'workshop_package_releases_catalog_idx'
        )
        order by indexname
      `);
      expect(registryIndexes.rows).toHaveLength(3);
      const indexByName = new Map(registryIndexes.rows.map((index) => [
        index.indexname,
        index.indexdef,
      ]));
      expect(indexByName.get('workshop_packages_public_mod_publisher_idx')).toMatch(
        /\(publisher_id, package_id\).*type.*mod.*deleted_at.*IS NULL.*first_published_at.*IS NOT NULL/iu,
      );
      expect(indexByName.get('workshop_package_releases_package_published_idx')).toMatch(
        /\(package_record_id, published_at DESC NULLS LAST, release_id DESC NULLS LAST\)/u,
      );
      expect(indexByName.get('workshop_package_releases_catalog_idx')).toMatch(
        /\(published_at DESC NULLS LAST, package_id\)/u,
      );
    } finally {
      await database.close();
    }
  }, 30_000);
});

describe('Workshop Registry queue ordinal migration upgrade', () => {
  it('backfills historical FIFO deterministically and advances the sequence', async () => {
    const database = new PGlite();
    const preQueueMigrations = [
      ...preManagedImageMigrationNames,
      managedImageMigrationName,
      validationMigrationName,
      reviewMigrationName,
      reviewClaimLineageMigrationName,
      ...publicationMigrationNames,
      finalDeliveryMigrationName,
      finalIntegrityMigrationName,
      rulesetEnvelopeCompatibilityMigrationName,
      registryPersistenceMigrationName,
      registryGuardMigrationName,
      trustedCatalogV2MigrationName,
      identitySnapshotProvenanceMigrationName,
    ] as const;
    const requestIds = [
      '01890d57-02d8-7cc1-98a1-123456789c21',
      '01890d57-02d8-7cc1-98a1-123456789c23',
      '01890d57-02d8-7cc1-98a1-123456789c22',
    ] as const;
    const sourceEnvelope = JSON.stringify({
      schemaVersion: 1,
      data: { kind: 'card_manifests_changed', cardManifests: [] },
    });

    try {
      for (const migrationName of preQueueMigrations) {
        await applyMigration(database, migrationName);
      }
      await database.query(`
        insert into workshop_registry_publication_requests (
          request_id, environment, trust_domain, kind, idempotency_key,
          source_changed_at, source_envelope, source_hash, created_at, updated_at
        ) values
          ($1, 'preview', 'preview', 'card_manifests_changed', 'queue:first',
            '2026-07-20T00:00:00.000Z', $4::jsonb, $5,
            '2026-07-20T00:00:01.000Z', '2026-07-20T00:00:03.000Z'),
          ($2, 'preview', 'preview', 'card_manifests_changed', 'queue:second',
            '2026-07-20T00:00:00.000Z', $4::jsonb, $5,
            '2026-07-20T00:00:01.000Z', '2026-07-20T00:00:03.000Z'),
          ($3, 'preview', 'preview', 'card_manifests_changed', 'queue:third',
            '2026-07-20T00:00:00.000Z', $4::jsonb, $5,
            '2026-07-20T00:00:02.000Z', '2026-07-20T00:00:03.000Z')
      `, [
        requestIds[0],
        requestIds[1],
        requestIds[2],
        sourceEnvelope,
        'a'.repeat(64),
      ]);

      await applyMigration(database, registryQueueOrdinalMigrationName);

      const backfilled = await database.query<{
        request_id: string;
        queue_ordinal: string;
      }>(`
        select request_id, queue_ordinal::text
        from workshop_registry_publication_requests
        order by queue_ordinal
      `);
      expect(backfilled.rows).toEqual([
        { request_id: requestIds[0], queue_ordinal: '1' },
        { request_id: requestIds[1], queue_ordinal: '2' },
        { request_id: requestIds[2], queue_ordinal: '3' },
      ]);

      const newRequestId = '01890d57-02d8-7cc1-98a1-123456789c24';
      await database.query(`
        insert into workshop_registry_publication_requests (
          request_id, environment, trust_domain, kind, idempotency_key,
          source_changed_at, source_envelope, source_hash, created_at, updated_at
        ) values (
          $1, 'preview', 'preview', 'card_manifests_changed', 'queue:new',
          '2026-07-20T00:00:00.000Z', $2::jsonb, $3,
          '2026-07-19T00:00:00.000Z', '2026-07-20T00:00:03.000Z'
        )
      `, [newRequestId, sourceEnvelope, 'b'.repeat(64)]);
      const inserted = await database.query<{ queue_ordinal: string }>(`
        select queue_ordinal::text
        from workshop_registry_publication_requests
        where request_id = $1
      `, [newRequestId]);
      expect(inserted.rows).toEqual([{ queue_ordinal: '4' }]);
    } finally {
      await database.close();
    }
  }, 60_000);
});

describe('Workshop identity snapshot provenance migration', () => {
  it('backfills existing snapshots from last seen and defaults new profiles safely', async () => {
    const database = new PGlite();
    const existingProfileId = '01890d57-02d8-7cc1-98a1-123456789abc';
    const newProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';
    const previousObservation = new Date('2026-07-19T08:00:00.000Z');

    try {
      await applyMigration(database, preManagedImageMigrationNames[0]);
      await database.query(`
        insert into workshop_publisher_profiles (
          profile_id, discord_subject_key, publisher_id,
          last_known_username, last_known_display_name, last_seen_at
        ) values ($1, $2, $3, 'snow', 'Snow', $4)
      `, [
        existingProfileId,
        `dsk_v1_${'a'.repeat(64)}`,
        `pub_v1_${'a'.repeat(32)}`,
        previousObservation,
      ]);

      await applyMigration(database, identitySnapshotProvenanceMigrationName);

      const migrated = await database.query<{ identity_snapshot_observed_at: Date }>(`
        select identity_snapshot_observed_at
        from workshop_publisher_profiles
        where profile_id = $1
      `, [existingProfileId]);
      expect(new Date(migrated.rows[0]!.identity_snapshot_observed_at).toISOString())
        .toBe(previousObservation.toISOString());

      await database.query(`
        insert into workshop_publisher_profiles (
          profile_id, discord_subject_key, publisher_id,
          last_known_username, last_known_display_name
        ) values ($1, $2, $3, 'rain', 'Rain')
      `, [
        newProfileId,
        `dsk_v1_${'b'.repeat(64)}`,
        `pub_v1_${'b'.repeat(32)}`,
      ]);
      const inserted = await database.query<{
        identity_snapshot_observed_at: Date | null;
      }>(`
        select identity_snapshot_observed_at
        from workshop_publisher_profiles
        where profile_id = $1
      `, [newProfileId]);
      expect(inserted.rows[0]?.identity_snapshot_observed_at).not.toBeNull();
    } finally {
      await database.close();
    }
  });
});

describe('Workshop V1 integrity migration', () => {
  it('backfills the immutable public summary exactly and fails closed on invalid history', async () => {
    const database = new PGlite();
    const releaseId = '01890d57-02d8-7cc1-98a1-123456789b01';
    const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789b02';
    const submissionId = '01890d57-02d8-7cc1-98a1-123456789b03';
    const version = '1.0.0';
    const sourceContentHash = '1'.repeat(64);
    const snapshotHash = '2'.repeat(64);
    const snapshotEnvelope = (summary: string) => JSON.stringify({
      schemaVersion: 1,
      data: {
        releaseId,
        packageRecordId,
        packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.legacy',
        version,
        sourceSubmissionId: submissionId,
        sourceContentHash,
        environment: 'preview',
        content: {
          schemaVersion: 1,
          data: {
            package: { displayName: 'Legacy release' },
            summary,
          },
        },
      },
    });
    const preIntegrityMigrations = [
      ...preManagedImageMigrationNames,
      managedImageMigrationName,
      validationMigrationName,
      reviewMigrationName,
      reviewClaimLineageMigrationName,
      ...publicationMigrationNames,
      finalDeliveryMigrationName,
    ] as const;

    try {
      for (const migrationName of preIntegrityMigrations) {
        await applyMigration(database, migrationName);
      }

      await database.exec('set session_replication_role = replica');
      try {
        await database.query(`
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
            artifact_byte_length, artifact_content_type
          ) values (
            $1, '01890d57-02d8-7cc1-98a1-123456789b04',
            '01890d57-02d8-7cc1-98a1-123456789b05',
            '01890d57-02d8-7cc1-98a1-123456789b06', $2, $3,
            '01890d57-02d8-7cc1-98a1-123456789b07',
            '01890d57-02d8-7cc1-98a1-123456789b08', $4,
            '01890d57-02d8-7cc1-98a1-123456789b09', 'workshop-v1',
            $5, $6, $7, 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.legacy', $8,
            'preview', '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb,
            $9, '{"schemaVersion":1,"data":{}}'::jsonb, $10, $11, $12,
            '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
            $13, 1, 'Ed25519', 'preview-key', 'preview',
            '01890d57-02d8-7cc1-98a1-123456789b10',
            'workshop-preview-blob-public', $14, $15, $16, 'artifact-etag',
            $17, 1, 'application/vnd.daoyuan.dymod+zip'
          )
        `, [
          releaseId,
          submissionId,
          packageRecordId,
          '3'.repeat(64),
          '4'.repeat(64),
          '5'.repeat(64),
          sourceContentHash,
          version,
          '6'.repeat(64),
          '7'.repeat(64),
          '8'.repeat(64),
          snapshotHash,
          '9'.repeat(64),
          `packages/${packageRecordId}/releases/${version}/artifact.dymod`,
          'https://public.example/artifact.dymod',
          'https://public.example/artifact.dymod?download=1',
          'a'.repeat(64),
        ]);
        await database.query(`
          insert into workshop_package_release_authoring_snapshots (
            release_id, package_record_id, source_submission_id,
            source_content_hash, snapshot_envelope, snapshot_hash
          ) values ($1, $2, $3, $4, $5::jsonb, $6)
        `, [
          releaseId,
          packageRecordId,
          submissionId,
          sourceContentHash,
          snapshotEnvelope(' Invalid historical summary'),
          snapshotHash,
        ]);
      } finally {
        await database.exec('set session_replication_role = origin');
      }

      await database.exec('begin');
      await expect(applyMigration(database, finalIntegrityMigrationName)).rejects.toThrow(
        'Workshop package release public summary cannot be backfilled exactly',
      );
      await database.exec('rollback');

      await database.exec('set session_replication_role = replica');
      try {
        await database.query(`
          update workshop_package_release_authoring_snapshots
          set snapshot_envelope = $2::jsonb
          where release_id = $1
        `, [releaseId, snapshotEnvelope('Backfilled historical summary')]);
      } finally {
        await database.exec('set session_replication_role = origin');
      }

      await database.exec('begin');
      try {
        await applyMigration(database, finalIntegrityMigrationName);
        await database.exec('commit');
      } catch (error) {
        await database.exec('rollback');
        throw error;
      }

      const projection = await database.query<{
        display_name: string;
        summary: string;
      }>(`
        select display_name, summary
        from workshop_package_releases
        where release_id = $1
      `, [releaseId]);
      expect(projection.rows).toEqual([{
        display_name: 'Legacy release',
        summary: 'Backfilled historical summary',
      }]);
    } finally {
      await database.close();
    }
  }, 30_000);
});

describe('Workshop lossless image and GC retention migrations', () => {
  it('rebalances reservations and versions legacy retention without rewriting history',
    async () => {
    const database = new PGlite();
    const profileId = '01890d57-02d8-7cc1-98a1-123456789ba0';
    const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789ba1';
    const workItemId = '01890d57-02d8-7cc1-98a1-123456789ba2';
    const draftId = '01890d57-02d8-7cc1-98a1-123456789ba3';
    const declaredByteLength = 1_787_736;
    const oldPeakReservationBytes = 18_874_368;
    const oldRawReservationBytes = 10_485_760;
    const normalizedReservationBytes = 8_388_608;

    try {
      for (const migrationName of preLosslessImageMigrationNames) {
        await applyMigration(database, migrationName);
      }
      await database.exec(`
        insert into workshop_publisher_profiles (
          profile_id, discord_subject_key, publisher_id,
          last_known_username, last_known_display_name
        ) values (
          '${profileId}', 'dsk_v1_${'b'.repeat(64)}',
          'pub_v1_${'c'.repeat(32)}', 'lossless', 'Lossless'
        );
        insert into workshop_profile_usage (
          profile_id, private_blob_bytes, private_blob_reserved_bytes
        ) values (
          '${profileId}', 91428, ${oldPeakReservationBytes * 2 + oldRawReservationBytes}
        );
        insert into workshop_packages (
          package_record_id, type, slug, owner_profile_id,
          publisher_id, created_by_profile_id
        ) values (
          '${packageRecordId}', 'mod', 'lossless', '${profileId}',
          'pub_v1_${'c'.repeat(32)}', '${profileId}'
        );
        insert into workshop_package_version_workflows (
          work_item_id, package_record_id, created_by_profile_id
        ) values ('${workItemId}', '${packageRecordId}', '${profileId}');
        insert into workshop_authoring_drafts (
          draft_id, work_item_id, content_envelope, content_hash, payload_bytes,
          created_by_profile_id, updated_by_profile_id
        ) values (
          '${draftId}', '${workItemId}', '{"schemaVersion":1,"data":{}}',
          '${'d'.repeat(64)}', 29, '${profileId}', '${profileId}'
        );
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id,
          draft_id, environment, quarantine_pathname, declared_byte_length,
          reserved_bytes, private_object_id, upload_token_expires_at,
          expires_at, raw_reconcile_until_at
        ) values
          (
            '01890d57-02d8-7cc1-98a1-123456789ba4',
            '01890d57-02d8-7cc1-98a1-123456789ba5',
            '${profileId}', '${packageRecordId}', '${draftId}', 'preview',
            'quarantine/01890d57-02d8-7cc1-98a1-123456789ba4/source',
            ${declaredByteLength}, ${oldPeakReservationBytes},
            '01890d57-02d8-7cc1-98a1-123456789ba6',
            statement_timestamp() + interval '10 minutes',
            statement_timestamp() + interval '23 hours',
            statement_timestamp() + interval '23 hours'
          ),
          (
            '01890d57-02d8-7cc1-98a1-123456789ba7',
            '01890d57-02d8-7cc1-98a1-123456789ba8',
            '${profileId}', '${packageRecordId}', '${draftId}', 'preview',
            'quarantine/01890d57-02d8-7cc1-98a1-123456789ba7/source',
            ${declaredByteLength}, ${oldPeakReservationBytes},
            '01890d57-02d8-7cc1-98a1-123456789ba9',
            statement_timestamp() + interval '10 minutes',
            statement_timestamp() + interval '23 hours',
            statement_timestamp() + interval '23 hours'
          );
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id,
          draft_id, environment, state, quarantine_pathname, declared_byte_length,
          reserved_bytes, private_object_id, failure_code, failed_at,
          cleanup_next_attempt_at, upload_token_expires_at,
          expires_at, raw_reconcile_until_at
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789baa',
          '01890d57-02d8-7cc1-98a1-123456789bab',
          '${profileId}', '${packageRecordId}', '${draftId}', 'preview', 'failed',
          'quarantine/01890d57-02d8-7cc1-98a1-123456789baa/source',
          ${declaredByteLength}, ${oldRawReservationBytes},
          '01890d57-02d8-7cc1-98a1-123456789bac',
          'NORMALIZATION_FAILED', statement_timestamp(),
          statement_timestamp() + interval '13 minutes',
          statement_timestamp() + interval '10 minutes',
          statement_timestamp() + interval '23 hours',
          statement_timestamp() + interval '23 hours'
        );
      `);

      await applyMigration(database, losslessImageMigrationName);

      const expectedPeakReservationBytes =
        declaredByteLength + normalizedReservationBytes;
      const usage = await database.query<{
        private_blob_bytes: number;
        private_blob_reserved_bytes: number;
      }>(`
        select private_blob_bytes::int, private_blob_reserved_bytes::int
        from workshop_profile_usage
        where profile_id = $1
      `, [profileId]);
      expect(usage.rows).toEqual([{
        private_blob_bytes: 91_428,
        private_blob_reserved_bytes:
          expectedPeakReservationBytes * 2 + declaredByteLength,
      }]);

      const reservations = await database.query<{
        state: string;
        reserved_bytes: number;
      }>(`
        select state::text, reserved_bytes::int
        from workshop_image_upload_intents
        where owner_profile_id = $1
        order by upload_intent_id
      `, [profileId]);
      expect(reservations.rows).toEqual([
        { state: 'reserved', reserved_bytes: expectedPeakReservationBytes },
        { state: 'reserved', reserved_bytes: expectedPeakReservationBytes },
        { state: 'failed', reserved_bytes: declaredByteLength },
      ]);

      for (const migrationName of postLosslessImageMigrationNames) {
        await applyMigration(database, migrationName);
      }
      const legacyGcUploadIntentId = '01890d57-02d8-7cc1-98a1-123456789bb9';
      const legacyGcPrivateObjectId = '01890d57-02d8-7cc1-98a1-123456789bba';
      const legacyGcSha256 = 'e'.repeat(64);
      await database.exec('set session_replication_role = replica');
      try {
        await database.exec(`
          insert into workshop_image_upload_intents (
            upload_intent_id, client_request_id, owner_profile_id, package_record_id,
            draft_id, environment, state, quarantine_pathname, declared_byte_length,
            reserved_bytes, private_object_id, failure_code, failed_at,
            cleanup_next_attempt_at, upload_token_expires_at,
            expires_at, raw_reconcile_until_at
          ) values (
            '${legacyGcUploadIntentId}',
            '01890d57-02d8-7cc1-98a1-123456789bbb',
            '${profileId}', '${packageRecordId}', '${draftId}', 'preview', 'failed',
            'quarantine/${legacyGcUploadIntentId}/source', 100, 100,
            '${legacyGcPrivateObjectId}', 'NORMALIZATION_FAILED', statement_timestamp(),
            statement_timestamp() + interval '13 minutes',
            statement_timestamp() + interval '10 minutes',
            statement_timestamp() + interval '23 hours',
            statement_timestamp() + interval '23 hours'
          );
          insert into workshop_private_image_objects (
            private_object_id, source_upload_intent_id, owner_profile_id,
            package_record_id, environment, state, pathname, blob_id, sha256,
            mime_type, normalizer_version, width, height, byte_length, blur_data_url,
            pending_delete_at, deleted_at, delete_attempt_count,
            delete_next_attempt_at, reconcile_until_at
          ) values (
            '${legacyGcPrivateObjectId}', '${legacyGcUploadIntentId}', '${profileId}',
            '${packageRecordId}', 'preview', 'abandoned',
            'packages/${packageRecordId}/drafts/${draftId}/assets/${legacyGcPrivateObjectId}/${legacyGcSha256}.webp',
            'sha256:${legacyGcSha256}', '${legacyGcSha256}', 'image/webp',
            'sharp-static-lossless-webp-v2', 1, 1, 100,
            'data:image/webp;base64,AAAA',
            statement_timestamp(), statement_timestamp() + interval '3 minutes 1 second',
            1, statement_timestamp() + interval '20 hours',
            statement_timestamp() + interval '24 hours'
          );
        `);
      } finally {
        await database.exec('set session_replication_role = origin');
      }
      await applyMigration(database, gcRetentionPolicyMigrationName);

      const legacyPolicies = await database.query<{
        retention_policy_version: number;
      }>(`
        select retention_policy_version::int
        from workshop_image_upload_intents
        where owner_profile_id = $1
        order by upload_intent_id
      `, [profileId]);
      expect(legacyPolicies.rows).toEqual([
        { retention_policy_version: 1 },
        { retention_policy_version: 1 },
        { retention_policy_version: 1 },
        { retention_policy_version: 1 },
      ]);

      const [migratedGcObject] = (await database.query<{
        pending_delete_at: Date;
        delete_next_attempt_at: Date;
        reconcile_until_at: Date;
      }>(`
        select pending_delete_at, delete_next_attempt_at, reconcile_until_at
        from workshop_private_image_objects
        where private_object_id = $1
      `, [legacyGcPrivateObjectId])).rows;
      expect(migratedGcObject).toBeDefined();
      expect(migratedGcObject!.reconcile_until_at.getTime()).toBe(
        migratedGcObject!.pending_delete_at.getTime() + 30 * 60 * 1_000,
      );
      expect(migratedGcObject!.delete_next_attempt_at).toEqual(
        migratedGcObject!.reconcile_until_at,
      );

      const currentUploadIntentId = '01890d57-02d8-7cc1-98a1-123456789bb0';
      const currentPrivateObjectId = '01890d57-02d8-7cc1-98a1-123456789bb1';
      const currentClientRequestId = '01890d57-02d8-7cc1-98a1-123456789bb2';
      await database.exec(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id,
          draft_id, environment, quarantine_pathname, declared_byte_length,
          reserved_bytes, private_object_id, upload_token_expires_at,
          expires_at, raw_reconcile_until_at
        ) values (
          '${currentUploadIntentId}', '${currentClientRequestId}', '${profileId}',
          '${packageRecordId}', '${draftId}', 'preview',
          'quarantine/${currentUploadIntentId}/source',
          ${declaredByteLength}, ${expectedPeakReservationBytes},
          '${currentPrivateObjectId}', statement_timestamp() + interval '10 minutes',
          statement_timestamp() + interval '5 hours',
          statement_timestamp() + interval '5 hours'
        )
      `);
      await expect(database.query<{
        retention_policy_version: number;
      }>(`
        select retention_policy_version::int
        from workshop_image_upload_intents
        where upload_intent_id = $1
      `, [currentUploadIntentId])).resolves.toMatchObject({
        rows: [{ retention_policy_version: 2 }],
      });

      await expect(database.exec(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id,
          draft_id, environment, quarantine_pathname, retention_policy_version,
          declared_byte_length, reserved_bytes, private_object_id,
          upload_token_expires_at, expires_at, raw_reconcile_until_at
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789bb3',
          '01890d57-02d8-7cc1-98a1-123456789bb4',
          '${profileId}', '${packageRecordId}', '${draftId}', 'preview',
          'quarantine/01890d57-02d8-7cc1-98a1-123456789bb3/source', 1,
          ${declaredByteLength}, ${expectedPeakReservationBytes},
          '01890d57-02d8-7cc1-98a1-123456789bb5',
          statement_timestamp() + interval '10 minutes',
          statement_timestamp() + interval '23 hours',
          statement_timestamp() + interval '23 hours'
        )
      `)).rejects.toThrow('current retention policy');

      await expect(database.exec(`
        insert into workshop_image_upload_intents (
          upload_intent_id, client_request_id, owner_profile_id, package_record_id,
          draft_id, environment, quarantine_pathname, declared_byte_length,
          reserved_bytes, private_object_id, upload_token_expires_at,
          expires_at, raw_reconcile_until_at
        ) values (
          '01890d57-02d8-7cc1-98a1-123456789bb6',
          '01890d57-02d8-7cc1-98a1-123456789bb7',
          '${profileId}', '${packageRecordId}', '${draftId}', 'preview',
          'quarantine/01890d57-02d8-7cc1-98a1-123456789bb6/source',
          ${declaredByteLength}, ${expectedPeakReservationBytes},
          '01890d57-02d8-7cc1-98a1-123456789bb8',
          statement_timestamp() + interval '10 minutes',
          statement_timestamp() + interval '6 hours 1 minute',
          statement_timestamp() + interval '6 hours 1 minute'
        )
      `)).rejects.toThrow('workshop_upload_intents_ttl');
    } finally {
      await database.close();
    }
  }, 30_000);
});
