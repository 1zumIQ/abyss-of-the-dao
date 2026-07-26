import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const workshopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const migrationDirectory = resolve(workshopRoot, 'drizzle');
const migrations = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith('.sql'))
  .sort();
const migrationSql = migrations
  .map((name) => readFileSync(resolve(migrationDirectory, name), 'utf8'))
  .join('\n');
const integrityMigrationSql = readFileSync(
  resolve(migrationDirectory, '20260719091938_workshop_v1_integrity.sql'),
  'utf8',
);
const rulesetCompatibilityMigrationSql = readFileSync(
  resolve(
    migrationDirectory,
    '20260719105800_workshop_ruleset_envelope_compatibility.sql',
  ),
  'utf8',
);
const registryPersistenceMigrationSql = readFileSync(
  resolve(
    migrationDirectory,
    '20260720130258_white_dorian_gray.sql',
  ),
  'utf8',
);
const registryQueueOrdinalMigrationSql = readFileSync(
  resolve(
    migrationDirectory,
    '20260721020007_workshop_registry_queue_ordinal.sql',
  ),
  'utf8',
);
const packageAvailabilityMigrationSql = readFileSync(
  resolve(
    migrationDirectory,
    '20260721025859_workshop_package_availability.sql',
  ),
  'utf8',
);
const operatorRoleGrantMigrationSql = readFileSync(
  resolve(
    migrationDirectory,
    '20260722052912_workshop_operator_role_grants.sql',
  ),
  'utf8',
);
const gcRetentionPolicyMigrationSql = readFileSync(
  resolve(
    migrationDirectory,
    '20260726031029_graceful_paladin.sql',
  ),
  'utf8',
);

