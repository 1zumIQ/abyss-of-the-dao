-- Maintenance release: pause admission, drain in-flight Workflows and Queues,
-- then stop old Workshop writers before applying this transaction.
DROP VIEW "public"."workshop_release_publication_lineage";
--> statement-breakpoint
DROP VIEW "public"."workshop_release_publication_object_lineage";
--> statement-breakpoint
DROP VIEW "public"."workshop_validation_run_lineage";
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_attempt_fence_fk";
--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_attempt_fence_fk";
--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_active_attempt_fk";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_owner_generation_unique";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_fence_unique";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_queue_ordinal_unique";
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_delete_lease_shape";
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_delete_attempt_shape";
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_timestamp_order";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_counts";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_state";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_state";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_recovery_shape";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_dispatch_shape";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_lease_window";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_execution_shape";
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_hashes";
--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_generation_range";
--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_lease_shape";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_queue_ordinal";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_claim_shape";
--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP CONSTRAINT "workshop_script_review_attempts_dispatch_shape";
--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" DROP CONSTRAINT "workshop_script_review_report_cleanups_failure_shape";
--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" DROP CONSTRAINT "workshop_script_review_report_cleanups_state_shape";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_dispatch_shape";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_claim_shape";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_recovery_shape";
--> statement-breakpoint
DROP INDEX "workshop_private_images_delete_lease_idx";
--> statement-breakpoint
DROP INDEX "workshop_blob_cleanup_items_retry_idx";
--> statement-breakpoint
DROP INDEX "workshop_publication_attempts_generation_unique";
--> statement-breakpoint
DROP INDEX "workshop_publication_attempts_dispatch_due_idx";
--> statement-breakpoint
DROP INDEX "workshop_publication_attempts_dispatch_reconcile_idx";
--> statement-breakpoint
DROP INDEX "workshop_registry_requests_running_unique";
--> statement-breakpoint
DROP INDEX "workshop_registry_requests_claim_idx";
--> statement-breakpoint
DROP INDEX "workshop_script_review_attempts_workflow_run_unique";
--> statement-breakpoint
DROP INDEX "workshop_validation_runs_claim_expiry_idx";
--> statement-breakpoint
DROP INDEX "workshop_script_review_report_cleanups_pending_idx";
--> statement-breakpoint
DROP TABLE "workshop_blob_cleanup_runs";
--> statement-breakpoint
DROP TABLE "workshop_validation_admission_windows";
--> statement-breakpoint
DROP FUNCTION public.workshop_guard_blob_cleanup_run();
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD COLUMN "pending_workflow_run_ids" text[] DEFAULT '{}'::text[] NOT NULL;
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_failure";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ALTER COLUMN "status" SET DATA TYPE text;
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ALTER COLUMN "status" SET DEFAULT 'pending'::text;
--> statement-breakpoint
DROP TYPE "public"."workshop_blob_cleanup_item_status";
--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_cleanup_item_status" AS ENUM('pending', 'deleted');
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ALTER COLUMN "status" SET DEFAULT 'pending'::"public"."workshop_blob_cleanup_item_status";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ALTER COLUMN "status" SET DATA TYPE "public"."workshop_blob_cleanup_item_status" USING (CASE WHEN "status" = 'failed' THEN 'pending' ELSE "status" END)::"public"."workshop_blob_cleanup_item_status";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ALTER COLUMN "status" SET DATA TYPE text;
--> statement-breakpoint
DROP TYPE "public"."workshop_blob_cleanup_status";
--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_cleanup_status" AS ENUM('waiting_for_workflows', 'pending', 'failed', 'succeeded');
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ALTER COLUMN "status" SET DATA TYPE "public"."workshop_blob_cleanup_status" USING "status"::"public"."workshop_blob_cleanup_status";
--> statement-breakpoint
DROP TYPE "public"."workshop_blob_cleanup_run_status";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_failure"
  CHECK ((((failure_envelope IS NULL) = (failure_hash IS NULL))
    AND ((status = 'failed') = (failure_envelope IS NOT NULL))) IS TRUE);
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP COLUMN "delete_lease_id";
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP COLUMN "delete_lease_acquired_at";
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP COLUMN "delete_lease_expires_at";
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP COLUMN "delete_attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP COLUMN "delete_next_attempt_at";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP COLUMN "run_count";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP COLUMN "terminated_run_count";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP COLUMN "attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP COLUMN "failure_envelope";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP COLUMN "failure_hash";
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP COLUMN "next_attempt_at";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "recovery_attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "recovery_claimed_at";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "dispatch_attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "next_dispatch_at";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "dispatch_lease_token";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "dispatch_lease_expires_at";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "dispatch_failure_envelope";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "dispatch_failure_hash";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "dispatch_acknowledged_at";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "dispatch_updated_at";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "generation";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "lease_acquired_at";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "lease_renewed_at";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "lease_expires_at";
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP COLUMN "generation";
--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP COLUMN "updated_by_generation";
--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP COLUMN "lease_generation";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP COLUMN "queue_ordinal";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP COLUMN "attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP COLUMN "claim_token";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP COLUMN "claimed_by";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP COLUMN "lease_expires_at";
--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP COLUMN "workflow_run_id";
--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP COLUMN "dispatch_attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP COLUMN "dispatch_lease_token";
--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP COLUMN "dispatch_lease_expires_at";
--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" DROP COLUMN "failure_count";
--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" DROP COLUMN "next_attempt_at";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "dispatch_attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "dispatch_lease_token";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "dispatch_lease_expires_at";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "dispatch_acknowledged_at";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "dispatch_updated_at";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "claim_token";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "claim_generation";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "claim_acquired_at";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "claim_expires_at";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "recovery_attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "recovery_observed_at";
--> statement-breakpoint
DROP SEQUENCE "public"."workshop_registry_queue_ordinal_seq";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_owner_unique" UNIQUE("release_publication_id","attempt_id");
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_fence_unique" UNIQUE("release_publication_id","attempt_id","workflow_run_id");
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_attempt_fence_fk" FOREIGN KEY ("release_publication_id","attempt_id","workflow_run_id") REFERENCES "public"."workshop_publication_attempts"("release_publication_id","attempt_id","workflow_run_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_attempt_fence_fk" FOREIGN KEY ("release_publication_id","updated_by_attempt_id","updated_by_workflow_run_id") REFERENCES "public"."workshop_publication_attempts"("release_publication_id","attempt_id","workflow_run_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_active_attempt_fk" FOREIGN KEY ("release_publication_id","active_attempt_id") REFERENCES "public"."workshop_publication_attempts"("release_publication_id","attempt_id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "workshop_private_images_pending_delete_idx" ON "workshop_private_image_objects" USING btree ("pending_delete_at") WHERE "workshop_private_image_objects"."state" = 'pending_delete';
--> statement-breakpoint
CREATE INDEX "workshop_blob_cleanup_items_pending_idx" ON "workshop_blob_cleanup_items" USING btree ("cleanup_batch_id","ordinal","cleanup_item_id") WHERE "workshop_blob_cleanup_items"."status" = 'pending';
--> statement-breakpoint
CREATE INDEX "workshop_registry_requests_redrive_idx" ON "workshop_registry_publication_requests" USING btree ("environment","request_id") WHERE "workshop_registry_publication_requests"."status" in ('pending', 'running');
--> statement-breakpoint
CREATE INDEX "workshop_validation_runs_unsettled_idx" ON "workshop_validation_runs" USING btree ("deadline_at","validation_run_id") WHERE "workshop_validation_runs"."status" in ('queued', 'running');
--> statement-breakpoint
CREATE INDEX "workshop_script_review_report_cleanups_pending_idx" ON "workshop_script_review_report_cleanups" USING btree ("created_at","attempt_id") WHERE "workshop_script_review_report_cleanups"."state" = 'pending';
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_delete_failure_shape" CHECK ("workshop_private_image_objects"."delete_failure_code" is null or (
      "workshop_private_image_objects"."state" = 'pending_delete'
      and "workshop_private_image_objects"."delete_failure_code" ~ '^[A-Z][A-Z0-9_]{0,63}$'
    ));
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_timestamp_order" CHECK ("workshop_private_image_objects"."updated_at" >= "workshop_private_image_objects"."created_at"
      and ("workshop_private_image_objects"."unreferenced_at" is null or "workshop_private_image_objects"."unreferenced_at" >= "workshop_private_image_objects"."created_at")
      and ("workshop_private_image_objects"."pending_delete_at" is null
        or "workshop_private_image_objects"."pending_delete_at" >= coalesce("workshop_private_image_objects"."unreferenced_at", "workshop_private_image_objects"."created_at"))
      and ("workshop_private_image_objects"."quota_released_at" is null
        or "workshop_private_image_objects"."quota_released_at" >= "workshop_private_image_objects"."created_at")
      and ("workshop_private_image_objects"."deleted_at" is null
        or "workshop_private_image_objects"."deleted_at" >= coalesce("workshop_private_image_objects"."pending_delete_at", "workshop_private_image_objects"."created_at")));
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_counts" CHECK ("workshop_blob_cleanup_batches"."source_publication_count" > 0
      and "workshop_blob_cleanup_batches"."item_count" between 0 and 102
      and "workshop_blob_cleanup_batches"."deleted_item_count" between 0 and "workshop_blob_cleanup_batches"."item_count");
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_state" CHECK ((("workshop_blob_cleanup_batches"."status" = 'waiting_for_workflows')
        = (cardinality("workshop_blob_cleanup_batches"."pending_workflow_run_ids") > 0)
      and (("workshop_blob_cleanup_batches"."status" in ('pending', 'waiting_for_workflows'))
        = ("workshop_blob_cleanup_batches"."finished_at" is null))
      and (("workshop_blob_cleanup_batches"."started_at" is null) = ("workshop_blob_cleanup_batches"."finished_at" is null))
      and ("workshop_blob_cleanup_batches"."status" <> 'succeeded'
        or "workshop_blob_cleanup_batches"."deleted_item_count" = "workshop_blob_cleanup_batches"."item_count")) is true);
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_state" CHECK ((("workshop_blob_cleanup_items"."status" = 'deleted') = ("workshop_blob_cleanup_items"."deleted_at" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_execution_shape" CHECK (("workshop_publication_attempts"."workflow_run_id" is null
        or char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512)
      and ("workshop_publication_attempts"."started_at" is null or "workshop_publication_attempts"."workflow_run_id" is not null)
      and (
        ("workshop_publication_attempts"."status" = 'pending' and "workshop_publication_attempts"."started_at" is null
          and "workshop_publication_attempts"."finished_at" is null and "workshop_publication_attempts"."failure_envelope" is null)
        or ("workshop_publication_attempts"."status" = 'running' and "workshop_publication_attempts"."started_at" is not null
          and "workshop_publication_attempts"."finished_at" is null and "workshop_publication_attempts"."failure_envelope" is null)
        or ("workshop_publication_attempts"."status" = 'failed'
          and "workshop_publication_attempts"."finished_at" is not null and "workshop_publication_attempts"."failure_envelope" is not null)
        or ("workshop_publication_attempts"."status" = 'succeeded' and "workshop_publication_attempts"."started_at" is not null
          and "workshop_publication_attempts"."finished_at" is not null and "workshop_publication_attempts"."failure_envelope" is null)
      ));
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_hashes" CHECK (char_length("workshop_publication_builds"."workflow_run_id") between 1 and 512
      and "workshop_publication_builds"."built_at" >= "workshop_publication_builds"."created_at");
