ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_reserved_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_normalizer_version";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" DROP CONSTRAINT "workshop_package_release_assets_identity";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_descriptor";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents"
  DISABLE TRIGGER "workshop_image_upload_intents_guard_update";--> statement-breakpoint
WITH "reservation_deltas" AS (
  SELECT
    "owner_profile_id",
    sum(
      CASE "reserved_bytes"
        WHEN 0 THEN 0
        WHEN 8388608 THEN 8388608
        WHEN 10485760 THEN "declared_byte_length"
        WHEN 18874368 THEN "declared_byte_length" + 8388608
        ELSE "reserved_bytes"
      END - "reserved_bytes"
    ) AS "byte_delta"
  FROM "workshop_image_upload_intents"
  GROUP BY "owner_profile_id"
)
UPDATE "workshop_profile_usage"
SET
  "private_blob_reserved_bytes" =
    "workshop_profile_usage"."private_blob_reserved_bytes"
      + "reservation_deltas"."byte_delta",
  "updated_at" = current_timestamp
FROM "reservation_deltas"
WHERE "workshop_profile_usage"."profile_id" = "reservation_deltas"."owner_profile_id"
  AND "reservation_deltas"."byte_delta" <> 0;--> statement-breakpoint
UPDATE "workshop_image_upload_intents"
SET
  "reserved_bytes" = CASE "reserved_bytes"
    WHEN 0 THEN 0
    WHEN 8388608 THEN 8388608
    WHEN 10485760 THEN "declared_byte_length"
    WHEN 18874368 THEN "declared_byte_length" + 8388608
    ELSE "reserved_bytes"
  END,
  "updated_at" = current_timestamp;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents"
  ENABLE TRIGGER "workshop_image_upload_intents_guard_update";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_image_upload_intent_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  raw_reservation_bytes bigint := OLD.declared_byte_length;
  normalized_reservation_bytes bigint := 8388608;
  peak_reservation_bytes bigint := OLD.declared_byte_length + 8388608;
  raw_completion_changed boolean :=
    NEW.raw_deleted_at IS DISTINCT FROM OLD.raw_deleted_at
    OR NEW.raw_reconciled_at IS DISTINCT FROM OLD.raw_reconciled_at;
  current_cleanup_completed boolean := coalesce((
    OLD.cleanup_lease_id IS NOT NULL
    AND OLD.cleanup_lease_expires_at >= NEW.raw_reconciled_at
    AND OLD.raw_deleted_at IS NULL
    AND OLD.raw_reconciled_at IS NULL
    AND NEW.raw_deleted_at IS NOT NULL
    AND NEW.raw_reconciled_at IS NOT NULL
    AND NEW.raw_deleted_at >= OLD.raw_reconcile_until_at
    AND NEW.raw_reconciled_at >= NEW.raw_deleted_at
    AND NEW.cleanup_lease_id IS NULL
    AND NEW.cleanup_lease_acquired_at IS NULL
    AND NEW.cleanup_lease_expires_at IS NULL
    AND NEW.cleanup_failure_code IS NULL
    AND NEW.cleanup_next_attempt_at IS NULL
  ), false);
