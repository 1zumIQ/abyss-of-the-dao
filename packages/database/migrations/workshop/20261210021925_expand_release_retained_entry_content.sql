ALTER TABLE "workshop_private_image_objects" ADD COLUMN "release_retained_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_release_retention_shape" CHECK ("workshop_private_image_objects"."release_retained_at" is null
      or ("workshop_private_image_objects"."resource_kind" <> 'image'
        and "workshop_private_image_objects"."release_retained_at" >= "workshop_private_image_objects"."created_at"));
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
	IF OLD.release_retained_at IS NOT NULL
		AND NEW.release_retained_at IS DISTINCT FROM OLD.release_retained_at THEN
		RAISE EXCEPTION 'Workshop private object release retention is immutable'
			USING ERRCODE = '23514';
	END IF;
	-- A formal release takes over a live entry-content object it references, once.
	IF OLD.release_retained_at IS NULL
		AND NEW.release_retained_at IS NOT NULL
		AND NOT (
			OLD.state = 'active'
			AND NEW.state = 'active'
			AND NEW.quota_released_at IS NULL
			AND EXISTS (
				SELECT 1
				FROM workshop_release_entry_content_references AS reference
				WHERE reference.private_object_id = NEW.private_object_id
			)
		) THEN
		RAISE EXCEPTION 'Workshop private object release retention requires a formal release reference'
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
				AND quota_released_at IS NULL
				AND release_retained_at IS NULL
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
		AND quota_released_at IS NULL
		AND release_retained_at IS NULL;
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
CREATE OR REPLACE FUNCTION public.workshop_guard_submission_private_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		RETURN NEW;
	END IF;
	-- Deleting the Submission cascades; a succeeded publication releases them.
	IF TG_OP = 'DELETE' AND (
		NOT EXISTS (
			SELECT 1 FROM workshop_submissions
			WHERE submission_id = OLD.submission_id
		)
		OR EXISTS (
			SELECT 1 FROM workshop_release_publications
			WHERE submission_id = OLD.submission_id
				AND status = 'succeeded'
		)
	) THEN
		RETURN OLD;
	END IF;
	-- A rejected Submission's image leaves once a revision derived from it
	-- published the same asset with the same bytes.
	IF TG_OP = 'DELETE' AND EXISTS (
		WITH RECURSIVE revision (submission_id) AS (
			SELECT successor_submission.submission_id
			FROM workshop_package_version_workflows AS successor
			JOIN workshop_submissions AS successor_submission
				ON successor_submission.package_record_id = successor.package_record_id
				AND successor_submission.work_item_id = successor.work_item_id
			WHERE successor.revised_from_submission_id = OLD.submission_id
			UNION
			SELECT successor_submission.submission_id
			FROM revision
			JOIN workshop_package_version_workflows AS successor
				ON successor.revised_from_submission_id = revision.submission_id
			JOIN workshop_submissions AS successor_submission
				ON successor_submission.package_record_id = successor.package_record_id
				AND successor_submission.work_item_id = successor.work_item_id
		)
		SELECT 1
		FROM revision
		JOIN workshop_release_publications AS publication
			ON publication.submission_id = revision.submission_id
			AND publication.status = 'succeeded'
		JOIN workshop_package_release_assets AS release_asset
			ON release_asset.release_id = publication.planned_release_id
			AND release_asset.asset_id = OLD.asset_id
		JOIN workshop_release_publication_objects AS public_object
			ON public_object.object_id = release_asset.object_id
			AND public_object.blob_id = OLD.blob_id
	) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop submission private image references are immutable'
		USING ERRCODE = '23514';
END;
$function$;
