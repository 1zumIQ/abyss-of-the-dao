-- Phase 0: require the clean Workshop database promised by the rebaseline contract.
DO $rebaseline$
DECLARE
	table_name text;
	has_rows boolean;
BEGIN
	FOR table_name IN
		SELECT tablename
		FROM pg_catalog.pg_tables
		WHERE schemaname = 'public'
			AND tablename LIKE 'workshop\_%' ESCAPE '\'
		ORDER BY tablename
	LOOP
		EXECUTE format(
			'SELECT EXISTS (SELECT 1 FROM public.%I LIMIT 1)',
			table_name
		) INTO has_rows;
		IF has_rows THEN
			RAISE EXCEPTION
				'Workshop unpublished quota lifecycle requires an empty rebaseline database; found rows in %',
				table_name
				USING ERRCODE = '55000';
		END IF;
	END LOOP;
END;
$rebaseline$;
--> statement-breakpoint
-- Phase 1: install the final relational quota model and hard limits.
CREATE TABLE "workshop_unpublished_private_image_allocations" (
	"package_record_id" uuid NOT NULL,
	"private_object_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_unpublished_private_image_allocations_pk" PRIMARY KEY("package_record_id","private_object_id"),
	CONSTRAINT "workshop_unpublished_private_image_allocations_object_unique" UNIQUE("private_object_id")
);
--> statement-breakpoint
CREATE TABLE "workshop_unpublished_quota_allocations" (
	"package_record_id" uuid PRIMARY KEY NOT NULL,
	"work_item_id" uuid NOT NULL,
	"content_owner_profile_id" uuid,
	"content_bytes" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_unpublished_quota_allocations_work_item_unique" UNIQUE("work_item_id"),
	CONSTRAINT "workshop_unpublished_quota_allocations_package_work_item_unique" UNIQUE("package_record_id","work_item_id"),
	CONSTRAINT "workshop_unpublished_quota_allocations_content_bytes_range" CHECK ("workshop_unpublished_quota_allocations"."content_bytes" between 0 and 9007199254740991),
	CONSTRAINT "workshop_unpublished_quota_allocations_content_owner_shape" CHECK (("workshop_unpublished_quota_allocations"."content_owner_profile_id" is null) = ("workshop_unpublished_quota_allocations"."content_bytes" = 0)),
	CONSTRAINT "workshop_unpublished_quota_allocations_timestamp_order" CHECK ("workshop_unpublished_quota_allocations"."updated_at" >= "workshop_unpublished_quota_allocations"."created_at")
);
--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" RENAME COLUMN "mutable_draft_bytes" TO "unpublished_content_bytes";--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" RENAME COLUMN "private_blob_bytes" TO "unpublished_private_blob_bytes";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_reference_shape";--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" DROP CONSTRAINT "workshop_profile_usage_mutable_draft_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" DROP CONSTRAINT "workshop_profile_usage_private_blob_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" DROP CONSTRAINT "workshop_profile_usage_private_blob_total_range";--> statement-breakpoint
ALTER TABLE "workshop_unpublished_private_image_allocations" ADD CONSTRAINT "workshop_unpublished_private_image_allocations_quota_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_unpublished_quota_allocations"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_private_image_allocations" ADD CONSTRAINT "workshop_unpublished_private_image_allocations_object_fk" FOREIGN KEY ("package_record_id","private_object_id") REFERENCES "public"."workshop_private_image_objects"("package_record_id","private_object_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_quota_allocations" ADD CONSTRAINT "workshop_unpublished_quota_allocations_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_quota_allocations" ADD CONSTRAINT "workshop_unpublished_quota_allocations_workflow_fk" FOREIGN KEY ("package_record_id","work_item_id") REFERENCES "public"."workshop_package_version_workflows"("package_record_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_quota_allocations" ADD CONSTRAINT "workshop_unpublished_quota_allocations_content_owner_fk" FOREIGN KEY ("content_owner_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_unpublished_private_image_allocations_package_idx" ON "workshop_unpublished_private_image_allocations" USING btree ("package_record_id");--> statement-breakpoint
CREATE INDEX "workshop_unpublished_quota_allocations_owner_idx" ON "workshop_unpublished_quota_allocations" USING btree ("content_owner_profile_id");--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_reference_shape" CHECK ("workshop_private_image_objects"."reference_count" >= 0
      and "workshop_private_image_objects"."mutable_reference_count" between 0 and "workshop_private_image_objects"."reference_count"
      and ("workshop_private_image_objects"."state" not in ('planned', 'abandoning', 'abandoned') or (
        "workshop_private_image_objects"."reference_count" = 0
        and "workshop_private_image_objects"."mutable_reference_count" = 0
        and "workshop_private_image_objects"."unreferenced_at" is null
      ))
      and ("workshop_private_image_objects"."state" in ('planned', 'abandoning', 'abandoned') or (
        (("workshop_private_image_objects"."reference_count" = 0) = ("workshop_private_image_objects"."unreferenced_at" is not null))
      ))
      and ("workshop_private_image_objects"."state" = 'active' or "workshop_private_image_objects"."reference_count" = 0)
      and ("workshop_private_image_objects"."mutable_reference_count" = 0 or "workshop_private_image_objects"."quota_released_at" is null));--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_unpublished_content_bytes_range" CHECK ("workshop_profile_usage"."unpublished_content_bytes" between 0 and 8388608);--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_unpublished_private_blob_bytes_range" CHECK ("workshop_profile_usage"."unpublished_private_blob_bytes" between 0 and 134217728);--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_private_blob_total_range" CHECK ("workshop_profile_usage"."unpublished_private_blob_bytes"
      + "workshop_profile_usage"."private_blob_reserved_bytes" <= 134217728);