BEGIN
  IF NEW.upload_intent_id IS DISTINCT FROM OLD.upload_intent_id
    OR NEW.client_request_id IS DISTINCT FROM OLD.client_request_id
    OR NEW.owner_profile_id IS DISTINCT FROM OLD.owner_profile_id
    OR NEW.environment IS DISTINCT FROM OLD.environment
    OR NEW.quarantine_pathname IS DISTINCT FROM OLD.quarantine_pathname
    OR NEW.declared_byte_length IS DISTINCT FROM OLD.declared_byte_length
    OR NEW.private_object_id IS DISTINCT FROM OLD.private_object_id
    OR NEW.upload_token_expires_at IS DISTINCT FROM OLD.upload_token_expires_at
    OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
    OR NEW.raw_reconcile_until_at IS DISTINCT FROM OLD.raw_reconcile_until_at
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Workshop image upload intent identity is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
    AND NOT (
      OLD.package_record_id IS NOT NULL
      AND NEW.package_record_id IS NULL
      AND pg_trigger_depth() > 1
    ) THEN
    RAISE EXCEPTION 'Workshop image upload intent package lineage is immutable'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.draft_id IS DISTINCT FROM OLD.draft_id
    AND NOT (
      OLD.draft_id IS NOT NULL
      AND NEW.draft_id IS NULL
      AND pg_trigger_depth() > 1
    ) THEN
    RAISE EXCEPTION 'Workshop image upload intent draft lineage is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.uploaded_at IS NOT NULL AND (
    NEW.uploaded_byte_length IS DISTINCT FROM OLD.uploaded_byte_length
    OR NEW.uploaded_content_type IS DISTINCT FROM OLD.uploaded_content_type
    OR NEW.uploaded_etag IS DISTINCT FROM OLD.uploaded_etag
    OR NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at
  ) THEN
    RAISE EXCEPTION 'Workshop uploaded image metadata is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.reserved_bytes > OLD.reserved_bytes THEN
    RAISE EXCEPTION 'Workshop image quota reservation cannot be restored'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.reserved_bytes IS DISTINCT FROM OLD.reserved_bytes
    AND NOT (
      (OLD.reserved_bytes = peak_reservation_bytes
        AND NEW.reserved_bytes IN (
          raw_reservation_bytes,
          normalized_reservation_bytes,
          0
        ))
      OR (OLD.reserved_bytes IN (
          raw_reservation_bytes,
          normalized_reservation_bytes
        ) AND NEW.reserved_bytes = 0)
    ) THEN
    RAISE EXCEPTION 'Workshop image quota reservation components are immutable until release'
      USING ERRCODE = '23514';
  END IF;
  IF OLD.reserved_bytes <> 0 AND NEW.reserved_bytes = 0 AND EXISTS (
    SELECT 1
    FROM workshop_private_image_objects AS object
    WHERE object.source_upload_intent_id = NEW.upload_intent_id
      AND object.state IN ('planned', 'abandoning')
  ) THEN
    RAISE EXCEPTION 'Workshop image quota cannot be released before canonical cleanup'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.reserved_bytes IS DISTINCT FROM OLD.reserved_bytes
    AND NOT (
      (OLD.reserved_bytes = peak_reservation_bytes
        AND NEW.reserved_bytes = raw_reservation_bytes
        AND NOT EXISTS (
          SELECT 1
          FROM workshop_private_image_objects AS object
          WHERE object.source_upload_intent_id = NEW.upload_intent_id
            AND object.state IN ('planned', 'abandoning')
        ))
      OR (OLD.reserved_bytes IN (
          peak_reservation_bytes,
          raw_reservation_bytes
        )
        AND NEW.reserved_bytes = 0
        AND current_cleanup_completed)
      OR (OLD.reserved_bytes = peak_reservation_bytes
        AND NEW.reserved_bytes = normalized_reservation_bytes
        AND current_cleanup_completed)
      OR (OLD.reserved_bytes = normalized_reservation_bytes
        AND NEW.reserved_bytes = 0
        AND OLD.raw_reconciled_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1
          FROM workshop_private_image_objects AS object
          WHERE object.source_upload_intent_id = NEW.upload_intent_id
            AND object.state IN ('planned', 'abandoning')
        ))
    ) THEN
    RAISE EXCEPTION 'Workshop image quota component release is not cleanup-owned'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.raw_deleted_at IS NOT NULL
    AND NEW.raw_deleted_at IS DISTINCT FROM OLD.raw_deleted_at THEN
    RAISE EXCEPTION 'Workshop raw image deletion fact is immutable'
      USING ERRCODE = '23514';
  END IF;
  IF OLD.raw_reconciled_at IS NOT NULL
    AND NEW.raw_reconciled_at IS DISTINCT FROM OLD.raw_reconciled_at THEN
    RAISE EXCEPTION 'Workshop raw image reconciliation fact is immutable'
      USING ERRCODE = '23514';
  END IF;
  IF raw_completion_changed AND NOT current_cleanup_completed THEN
    RAISE EXCEPTION 'Workshop raw image reconciliation requires a current final cleanup lease'
      USING ERRCODE = '23514';
  END IF;
  IF raw_completion_changed AND (
    (EXISTS (
      SELECT 1
      FROM workshop_private_image_objects AS object
      WHERE object.source_upload_intent_id = NEW.upload_intent_id
        AND object.state IN ('planned', 'abandoning')
    ) AND NEW.reserved_bytes <> normalized_reservation_bytes)
    OR (NOT EXISTS (
      SELECT 1
      FROM workshop_private_image_objects AS object
      WHERE object.source_upload_intent_id = NEW.upload_intent_id
        AND object.state IN ('planned', 'abandoning')
    ) AND NEW.reserved_bytes <> 0)
  ) THEN
    RAISE EXCEPTION 'Workshop raw cleanup must release exactly its reservation component'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.quota_released_at IS NOT NULL
    AND NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at THEN
    RAISE EXCEPTION 'Workshop upload quota release fact is immutable'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at AND NOT (
    OLD.quota_released_at IS NULL
    AND NEW.quota_released_at IS NOT NULL
    AND NEW.reserved_bytes = 0
    AND (
      current_cleanup_completed
      OR (
        OLD.raw_reconciled_at IS NOT NULL
        AND NEW.raw_reconciled_at = OLD.raw_reconciled_at
        AND NOT EXISTS (
          SELECT 1
          FROM workshop_private_image_objects AS object
          WHERE object.source_upload_intent_id = NEW.upload_intent_id
            AND object.state IN ('planned', 'abandoning')
        )
      )
    )
  ) THEN
    RAISE EXCEPTION 'Workshop upload quota release requires completed raw and canonical cleanup'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.ready_at IS NOT NULL AND NEW.ready_at IS DISTINCT FROM OLD.ready_at THEN
    RAISE EXCEPTION 'Workshop image ready fact is immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.attachment_fingerprint IS NOT NULL AND (
    NEW.attachment_fingerprint IS DISTINCT FROM OLD.attachment_fingerprint
    OR NEW.attached_asset_id IS DISTINCT FROM OLD.attached_asset_id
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

  IF NEW.attempt_count < OLD.attempt_count THEN
    RAISE EXCEPTION 'Workshop image normalization attempt count cannot decrease'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.cleanup_attempt_count < OLD.cleanup_attempt_count THEN
    RAISE EXCEPTION 'Workshop raw cleanup attempt count cannot decrease'
      USING ERRCODE = '23514';
  END IF;
  IF OLD.cleanup_next_attempt_at IS NOT NULL
    AND NEW.cleanup_next_attempt_at IS NOT NULL
    AND NEW.cleanup_next_attempt_at < OLD.cleanup_next_attempt_at
    AND NOT (
      OLD.cleanup_lease_id IS NOT NULL
      AND OLD.cleanup_lease_expires_at >= NEW.updated_at
      AND NEW.cleanup_lease_id IS NULL
      AND NEW.cleanup_next_attempt_at = OLD.raw_reconcile_until_at
      AND NEW.updated_at < OLD.raw_reconcile_until_at
    ) THEN
    RAISE EXCEPTION 'Workshop raw cleanup retry time cannot move backward'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.cleanup_lease_id IS DISTINCT FROM OLD.cleanup_lease_id
    AND NEW.cleanup_lease_id IS NOT NULL
    AND NEW.cleanup_attempt_count <= OLD.cleanup_attempt_count THEN
    RAISE EXCEPTION 'Workshop raw cleanup lease requires a new attempt'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.lease_id IS DISTINCT FROM OLD.lease_id
    AND NEW.state = 'processing'
    AND NEW.attempt_count <= OLD.attempt_count THEN
    RAISE EXCEPTION 'Workshop image normalization lease renewal requires a new attempt'
      USING ERRCODE = '23514';
  END IF;

  IF NOT (
    (OLD.state = 'reserved' AND NEW.state IN ('reserved', 'uploaded', 'failed', 'expired'))
    OR (OLD.state = 'uploaded' AND NEW.state IN ('uploaded', 'processing', 'failed', 'expired'))
    OR (OLD.state = 'processing' AND NEW.state IN ('processing', 'ready', 'failed', 'expired'))
    OR (OLD.state = 'ready' AND NEW.state IN ('ready', 'attached', 'failed', 'expired'))
    OR (OLD.state = 'attached' AND NEW.state = 'attached')
    OR (OLD.state = 'failed' AND NEW.state = 'failed')
    OR (OLD.state = 'expired' AND NEW.state = 'expired')
  ) THEN
    RAISE EXCEPTION 'Invalid Workshop image upload intent state transition'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_private_image_activation_commit"()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM workshop_image_upload_intents AS intent
    JOIN workshop_private_image_objects AS object
      ON object.source_upload_intent_id = intent.upload_intent_id
    WHERE object.private_object_id = NEW.private_object_id
      AND object.owner_profile_id = intent.owner_profile_id
      AND object.environment = intent.environment
      AND object.state = 'active'
      AND object.quota_released_at IS NULL
      AND intent.state IN ('ready', 'attached')
      AND intent.reserved_bytes = intent.declared_byte_length
      AND intent.raw_deleted_at IS NULL
      AND intent.raw_reconciled_at IS NULL
      AND intent.quota_released_at IS NULL
      AND intent.cleanup_next_attempt_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Workshop private image activation and upload finalization must commit together'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_image_ready_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reserved_bytes <> NEW.declared_byte_length
    OR NEW.raw_deleted_at IS NOT NULL
    OR NEW.raw_reconciled_at IS NOT NULL
    OR NEW.quota_released_at IS NOT NULL
    OR NEW.cleanup_next_attempt_at IS NULL
    OR NOT EXISTS (
      SELECT 1
      FROM workshop_private_image_objects AS object
      WHERE object.source_upload_intent_id = NEW.upload_intent_id
        AND object.private_object_id = NEW.private_object_id
        AND object.owner_profile_id = NEW.owner_profile_id
        AND object.environment = NEW.environment
        AND object.state = 'active'
        AND object.quota_released_at IS NULL
    ) THEN
    RAISE EXCEPTION 'Workshop image ready state requires its active private object and raw cleanup schedule'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_reserved_bytes_range" CHECK (("workshop_image_upload_intents"."state" = 'reserved'
        and "workshop_image_upload_intents"."reserved_bytes"
          = "workshop_image_upload_intents"."declared_byte_length" + 8388608)
      or ("workshop_image_upload_intents"."state" in ('uploaded', 'processing')
        and "workshop_image_upload_intents"."reserved_bytes"
          = "workshop_image_upload_intents"."declared_byte_length" + 8388608)
      or ("workshop_image_upload_intents"."state" in ('ready', 'attached') and (
        ("workshop_image_upload_intents"."raw_reconciled_at" is null
          and "workshop_image_upload_intents"."reserved_bytes" = "workshop_image_upload_intents"."declared_byte_length")
        or ("workshop_image_upload_intents"."raw_reconciled_at" is not null and "workshop_image_upload_intents"."reserved_bytes" = 0)
      ))
      or ("workshop_image_upload_intents"."state" in ('failed', 'expired') and (
        "workshop_image_upload_intents"."reserved_bytes" = 0
        or "workshop_image_upload_intents"."reserved_bytes" = 8388608
        or "workshop_image_upload_intents"."reserved_bytes" = "workshop_image_upload_intents"."declared_byte_length"
        or "workshop_image_upload_intents"."reserved_bytes"
          = "workshop_image_upload_intents"."declared_byte_length" + 8388608
      )));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_normalizer_version" CHECK ("workshop_private_image_objects"."normalizer_version" in (
      'sharp-static-webp-v1',
      'sharp-static-lossless-webp-v2'
    ));--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."ordinal" between 0 and 101
      and "workshop_blob_cleanup_items"."owner_version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
      and ("workshop_blob_cleanup_items"."sha256" is null) = ("workshop_blob_cleanup_items"."byte_length" is null)
      and ("workshop_blob_cleanup_items"."byte_length" is null
        or "workshop_blob_cleanup_items"."byte_length" between 1 and 9007199254740991)
      and ("workshop_blob_cleanup_items"."sha256" is null or "workshop_blob_cleanup_items"."sha256" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_items"."kind" = 'asset'
        and "workshop_blob_cleanup_items"."build_plan_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_blob_cleanup_items"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_blob_cleanup_items"."asset_id" is not null
        and "workshop_blob_cleanup_items"."blob_id" = 'sha256:' || "workshop_blob_cleanup_items"."sha256"
        and "workshop_blob_cleanup_items"."sha256" is not null
        and "workshop_blob_cleanup_items"."normalizer_version" in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2'
        )
        and "workshop_blob_cleanup_items"."width" > 0
        and "workshop_blob_cleanup_items"."height" > 0
        and "workshop_blob_cleanup_items"."mime_type" = 'image/webp'
        or "workshop_blob_cleanup_items"."kind" = 'artifact'
        and "workshop_blob_cleanup_items"."build_plan_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_blob_cleanup_items"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."normalizer_version" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null
        or "workshop_blob_cleanup_items"."kind" = 'registry_release_document'
        and "workshop_blob_cleanup_items"."build_plan_hash" is null
        and "workshop_blob_cleanup_items"."object_inventory_hash" is null
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."sha256" is not null
        and "workshop_blob_cleanup_items"."normalizer_version" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null
        and "workshop_blob_cleanup_items"."mime_type" = 'application/json'
        and "workshop_blob_cleanup_items"."pathname" = 'packages/' || "workshop_blob_cleanup_items"."owner_package_record_id"::text
          || '/releases/' || "workshop_blob_cleanup_items"."owner_version" || '/release-document.json')
      and (
        ("workshop_blob_cleanup_items"."url" is null
          and "workshop_blob_cleanup_items"."download_url" is null
          and "workshop_blob_cleanup_items"."etag" is null
          and "workshop_blob_cleanup_items"."content_type" is null)
        or ("workshop_blob_cleanup_items"."url" ~ '^https://[^/?#]+/'
          and right("workshop_blob_cleanup_items"."url", octet_length("workshop_blob_cleanup_items"."pathname") + 1)
            = '/' || "workshop_blob_cleanup_items"."pathname"
          and (
            ("workshop_blob_cleanup_items"."store" = 'public'
              and split_part("workshop_blob_cleanup_items"."download_url", '?', 1) = "workshop_blob_cleanup_items"."url"
              and position('?' in "workshop_blob_cleanup_items"."download_url") > 0)
            or ("workshop_blob_cleanup_items"."store" = 'private' and "workshop_blob_cleanup_items"."download_url" is null)
          )
          and "workshop_blob_cleanup_items"."etag" is not null
          and "workshop_blob_cleanup_items"."content_type" = case
            when "workshop_blob_cleanup_items"."kind" = 'asset' then 'image/webp'
            when "workshop_blob_cleanup_items"."kind" = 'artifact' then 'application/octet-stream'
            else 'application/json'
          end)
      )
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned' or "workshop_blob_cleanup_items"."url" is not null)) is true);--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_identity" CHECK ("workshop_package_release_assets"."blob_id" = 'sha256:' || "workshop_package_release_assets"."sha256"
        and "workshop_package_release_assets"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_package_release_assets"."normalizer_version" in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2'
        )
        and "workshop_package_release_assets"."mime_type" = 'image/webp'
        and "workshop_package_release_assets"."width" > 0
        and "workshop_package_release_assets"."height" > 0
        and "workshop_package_release_assets"."byte_length" between 1 and 9007199254740991
        and octet_length("workshop_package_release_assets"."virtual_path") between 1 and 240);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_descriptor" CHECK (((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."asset_id" is not null
        and "workshop_release_publication_objects"."blob_id" is not null
        and "workshop_release_publication_objects"."blob_id" = 'sha256:' || "workshop_release_publication_objects"."sha256"
        and "workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991
        and "workshop_release_publication_objects"."normalizer_version" in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2'
        )
        and "workshop_release_publication_objects"."mime_type" = 'image/webp'
        and "workshop_release_publication_objects"."width" > 0
        and "workshop_release_publication_objects"."height" > 0
      ) or (
        "workshop_release_publication_objects"."kind" = 'artifact'
        and "workshop_release_publication_objects"."asset_id" is null
        and "workshop_release_publication_objects"."blob_id" is null
        and "workshop_release_publication_objects"."normalizer_version" is null
        and "workshop_release_publication_objects"."width" is null
        and "workshop_release_publication_objects"."height" is null
        and (
          ("workshop_release_publication_objects"."sha256" is null and "workshop_release_publication_objects"."byte_length" is null)
          or ("workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
            and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991)
        )
      )) is true);