--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_active_attempt_shape" CHECK (("workshop_release_publications"."status" = 'running') = ("workshop_release_publications"."active_attempt_id" is not null));
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_completion_shape" CHECK (("workshop_registry_publication_requests"."status" in ('pending', 'running')) = ("workshop_registry_publication_requests"."completed_at" is null)
        and ("workshop_registry_publication_requests"."status" <> 'running' or "workshop_registry_publication_requests"."allocated_generation" is not null));
--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" ADD CONSTRAINT "workshop_script_review_report_cleanups_failure_shape" CHECK (("workshop_script_review_report_cleanups"."failure_code" is null or "workshop_script_review_report_cleanups"."failure_code" ~ '^[A-Z][A-Z0-9_]{0,63}$') is true);
--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" ADD CONSTRAINT "workshop_script_review_report_cleanups_state_shape" CHECK ((("workshop_script_review_report_cleanups"."state" = 'pending'
        and "workshop_script_review_report_cleanups"."settled_at" is null)
      or ("workshop_script_review_report_cleanups"."state" = 'deleted'
        and "workshop_script_review_report_cleanups"."settled_at" is not null
        and "workshop_script_review_report_cleanups"."failure_code" is null)
      or ("workshop_script_review_report_cleanups"."state" = 'blocked'
        and "workshop_script_review_report_cleanups"."settled_at" is not null
        and "workshop_script_review_report_cleanups"."failure_code" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_execution_shape" CHECK (("workshop_validation_runs"."status" <> 'queued' or "workshop_validation_runs"."workflow_run_id" is null)
      and ("workshop_validation_runs"."started_at" is null or "workshop_validation_runs"."workflow_run_id" is not null));
--> statement-breakpoint
CREATE VIEW "public"."workshop_release_publication_lineage" AS (select "workshop_release_publications"."release_publication_id", "workshop_release_publications"."approval_decision_id", "workshop_release_publications"."decision_outcome", "workshop_release_publications"."submission_id", "workshop_release_publications"."package_record_id", "workshop_release_publications"."version", "workshop_release_publications"."planned_release_id", "workshop_release_publications"."status", "workshop_release_publications"."input_envelope", "workshop_release_publications"."input_hash", "workshop_release_publications"."active_attempt_id", "workshop_publication_attempts"."workflow_run_id" as "active_workflow_run_id", "workshop_release_publications"."object_plan_count", "workshop_release_publications"."object_plan_hash", "workshop_release_publications"."object_plan_sealed_at", "workshop_release_publications"."created_at", "workshop_release_publications"."updated_at", "workshop_submissions"."work_item_id", "workshop_validation_runs"."snapshot_id", "workshop_validation_snapshots"."snapshot_hash", "workshop_submissions"."validation_run_id", "workshop_validation_runs"."ruleset_version", "workshop_validation_runs"."report_hash", "workshop_submissions"."content_hash", "workshop_submissions"."package_id", "workshop_package_version_workflows"."base_release_id" from "workshop_release_publications" inner join "workshop_submissions" on "workshop_submissions"."submission_id"
    = "workshop_release_publications"."submission_id" inner join "workshop_validation_runs" on "workshop_validation_runs"."validation_run_id"
    = "workshop_submissions"."validation_run_id" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id" inner join "workshop_package_version_workflows" on "workshop_package_version_workflows"."work_item_id" = "workshop_submissions"."work_item_id" left join "workshop_publication_attempts" on "workshop_publication_attempts"."release_publication_id"
      = "workshop_release_publications"."release_publication_id"
    and "workshop_publication_attempts"."attempt_id" = "workshop_release_publications"."active_attempt_id"
    and "workshop_publication_attempts"."status" = 'running');
--> statement-breakpoint
CREATE VIEW "public"."workshop_release_publication_object_lineage" AS (select "workshop_release_publication_objects"."object_id", "workshop_release_publication_objects"."release_publication_id", "workshop_release_publication_objects"."ordinal", "workshop_release_publication_objects"."build_plan_hash", "workshop_release_publication_objects"."object_inventory_hash", "workshop_release_publication_objects"."package_record_id", "workshop_release_publication_objects"."version", "workshop_release_publication_objects"."kind", "workshop_release_publication_objects"."asset_id", "workshop_release_publication_objects"."environment", "workshop_release_publication_objects"."store", "workshop_release_publication_objects"."store_identity", "workshop_release_publication_objects"."public_origin", "workshop_release_publication_objects"."pathname", "workshop_release_publication_objects"."blob_id", "workshop_release_publication_objects"."sha256", "workshop_release_publication_objects"."byte_length", "workshop_release_publication_objects"."normalizer_version", "workshop_release_publication_objects"."mime_type", "workshop_release_publication_objects"."width", "workshop_release_publication_objects"."height", "workshop_release_publication_objects"."blur_data_url", "workshop_release_publication_objects"."status", "workshop_release_publication_objects"."url", "workshop_release_publication_objects"."download_url", "workshop_release_publication_objects"."etag", "workshop_release_publication_objects"."content_type", "workshop_release_publication_objects"."updated_by_attempt_id", "workshop_release_publication_objects"."updated_by_workflow_run_id", "workshop_release_publication_objects"."created_at", "workshop_release_publication_objects"."written_at", "workshop_release_publication_objects"."verified_at", "workshop_release_publication_objects"."updated_at", "workshop_packages"."package_id" from "workshop_release_publication_objects" inner join "workshop_packages" on "workshop_packages"."package_record_id"
    = "workshop_release_publication_objects"."package_record_id");