--> statement-breakpoint
-- Phase 2: replace mutable-Draft accounting with allocation-owned lifecycle functions.
CREATE OR REPLACE FUNCTION public.workshop_validate_profile_usage_ledger_commit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	target_profile_id uuid;
	usage_row record;
	expected_content_bytes bigint;
	expected_private_blob_bytes bigint;
	expected_private_blob_reserved_bytes bigint;
BEGIN
	IF TG_TABLE_NAME = 'workshop_profile_usage' THEN
		target_profile_id := CASE WHEN TG_OP = 'DELETE'
			THEN OLD.profile_id ELSE NEW.profile_id END;
	ELSIF TG_TABLE_NAME = 'workshop_private_image_objects' THEN
		target_profile_id := CASE WHEN TG_OP = 'DELETE'
			THEN OLD.owner_profile_id ELSE NEW.owner_profile_id END;
	ELSIF TG_TABLE_NAME = 'workshop_image_upload_intents' THEN
		target_profile_id := CASE WHEN TG_OP = 'DELETE'
			THEN OLD.owner_profile_id ELSE NEW.owner_profile_id END;
	ELSE
		RAISE EXCEPTION 'Unsupported Workshop profile usage validation source'
			USING ERRCODE = '23514';
	END IF;

	SELECT unpublished_content_bytes, unpublished_private_blob_bytes,
		private_blob_reserved_bytes
	INTO usage_row
	FROM workshop_profile_usage
	WHERE profile_id = target_profile_id;
	IF NOT FOUND THEN
		IF EXISTS (
			SELECT 1
			FROM workshop_unpublished_quota_allocations
			WHERE content_owner_profile_id = target_profile_id
		) OR EXISTS (
			SELECT 1
			FROM workshop_private_image_objects
			WHERE owner_profile_id = target_profile_id
				AND state = 'active'
				AND quota_released_at IS NULL
		) OR EXISTS (
			SELECT 1
			FROM workshop_image_upload_intents
			WHERE owner_profile_id = target_profile_id
				AND reserved_bytes > 0
				AND quota_released_at IS NULL
		) THEN
			RAISE EXCEPTION 'Workshop billed publisher is missing its usage ledger'
				USING ERRCODE = '23514';
		END IF;
		RETURN NULL;
	END IF;

	SELECT coalesce(sum(content_bytes), 0)::bigint
	INTO expected_content_bytes
	FROM workshop_unpublished_quota_allocations
	WHERE content_owner_profile_id = target_profile_id;
	SELECT coalesce(sum(byte_length), 0)::bigint
	INTO expected_private_blob_bytes
	FROM workshop_private_image_objects
	WHERE owner_profile_id = target_profile_id
		AND state = 'active'
		AND quota_released_at IS NULL;
	SELECT coalesce(sum(reserved_bytes), 0)::bigint
	INTO expected_private_blob_reserved_bytes
	FROM workshop_image_upload_intents
	WHERE owner_profile_id = target_profile_id;
	IF usage_row.unpublished_content_bytes IS DISTINCT FROM expected_content_bytes
		OR usage_row.unpublished_private_blob_bytes
			IS DISTINCT FROM expected_private_blob_bytes
		OR usage_row.private_blob_reserved_bytes
			IS DISTINCT FROM expected_private_blob_reserved_bytes THEN
		RAISE EXCEPTION 'Workshop unpublished quota ledger is inconsistent'
			USING ERRCODE = '23514';
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_private_image_object_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	reconciliation_horizon timestamp with time zone :=
		OLD.pending_delete_at + interval '30 minutes';
