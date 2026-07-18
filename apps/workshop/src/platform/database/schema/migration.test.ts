import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from '@jest/globals';

const workshopRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../');
const migrationDirectory = resolve(workshopRoot, 'drizzle');
const migrations = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith('.sql'))
  .sort();
const migrationSql = migrations
  .map((name) => readFileSync(resolve(migrationDirectory, name), 'utf8'))
  .join('\n');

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
    expect(migrationSql).toContain('workshop_reject_security_audit_event_mutation');
    expect(migrationSql).toContain('BEFORE UPDATE OR DELETE ON "workshop_security_audit_events"');
  });
});