--> statement-breakpoint
CREATE VIEW "public"."workshop_validation_run_lineage" AS (select "workshop_validation_runs"."validation_run_id", "workshop_validation_runs"."snapshot_id", "workshop_validation_runs"."ruleset_version", "workshop_validation_runs"."status", "workshop_validation_runs"."workflow_run_id", "workshop_validation_runs"."report_envelope", "workshop_validation_runs"."report_hash", "workshop_validation_runs"."error_count", "workshop_validation_runs"."warning_count", "workshop_validation_runs"."info_count", "workshop_validation_runs"."submission_candidate_envelope", "workshop_validation_runs"."submission_content_hash", "workshop_validation_runs"."submission_payload_bytes", "workshop_validation_runs"."created_by_profile_id", "workshop_validation_runs"."created_at", "workshop_validation_runs"."deadline_at", "workshop_validation_runs"."started_at", "workshop_validation_runs"."completed_at", "workshop_validation_runs"."updated_at", "workshop_validation_snapshots"."package_record_id", "workshop_validation_snapshots"."work_item_id", "workshop_validation_snapshots"."draft_id", "workshop_validation_snapshots"."revision", "workshop_validation_snapshots"."snapshot_hash" as "validation_snapshot_hash" from "workshop_validation_runs" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_run()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'queued'
      OR NEW.workflow_run_id IS NOT NULL
      OR NEW.started_at IS NOT NULL
      OR NEW.report_envelope IS NOT NULL
      OR NEW.submission_candidate_envelope IS NOT NULL THEN
      RAISE EXCEPTION 'Workshop validation runs must start queued'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.validation_run_id IS DISTINCT FROM OLD.validation_run_id
    OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
    OR NEW.ruleset_version IS DISTINCT FROM OLD.ruleset_version
    OR NEW.created_by_profile_id IS DISTINCT FROM OLD.created_by_profile_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
    OR NEW.deadline_at IS DISTINCT FROM OLD.deadline_at
    OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'Workshop validation run identity is immutable'
      USING ERRCODE = '23514';
  END IF;
  IF OLD.status IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'Terminal Workshop validation runs are immutable'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.status = 'queued' AND NEW.status = 'running' THEN
    IF NEW.workflow_run_id IS NULL
      OR OLD.deadline_at <= statement_timestamp()
      OR NEW.started_at IS DISTINCT FROM statement_timestamp() THEN
      RAISE EXCEPTION 'Workshop validation execution start is invalid'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF (OLD.status = 'queued' AND NEW.status = 'failed')
    OR (OLD.status = 'running' AND NEW.status IN ('completed', 'failed')) THEN
    IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
      OR NEW.started_at IS DISTINCT FROM OLD.started_at
      OR NEW.completed_at IS DISTINCT FROM statement_timestamp()
      OR (NEW.status = 'completed' AND OLD.deadline_at <= statement_timestamp()) THEN
      RAISE EXCEPTION 'Workshop validation run finalization lost its execution fence'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid Workshop validation run state transition'
    USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_run_execution()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM workshop_validation_snapshots WHERE snapshot_id = OLD.snapshot_id
  ) OR workshop_validation_snapshot_is_prunable(OLD.snapshot_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Workshop validation run history is immutable'
    USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER workshop_validation_runs_evidence_update_guard
  BEFORE UPDATE ON public.workshop_validation_runs
  FOR EACH ROW WHEN (NOT workshop_entry_content_backfill_active())
  EXECUTE FUNCTION workshop_guard_validation_run();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER workshop_validation_runs_execution_guard
  BEFORE DELETE ON public.workshop_validation_runs
  FOR EACH ROW WHEN (NOT workshop_entry_content_backfill_active())
  EXECUTE FUNCTION workshop_guard_validation_run_execution();
--> statement-breakpoint
DROP FUNCTION public.workshop_guard_validation_admission_window();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_release_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
	build_row record;
	artifact_row record;
	submission_content_hash text;
	object_count integer;
	verified_count integer;
BEGIN
	PERFORM 1 FROM workshop_packages
	WHERE package_record_id = NEW.package_record_id
		AND deleted_at IS NULL
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop PackageRelease requires an active package root'
			USING ERRCODE = '23514';
	END IF;
	SELECT * INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR UPDATE;
	IF NOT FOUND
		OR publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.planned_release_id IS DISTINCT FROM NEW.release_id
		OR publication_row.package_record_id IS DISTINCT FROM NEW.package_record_id
		OR publication_row.version IS DISTINCT FROM NEW.version THEN
		RAISE EXCEPTION 'Workshop PackageRelease does not match its publication'
			USING ERRCODE = '23514';
	END IF;
	PERFORM 1 FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND attempt_id = publication_row.active_attempt_id
		AND status = 'running'
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop PackageRelease lost its active attempt fence'
			USING ERRCODE = '23514';
	END IF;
	PERFORM object_id
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id
	ORDER BY object_id
	FOR UPDATE;
	SELECT count(*)::integer,
		count(*) FILTER (WHERE status = 'verified')::integer
	INTO object_count, verified_count
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id;
	IF publication_row.object_plan_sealed_at IS NULL
		OR publication_row.object_plan_count IS DISTINCT FROM object_count
		OR verified_count IS DISTINCT FROM object_count THEN
		RAISE EXCEPTION 'Workshop PackageRelease requires every sealed object to be verified'
			USING ERRCODE = '23514';
	END IF;
	SELECT * INTO build_row
	FROM workshop_publication_builds
	WHERE release_publication_id = NEW.release_publication_id
		AND build_id = NEW.build_id
	FOR UPDATE;
	IF NOT FOUND
		OR build_row.planned_release_id IS DISTINCT FROM NEW.release_id
		OR build_row.build_plan_hash IS DISTINCT FROM publication_row.input_hash
		OR build_row.object_inventory_hash IS DISTINCT FROM publication_row.object_plan_hash
		OR build_row.artifact_object_id IS DISTINCT FROM NEW.artifact_object_id
		OR build_row.build_envelope #>> '{data,signedManifest,sha256}'
			IS DISTINCT FROM NEW.manifest_hash
		OR build_row.build_envelope #>> '{data,signedManifest,byteLength}'
			IS DISTINCT FROM NEW.manifest_byte_length::text
		OR build_row.build_envelope #>> '{data,signedManifest,signature,algorithm}'
			IS DISTINCT FROM NEW.signature_algorithm
		OR build_row.build_envelope #>> '{data,signedManifest,signature,keyId}'
			IS DISTINCT FROM NEW.signing_key_id
		OR build_row.build_envelope #>> '{data,signedManifest,signature,trustDomain}'
			IS DISTINCT FROM NEW.trust_domain THEN
		RAISE EXCEPTION 'Workshop PackageRelease must preserve its durable build identity'
			USING ERRCODE = '23514';
	END IF;
	SELECT * INTO artifact_row
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id
		AND object_id = NEW.artifact_object_id;
	IF artifact_row.kind IS DISTINCT FROM 'artifact'
		OR artifact_row.status IS DISTINCT FROM 'verified'
		OR artifact_row.environment IS DISTINCT FROM NEW.environment
		OR artifact_row.sha256 IS DISTINCT FROM
			build_row.build_envelope #>> '{data,artifact,sha256}'
		OR artifact_row.byte_length::text IS DISTINCT FROM
			build_row.build_envelope #>> '{data,artifact,byteLength}' THEN
		RAISE EXCEPTION 'Workshop PackageRelease artifact identity is not verified'
			USING ERRCODE = '23514';
	END IF;
	SELECT content_hash INTO submission_content_hash
	FROM workshop_submissions
	WHERE submission_id = publication_row.submission_id;
	IF submission_content_hash IS DISTINCT FROM NEW.content_hash THEN
		RAISE EXCEPTION 'Workshop PackageRelease output does not match its submission'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_publication_attempt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_release_publications
			WHERE release_publication_id = OLD.release_publication_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop publication attempts are immutable history'
			USING ERRCODE = '23514';
	END IF;
	SELECT status, active_attempt_id INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR SHARE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop publication attempt requires its publication'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.workflow_run_id IS NOT NULL
			OR (NEW.reason = 'initial' AND publication_row.status IS DISTINCT FROM 'pending')
			OR (NEW.reason = 'manual_retry' AND publication_row.status NOT IN ('pending', 'failed'))
			OR (NEW.reason = 'manual_retry' AND NOT coalesce((
				SELECT status = 'failed'
					AND failure_envelope #>> '{data,retryable}' = 'true'
				FROM workshop_publication_attempts
				WHERE release_publication_id = NEW.release_publication_id
				ORDER BY created_at DESC, attempt_id DESC
				LIMIT 1
			), false)) THEN
			RAISE EXCEPTION 'Workshop publication attempt reason does not match its history'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	NEW.updated_at := database_now;
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.initiated_by_profile_id IS DISTINCT FROM OLD.initiated_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop publication attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.workflow_run_id IS NOT NULL
		AND NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id THEN
		RAISE EXCEPTION 'Workshop publication Workflow identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		IF NEW.workflow_run_id IS NULL
			OR OLD.workflow_run_id IS NOT NULL
			OR publication_row.status NOT IN ('pending', 'failed')
			OR publication_row.active_attempt_id IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop attempt claim lost its Workflow fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.started_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'failed' THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR publication_row.status NOT IN ('pending', 'failed')
			OR publication_row.active_attempt_id IS NOT NULL THEN
			RAISE EXCEPTION 'Unclaimed Workshop attempt failure must preserve its fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.started_at := NULL;
		NEW.finished_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		IF publication_row.status::text IS DISTINCT FROM NEW.status::text
			OR publication_row.active_attempt_id IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop attempt completion requires its publication transition'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.status = 'succeeded' AND NOT EXISTS (
			SELECT 1 FROM workshop_package_releases
			WHERE release_publication_id = NEW.release_publication_id
		) THEN
			RAISE EXCEPTION 'Workshop successful attempt requires its PackageRelease'
				USING ERRCODE = '23514';
		END IF;
		NEW.started_at := OLD.started_at;
		NEW.finished_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop publication attempt state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_publication_build()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
	artifact_row record;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
				SELECT 1
				FROM workshop_release_publications AS publication
				JOIN workshop_packages AS package
					ON package.package_record_id = publication.package_record_id
				WHERE publication.release_publication_id = OLD.release_publication_id
			)
			AND NOT EXISTS (
				SELECT 1 FROM workshop_package_releases
				WHERE release_publication_id = OLD.release_publication_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop publication builds can only be deleted with an unpublished package root'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP <> 'INSERT' THEN
		RAISE EXCEPTION 'Workshop publication builds are immutable'
			USING ERRCODE = '23514';
	END IF;
	SELECT status, active_attempt_id,
		planned_release_id, input_hash, object_plan_sealed_at
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR SHARE;
	SELECT kind, status, sha256, byte_length, build_plan_hash, object_inventory_hash
	INTO artifact_row
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id
		AND object_id = NEW.artifact_object_id
	FOR SHARE;
	IF publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM NEW.attempt_id
		OR NOT EXISTS (
			SELECT 1 FROM workshop_publication_attempts
			WHERE release_publication_id = NEW.release_publication_id
				AND attempt_id = publication_row.active_attempt_id
				AND workflow_run_id = NEW.workflow_run_id
				AND status = 'running'
			FOR SHARE
		)
		OR publication_row.planned_release_id IS DISTINCT FROM NEW.planned_release_id
		OR publication_row.input_hash IS DISTINCT FROM NEW.build_plan_hash
		OR publication_row.object_plan_sealed_at IS NOT NULL
		OR artifact_row.kind IS DISTINCT FROM 'artifact'
		OR artifact_row.status IS DISTINCT FROM 'planned'
		OR artifact_row.sha256 IS NULL
		OR artifact_row.byte_length IS NULL
		OR artifact_row.build_plan_hash IS DISTINCT FROM NEW.build_plan_hash
		OR artifact_row.object_inventory_hash IS DISTINCT FROM NEW.object_inventory_hash THEN
		RAISE EXCEPTION 'Workshop publication build must freeze under its active artifact fence'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_release_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	planned_count integer;
	planned_status_count integer;
	asset_count integer;
	artifact_count integer;
	matching_build_count integer;
	plan_hash_count integer;
	minimum_ordinal integer;
	maximum_ordinal integer;
	attempt_status workshop_publication_attempt_status;
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop release publications are immutable history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.active_attempt_id IS NOT NULL
			OR NEW.object_plan_sealed_at IS NOT NULL THEN
			RAISE EXCEPTION 'A Workshop release publication must start pending'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	NEW.updated_at := database_now;
	IF NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.approval_decision_id IS DISTINCT FROM OLD.approval_decision_id
		OR NEW.decision_outcome IS DISTINCT FROM OLD.decision_outcome
		OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.version IS DISTINCT FROM OLD.version
		OR NEW.planned_release_id IS DISTINCT FROM OLD.planned_release_id
		OR NEW.input_envelope IS DISTINCT FROM OLD.input_envelope
		OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop release publication identity and build plan are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.object_plan_sealed_at IS NOT NULL AND (
		NEW.object_plan_count IS DISTINCT FROM OLD.object_plan_count
		OR NEW.object_plan_hash IS DISTINCT FROM OLD.object_plan_hash
		OR NEW.object_plan_sealed_at IS DISTINCT FROM OLD.object_plan_sealed_at
	) THEN
		RAISE EXCEPTION 'Workshop publication object plans are immutable once sealed'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.object_plan_sealed_at IS NULL AND NEW.object_plan_sealed_at IS NOT NULL THEN
		NEW.object_plan_sealed_at := database_now;
		SELECT count(*)::integer,
			count(*) FILTER (WHERE status = 'planned')::integer,
			count(*) FILTER (WHERE kind = 'asset')::integer,
			count(*) FILTER (WHERE kind = 'artifact')::integer,
			count(*) FILTER (
				WHERE build_plan_hash = NEW.input_hash
					AND object_inventory_hash = NEW.object_plan_hash
			)::integer,
			min(ordinal)::integer,
			max(ordinal)::integer
		INTO planned_count, planned_status_count, asset_count, artifact_count,
			plan_hash_count, minimum_ordinal, maximum_ordinal
		FROM workshop_release_publication_objects
		WHERE release_publication_id = NEW.release_publication_id;
		IF planned_count IS DISTINCT FROM NEW.object_plan_count
			OR planned_status_count IS DISTINCT FROM planned_count
			OR plan_hash_count IS DISTINCT FROM planned_count
			OR minimum_ordinal IS DISTINCT FROM 0
			OR maximum_ordinal IS DISTINCT FROM planned_count - 1
			OR asset_count > 100
			OR artifact_count IS DISTINCT FROM 1 THEN
			RAISE EXCEPTION 'Workshop publication object plan must seal its complete ledger'
				USING ERRCODE = '23514';
		END IF;
		SELECT count(*)::integer
		INTO matching_build_count
		FROM workshop_publication_builds AS build
		JOIN workshop_release_publication_objects AS artifact
			ON artifact.release_publication_id = build.release_publication_id
			AND artifact.object_id = build.artifact_object_id
		WHERE build.release_publication_id = NEW.release_publication_id
			AND build.build_plan_hash = NEW.input_hash
			AND build.object_inventory_hash = NEW.object_plan_hash
			AND artifact.kind = 'artifact'
			AND artifact.status = 'planned';
		IF matching_build_count IS DISTINCT FROM 1 THEN
			RAISE EXCEPTION 'Workshop publication must seal one complete build with its ledger'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.object_plan_sealed_at IS NULL AND NEW.object_plan_sealed_at IS NULL AND (
		NEW.object_plan_count IS DISTINCT FROM OLD.object_plan_count
		OR NEW.object_plan_hash IS DISTINCT FROM OLD.object_plan_hash
	) THEN
		RAISE EXCEPTION 'Workshop publication object plan fields must be sealed together'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.status = 'running' THEN
		SELECT status INTO attempt_status
		FROM workshop_publication_attempts
		WHERE release_publication_id = NEW.release_publication_id
			AND attempt_id = NEW.active_attempt_id
		FOR SHARE;
		IF NOT FOUND OR attempt_status IS DISTINCT FROM 'running' THEN
			RAISE EXCEPTION 'Workshop publication requires its active running attempt'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		NEW.active_attempt_id := NULL;
	END IF;
	IF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.active_attempt_id IS DISTINCT FROM OLD.active_attempt_id THEN
			RAISE EXCEPTION 'Running Workshop publication cannot replace its active attempt'
				USING ERRCODE = '23514';
		END IF;
	ELSIF NOT (
		(OLD.status IN ('pending', 'failed') AND NEW.status = 'running')
		OR (OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded'))
	) THEN
		RAISE EXCEPTION 'Invalid Workshop release publication state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_release_publication_object()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			)
			AND NOT EXISTS (
				SELECT 1 FROM workshop_package_releases
				WHERE release_publication_id = OLD.release_publication_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop publication objects are immutable outside root cleanup'
			USING ERRCODE = '23514';
	END IF;
	SELECT status, active_attempt_id,
		input_hash, object_plan_hash, object_plan_sealed_at
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
		AND package_record_id = NEW.package_record_id
		AND version = NEW.version
	FOR SHARE;
	IF NOT FOUND
		OR publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM NEW.updated_by_attempt_id
		OR NOT EXISTS (
			SELECT 1 FROM workshop_publication_attempts
			WHERE release_publication_id = NEW.release_publication_id
				AND attempt_id = publication_row.active_attempt_id
				AND workflow_run_id = NEW.updated_by_workflow_run_id
				AND status = 'running'
			FOR SHARE
		)
		OR publication_row.input_hash IS DISTINCT FROM NEW.build_plan_hash
		OR (publication_row.object_plan_hash IS NOT NULL
			AND publication_row.object_plan_hash IS DISTINCT FROM NEW.object_inventory_hash) THEN
		RAISE EXCEPTION 'Workshop publication object mutation lost its current attempt fence'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF publication_row.object_plan_sealed_at IS NOT NULL
			OR NEW.status IS DISTINCT FROM 'planned' THEN
			RAISE EXCEPTION 'Workshop publication objects must be planned before sealing'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.object_id IS DISTINCT FROM OLD.object_id
		OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.ordinal IS DISTINCT FROM OLD.ordinal
		OR NEW.build_plan_hash IS DISTINCT FROM OLD.build_plan_hash
		OR NEW.object_inventory_hash IS DISTINCT FROM OLD.object_inventory_hash
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.version IS DISTINCT FROM OLD.version
		OR NEW.kind IS DISTINCT FROM OLD.kind
		OR NEW.asset_id IS DISTINCT FROM OLD.asset_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.store IS DISTINCT FROM OLD.store
		OR NEW.store_identity IS DISTINCT FROM OLD.store_identity
		OR NEW.public_origin IS DISTINCT FROM OLD.public_origin
		OR NEW.pathname IS DISTINCT FROM OLD.pathname
		OR NEW.blob_id IS DISTINCT FROM OLD.blob_id
		OR NEW.sha256 IS DISTINCT FROM OLD.sha256
		OR NEW.byte_length IS DISTINCT FROM OLD.byte_length
		OR NEW.normalizer_version IS DISTINCT FROM OLD.normalizer_version
		OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
		OR NEW.width IS DISTINCT FROM OLD.width
		OR NEW.height IS DISTINCT FROM OLD.height
		OR NEW.blur_data_url IS DISTINCT FROM OLD.blur_data_url
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop publication object plan identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'planned' AND NEW.status = 'written' THEN
		IF publication_row.object_plan_sealed_at IS NULL
			OR NEW.sha256 IS DISTINCT FROM OLD.sha256
			OR NEW.byte_length IS DISTINCT FROM OLD.byte_length THEN
			RAISE EXCEPTION 'Workshop object content identity must be frozen before write'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'written' AND NEW.status = 'verified' THEN
		IF NEW.sha256 IS DISTINCT FROM OLD.sha256
			OR NEW.byte_length IS DISTINCT FROM OLD.byte_length
			OR NEW.url IS DISTINCT FROM OLD.url
			OR NEW.download_url IS DISTINCT FROM OLD.download_url
			OR NEW.etag IS DISTINCT FROM OLD.etag
			OR NEW.content_type IS DISTINCT FROM OLD.content_type
			OR NEW.written_at IS DISTINCT FROM OLD.written_at THEN
			RAISE EXCEPTION 'Workshop object verification must preserve written identity'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		RAISE EXCEPTION 'Invalid Workshop publication object state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_package_release_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
	build_row record;
	workflow_row record;
	snapshot_row record;
	package_row record;
	attempt_status workshop_publication_attempt_status;
	object_count integer;
	verified_object_count integer;
	asset_object_count integer;
	artifact_object_count integer;
	release_asset_count integer;
BEGIN
	SELECT publication.*, submission.work_item_id,
		submission.content_hash AS submission_content_hash
	INTO publication_row
	FROM workshop_release_publications AS publication
	JOIN workshop_submissions AS submission
		ON submission.submission_id = publication.submission_id
	WHERE publication.release_publication_id = NEW.release_publication_id;
	SELECT build_id, artifact_object_id INTO build_row
	FROM workshop_publication_builds
	WHERE release_publication_id = NEW.release_publication_id
		AND build_id = NEW.build_id;
	SELECT status INTO attempt_status
	FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND status = 'succeeded';
	SELECT status, completed_at INTO workflow_row
	FROM workshop_package_version_workflows
	WHERE work_item_id = publication_row.work_item_id
		AND package_record_id = NEW.package_record_id;
	SELECT first_published_at INTO package_row
	FROM workshop_packages
	WHERE package_record_id = NEW.package_record_id;
	SELECT release_id, source_submission_id, source_content_hash
	INTO snapshot_row
	FROM workshop_package_release_authoring_snapshots
	WHERE release_id = NEW.release_id;
	SELECT count(*)::integer,
		count(*) FILTER (WHERE status = 'verified')::integer,
		count(*) FILTER (WHERE kind = 'asset')::integer,
		count(*) FILTER (WHERE kind = 'artifact')::integer
	INTO object_count, verified_object_count, asset_object_count,
		artifact_object_count
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id;
	SELECT count(*)::integer INTO release_asset_count
	FROM workshop_package_release_assets
	WHERE release_id = NEW.release_id;
	IF publication_row.status IS DISTINCT FROM 'succeeded'
		OR publication_row.active_attempt_id IS NOT NULL
		OR publication_row.object_plan_sealed_at IS NULL
		OR publication_row.object_plan_count IS DISTINCT FROM object_count
		OR verified_object_count IS DISTINCT FROM object_count
		OR artifact_object_count IS DISTINCT FROM 1
		OR attempt_status IS DISTINCT FROM 'succeeded'
		OR workflow_row.status IS DISTINCT FROM 'published'
		OR workflow_row.completed_at IS NULL
		OR package_row.first_published_at IS NULL
		OR package_row.first_published_at > NEW.published_at
		OR publication_row.submission_content_hash IS DISTINCT FROM NEW.content_hash
		OR snapshot_row.release_id IS NULL
		OR snapshot_row.source_submission_id IS DISTINCT FROM publication_row.submission_id
		OR snapshot_row.source_content_hash IS DISTINCT FROM NEW.content_hash
		OR build_row.build_id IS NULL
		OR build_row.artifact_object_id IS DISTINCT FROM NEW.artifact_object_id
		OR release_asset_count IS DISTINCT FROM asset_object_count THEN
		RAISE EXCEPTION 'Workshop PackageRelease finalization is not atomically complete'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_package_release_assets AS asset
		LEFT JOIN workshop_release_publication_objects AS object
			ON object.object_id = asset.object_id
			AND object.release_publication_id = NEW.release_publication_id
			AND object.package_record_id = NEW.package_record_id
			AND object.kind = 'asset'
			AND object.status = 'verified'
			AND object.asset_id = asset.asset_id
		WHERE asset.release_id = NEW.release_id
			AND object.object_id IS NULL
	) OR EXISTS (
		SELECT 1
		FROM workshop_release_publication_objects AS object
		LEFT JOIN workshop_package_release_assets AS asset
			ON asset.release_id = NEW.release_id
			AND asset.package_record_id = NEW.package_record_id
			AND asset.object_id = object.object_id
			AND asset.asset_id = object.asset_id
		WHERE object.release_publication_id = NEW.release_publication_id
			AND object.kind = 'asset'
			AND asset.object_id IS NULL
	) THEN
		RAISE EXCEPTION 'Workshop PackageRelease assets do not close over the publication ledger'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_publication_attempt_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	attempt_row record;
	publication_row record;
BEGIN
	SELECT status, attempt_id
	INTO attempt_row
	FROM workshop_publication_attempts
	WHERE attempt_id = NEW.attempt_id
		AND release_publication_id = NEW.release_publication_id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	SELECT status, active_attempt_id
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	IF attempt_row.status = 'running' AND (
		publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM attempt_row.attempt_id
	) THEN
		RAISE EXCEPTION 'Running Workshop attempt must be the active publication attempt at commit'
			USING ERRCODE = '23514';
	END IF;
	IF attempt_row.status = 'succeeded'
		AND publication_row.status IS DISTINCT FROM 'succeeded' THEN
		RAISE EXCEPTION 'Succeeded Workshop attempt requires its finalized publication'
			USING ERRCODE = '23514';
	END IF;
	IF attempt_row.status = 'failed'
		AND publication_row.active_attempt_id IS NOT DISTINCT FROM attempt_row.attempt_id THEN
		RAISE EXCEPTION 'Failed Workshop attempt cannot retain the active publication fence'
			USING ERRCODE = '23514';
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_release_publication_state_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
	winner_status workshop_publication_attempt_status;
	workflow_status workshop_work_item_status;
	release_count integer;
	private_reference_count integer;
BEGIN
	SELECT publication.status, publication.active_attempt_id,
		publication.planned_release_id, publication.package_record_id,
		publication.submission_id, submission.work_item_id
	INTO publication_row
	FROM workshop_release_publications AS publication
	JOIN workshop_submissions AS submission
		ON submission.submission_id = publication.submission_id
	WHERE publication.release_publication_id = NEW.release_publication_id;
	IF NOT FOUND THEN RETURN NULL; END IF;
	-- The deferred event preserves the attempt ID cleared by this transition.
	IF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		SELECT status INTO winner_status
		FROM workshop_publication_attempts
		WHERE release_publication_id = NEW.release_publication_id
			AND attempt_id = OLD.active_attempt_id;
		IF winner_status::text IS DISTINCT FROM NEW.status::text THEN
			RAISE EXCEPTION 'Settled Workshop publication requires the same attempt to settle'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF publication_row.status = 'running' AND NOT EXISTS (
		SELECT 1 FROM workshop_publication_attempts
		WHERE release_publication_id = NEW.release_publication_id
			AND attempt_id = publication_row.active_attempt_id
			AND status = 'running'
	) THEN
		RAISE EXCEPTION 'Running Workshop publication requires its active attempt'
			USING ERRCODE = '23514';
	END IF;
	SELECT status INTO workflow_status
	FROM workshop_package_version_workflows
	WHERE package_record_id = publication_row.package_record_id
		AND work_item_id = publication_row.work_item_id;
	IF publication_row.status = 'succeeded' THEN
		SELECT count(*)::integer INTO release_count
		FROM workshop_package_releases
		WHERE release_publication_id = NEW.release_publication_id
			AND release_id = publication_row.planned_release_id
			AND package_record_id = publication_row.package_record_id;
		SELECT count(*)::integer INTO private_reference_count
		FROM workshop_submission_private_image_references
		WHERE submission_id = publication_row.submission_id;
		IF workflow_status IS DISTINCT FROM 'published'
			OR release_count <> 1
			OR private_reference_count <> 0 THEN
			RAISE EXCEPTION 'Succeeded Workshop publication requires settled Submission private assets'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_publication_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_package_record_id uuid;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Registry publication request history is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.allocated_generation IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop Registry publication requests must start pending'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.kind = 'release_published' THEN
			IF NEW.source_envelope #>> '{data,kind}' IS DISTINCT FROM 'release_published'
				OR NEW.source_envelope #>> '{data,releasePublicationId}'
					IS DISTINCT FROM NEW.release_publication_id::text
				OR NEW.source_envelope #>> '{data,plannedReleaseId}'
					IS DISTINCT FROM NEW.planned_release_id::text
				OR NEW.source_envelope #>> '{data,package,packageRecordId}'
					IS DISTINCT FROM NEW.package_record_id::text THEN
				RAISE EXCEPTION 'Workshop Registry release request source does not match its relational lineage'
					USING ERRCODE = '23514';
			END IF;
			SELECT package_record_id INTO publication_package_record_id
			FROM workshop_release_publications
			WHERE release_publication_id = NEW.release_publication_id
				AND planned_release_id = NEW.planned_release_id
			FOR SHARE;
			IF publication_package_record_id IS DISTINCT FROM NEW.package_record_id THEN
				RAISE EXCEPTION 'Workshop Registry release request does not match its planned release lineage'
					USING ERRCODE = '23514';
			END IF;
		END IF;
		RETURN NEW;
	END IF;
	IF (
		to_jsonb(NEW) - ARRAY[
			'status', 'allocated_generation', 'failure_envelope', 'failure_hash',
			'completed_at', 'updated_at'
		]::text[]
	) IS DISTINCT FROM (
		to_jsonb(OLD) - ARRAY[
			'status', 'allocated_generation', 'failure_envelope', 'failure_hash',
			'completed_at', 'updated_at'
		]::text[]
	) THEN
		RAISE EXCEPTION 'Workshop Registry publication request source is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.updated_at <= OLD.updated_at
		OR OLD.status IN ('failed', 'succeeded') THEN
		RAISE EXCEPTION 'Invalid Workshop Registry publication request transition'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending'
		AND NEW.status = 'running'
		AND NEW.allocated_generation IS NOT NULL THEN
		RETURN NEW;
	END IF;
	-- A request may rebase only after an unsigned obsolete plan was removed,
	-- or if its generation was allocated before another request advanced.
	IF OLD.status = 'running'
		AND NEW.status = 'running'
		AND NEW.allocated_generation > OLD.allocated_generation
		AND NOT EXISTS (
			SELECT 1 FROM workshop_registry_snapshots
			WHERE request_id = OLD.request_id
		) THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'running'
		AND NEW.status IN ('failed', 'succeeded')
		AND NEW.allocated_generation IS NOT DISTINCT FROM OLD.allocated_generation THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop Registry publication request transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_snapshot_cleanup_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	-- An unsigned building plan cannot have committed the private R2 pointer.
	-- Permit Queue rebasing only after the durable head has actually changed.
	IF OLD.status = 'building'
		AND EXISTS (
			SELECT 1 FROM workshop_registry_publication_requests AS request
			WHERE request.request_id = OLD.request_id AND request.status = 'running'
		)
		AND EXISTS (
			SELECT 1
			FROM workshop_registry_heads AS head
			JOIN workshop_registry_snapshots AS current
				ON current.snapshot_id = head.snapshot_id
			WHERE head.trust_domain = OLD.trust_domain
				AND (head.snapshot_id IS DISTINCT FROM OLD.previous_snapshot_id
					OR current.published_pointer_etag IS DISTINCT FROM OLD.expected_current_etag
					OR head.revision IS DISTINCT FROM OLD.expected_head_revision)
		) THEN
		RETURN OLD;
	END IF;
	IF OLD.status NOT IN ('building', 'failed') OR NOT EXISTS (
		SELECT 1
		FROM workshop_registry_publication_requests AS request
		JOIN workshop_packages AS package
			ON package.package_record_id = request.package_record_id
		WHERE request.request_id = OLD.request_id
			AND request.kind = 'release_published'
			AND request.status IN ('pending', 'failed')
			AND package.first_published_at IS NULL
		FOR UPDATE OF package
	) THEN
		RAISE EXCEPTION 'Workshop Registry published or in-progress snapshot history is immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_script_review_attempt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_submissions
			WHERE submission_id = OLD.submission_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop script review attempts are immutable history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending' THEN
			RAISE EXCEPTION 'Workshop script review attempts start pending'
				USING ERRCODE = '23514';
		END IF;
		IF cardinality(NEW.bypassed_tool_stages) <> (
			SELECT count(DISTINCT stage) FROM unnest(NEW.bypassed_tool_stages) AS stage
		) THEN
			RAISE EXCEPTION 'Workshop script review bypassed tool stages must be distinct'
				USING ERRCODE = '23514';
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM workshop_submission_lineage
			WHERE submission_id = NEW.submission_id
				AND snapshot_hash = NEW.snapshot_hash
		) THEN
			RAISE EXCEPTION 'Workshop script review attempt must bind its submitted snapshot'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.reason = 'retry' AND (
			NOT EXISTS (
				SELECT 1 FROM workshop_script_review_attempts
				WHERE submission_id = NEW.submission_id AND status = 'failed'
			)
			OR EXISTS (
				SELECT 1 FROM workshop_script_review_attempts
				WHERE submission_id = NEW.submission_id AND status = 'completed'
			)
		) THEN
			RAISE EXCEPTION 'Workshop script review attempt reason does not match its history'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	NEW.updated_at := database_now;
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.review_configuration_id IS DISTINCT FROM OLD.review_configuration_id
		OR NEW.agent_bypass_threshold IS DISTINCT FROM OLD.agent_bypass_threshold
		OR NEW.initiated_by_profile_id IS DISTINCT FROM OLD.initiated_by_profile_id
		OR NEW.bypassed_tool_stages IS DISTINCT FROM OLD.bypassed_tool_stages
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop script review attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		NEW.started_at := database_now;
		RETURN NEW;
	END IF;
	IF (OLD.status = 'running' AND NEW.status IN ('completed', 'failed'))
		OR (OLD.status = 'pending' AND NEW.status = 'failed') THEN
		NEW.started_at := OLD.started_at;
		NEW.settled_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop script review attempt state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_blob_cleanup_batch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup batches are durable audit records'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.deleted_item_count IS DISTINCT FROM 0
			OR NEW.failure_envelope IS NOT NULL
			OR NEW.started_at IS NOT NULL
			OR NEW.finished_at IS NOT NULL
			OR (cardinality(NEW.pending_workflow_run_ids) = 0 AND NEW.status IS DISTINCT FROM 'pending')
			OR (cardinality(NEW.pending_workflow_run_ids) > 0 AND NEW.status IS DISTINCT FROM 'waiting_for_workflows') THEN
			RAISE EXCEPTION 'Workshop Blob cleanup batch must start from its complete handoff inventory'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.cleanup_batch_id IS DISTINCT FROM OLD.cleanup_batch_id
		OR NEW.source_package_record_id IS DISTINCT FROM OLD.source_package_record_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.store IS DISTINCT FROM OLD.store
		OR NEW.store_identity IS DISTINCT FROM OLD.store_identity
		OR ((
			NEW.source_publication_count IS DISTINCT FROM OLD.source_publication_count
			OR NEW.item_count IS DISTINCT FROM OLD.item_count
		) AND NOT (
			NEW.source_publication_count >= OLD.source_publication_count
			AND NEW.item_count >= OLD.item_count
			AND EXISTS (
				SELECT 1 FROM workshop_packages WHERE package_record_id = OLD.source_package_record_id
			)
		))
		OR NEW.requested_at IS DISTINCT FROM OLD.requested_at
		OR NEW.updated_at < OLD.updated_at
		OR NEW.deleted_item_count < OLD.deleted_item_count
		OR NOT NEW.pending_workflow_run_ids <@ OLD.pending_workflow_run_ids
		OR cardinality(NEW.pending_workflow_run_ids) > cardinality(OLD.pending_workflow_run_ids) THEN
		RAISE EXCEPTION 'Workshop Blob cleanup batch identity and counters are monotonic'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'waiting_for_workflows'
		AND NEW.status IN ('waiting_for_workflows', 'pending') THEN
		NULL;
	ELSIF OLD.status = 'pending' AND NEW.status IN ('pending', 'failed', 'succeeded') THEN
		NULL;
	ELSIF OLD.status = 'failed'
		AND OLD.failure_envelope #>> '{data,retryable}' = 'true'
		AND NEW.status IN ('failed', 'succeeded') THEN
		NULL;
	ELSE
		RAISE EXCEPTION 'Invalid Workshop Blob cleanup batch state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_blob_cleanup_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	batch_row record;
	destination_frozen boolean;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup items are durable audit records'
			USING ERRCODE = '23514';
	END IF;
	SELECT status, failure_envelope INTO batch_row
	FROM workshop_blob_cleanup_batches
	WHERE cleanup_batch_id = NEW.cleanup_batch_id
	FOR SHARE;
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.deleted_at IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop Blob cleanup item must begin as an immutable pending handoff'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NOT (
		batch_row.status = 'pending'
		OR (batch_row.status = 'failed' AND batch_row.failure_envelope #>> '{data,retryable}' = 'true')
	) IS TRUE THEN
		RAISE EXCEPTION 'Workshop Blob cleanup items require a terminal-safe pending batch'
			USING ERRCODE = '23514';
	END IF;
	destination_frozen := NEW.url IS DISTINCT FROM OLD.url
		OR NEW.download_url IS DISTINCT FROM OLD.download_url
		OR NEW.etag IS DISTINCT FROM OLD.etag
		OR NEW.content_type IS DISTINCT FROM OLD.content_type;
	IF NEW.cleanup_item_id IS DISTINCT FROM OLD.cleanup_item_id
		OR NEW.cleanup_batch_id IS DISTINCT FROM OLD.cleanup_batch_id
		OR NEW.source_release_publication_id IS DISTINCT FROM OLD.source_release_publication_id
		OR NEW.source_object_id IS DISTINCT FROM OLD.source_object_id
		OR NEW.source_object_status IS DISTINCT FROM OLD.source_object_status
		OR NEW.ordinal IS DISTINCT FROM OLD.ordinal
		OR NEW.build_plan_hash IS DISTINCT FROM OLD.build_plan_hash
		OR NEW.object_inventory_hash IS DISTINCT FROM OLD.object_inventory_hash
		OR NEW.owner_package_record_id IS DISTINCT FROM OLD.owner_package_record_id
		OR NEW.owner_package_id IS DISTINCT FROM OLD.owner_package_id
		OR NEW.owner_version IS DISTINCT FROM OLD.owner_version
		OR NEW.kind IS DISTINCT FROM OLD.kind
		OR NEW.asset_id IS DISTINCT FROM OLD.asset_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.store IS DISTINCT FROM OLD.store
		OR NEW.store_identity IS DISTINCT FROM OLD.store_identity
		OR NEW.public_origin IS DISTINCT FROM OLD.public_origin
		OR NEW.pathname IS DISTINCT FROM OLD.pathname
		OR NEW.blob_id IS DISTINCT FROM OLD.blob_id
		OR NEW.sha256 IS DISTINCT FROM OLD.sha256
		OR NEW.byte_length IS DISTINCT FROM OLD.byte_length
		OR NEW.normalizer_version IS DISTINCT FROM OLD.normalizer_version
		OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
		OR NEW.width IS DISTINCT FROM OLD.width
		OR NEW.height IS DISTINCT FROM OLD.height
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop Blob cleanup item source identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF destination_frozen THEN
		IF OLD.source_object_status IS DISTINCT FROM 'planned'
			OR OLD.status IS DISTINCT FROM 'pending'
			OR NEW.status IS DISTINCT FROM OLD.status
			OR OLD.url IS NOT NULL
			OR OLD.download_url IS NOT NULL
			OR OLD.etag IS NOT NULL
			OR OLD.content_type IS NOT NULL
			OR NEW.url IS NULL
			OR (NEW.store = 'public' AND NEW.download_url IS NULL)
			OR NEW.etag IS NULL
			OR NEW.content_type IS NULL
			OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
			RAISE EXCEPTION 'Workshop Blob cleanup provider destination may be frozen exactly once'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status IS DISTINCT FROM 'pending' OR NEW.status IS DISTINCT FROM 'deleted' THEN
		RAISE EXCEPTION 'Invalid Workshop Blob cleanup item state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_publication_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	source_count integer;
	object_count integer;
	registry_object_count integer;
	workflow_run_ids text[];
	batch_row record;
BEGIN
	IF EXISTS (
		SELECT 1 FROM workshop_package_releases
		WHERE package_record_id = OLD.package_record_id
	) THEN
		RAISE EXCEPTION 'Published Workshop packages cannot be hard deleted'
			USING ERRCODE = '23514';
	END IF;
	SELECT count(*)::integer INTO object_count
	FROM workshop_release_publication_objects AS object
	JOIN workshop_release_publications AS publication
		ON publication.release_publication_id = object.release_publication_id
	WHERE publication.package_record_id = OLD.package_record_id;
	SELECT coalesce(array_agg(attempt.workflow_run_id ORDER BY attempt.workflow_run_id COLLATE "C"), '{}'::text[])
	INTO workflow_run_ids
	FROM workshop_publication_attempts AS attempt
	JOIN workshop_release_publications AS publication
		ON publication.release_publication_id = attempt.release_publication_id
	WHERE publication.package_record_id = OLD.package_record_id
		AND attempt.status = 'running'
		AND attempt.workflow_run_id IS NOT NULL
		AND EXISTS (
			SELECT 1 FROM workshop_release_publication_objects AS object
			WHERE object.release_publication_id = attempt.release_publication_id
		);
	SELECT * INTO batch_row
	FROM workshop_blob_cleanup_batches
	WHERE source_package_record_id = OLD.package_record_id;
	IF FOUND THEN
		SELECT count(*)::integer INTO registry_object_count
		FROM workshop_blob_cleanup_items AS item
		WHERE item.cleanup_batch_id = batch_row.cleanup_batch_id
			AND item.kind = 'registry_release_document';
	ELSE
		registry_object_count := 0;
	END IF;
	SELECT count(*)::integer INTO source_count
	FROM (
		SELECT object.release_publication_id
		FROM workshop_release_publication_objects AS object
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = object.release_publication_id
		WHERE publication.package_record_id = OLD.package_record_id
		UNION
		SELECT item.source_release_publication_id
		FROM workshop_blob_cleanup_items AS item
		WHERE batch_row.cleanup_batch_id IS NOT NULL
			AND item.cleanup_batch_id = batch_row.cleanup_batch_id
			AND item.kind = 'registry_release_document'
	) AS source;
	IF source_count = 0 THEN RETURN OLD; END IF;
	object_count := object_count + registry_object_count;
	IF batch_row.cleanup_batch_id IS NULL
		OR batch_row.source_publication_count IS DISTINCT FROM source_count
		OR batch_row.item_count IS DISTINCT FROM object_count
		OR batch_row.pending_workflow_run_ids IS DISTINCT FROM workflow_run_ids
		OR batch_row.deleted_item_count IS DISTINCT FROM 0
		OR (cardinality(workflow_run_ids) = 0 AND batch_row.status IS DISTINCT FROM 'pending')
		OR (cardinality(workflow_run_ids) > 0 AND batch_row.status IS DISTINCT FROM 'waiting_for_workflows') THEN
		RAISE EXCEPTION 'Unpublished Workshop package deletion requires its complete cleanup handoff'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_release_publication_objects AS object
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = object.release_publication_id
		JOIN workshop_packages AS package
			ON package.package_record_id = publication.package_record_id
		LEFT JOIN workshop_blob_cleanup_items AS item
			ON item.cleanup_batch_id = batch_row.cleanup_batch_id
			AND item.source_object_id = object.object_id
		WHERE publication.package_record_id = OLD.package_record_id
			AND (
				item.cleanup_item_id IS NULL
				OR item.source_release_publication_id IS DISTINCT FROM object.release_publication_id
				OR item.source_object_status IS DISTINCT FROM object.status
				OR item.ordinal IS DISTINCT FROM object.ordinal
				OR item.build_plan_hash IS DISTINCT FROM object.build_plan_hash
				OR item.object_inventory_hash IS DISTINCT FROM object.object_inventory_hash
				OR item.owner_package_record_id IS DISTINCT FROM object.package_record_id
				OR item.owner_package_id IS DISTINCT FROM package.package_id
				OR item.owner_version IS DISTINCT FROM object.version
				OR item.kind::text IS DISTINCT FROM object.kind::text
				OR item.asset_id IS DISTINCT FROM object.asset_id
				OR item.environment IS DISTINCT FROM object.environment
				OR item.store IS DISTINCT FROM object.store
				OR item.store_identity IS DISTINCT FROM object.store_identity
				OR item.public_origin IS DISTINCT FROM object.public_origin
				OR item.pathname IS DISTINCT FROM object.pathname
				OR item.url IS DISTINCT FROM object.url
				OR item.download_url IS DISTINCT FROM object.download_url
				OR item.etag IS DISTINCT FROM object.etag
				OR item.blob_id IS DISTINCT FROM object.blob_id
				OR item.sha256 IS DISTINCT FROM object.sha256
				OR item.byte_length IS DISTINCT FROM object.byte_length
				OR item.normalizer_version IS DISTINCT FROM object.normalizer_version
				OR item.mime_type IS DISTINCT FROM object.mime_type
				OR item.content_type IS DISTINCT FROM object.content_type
				OR item.width IS DISTINCT FROM object.width
				OR item.height IS DISTINCT FROM object.height
			)
	) OR EXISTS (
		SELECT 1
		FROM workshop_blob_cleanup_items AS item
		WHERE item.cleanup_batch_id = batch_row.cleanup_batch_id
			AND item.kind = 'registry_release_document'
			AND (
				item.owner_package_record_id IS DISTINCT FROM OLD.package_record_id
				OR item.ordinal IS DISTINCT FROM 101
				OR item.build_plan_hash IS NOT NULL
				OR item.object_inventory_hash IS NOT NULL
				OR item.mime_type IS DISTINCT FROM 'application/json'
				OR NOT (
					(item.source_object_status = 'planned'
						AND item.url IS NULL
						AND item.download_url IS NULL
						AND item.etag IS NULL
						AND item.content_type IS NULL)
					OR (item.source_object_status IN ('written', 'verified')
						AND item.url IS NOT NULL
						AND item.download_url IS NOT NULL
						AND item.etag IS NOT NULL
						AND item.content_type = 'application/json')
				)
			)
	) THEN
		RAISE EXCEPTION 'Workshop cleanup handoff must preserve every public object and Workflow run identity'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_private_image_object_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NEW.private_object_id IS DISTINCT FROM OLD.private_object_id
		OR NEW.source_upload_intent_id IS DISTINCT FROM OLD.source_upload_intent_id
		OR NEW.owner_profile_id IS DISTINCT FROM OLD.owner_profile_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.resource_kind IS DISTINCT FROM OLD.resource_kind
		OR NEW.entry_content_version IS DISTINCT FROM OLD.entry_content_version
		OR NEW.pathname IS DISTINCT FROM OLD.pathname
		OR NEW.blob_id IS DISTINCT FROM OLD.blob_id
		OR NEW.sha256 IS DISTINCT FROM OLD.sha256
		OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
		OR NEW.normalizer_version IS DISTINCT FROM OLD.normalizer_version
		OR NEW.width IS DISTINCT FROM OLD.width
		OR NEW.height IS DISTINCT FROM OLD.height
		OR NEW.byte_length IS DISTINCT FROM OLD.byte_length
		OR NEW.blur_data_url IS DISTINCT FROM OLD.blur_data_url
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop private image identity and normalized metadata are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		AND NOT (
			OLD.package_record_id IS NOT NULL
			AND NEW.package_record_id IS NULL
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			)
		) THEN
		RAISE EXCEPTION 'Workshop private image package lineage is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF (
		NEW.blob_url IS DISTINCT FROM OLD.blob_url
		OR NEW.etag IS DISTINCT FROM OLD.etag
	) AND NOT (
		OLD.state = 'planned'
		AND NEW.state = 'active'
		AND OLD.blob_url IS NULL
		AND OLD.etag IS NULL
		AND NEW.blob_url IS NOT NULL
		AND NEW.etag IS NOT NULL
	) THEN
		RAISE EXCEPTION 'Workshop private image storage identity is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF pg_trigger_depth() <= 1 AND (
		NEW.reference_count IS DISTINCT FROM OLD.reference_count
		OR NEW.mutable_reference_count IS DISTINCT FROM OLD.mutable_reference_count
	) THEN
		RAISE EXCEPTION 'Workshop private image references own the reference counts'
			USING ERRCODE = '23514';
	END IF;
	IF pg_trigger_depth() <= 1
		AND NEW.unreferenced_at IS DISTINCT FROM OLD.unreferenced_at
		AND NOT (
			OLD.state = 'planned'
			AND NEW.state = 'active'
			AND OLD.unreferenced_at IS NULL
			AND NEW.unreferenced_at IS NOT NULL
		) THEN
		RAISE EXCEPTION 'Workshop total references own unreferenced time'
			USING ERRCODE = '23514';
	END IF;

	IF OLD.quota_released_at IS NOT NULL
		AND NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at THEN
		RAISE EXCEPTION 'Workshop private image quota settlement fact is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at
		AND NOT (
			OLD.quota_released_at IS NULL
			AND NEW.quota_released_at IS NOT NULL
			AND OLD.state = 'pending_delete'
			AND NEW.state = 'deleted'
		) THEN
		RAISE EXCEPTION 'Workshop private image quota releases only after physical settlement'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.pending_delete_at IS NOT NULL
		AND NEW.pending_delete_at IS DISTINCT FROM OLD.pending_delete_at THEN
		RAISE EXCEPTION 'Workshop private image deletion tombstone is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
		RAISE EXCEPTION 'Workshop private image deletion fact is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.state = 'planned' AND NEW.state = 'active' THEN
		PERFORM 1
		FROM workshop_image_upload_intents AS intent
		WHERE intent.upload_intent_id = NEW.source_upload_intent_id
			AND intent.private_object_id = NEW.private_object_id
			AND intent.owner_profile_id = NEW.owner_profile_id
			AND intent.package_record_id = NEW.package_record_id
			AND intent.environment = NEW.environment
			AND intent.package_record_id IS NOT NULL
			AND intent.draft_id IS NOT NULL
			AND intent.state = 'processing'
			AND intent.lease_id IS NOT NULL
			AND intent.upload_deadline_at > clock_timestamp()
		FOR UPDATE OF intent;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop private image activation requires its current normalization lease'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF OLD.state = 'planned' AND NEW.state = 'pending_delete' AND NOT EXISTS (
		SELECT 1
		FROM workshop_image_upload_intents AS intent
		WHERE intent.upload_intent_id = NEW.source_upload_intent_id
			AND (
				intent.state IN ('failed', 'expired')
				OR intent.package_record_id IS NULL
				OR intent.draft_id IS NULL
			)
	) THEN
		RAISE EXCEPTION 'Workshop private image cleanup requires a revoked source intent'
			USING ERRCODE = '23514';
	END IF;

	IF NOT (
		OLD.state = 'planned' AND NEW.state IN ('planned', 'active', 'pending_delete')
		OR OLD.state = 'active' AND NEW.state IN ('active', 'pending_delete')
		OR OLD.state = 'pending_delete' AND NEW.state IN ('pending_delete', 'deleted')
		OR OLD.state = 'deleted' AND NEW.state = 'deleted'
	) THEN
		RAISE EXCEPTION 'Invalid Workshop private image object state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_script_review_report_cleanup()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop script review report cleanup is retained history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		-- Only a report descriptor its attempt recorded may be scheduled for
		-- deletion, and only while that attempt still exists to prove it.
		IF NEW.state <> 'pending'
			OR NEW.failure_code IS NOT NULL
			OR NEW.settled_at IS NOT NULL
			OR NOT EXISTS (
				SELECT 1 FROM workshop_script_review_attempts
				WHERE attempt_id = NEW.attempt_id
					AND submission_id = NEW.submission_id
					AND package_record_id = NEW.package_record_id
					AND report_pathname = NEW.report_pathname
					AND report_sha256 = NEW.report_sha256
					AND report_byte_length = NEW.report_byte_length
					AND report_etag = NEW.report_etag
			) THEN
			RAISE EXCEPTION 'Workshop script review report cleanup must copy a recorded report'
				USING ERRCODE = '23514';
		END IF;
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.state <> 'pending'
		OR NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.report_pathname IS DISTINCT FROM OLD.report_pathname
		OR NEW.report_sha256 IS DISTINCT FROM OLD.report_sha256
		OR NEW.report_byte_length IS DISTINCT FROM OLD.report_byte_length
		OR NEW.report_etag IS DISTINCT FROM OLD.report_etag
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop script review report cleanup identity and settled rows are immutable'
			USING ERRCODE = '23514';
	END IF;
	NEW.updated_at := database_now;
	-- A failed delivery leaves the row pending for Queue retry.
	IF NEW.state = 'pending'
		AND NEW.failure_code IS NOT NULL THEN
		RETURN NEW;
	END IF;
	IF NEW.state = 'deleted' THEN
		NEW.failure_code := NULL;
		NEW.settled_at := database_now;
		RETURN NEW;
	END IF;
	-- An object whose identity differs from its descriptor is kept and the row settles blocked.
	IF NEW.state = 'blocked'
		AND NEW.failure_code IS NOT NULL THEN
		NEW.settled_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop script review report cleanup state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_blob_cleanup_batch_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	batch_id uuid := NEW.cleanup_batch_id;
	batch_row record;
	parent_written_in_current_transaction boolean;
	source_count integer;
	item_count integer;
	deleted_count integer;
