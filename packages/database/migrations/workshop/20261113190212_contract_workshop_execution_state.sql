-- Maintenance release: pause admission, drain in-flight Workflows and Queues,
-- then stop old Workshop writers before applying this transaction.
DROP VIEW "public"."workshop_release_publication_lineage";
--> statement-breakpoint
DROP VIEW "public"."workshop_release_publication_object_lineage";
--> statement-breakpoint
DROP VIEW "public"."workshop_validation_run_lineage";
--> statement-breakpoint
DROP TABLE "workshop_image_normalization_permits" CASCADE;
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_attempt_fence_fk";
--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_attempt_fence_fk";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_fence_unique";
--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_lease_shape";
--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_execution_shape";
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_hashes";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_execution_shape";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_workflow_run_id";
--> statement-breakpoint
DROP INDEX "workshop_publication_attempts_workflow_run_unique";
--> statement-breakpoint
DROP INDEX "workshop_validation_runs_workflow_run_unique";
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_attempt_fk" FOREIGN KEY ("release_publication_id","attempt_id") REFERENCES "public"."workshop_publication_attempts"("release_publication_id","attempt_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_attempt_fk" FOREIGN KEY ("release_publication_id","updated_by_attempt_id") REFERENCES "public"."workshop_publication_attempts"("release_publication_id","attempt_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "lease_id";
--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "lease_acquired_at";
--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "attempt_count";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP COLUMN "workflow_run_id";
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP COLUMN "workflow_run_id";
--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP COLUMN "updated_by_workflow_run_id";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP COLUMN "workflow_run_id";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_execution_shape" CHECK ((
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
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_hashes" CHECK ("workshop_publication_builds"."built_at" >= "workshop_publication_builds"."created_at");
--> statement-breakpoint
CREATE VIEW "public"."workshop_release_publication_lineage" AS (select "workshop_release_publications"."release_publication_id", "workshop_release_publications"."approval_decision_id", "workshop_release_publications"."decision_outcome", "workshop_release_publications"."submission_id", "workshop_release_publications"."package_record_id", "workshop_release_publications"."version", "workshop_release_publications"."planned_release_id", "workshop_release_publications"."status", "workshop_release_publications"."input_envelope", "workshop_release_publications"."input_hash", "workshop_release_publications"."active_attempt_id", "workshop_release_publications"."object_plan_count", "workshop_release_publications"."object_plan_hash", "workshop_release_publications"."object_plan_sealed_at", "workshop_release_publications"."created_at", "workshop_release_publications"."updated_at", "workshop_submissions"."work_item_id", "workshop_validation_runs"."snapshot_id", "workshop_validation_snapshots"."snapshot_hash", "workshop_submissions"."validation_run_id", "workshop_validation_runs"."ruleset_version", "workshop_validation_runs"."report_hash", "workshop_submissions"."content_hash", "workshop_submissions"."package_id", "workshop_package_version_workflows"."base_release_id" from "workshop_release_publications" inner join "workshop_submissions" on "workshop_submissions"."submission_id"
    = "workshop_release_publications"."submission_id" inner join "workshop_validation_runs" on "workshop_validation_runs"."validation_run_id"
    = "workshop_submissions"."validation_run_id" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id" inner join "workshop_package_version_workflows" on "workshop_package_version_workflows"."work_item_id" = "workshop_submissions"."work_item_id");
--> statement-breakpoint
CREATE VIEW "public"."workshop_release_publication_object_lineage" AS (select "workshop_release_publication_objects"."object_id", "workshop_release_publication_objects"."release_publication_id", "workshop_release_publication_objects"."ordinal", "workshop_release_publication_objects"."build_plan_hash", "workshop_release_publication_objects"."object_inventory_hash", "workshop_release_publication_objects"."package_record_id", "workshop_release_publication_objects"."version", "workshop_release_publication_objects"."kind", "workshop_release_publication_objects"."asset_id", "workshop_release_publication_objects"."environment", "workshop_release_publication_objects"."store", "workshop_release_publication_objects"."store_identity", "workshop_release_publication_objects"."public_origin", "workshop_release_publication_objects"."pathname", "workshop_release_publication_objects"."blob_id", "workshop_release_publication_objects"."sha256", "workshop_release_publication_objects"."byte_length", "workshop_release_publication_objects"."normalizer_version", "workshop_release_publication_objects"."mime_type", "workshop_release_publication_objects"."width", "workshop_release_publication_objects"."height", "workshop_release_publication_objects"."blur_data_url", "workshop_release_publication_objects"."status", "workshop_release_publication_objects"."url", "workshop_release_publication_objects"."download_url", "workshop_release_publication_objects"."etag", "workshop_release_publication_objects"."content_type", "workshop_release_publication_objects"."updated_by_attempt_id", "workshop_release_publication_objects"."created_at", "workshop_release_publication_objects"."written_at", "workshop_release_publication_objects"."verified_at", "workshop_release_publication_objects"."updated_at", "workshop_packages"."package_id" from "workshop_release_publication_objects" inner join "workshop_packages" on "workshop_packages"."package_record_id"
    = "workshop_release_publication_objects"."package_record_id");
--> statement-breakpoint
CREATE VIEW "public"."workshop_validation_run_lineage" AS (select "workshop_validation_runs"."validation_run_id", "workshop_validation_runs"."snapshot_id", "workshop_validation_runs"."ruleset_version", "workshop_validation_runs"."status", "workshop_validation_runs"."report_envelope", "workshop_validation_runs"."report_hash", "workshop_validation_runs"."error_count", "workshop_validation_runs"."warning_count", "workshop_validation_runs"."info_count", "workshop_validation_runs"."submission_candidate_envelope", "workshop_validation_runs"."submission_content_hash", "workshop_validation_runs"."submission_payload_bytes", "workshop_validation_runs"."created_by_profile_id", "workshop_validation_runs"."created_at", "workshop_validation_runs"."deadline_at", "workshop_validation_runs"."started_at", "workshop_validation_runs"."completed_at", "workshop_validation_runs"."updated_at", "workshop_validation_snapshots"."package_record_id", "workshop_validation_snapshots"."work_item_id", "workshop_validation_snapshots"."draft_id", "workshop_validation_snapshots"."revision", "workshop_validation_snapshots"."snapshot_hash" as "validation_snapshot_hash" from "workshop_validation_runs" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id");
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_image_upload_intent_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	normalized_reservation_bytes bigint := 8388608;
	peak_reservation_bytes bigint := OLD.declared_byte_length + 8388608;
BEGIN
	IF NEW.upload_intent_id IS DISTINCT FROM OLD.upload_intent_id
		OR NEW.resource_kind IS DISTINCT FROM OLD.resource_kind
		OR NEW.client_request_id IS DISTINCT FROM OLD.client_request_id
		OR NEW.owner_profile_id IS DISTINCT FROM OLD.owner_profile_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.declared_byte_length IS DISTINCT FROM OLD.declared_byte_length
		OR NEW.declared_media_type IS DISTINCT FROM OLD.declared_media_type
		OR NEW.private_object_id IS DISTINCT FROM OLD.private_object_id
		OR NEW.upload_deadline_at IS DISTINCT FROM OLD.upload_deadline_at
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop image upload intent identity is immutable'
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
		RAISE EXCEPTION 'Workshop image upload intent package lineage is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.draft_id IS DISTINCT FROM OLD.draft_id
		AND NOT (
			OLD.draft_id IS NOT NULL
			AND NEW.draft_id IS NULL
			AND NOT EXISTS (
				SELECT 1 FROM workshop_authoring_drafts
				WHERE draft_id = OLD.draft_id
			)
		) THEN
		RAISE EXCEPTION 'Workshop image upload intent draft lineage is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF NEW.reserved_bytes > OLD.reserved_bytes THEN
		RAISE EXCEPTION 'Workshop image quota reservation cannot be restored'
			USING ERRCODE = '23514';
	END IF;
	-- Entry content reserves only its declared bytes: it has no normalization
	-- headroom and settles the whole reservation at once.
	IF NEW.reserved_bytes IS DISTINCT FROM OLD.reserved_bytes
		AND NOT (
			OLD.resource_kind = 'image'
			AND (
				OLD.state = 'reserved'
				AND OLD.reserved_bytes = peak_reservation_bytes
				AND NEW.reserved_bytes IN (normalized_reservation_bytes, 0)
				OR OLD.state = 'processing'
				AND OLD.reserved_bytes = normalized_reservation_bytes
				AND NEW.reserved_bytes = 0
			)
			OR OLD.resource_kind <> 'image'
			AND OLD.state IN ('reserved', 'processing')
			AND OLD.reserved_bytes = OLD.declared_byte_length
			AND NEW.reserved_bytes = 0
		) THEN
		RAISE EXCEPTION 'Workshop image quota reservation may only release owned components'
			USING ERRCODE = '23514';
	END IF;

	IF OLD.quota_released_at IS NOT NULL
		AND NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at THEN
		RAISE EXCEPTION 'Workshop upload quota release fact is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at
		AND NOT (
			OLD.quota_released_at IS NULL
			AND NEW.quota_released_at IS NOT NULL
			AND OLD.reserved_bytes > 0
			AND NEW.reserved_bytes = 0
		) THEN
		RAISE EXCEPTION 'Workshop upload quota release must settle the remaining reservation'
			USING ERRCODE = '23514';
	END IF;

	IF OLD.ready_at IS NOT NULL AND NEW.ready_at IS DISTINCT FROM OLD.ready_at THEN
		RAISE EXCEPTION 'Workshop image ready fact is immutable' USING ERRCODE = '23514';
	END IF;
	IF NEW.resolved_private_object_id IS DISTINCT FROM OLD.resolved_private_object_id
		AND NOT (
			OLD.resolved_private_object_id IS NULL
			AND OLD.state = 'processing'
			AND NEW.state = 'ready'
		) THEN
		RAISE EXCEPTION 'Workshop entry-content upload resolution is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.attachment_fingerprint IS NOT NULL AND (
		NEW.attachment_fingerprint IS DISTINCT FROM OLD.attachment_fingerprint
		OR NEW.attached_asset_id IS DISTINCT FROM OLD.attached_asset_id
		OR NEW.attached_entry_id IS DISTINCT FROM OLD.attached_entry_id
		OR NEW.attached_draft_revision IS DISTINCT FROM OLD.attached_draft_revision
		OR NEW.attached_at IS DISTINCT FROM OLD.attached_at
	) THEN
		RAISE EXCEPTION 'Workshop image attachment result is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.failed_at IS NOT NULL AND (
		NEW.failure_code IS DISTINCT FROM OLD.failure_code
		OR NEW.failed_at IS DISTINCT FROM OLD.failed_at
	) THEN
		RAISE EXCEPTION 'Workshop image failure fact is immutable' USING ERRCODE = '23514';
	END IF;
	IF OLD.expired_at IS NOT NULL AND NEW.expired_at IS DISTINCT FROM OLD.expired_at THEN
		RAISE EXCEPTION 'Workshop image expiry fact is immutable' USING ERRCODE = '23514';
	END IF;

	IF OLD.state = 'reserved' AND NEW.state = 'processing'
		AND clock_timestamp() >= OLD.upload_deadline_at THEN
		RAISE EXCEPTION 'Workshop image upload admission deadline has elapsed'
			USING ERRCODE = '23514';
	END IF;

	IF NOT (
		OLD.state = 'reserved' AND NEW.state IN ('reserved', 'processing', 'failed', 'expired')
		OR OLD.state = 'processing' AND NEW.state IN ('processing', 'ready', 'failed', 'expired')
		OR OLD.state = 'ready' AND NEW.state IN ('ready', 'attached', 'failed', 'expired')
		OR OLD.state = 'attached' AND NEW.state = 'attached'
		OR OLD.state = 'failed' AND NEW.state = 'failed'
		OR OLD.state = 'expired' AND NEW.state = 'expired'
	) THEN
		RAISE EXCEPTION 'Invalid Workshop image upload intent state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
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
			AND intent.upload_deadline_at > clock_timestamp()
		FOR UPDATE OF intent;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop private image activation requires its processing upload'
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
CREATE OR REPLACE FUNCTION public.workshop_validate_private_image_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	source_draft_id uuid;
BEGIN
	IF NEW.state <> 'planned' THEN
		RAISE EXCEPTION 'Workshop private image objects must begin as a plan'
			USING ERRCODE = '23514';
	END IF;
	SELECT intent.draft_id
	INTO source_draft_id
	FROM workshop_image_upload_intents AS intent
	WHERE intent.upload_intent_id = NEW.source_upload_intent_id
		AND intent.resource_kind = NEW.resource_kind
		AND intent.private_object_id = NEW.private_object_id
		AND intent.owner_profile_id = NEW.owner_profile_id
		AND intent.package_record_id = NEW.package_record_id
		AND intent.environment = NEW.environment
		AND intent.package_record_id IS NOT NULL
		AND intent.draft_id IS NOT NULL
		AND intent.state = 'processing'
		AND intent.upload_deadline_at > clock_timestamp()
	FOR UPDATE OF intent;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop private image plan requires a processing upload'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.resource_kind <> 'image' THEN
		IF NEW.pathname <> 'packages/' || NEW.package_record_id::text
			|| '/entry-content/' || NEW.sha256 || '.json' THEN
			RAISE EXCEPTION 'Workshop private entry content pathname is not content-addressed'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.pathname <> 'packages/' || NEW.package_record_id::text
		|| '/drafts/' || source_draft_id::text
		|| '/assets/' || NEW.private_object_id::text
		|| '/' || NEW.sha256 || '.webp' THEN
		RAISE EXCEPTION 'Workshop private image pathname does not match source draft'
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
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending' THEN
			RAISE EXCEPTION 'A Workshop publication attempt must start pending'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	SELECT status, active_attempt_id INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR SHARE;
	NEW.updated_at := database_now;
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.initiated_by_profile_id IS DISTINCT FROM OLD.initiated_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop publication attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		IF publication_row.status NOT IN ('pending', 'failed')
			OR publication_row.active_attempt_id IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop attempt claim requires an unclaimed publication'
				USING ERRCODE = '23514';
		END IF;
		NEW.started_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'failed' THEN
		IF publication_row.status NOT IN ('pending', 'failed')
			OR publication_row.active_attempt_id IS NOT NULL THEN
			RAISE EXCEPTION 'Unclaimed Workshop attempt failure requires an unclaimed publication'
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
		NEW.started_at := OLD.started_at;
		NEW.finished_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop publication attempt state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_run()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'queued'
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
    IF OLD.deadline_at <= statement_timestamp()
      OR NEW.started_at IS DISTINCT FROM statement_timestamp() THEN
      RAISE EXCEPTION 'Workshop validation execution start is invalid'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF (OLD.status = 'queued' AND NEW.status = 'failed')
    OR (OLD.status = 'running' AND NEW.status IN ('completed', 'failed')) THEN
    IF NEW.started_at IS DISTINCT FROM OLD.started_at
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
CREATE OR REPLACE FUNCTION public.workshop_guard_package_publication_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	source_count integer;
	object_count integer;
	registry_object_count integer;
	running_attempt_count integer;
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
	SELECT count(*)::integer INTO running_attempt_count
	FROM workshop_publication_attempts AS attempt
	JOIN workshop_release_publications AS publication
		ON publication.release_publication_id = attempt.release_publication_id
	WHERE publication.package_record_id = OLD.package_record_id
		AND attempt.status = 'running'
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
		OR cardinality(batch_row.pending_workflow_run_ids) IS DISTINCT FROM running_attempt_count
		OR batch_row.deleted_item_count IS DISTINCT FROM 0
		OR (running_attempt_count = 0 AND batch_row.status IS DISTINCT FROM 'pending')
		OR (running_attempt_count > 0 AND batch_row.status IS DISTINCT FROM 'waiting_for_workflows') THEN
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
		RAISE EXCEPTION 'Workshop cleanup handoff must preserve every public object and running Workflow'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