describe('Workshop database migration', () => {
  it('keeps a timestamped forward-only migration history', () => {
    expect(migrations.length).toBeGreaterThanOrEqual(2);
    expect(migrations[0]).toMatch(/^\d{14}_workshop_database_foundation\.sql$/);
    expect(migrations).toEqual([...new Set(migrations)].sort());
    for (const migration of migrations) expect(migration).toMatch(/^\d{14}_.+\.sql$/);
  });

  it('contains executable literals instead of generated bind placeholders', () => {
    expect(migrationSql).not.toMatch(/\$\d+/);
    expect(migrationSql).toContain('workshop_package_version_workflows_active_package_unique');
    expect(migrationSql).toContain('workshop_package_version_workflows_package_created_idx');
    expect(migrationSql).toContain('workshop_packages_mod_owner_publisher_fk');
    expect(migrationSql).toContain('workshop_packages_slug_length');
    expect(migrationSql).toContain('workshop_authoring_drafts_guard_update');
    expect(migrationSql).toContain('workshop_role_grants_guard_update');
    expect(migrationSql).toContain('workshop_publisher_profiles_identity_immutable');
    expect(migrationSql).toContain('workshop_private_image_objects');
    expect(migrationSql).toContain('workshop_sync_private_image_reference_count');
    expect(migrationSql).toContain('workshop_upload_intents_owner_request_unique');
    expect(migrationSql).toContain(
      "ENUM('planned', 'active', 'pending_delete', 'deleted', 'abandoning', 'abandoned')",
    );
    expect(migrationSql).toContain('sharp-static-webp-v1');
    expect(migrationSql).toContain('workshop_private_images_delete_lease_shape');
    expect(migrationSql).toContain('workshop_private_image_objects_validate_insert');
    expect(migrationSql).toContain('workshop_private_images_activation_commit');
    expect(migrationSql).toContain('workshop_image_upload_intents_ready_commit');
    expect(migrationSql).toContain('Private image reference draft does not belong to package');
    expect(migrationSql).toContain('workshop_packages_private_images_guard_delete');
    expect(migrationSql).toContain('mutable_reference_count');
    expect(migrationSql).toContain('workshop_validation_rulesets');
    expect(migrationSql).toContain('workshop_validation_snapshots');
    expect(migrationSql).toContain('workshop_validation_runs_reusable_unique');
    expect(migrationSql).toContain('workshop_submissions_review_lineage_unique');
    expect(migrationSql).toContain('workshop_guard_validation_ruleset');
    expect(migrationSql).toContain('workshop_guard_validation_run');
    expect(migrationSql).toContain('workshop_validate_submission_commit');
    expect(migrationSql).toContain("interval '45 seconds'");
    expect(migrationSql).toContain(
      "draft_row.status IS DISTINCT FROM 'awaiting_review'",
    );
    expect(migrationSql).toContain(
      "IS DISTINCT FROM source_catalog_hash",
    );
    expect(migrationSql).toContain(
      'workshop_validation_snapshots_frozen_evidence',
    );
    expect(migrationSql).toContain('workshop_package_version_workflows_release_lineage_closed');
    expect(migrationSql).toContain('workshop_package_version_workflows_revision_lineage_closed');
    expect(migrationSql).toContain('workshop_review_decisions');
    expect(migrationSql).toContain('workshop_submission_review_claims');
    expect(migrationSql).toContain('workshop_review_feedback');
    expect(migrationSql).toContain('workshop_release_publications');
    expect(migrationSql).toContain('workshop_review_decisions_validate_commit');
    expect(migrationSql).toContain('workshop_review_feedback_validate_commit');
    expect(migrationSql).toContain('workshop_package_version_workflows_review_commit');
    expect(migrationSql).toContain('workshop_package_version_workflows_revision_commit');
    expect(migrationSql).toContain('DEFERRABLE INITIALLY DEFERRED');
    expect(migrationSql).toMatch(
      /workshop_package_version_workflows_revised_submission_fk[^\n]+FOREIGN KEY \("package_record_id","revised_from_submission_id"\)[^\n]+workshop_submissions"\("package_record_id","submission_id"\)/u,
    );
    expect(migrationSql).toMatch(
      /workshop_submission_review_claims_submission_fk[^\n]+FOREIGN KEY \("submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","package_id","version"\)[^\n]+workshop_submissions"\("submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","package_id","version"\)/u,
    );
    expect(migrationSql).toContain('workshop_submissions_claim_lineage_unique');
    expect(migrationSql).not.toMatch(
      /workshop_review_decisions_audit_fk[^\n]+DEFERRABLE/u,
    );
    expect(migrationSql).toContain('workshop_package_version_workflows_guard_delete');
    expect(migrationSql).toContain('workshop_configurations');
    expect(migrationSql).toContain('workshop_configurations_revision_range');
    expect(migrationSql).toContain('workshop_configurations_last_valid_closure_envelope');
    expect(migrationSql).toContain('workshop_configurations_updated_after_created');
    expect(migrationSql).toContain('workshop_publisher_profiles_security_revision_range');
    expect(migrationSql).toContain(
      'Workshop package release public summary cannot be backfilled exactly',
    );
    expect(migrationSql).toContain('workshop_package_releases_public_summary');
    expect(migrationSql).toContain(
      'workshop_release_publication_objects_generation_range',
    );
    expect(migrationSql).toContain(
      '"workshop_authoring_drafts"."revision" between 0 and 9007199254740991',
    );
    expect(migrationSql).toContain(
      '"workshop_validation_snapshots"."revision" between 0 and 9007199254740991',
    );
    expect(migrationSql).toContain(
      '"workshop_publication_attempts"."generation" between 1 and 9007199254740991',
    );
    expect(integrityMigrationSql).toContain(
      "draft_row.content_envelope @> (NEW.content_envelope #> '{data,draft}')",
    );
    expect(rulesetCompatibilityMigrationSql).toContain(
      'CREATE OR REPLACE FUNCTION "workshop_guard_validation_ruleset"',
    );
    expect(rulesetCompatibilityMigrationSql).not.toContain(
      "NEW.descriptor_envelope - ARRAY['schemaVersion', 'data']",
    );
    expect(rulesetCompatibilityMigrationSql).not.toMatch(
      /\(NEW\.descriptor_envelope -> 'data'\)\s*-\s*ARRAY\['rulesetVersion', 'manifestHash', 'rules'\]/u,
    );
    expect(rulesetCompatibilityMigrationSql).toContain('item.value - ARRAY[');
    expect(migrationSql).toContain('workshop_packages_public_mod_publisher_idx');
    expect(migrationSql).toContain(
      '"package_record_id","published_at" DESC NULLS LAST,"release_id" DESC NULLS LAST',
    );
    expect(migrationSql).toContain(
      '"published_at" DESC NULLS LAST,"package_id"',
    );
    expect(registryPersistenceMigrationSql).toContain(
      'CREATE SEQUENCE "public"."workshop_registry_generation_seq"',
    );
    expect(registryPersistenceMigrationSql).toContain(
      'CREATE TABLE "workshop_registry_publication_requests"',
    );
    expect(registryPersistenceMigrationSql).toContain(
      "workshop_registry_request_status\" AS ENUM('pending', 'running', 'failed', 'succeeded')",
    );
    expect(registryPersistenceMigrationSql).toContain(
      "'publisher_profile_changed'",
    );
    expect(registryPersistenceMigrationSql).not.toMatch(
      /workshop_registry_request_status[^\n]+superseded/u,
    );
    expect(registryPersistenceMigrationSql).toContain(
      'CREATE TABLE "workshop_registry_snapshots"',
    );
    expect(registryPersistenceMigrationSql).not.toContain(
      'CREATE TABLE "workshop_registry_snapshot_releases"',
    );
    expect(registryPersistenceMigrationSql).toContain(
      'CREATE TABLE "workshop_registry_heads"',
    );
    expect(registryPersistenceMigrationSql).toContain(
      'CREATE TABLE "workshop_package_release_registry_states"',
    );
    expect(registryPersistenceMigrationSql).toContain(
      'workshop_package_releases_availability_guard',
    );
    expect(registryPersistenceMigrationSql).toContain(
      'Workshop PackageRelease facts are immutable',
    );
    expect(registryPersistenceMigrationSql).toContain(
      'workshop_registry_objects_guard',
    );
    expect(registryPersistenceMigrationSql).toContain(
      'workshop_registry_snapshots_guard',
    );
    expect(registryPersistenceMigrationSql).toContain(
      "#>> '{data,releasePublicationId}'",
    );
    expect(registryPersistenceMigrationSql).toContain(
      'Workshop PackageRelease first visibility source does not match persisted release facts',
    );
    expect(registryPersistenceMigrationSql).not.toMatch(
      /workshop_registry_(?:publication_requests|snapshots|heads)"\."(?:allocated_)?generation" between 0 and 9007199254740991/u,
    );
    expect(registryQueueOrdinalMigrationSql).toContain(
      'CREATE SEQUENCE "public"."workshop_registry_queue_ordinal_seq"',
    );
    expect(registryQueueOrdinalMigrationSql).toContain(
      'row_number() OVER (ORDER BY "created_at", "request_id")',
    );
    expect(registryQueueOrdinalMigrationSql).toContain(
      'DISABLE TRIGGER "workshop_registry_publication_requests_write_guard"',
    );
    expect(registryQueueOrdinalMigrationSql).toContain(
      'ENABLE TRIGGER "workshop_registry_publication_requests_write_guard"',
    );
    expect(registryQueueOrdinalMigrationSql).toContain(
      'ALTER COLUMN "queue_ordinal" SET NOT NULL',
    );
    expect(registryQueueOrdinalMigrationSql).toContain(
      'workshop_registry_requests_queue_ordinal_unique',
    );
    expect(registryQueueOrdinalMigrationSql).toContain(
      'USING btree ("environment","status","queue_ordinal")',
    );
    expect(packageAvailabilityMigrationSql).toContain(
      'Workshop package availability audit history is invalid',
    );
    expect(packageAvailabilityMigrationSql).toContain(
      'ORDER BY occurred_at, event_id',
    );
    expect(packageAvailabilityMigrationSql).toContain(
      'ALTER COLUMN "availability_revision" SET NOT NULL',
    );
    expect(packageAvailabilityMigrationSql).toContain(
      'workshop_packages_availability_revision_parity',
    );
    expect(packageAvailabilityMigrationSql).toContain(
      'workshop_packages_unpublished_availability',
    );
    expect(packageAvailabilityMigrationSql).toContain(
      'workshop_packages_availability_guard',
    );
    expect(packageAvailabilityMigrationSql).toContain(
      'BEFORE UPDATE OR DELETE ON "workshop_package_audit_events"',
    );
    expect(packageAvailabilityMigrationSql).toContain(
      'pg_trigger_depth() > 1',
    );
    expect(packageAvailabilityMigrationSql).not.toMatch(
      /SET availability_updated_at = (?:now\(\)|updated_at|first_published_at)/u,
    );
    expect(operatorRoleGrantMigrationSql).toContain(
      `ALTER TYPE "public"."workshop_role_grant_source" ADD VALUE 'operator'`,
    );
    expect(operatorRoleGrantMigrationSql).toContain(
      'DROP CONSTRAINT "workshop_role_grants_source_actor"',
    );
    expect(operatorRoleGrantMigrationSql).toContain(
      '"workshop_role_grants"."grant_source"::text = \'operator\'',
    );
    expect(operatorRoleGrantMigrationSql).toContain(
      '"workshop_role_grants"."granted_by_profile_id" is null',
    );
  });

  it('keeps mutable draft quota and identity invariants in PostgreSQL', () => {
    expect(migrationSql).toContain('"mutable_draft_bytes" between 0 and 8388608');
    expect(migrationSql).toContain('"private_blob_bytes" between 0 and 134217728');
    expect(migrationSql).toContain('"private_blob_reserved_bytes" between 0 and 134217728');
    expect(migrationSql).toContain('workshop_profile_usage_private_blob_total_range');
    expect(migrationSql).toContain('workshop_upload_intents_reserved_bytes_range');
    expect(migrationSql).toContain('attachment_fingerprint');
    expect(migrationSql).toContain('attached_draft_revision');
    expect(migrationSql).toContain('cleanup_next_attempt_at');
    expect(migrationSql).toContain('workshop_upload_intents_cleanup_retry_idx');
    expect(migrationSql).toContain('delete_next_attempt_at');
    expect(migrationSql).toContain('reconcile_until_at');
    expect(migrationSql).toContain('reconciled_at');
    expect(migrationSql).toContain('workshop_private_image_objects_reconciliation_guard');
    expect(migrationSql).toContain("interval '24 hours'");
    expect(migrationSql).toContain("interval '3 minutes'");
    expect(migrationSql).toContain("interval '7 days'");
    expect(migrationSql).toContain('workshop_private_images_blob_identity');
    expect(migrationSql).toContain('workshop_draft_private_images_immutable');
    expect(migrationSql).toContain('workshop_private_image_objects_no_delete');
    expect(migrationSql).toContain('Draft content updates must increment revision exactly once');
    expect(migrationSql).toContain('Workshop package identity is immutable');
    expect(migrationSql).toContain('workshop_role_grants_bootstrap_once_unique');
    expect(migrationSql).toContain('workshop_role_grants_revoked_after_granted');
    expect(migrationSql).toContain('BEFORE UPDATE OR DELETE ON "workshop_role_grants"');
    expect(migrationSql).toContain('BEFORE UPDATE OR DELETE ON "workshop_publisher_profiles"');
    expect(migrationSql).toContain('"identity_snapshot_observed_at" timestamp with time zone');
    expect(migrationSql).toContain(
      'SET "identity_snapshot_observed_at" = "last_seen_at"',
    );
    expect(migrationSql).toContain('workshop_reject_security_audit_event_mutation');
    expect(migrationSql).toContain('BEFORE UPDATE OR DELETE ON "workshop_security_audit_events"');
    expect(gcRetentionPolicyMigrationSql).toContain(
      '"retention_policy_version" smallint DEFAULT 1 NOT NULL',
    );
    expect(gcRetentionPolicyMigrationSql).toContain(
      'ALTER COLUMN "retention_policy_version" SET DEFAULT 2',
    );
    expect(gcRetentionPolicyMigrationSql).toContain(
      'New Workshop image uploads require the current retention policy',
    );
    expect(gcRetentionPolicyMigrationSql).toContain("interval '6 hours'");
    expect(gcRetentionPolicyMigrationSql).toContain(
      `"pending_delete_at" >= "workshop_private_image_objects"."unreferenced_at" + interval '24 hours'`,
    );
    expect(gcRetentionPolicyMigrationSql).toContain("interval '30 minutes'");
    expect(gcRetentionPolicyMigrationSql).not.toContain("interval '7 days'");
  });
});