BEGIN
	IF NEW.private_object_id IS DISTINCT FROM OLD.private_object_id
		OR NEW.source_upload_intent_id IS DISTINCT FROM OLD.source_upload_intent_id
		OR NEW.owner_profile_id IS DISTINCT FROM OLD.owner_profile_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.pathname IS DISTINCT FROM OLD.pathname
		OR NEW.blob_id IS DISTINCT FROM OLD.blob_id
		OR NEW.sha256 IS DISTINCT FROM OLD.sha256
		OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
		OR NEW.normalizer_version IS DISTINCT FROM OLD.normalizer_version
		OR NEW.width IS DISTINCT FROM OLD.width
		OR NEW.height IS DISTINCT FROM OLD.height
		OR NEW.byte_length IS DISTINCT FROM OLD.byte_length
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop private image identity and normalized metadata are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		AND NOT (
			OLD.package_record_id IS NOT NULL
			AND NEW.package_record_id IS NULL
			AND pg_trigger_depth() > 1
		) THEN
		RAISE EXCEPTION 'Workshop private image package lineage is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.state <> 'planned' AND (
		NEW.blob_url IS DISTINCT FROM OLD.blob_url
		OR NEW.etag IS DISTINCT FROM OLD.etag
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

	IF NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at
		AND NOT (
			OLD.quota_released_at IS NULL
			AND NEW.quota_released_at IS NOT NULL
			AND OLD.state = 'active'
			AND NEW.state IN ('active', 'pending_delete')
			AND NEW.mutable_reference_count = 0
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_unpublished_private_image_allocations AS allocation
				WHERE allocation.private_object_id = NEW.private_object_id
			)
			OR pg_trigger_depth() > 1
			AND OLD.quota_released_at IS NOT NULL
			AND NEW.quota_released_at IS NULL
			AND OLD.state = 'active'
			AND NEW.state = 'active'
			AND EXISTS (
				SELECT 1
				FROM workshop_unpublished_private_image_allocations AS allocation
				WHERE allocation.private_object_id = NEW.private_object_id
					AND allocation.package_record_id = NEW.package_record_id
			)
		) THEN
		RAISE EXCEPTION 'Workshop private image quota transition is not allocation-owned'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.quota_released_at IS NOT NULL
		AND NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at
		AND NEW.quota_released_at IS NOT NULL THEN
		RAISE EXCEPTION 'Workshop private image quota release fact is immutable'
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
	IF NEW.delete_attempt_count < OLD.delete_attempt_count THEN
		RAISE EXCEPTION 'Workshop private image delete attempt count cannot decrease'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.delete_next_attempt_at IS NOT NULL
		AND NEW.delete_next_attempt_at IS NOT NULL
		AND NEW.delete_next_attempt_at < OLD.delete_next_attempt_at
		AND NOT (
			OLD.state IN ('abandoning', 'abandoned')
			AND OLD.delete_lease_id IS NOT NULL
			AND OLD.delete_lease_expires_at >= NEW.updated_at
			AND NEW.delete_lease_id IS NULL
			AND NEW.delete_next_attempt_at = coalesce(
				OLD.reconcile_until_at,
				reconciliation_horizon
			)
			AND NEW.updated_at < coalesce(
				OLD.reconcile_until_at,
				reconciliation_horizon
			)
		) THEN
		RAISE EXCEPTION 'Workshop private image delete retry time cannot move backward'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.delete_lease_id IS DISTINCT FROM OLD.delete_lease_id
		AND NEW.delete_lease_id IS NOT NULL
		AND NEW.delete_attempt_count <= OLD.delete_attempt_count THEN
		RAISE EXCEPTION 'Workshop private image delete lease requires a new attempt'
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
			AND intent.lease_expires_at > clock_timestamp()
			AND intent.expires_at > clock_timestamp()
		FOR UPDATE OF intent;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop private image activation requires its current normalization lease'
				USING ERRCODE = '23514';
		END IF;
	END IF;

	IF OLD.state = 'planned' AND NEW.state = 'abandoning' AND NOT EXISTS (
		SELECT 1
		FROM workshop_image_upload_intents AS intent
		WHERE intent.upload_intent_id = NEW.source_upload_intent_id
			AND (
				intent.state IN ('failed', 'expired')
				OR intent.package_record_id IS NULL
				OR intent.draft_id IS NULL
				OR intent.expires_at <= clock_timestamp()
			)
	) THEN
		RAISE EXCEPTION 'Workshop private image abandonment requires a revoked source intent'
			USING ERRCODE = '23514';
	END IF;

	IF OLD.state = 'pending_delete' AND NEW.state = 'deleted' AND (
		OLD.delete_lease_id IS NULL
		OR OLD.delete_lease_expires_at < NEW.deleted_at
	) THEN
		RAISE EXCEPTION 'Workshop private image deletion requires a current delete lease'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.state = 'abandoning' AND NEW.state = 'abandoned' AND (
		OLD.delete_lease_id IS NULL
		OR OLD.delete_lease_expires_at < NEW.deleted_at
	) THEN
		RAISE EXCEPTION 'Workshop private image abandonment requires a current delete lease'
			USING ERRCODE = '23514';
	END IF;

	IF NOT (
		OLD.state = 'planned' AND NEW.state IN ('planned', 'active', 'abandoning')
		OR OLD.state = 'active' AND NEW.state IN ('active', 'pending_delete')
		OR OLD.state = 'pending_delete' AND NEW.state IN ('pending_delete', 'deleted')
		OR OLD.state = 'abandoning' AND NEW.state IN ('abandoning', 'abandoned')
		OR OLD.state = 'deleted' AND NEW.state = 'deleted'
		OR OLD.state = 'abandoned' AND NEW.state = 'abandoned'
	) THEN
		RAISE EXCEPTION 'Invalid Workshop private image object state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_release_package_private_image_quota()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	owner_row record;
	object_row record;
BEGIN
	-- Package deletion already owns the package lock. Acquire all affected
	-- usage rows before private objects to preserve the global lock order.
	FOR owner_row IN
		SELECT DISTINCT object.owner_profile_id
		FROM workshop_private_image_objects AS object
		WHERE object.package_record_id = OLD.package_record_id
		ORDER BY object.owner_profile_id
	LOOP
		PERFORM 1
		FROM workshop_profile_usage
		WHERE profile_id = owner_row.owner_profile_id
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image owner usage ledger is missing during package deletion'
				USING ERRCODE = '23514';
		END IF;
	END LOOP;

	FOR object_row IN
		SELECT object.private_object_id
		FROM workshop_private_image_objects AS object
		WHERE object.package_record_id = OLD.package_record_id
			AND object.state = 'active'
			AND object.reference_count = 0
			AND object.quota_released_at IS NULL
		ORDER BY object.owner_profile_id, object.private_object_id
		FOR UPDATE
	LOOP
		PERFORM workshop_release_private_image_quota_if_unallocated(
			object_row.private_object_id
		);
	END LOOP;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_private_image_reference_count()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	target_work_item_id uuid;
	target_owner_profile_id uuid;
	target_mutable_count integer;
