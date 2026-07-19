import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from '@jest/globals';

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
    } finally {
      await database.close();
    }
  }, 30_000);
});
