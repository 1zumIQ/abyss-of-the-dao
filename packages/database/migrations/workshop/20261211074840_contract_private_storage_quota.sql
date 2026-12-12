ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_object_lineage_unique";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_kind_reserved_bytes";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_reference_shape";--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" DROP CONSTRAINT "workshop_profile_usage_private_blob_reserved_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" DROP CONSTRAINT "workshop_profile_usage_unpublished_private_blob_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" DROP CONSTRAINT "workshop_profile_usage_private_blob_total_range";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_kind_reserved_bytes" CHECK ((("workshop_image_upload_intents"."resource_kind" = 'image' and (
        ("workshop_image_upload_intents"."state" = 'reserved'
          and "workshop_image_upload_intents"."reserved_bytes" in (
            8388608,
            "workshop_image_upload_intents"."declared_byte_length"
              + 8388608
          ))
        or ("workshop_image_upload_intents"."state" = 'processing'
          and "workshop_image_upload_intents"."reserved_bytes" in (
            0,
            8388608
          ))
        or ("workshop_image_upload_intents"."state" in ('ready', 'attached', 'failed', 'expired')
          and "workshop_image_upload_intents"."reserved_bytes" = 0)
      ))
      or ("workshop_image_upload_intents"."resource_kind" in ('regex_entry', 'script_entry') and (
        ("workshop_image_upload_intents"."state" = 'reserved'
          and "workshop_image_upload_intents"."reserved_bytes" = "workshop_image_upload_intents"."declared_byte_length")
        or ("workshop_image_upload_intents"."state" = 'processing'
          and "workshop_image_upload_intents"."reserved_bytes" in (0, "workshop_image_upload_intents"."declared_byte_length"))
        or ("workshop_image_upload_intents"."state" in ('ready', 'attached', 'failed', 'expired')
          and "workshop_image_upload_intents"."reserved_bytes" = 0)
      ))) is true);--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_reference_shape" CHECK ("workshop_private_image_objects"."mutable_reference_count" between 0 and "workshop_private_image_objects"."reference_count"
      and ("workshop_private_image_objects"."state" = 'active' or "workshop_private_image_objects"."reference_count" = 0)
      and ("workshop_private_image_objects"."state" <> 'planned' or "workshop_private_image_objects"."unreferenced_at" is null)
      and ("workshop_private_image_objects"."state" <> 'active'
        or (("workshop_private_image_objects"."reference_count" = 0) = ("workshop_private_image_objects"."unreferenced_at" is not null)))
      and ("workshop_private_image_objects"."state" not in ('pending_delete', 'deleted')
        or "workshop_private_image_objects"."blob_url" is null
        or "workshop_private_image_objects"."unreferenced_at" is not null));--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_private_blob_total_range" CHECK ("workshop_profile_usage"."unpublished_private_blob_bytes" >= 0
      and "workshop_profile_usage"."private_blob_reserved_bytes" >= 0
      and "workshop_profile_usage"."unpublished_private_blob_bytes" + "workshop_profile_usage"."private_blob_reserved_bytes"
        <= 536870912);--> statement-breakpoint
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
	-- An image reserves its normalized output allowance; an intent begun before
	-- 20261211074840 also reserved its source bytes, released on claim. Entry
	-- content reserves only its declared bytes and settles them at once.
	IF NEW.reserved_bytes IS DISTINCT FROM OLD.reserved_bytes
		AND NOT (
			OLD.resource_kind = 'image'
			AND (
				OLD.state = 'reserved'
				AND OLD.reserved_bytes IN (peak_reservation_bytes, normalized_reservation_bytes)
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
	) AND NOT (OLD.state = 'planned' AND NEW.state = 'active') THEN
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
CREATE OR REPLACE FUNCTION public.workshop_validate_private_image_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NEW.state <> 'planned' THEN
		RAISE EXCEPTION 'Workshop private image objects must begin as a plan'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
DROP TRIGGER workshop_image_upload_intents_ready_commit ON workshop_image_upload_intents;
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_image_ready_commit();