BEGIN
	IF TG_OP = 'INSERT' THEN
		SELECT draft.work_item_id
		INTO target_work_item_id
		FROM workshop_authoring_drafts AS draft
		JOIN workshop_package_version_workflows AS workflow
			ON workflow.work_item_id = draft.work_item_id
		JOIN workshop_unpublished_quota_allocations AS allocation
			ON allocation.package_record_id = workflow.package_record_id
			AND allocation.work_item_id = workflow.work_item_id
		WHERE draft.draft_id = NEW.draft_id
			AND workflow.package_record_id = NEW.package_record_id
			AND workflow.status = 'draft'
			AND draft.frozen_at IS NULL;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image references require the current editable allocation'
				USING ERRCODE = '23514';
		END IF;

		SELECT object.owner_profile_id
		INTO target_owner_profile_id
		FROM workshop_private_image_objects AS object
		WHERE object.private_object_id = NEW.private_object_id
			AND object.package_record_id = NEW.package_record_id;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image object does not belong to package'
				USING ERRCODE = '23514';
		END IF;
		PERFORM 1
		FROM workshop_profile_usage
		WHERE profile_id = target_owner_profile_id
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image owner usage ledger is missing'
				USING ERRCODE = '23514';
		END IF;
		SELECT object.mutable_reference_count
		INTO target_mutable_count
		FROM workshop_private_image_objects AS object
		WHERE object.private_object_id = NEW.private_object_id
			AND object.package_record_id = NEW.package_record_id
			AND object.state = 'active'
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image object is not active and referenceable'
				USING ERRCODE = '23514';
		END IF;

		INSERT INTO workshop_unpublished_private_image_allocations (
			package_record_id,
			private_object_id
		) VALUES (
			NEW.package_record_id,
			NEW.private_object_id
		)
		ON CONFLICT (package_record_id, private_object_id) DO NOTHING;

		UPDATE workshop_private_image_objects
		SET reference_count = reference_count + 1,
			mutable_reference_count = mutable_reference_count + 1,
			unreferenced_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id
			AND package_record_id = NEW.package_record_id
			AND state = 'active'
			AND mutable_reference_count = target_mutable_count;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image object changed while attaching to Draft'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	SELECT object.owner_profile_id
	INTO target_owner_profile_id
	FROM workshop_private_image_objects AS object
	WHERE object.private_object_id = OLD.private_object_id;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private image object is missing during reference deletion'
			USING ERRCODE = '23514';
	END IF;
	PERFORM 1
	FROM workshop_profile_usage
	WHERE profile_id = target_owner_profile_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private image owner usage ledger is missing'
			USING ERRCODE = '23514';
	END IF;
	PERFORM 1
	FROM workshop_private_image_objects
	WHERE private_object_id = OLD.private_object_id
	FOR UPDATE;

	UPDATE workshop_private_image_objects
	SET reference_count = reference_count - 1,
		mutable_reference_count = mutable_reference_count - 1,
		unreferenced_at = CASE
			WHEN reference_count = 1 THEN clock_timestamp()
			ELSE NULL
		END,
		updated_at = clock_timestamp()
	WHERE private_object_id = OLD.private_object_id
		AND state = 'active'
		AND reference_count > 0
		AND mutable_reference_count > 0;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private image mutable reference counts are inconsistent'
			USING ERRCODE = '23514';
	END IF;

	IF NOT EXISTS (
		SELECT 1
		FROM workshop_unpublished_quota_allocations AS allocation
		JOIN workshop_submissions AS submission
			ON submission.package_record_id = allocation.package_record_id
			AND submission.work_item_id = allocation.work_item_id
		JOIN workshop_submission_private_image_references AS reference
			ON reference.submission_id = submission.submission_id
			AND reference.private_object_id = OLD.private_object_id
		WHERE allocation.package_record_id = OLD.package_record_id
	) THEN
		DELETE FROM workshop_unpublished_private_image_allocations
		WHERE package_record_id = OLD.package_record_id
			AND private_object_id = OLD.private_object_id;
	END IF;
	PERFORM workshop_release_private_image_quota_if_unallocated(
		OLD.private_object_id
	);
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_submission_private_image_reference()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	target_owner_profile_id uuid;
	target_package_record_id uuid;
BEGIN
	IF TG_OP = 'INSERT' THEN
		SELECT object.owner_profile_id, submission.package_record_id
		INTO target_owner_profile_id, target_package_record_id
		FROM workshop_private_image_objects AS object
		JOIN workshop_submissions AS submission
			ON submission.submission_id = NEW.submission_id
		JOIN workshop_unpublished_quota_allocations AS allocation
			ON allocation.package_record_id = submission.package_record_id
			AND allocation.work_item_id = submission.work_item_id
		JOIN workshop_unpublished_private_image_allocations AS image_allocation
			ON image_allocation.package_record_id = allocation.package_record_id
			AND image_allocation.private_object_id = NEW.private_object_id
		WHERE object.private_object_id = NEW.private_object_id
			AND object.blob_id = NEW.blob_id
			AND object.package_record_id = submission.package_record_id;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Submission private image is outside the current allocation'
				USING ERRCODE = '23514';
		END IF;
		PERFORM 1
		FROM workshop_profile_usage
		WHERE profile_id = target_owner_profile_id
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Submission private image owner usage ledger is missing'
				USING ERRCODE = '23514';
		END IF;
		PERFORM 1
		FROM workshop_private_image_objects
		WHERE private_object_id = NEW.private_object_id
		FOR UPDATE;
		UPDATE workshop_private_image_objects
		SET reference_count = reference_count + 1,
			unreferenced_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id
			AND package_record_id = target_package_record_id
			AND blob_id = NEW.blob_id
			AND state = 'active'
			AND quota_released_at IS NULL
			AND mutable_reference_count > 0;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Submission private references require an allocated mutable source first'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	SELECT object.owner_profile_id
	INTO target_owner_profile_id
	FROM workshop_private_image_objects AS object
	WHERE object.private_object_id = OLD.private_object_id;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Submission private image object is missing during deletion'
			USING ERRCODE = '23514';
	END IF;
	PERFORM 1
	FROM workshop_profile_usage
	WHERE profile_id = target_owner_profile_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Submission private image owner usage ledger is missing'
			USING ERRCODE = '23514';
	END IF;
	PERFORM 1
	FROM workshop_private_image_objects
	WHERE private_object_id = OLD.private_object_id
	FOR UPDATE;
	UPDATE workshop_private_image_objects
	SET reference_count = reference_count - 1,
		unreferenced_at = CASE WHEN reference_count = 1 THEN clock_timestamp() ELSE NULL END,
		updated_at = clock_timestamp()
	WHERE private_object_id = OLD.private_object_id
		AND state = 'active'
		AND reference_count > mutable_reference_count;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Submission private image retention count is inconsistent'
			USING ERRCODE = '23514';
	END IF;
	PERFORM workshop_release_private_image_quota_if_unallocated(
		OLD.private_object_id
	);
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_unpublished_content_usage()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	revision_transfer_allowed boolean := false;
	delta_bytes bigint;
	target_profile_id uuid;