BEGIN
	IF TG_TABLE_NAME <> 'workshop_blob_cleanup_batches' THEN
		IF TG_TABLE_NAME = 'workshop_blob_cleanup_items'
			AND TG_OP = 'UPDATE'
			AND to_jsonb(NEW) ->> 'status' IS DISTINCT FROM 'deleted' THEN
			RETURN NEW;
		END IF;
		SELECT batch.xmin = pg_current_xact_id()::xid
		INTO parent_written_in_current_transaction
		FROM workshop_blob_cleanup_batches AS batch
		WHERE batch.cleanup_batch_id = batch_id;
		IF parent_written_in_current_transaction IS DISTINCT FROM true THEN
			RAISE EXCEPTION 'Workshop Blob cleanup child changes require one parent transition'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	SELECT * INTO batch_row
	FROM workshop_blob_cleanup_batches
	WHERE cleanup_batch_id = batch_id;
	IF NOT FOUND THEN
		RETURN NEW;
	END IF;
	SELECT count(*)::integer INTO source_count
	FROM workshop_blob_cleanup_sources WHERE cleanup_batch_id = batch_id;
	SELECT count(*)::integer,
		count(*) FILTER (WHERE status = 'deleted')::integer
	INTO item_count, deleted_count
	FROM workshop_blob_cleanup_items WHERE cleanup_batch_id = batch_id;
	IF batch_row.source_publication_count IS DISTINCT FROM source_count
		OR batch_row.item_count IS DISTINCT FROM item_count
		OR batch_row.deleted_item_count IS DISTINCT FROM deleted_count
		OR (batch_row.status = 'succeeded' AND deleted_count <> item_count) THEN
		RAISE EXCEPTION 'Workshop Blob cleanup batch counters must match its independent handoff rows'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