BEGIN
	IF TG_OP = 'UPDATE' AND (
		NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.content_owner_profile_id IS DISTINCT FROM OLD.content_owner_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
	) THEN
		RAISE EXCEPTION 'Workshop unpublished quota allocation identity is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF TG_OP = 'UPDATE' AND NEW.work_item_id IS DISTINCT FROM OLD.work_item_id THEN
		SELECT EXISTS (
			SELECT 1
			FROM workshop_package_version_workflows AS source_workflow
			JOIN workshop_submissions AS source_submission
				ON source_submission.work_item_id = source_workflow.work_item_id
			JOIN workshop_package_version_workflows AS successor
				ON successor.revised_from_submission_id = source_submission.submission_id
			WHERE source_workflow.package_record_id = OLD.package_record_id
				AND source_workflow.work_item_id = OLD.work_item_id
				AND source_workflow.status = 'rejected'
				AND successor.package_record_id = NEW.package_record_id
				AND successor.work_item_id = NEW.work_item_id
				AND successor.status = 'draft'
		) INTO revision_transfer_allowed;
		IF NOT revision_transfer_allowed THEN
			RAISE EXCEPTION 'Workshop unpublished quota may only move to its rejected successor'
				USING ERRCODE = '23514';
		END IF;
	END IF;

	IF TG_OP = 'INSERT' THEN
		target_profile_id := NEW.content_owner_profile_id;
		delta_bytes := NEW.content_bytes;
	ELSIF TG_OP = 'DELETE' THEN
		target_profile_id := OLD.content_owner_profile_id;
		delta_bytes := -OLD.content_bytes;
	ELSE
		target_profile_id := NEW.content_owner_profile_id;
		delta_bytes := NEW.content_bytes - OLD.content_bytes;
	END IF;

	IF target_profile_id IS NOT NULL AND delta_bytes <> 0 THEN
		UPDATE workshop_profile_usage
		SET unpublished_content_bytes = unpublished_content_bytes + delta_bytes,
			updated_at = clock_timestamp()
		WHERE profile_id = target_profile_id
			AND unpublished_content_bytes + delta_bytes >= 0;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop unpublished content quota ledger is inconsistent'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_release_private_image_quota_if_unallocated(
	target_private_object_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	object_row record;
BEGIN
	SELECT owner_profile_id, byte_length, state, mutable_reference_count,
		quota_released_at
	INTO object_row
	FROM workshop_private_image_objects
	WHERE private_object_id = target_private_object_id
	FOR UPDATE;
	IF NOT FOUND
		OR object_row.state <> 'active'
		OR object_row.quota_released_at IS NOT NULL
		OR object_row.mutable_reference_count > 0
		OR EXISTS (
			SELECT 1
			FROM workshop_unpublished_private_image_allocations
			WHERE private_object_id = target_private_object_id
		) THEN
		RETURN;
	END IF;

	UPDATE workshop_profile_usage
	SET unpublished_private_blob_bytes = unpublished_private_blob_bytes
			- object_row.byte_length,
		updated_at = clock_timestamp()
	WHERE profile_id = object_row.owner_profile_id
		AND unpublished_private_blob_bytes >= object_row.byte_length;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop private image quota ledger is inconsistent during release'
			USING ERRCODE = '23514';
	END IF;

	UPDATE workshop_private_image_objects
	SET quota_released_at = clock_timestamp(),
		updated_at = clock_timestamp()
	WHERE private_object_id = target_private_object_id
		AND state = 'active'
		AND quota_released_at IS NULL
		AND mutable_reference_count = 0;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop private image changed during quota release'
			USING ERRCODE = '23514';
	END IF;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_unpublished_private_image_usage()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	object_row record;
BEGIN
	IF TG_OP = 'DELETE' THEN
		PERFORM workshop_release_private_image_quota_if_unallocated(OLD.private_object_id);
		RETURN OLD;
	END IF;

	SELECT owner_profile_id, byte_length
	INTO object_row
	FROM workshop_private_image_objects
	WHERE private_object_id = NEW.private_object_id
		AND package_record_id = NEW.package_record_id
		AND state = 'active';
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop allocated private image is not active in its package'
			USING ERRCODE = '23514';
	END IF;

	PERFORM 1
	FROM workshop_profile_usage
	WHERE profile_id = object_row.owner_profile_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop allocated private image owner ledger is missing'
			USING ERRCODE = '23514';
	END IF;
	SELECT owner_profile_id, byte_length, quota_released_at
	INTO object_row
	FROM workshop_private_image_objects
	WHERE private_object_id = NEW.private_object_id
		AND package_record_id = NEW.package_record_id
		AND state = 'active'
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop allocated private image changed while locking quota'
			USING ERRCODE = '23514';
	END IF;

	IF object_row.quota_released_at IS NOT NULL THEN
		UPDATE workshop_profile_usage
		SET unpublished_private_blob_bytes = unpublished_private_blob_bytes
				+ object_row.byte_length,
			updated_at = clock_timestamp()
		WHERE profile_id = object_row.owner_profile_id;
		UPDATE workshop_private_image_objects
		SET quota_released_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id
			AND state = 'active'
			AND quota_released_at IS NOT NULL;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop private image changed during quota allocation'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_unpublished_quota_package(
	target_package_record_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	package_row record;
	expected_row record;
	allocation_row record;
	expected_found boolean;
	allocation_found boolean;
	expected_content_owner_profile_id uuid;
	expected_content_bytes bigint;
BEGIN
	SELECT type, owner_profile_id, deleted_at
	INTO package_row
	FROM workshop_packages
	WHERE package_record_id = target_package_record_id;
	IF NOT FOUND THEN
		RETURN;
	END IF;

	SELECT workflow.work_item_id, workflow.status, draft.draft_id,
		draft.payload_bytes AS draft_payload_bytes,
		run.submission_payload_bytes
	INTO expected_row
	FROM (
		SELECT candidate.*
		FROM workshop_package_version_workflows AS candidate
		WHERE candidate.package_record_id = target_package_record_id
		ORDER BY (candidate.completed_at IS NULL) DESC,
			candidate.created_at DESC,
			candidate.work_item_id DESC
		LIMIT 1
	) AS workflow
	LEFT JOIN workshop_authoring_drafts AS draft
		ON draft.work_item_id = workflow.work_item_id
	LEFT JOIN workshop_submissions AS submission
		ON submission.package_record_id = workflow.package_record_id
		AND submission.work_item_id = workflow.work_item_id
	LEFT JOIN workshop_validation_runs AS run
		ON run.validation_run_id = submission.validation_run_id
	WHERE (
			workflow.completed_at IS NULL
			OR workflow.status = 'rejected'
				AND NOT EXISTS (
					SELECT 1
					FROM workshop_submissions AS source_submission
					JOIN workshop_package_version_workflows AS successor
						ON successor.package_record_id = source_submission.package_record_id
						AND successor.revised_from_submission_id = source_submission.submission_id
					WHERE source_submission.package_record_id = workflow.package_record_id
						AND source_submission.work_item_id = workflow.work_item_id
				)
		);
	expected_found := FOUND;

	SELECT allocation.work_item_id,
		allocation.content_owner_profile_id,
		allocation.content_bytes
	INTO allocation_row
	FROM workshop_unpublished_quota_allocations AS allocation
	WHERE allocation.package_record_id = target_package_record_id;
	allocation_found := FOUND;
	IF NOT expected_found THEN
		IF allocation_found THEN
			RAISE EXCEPTION 'Workshop package without unpublished work must not retain quota'
				USING ERRCODE = '23514';
		END IF;
		RETURN;
	END IF;
	IF NOT allocation_found THEN
		RAISE EXCEPTION 'Workshop current unpublished work item is missing its quota allocation'
			USING ERRCODE = '23514';
	END IF;

	expected_content_owner_profile_id := CASE
		WHEN package_row.type = 'mod' THEN package_row.owner_profile_id
		ELSE NULL
	END;
	expected_content_bytes := CASE
		WHEN package_row.type <> 'mod' THEN 0
		WHEN expected_row.status = 'draft' THEN expected_row.draft_payload_bytes
		ELSE expected_row.submission_payload_bytes
	END;
	IF expected_row.draft_id IS NULL
		OR expected_content_bytes IS NULL
		OR allocation_row.work_item_id IS DISTINCT FROM expected_row.work_item_id
		OR allocation_row.content_owner_profile_id
			IS DISTINCT FROM expected_content_owner_profile_id
		OR allocation_row.content_bytes IS DISTINCT FROM expected_content_bytes THEN
		RAISE EXCEPTION 'Workshop unpublished content allocation is not canonical'
			USING ERRCODE = '23514';
	END IF;

	IF expected_row.status = 'draft' THEN
		IF EXISTS (
			SELECT reference.private_object_id
			FROM workshop_draft_private_image_references AS reference
			WHERE reference.draft_id = expected_row.draft_id
				AND reference.package_record_id = target_package_record_id
			EXCEPT
			SELECT allocation.private_object_id
			FROM workshop_unpublished_private_image_allocations AS allocation
			WHERE allocation.package_record_id = target_package_record_id
		) OR EXISTS (
			SELECT allocation.private_object_id
			FROM workshop_unpublished_private_image_allocations AS allocation
			WHERE allocation.package_record_id = target_package_record_id
			EXCEPT
			SELECT reference.private_object_id
			FROM workshop_draft_private_image_references AS reference
			WHERE reference.draft_id = expected_row.draft_id
				AND reference.package_record_id = target_package_record_id
		) THEN
			RAISE EXCEPTION 'Workshop Draft private image allocation is incomplete'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		IF EXISTS (
			SELECT reference.private_object_id
			FROM workshop_submissions AS submission
			JOIN workshop_submission_private_image_references AS reference
				ON reference.submission_id = submission.submission_id
			WHERE submission.package_record_id = target_package_record_id
				AND submission.work_item_id = expected_row.work_item_id
			EXCEPT
			SELECT allocation.private_object_id
			FROM workshop_unpublished_private_image_allocations AS allocation
			WHERE allocation.package_record_id = target_package_record_id
		) OR EXISTS (
			SELECT allocation.private_object_id
			FROM workshop_unpublished_private_image_allocations AS allocation
			WHERE allocation.package_record_id = target_package_record_id
			EXCEPT
			SELECT reference.private_object_id
			FROM workshop_submissions AS submission
			JOIN workshop_submission_private_image_references AS reference
				ON reference.submission_id = submission.submission_id
			WHERE submission.package_record_id = target_package_record_id
				AND submission.work_item_id = expected_row.work_item_id
		) THEN
			RAISE EXCEPTION 'Workshop Submission private image allocation is incomplete'
				USING ERRCODE = '23514';
		END IF;
	END IF;

	IF EXISTS (
		SELECT 1
		FROM workshop_unpublished_private_image_allocations AS allocation
		JOIN workshop_private_image_objects AS object
			ON object.package_record_id = allocation.package_record_id
			AND object.private_object_id = allocation.private_object_id
		WHERE allocation.package_record_id = target_package_record_id
			AND (
				object.state <> 'active'
				OR object.quota_released_at IS NOT NULL
			)
	) THEN
		RAISE EXCEPTION 'Workshop allocated private image must remain active and charged'
			USING ERRCODE = '23514';
	END IF;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_unpublished_quota_commit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	target_package_record_id uuid;
	target_work_item_id uuid;
	target_submission_id uuid;
	target_private_object_id uuid;
BEGIN
	CASE TG_TABLE_NAME
		WHEN 'workshop_packages' THEN
			target_package_record_id := CASE WHEN TG_OP = 'DELETE'
				THEN OLD.package_record_id ELSE NEW.package_record_id END;
		WHEN 'workshop_package_version_workflows' THEN
			target_package_record_id := CASE WHEN TG_OP = 'DELETE'
				THEN OLD.package_record_id ELSE NEW.package_record_id END;
		WHEN 'workshop_unpublished_quota_allocations' THEN
			target_package_record_id := CASE WHEN TG_OP = 'DELETE'
				THEN OLD.package_record_id ELSE NEW.package_record_id END;
		WHEN 'workshop_unpublished_private_image_allocations' THEN
			target_package_record_id := CASE WHEN TG_OP = 'DELETE'
				THEN OLD.package_record_id ELSE NEW.package_record_id END;
		WHEN 'workshop_draft_private_image_references' THEN
			target_package_record_id := CASE WHEN TG_OP = 'DELETE'
				THEN OLD.package_record_id ELSE NEW.package_record_id END;
		WHEN 'workshop_authoring_drafts' THEN
			target_work_item_id := CASE WHEN TG_OP = 'DELETE'
				THEN OLD.work_item_id ELSE NEW.work_item_id END;
			SELECT package_record_id
			INTO target_package_record_id
			FROM workshop_package_version_workflows
			WHERE work_item_id = target_work_item_id;
		WHEN 'workshop_submissions' THEN
			target_package_record_id := CASE WHEN TG_OP = 'DELETE'
				THEN OLD.package_record_id ELSE NEW.package_record_id END;
		WHEN 'workshop_submission_private_image_references' THEN
			target_submission_id := CASE WHEN TG_OP = 'DELETE'
				THEN OLD.submission_id ELSE NEW.submission_id END;
			target_private_object_id := CASE WHEN TG_OP = 'DELETE'
				THEN OLD.private_object_id ELSE NEW.private_object_id END;
			SELECT package_record_id
			INTO target_package_record_id
			FROM workshop_submissions
			WHERE submission_id = target_submission_id;
			IF NOT FOUND THEN
				SELECT package_record_id
				INTO target_package_record_id
				FROM workshop_private_image_objects
				WHERE private_object_id = target_private_object_id;
			END IF;
		ELSE
			RAISE EXCEPTION 'Unsupported Workshop unpublished quota validation source'
				USING ERRCODE = '23514';
	END CASE;
	IF target_package_record_id IS NOT NULL THEN
		PERFORM workshop_validate_unpublished_quota_package(target_package_record_id);
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_submission_commit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	lineage_row record;
BEGIN
	SELECT snapshot.snapshot_id, snapshot.draft_id, snapshot.revision,
		snapshot.source_draft_hash, snapshot.package_record_id,
		snapshot.work_item_id, draft.content_hash AS draft_content_hash,
		draft.frozen_at, workflow.status,
		run.submission_candidate_envelope
	INTO lineage_row
	FROM workshop_validation_runs AS run
	JOIN workshop_validation_snapshots AS snapshot
		ON snapshot.snapshot_id = run.snapshot_id
	JOIN workshop_authoring_drafts AS draft
		ON draft.draft_id = snapshot.draft_id
		AND draft.work_item_id = snapshot.work_item_id
	JOIN workshop_package_version_workflows AS workflow
		ON workflow.package_record_id = snapshot.package_record_id
		AND workflow.work_item_id = snapshot.work_item_id
	WHERE run.validation_run_id = NEW.validation_run_id;
	IF NOT FOUND
		OR lineage_row.package_record_id IS DISTINCT FROM NEW.package_record_id
		OR lineage_row.work_item_id IS DISTINCT FROM NEW.work_item_id
		OR lineage_row.draft_content_hash IS DISTINCT FROM lineage_row.source_draft_hash
		OR lineage_row.frozen_at IS NULL
		OR lineage_row.status IS DISTINCT FROM 'awaiting_review' THEN
		RAISE EXCEPTION 'Workshop submission promotion is not atomic with its validated Draft'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_draft_private_image_references
		WHERE draft_id = lineage_row.draft_id
	) THEN
		RAISE EXCEPTION 'Workshop submission promotion must release mutable image references'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM jsonb_each(
			lineage_row.submission_candidate_envelope #> '{data,assets}'
		) AS candidate(asset_id, value)
		WHERE candidate.value #>> '{source,kind}' = 'draft_private'
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_validation_snapshot_private_image_sources AS source
				JOIN workshop_submission_private_image_references AS reference
					ON reference.submission_id = NEW.submission_id
					AND reference.asset_id = source.asset_id
					AND reference.private_object_id = source.private_object_id
					AND reference.blob_id = source.blob_id
				WHERE source.snapshot_id = lineage_row.snapshot_id
					AND candidate.asset_id = 'asset_' || source.asset_id::text
					AND candidate.value #>> '{source,privateObjectId}'
						= source.private_object_id::text
					AND candidate.value ->> 'blobId' = source.blob_id
			)
	) OR EXISTS (
		SELECT 1
		FROM workshop_submission_private_image_references AS reference
		WHERE reference.submission_id = NEW.submission_id
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_validation_snapshot_private_image_sources AS source
				JOIN jsonb_each(
					lineage_row.submission_candidate_envelope #> '{data,assets}'
				) AS candidate(asset_id, value)
					ON candidate.asset_id = 'asset_' || source.asset_id::text
					AND candidate.value #>> '{source,kind}' = 'draft_private'
					AND candidate.value #>> '{source,privateObjectId}'
						= source.private_object_id::text
					AND candidate.value ->> 'blobId' = source.blob_id
				WHERE source.snapshot_id = lineage_row.snapshot_id
					AND source.asset_id = reference.asset_id
					AND source.private_object_id = reference.private_object_id
					AND source.blob_id = reference.blob_id
			)
	) THEN
		RAISE EXCEPTION 'Workshop submission private image projection is incomplete'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_submission_private_image_references AS reference
		JOIN workshop_private_image_objects AS object
			ON object.private_object_id = reference.private_object_id
			AND object.blob_id = reference.blob_id
		LEFT JOIN workshop_unpublished_private_image_allocations AS allocation
			ON allocation.package_record_id = NEW.package_record_id
			AND allocation.private_object_id = reference.private_object_id
		WHERE reference.submission_id = NEW.submission_id
			AND (
				object.package_record_id IS DISTINCT FROM NEW.package_record_id
				OR object.state IS DISTINCT FROM 'active'
				OR object.reference_count <= 0
				OR object.mutable_reference_count <> 0
				OR object.quota_released_at IS NOT NULL
				OR object.unreferenced_at IS NOT NULL
				OR allocation.private_object_id IS NULL
			)
	) THEN
		RAISE EXCEPTION 'Workshop submission private image quota was not retained atomically'
			USING ERRCODE = '23514';
	END IF;
	PERFORM workshop_validate_unpublished_quota_package(NEW.package_record_id);
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
-- Phase 3: bind synchronous ledger updates and deferred commit validators.
CREATE CONSTRAINT TRIGGER workshop_profile_usage_validate_unpublished_commit
AFTER INSERT OR UPDATE OR DELETE ON workshop_profile_usage
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_profile_usage_ledger_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_private_images_validate_usage_commit
AFTER INSERT OR UPDATE ON workshop_private_image_objects
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_profile_usage_ledger_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_image_upload_intents_validate_usage_commit
AFTER INSERT OR UPDATE OR DELETE ON workshop_image_upload_intents
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_profile_usage_ledger_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_unpublished_quota_allocations_sync_content
AFTER INSERT OR UPDATE OR DELETE ON workshop_unpublished_quota_allocations
FOR EACH ROW EXECUTE FUNCTION workshop_sync_unpublished_content_usage();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_unpublished_quota_allocations_validate_commit
AFTER INSERT OR UPDATE OR DELETE ON workshop_unpublished_quota_allocations
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_unpublished_quota_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_unpublished_private_image_allocations_immutable
BEFORE UPDATE ON workshop_unpublished_private_image_allocations
FOR EACH ROW EXECUTE FUNCTION workshop_reject_row_update();
--> statement-breakpoint
CREATE TRIGGER workshop_unpublished_private_image_allocations_sync_usage
AFTER INSERT OR DELETE ON workshop_unpublished_private_image_allocations
FOR EACH ROW EXECUTE FUNCTION workshop_sync_unpublished_private_image_usage();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_unpublished_private_image_allocations_validate_commit
AFTER INSERT OR DELETE ON workshop_unpublished_private_image_allocations
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_unpublished_quota_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_packages_validate_unpublished_quota_commit
AFTER INSERT OR UPDATE OR DELETE ON workshop_packages
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_unpublished_quota_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_workflows_validate_unpublished_quota_commit
AFTER INSERT OR UPDATE OR DELETE ON workshop_package_version_workflows
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_unpublished_quota_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_authoring_drafts_validate_unpublished_quota_commit
AFTER INSERT OR UPDATE OR DELETE ON workshop_authoring_drafts
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_unpublished_quota_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_draft_private_images_validate_quota_commit
AFTER INSERT OR DELETE ON workshop_draft_private_image_references
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_unpublished_quota_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_submission_private_images_validate_quota_commit
AFTER INSERT OR DELETE ON workshop_submission_private_image_references
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_unpublished_quota_commit();
--> statement-breakpoint
