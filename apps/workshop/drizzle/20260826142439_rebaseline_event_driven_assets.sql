DO $asset_rebaseline_gate$
BEGIN
	IF EXISTS (SELECT 1 FROM workshop_image_upload_intents)
		AND to_regclass('pg_temp.workshop_asset_rebaseline_raw_absence') IS NULL THEN
		RAISE EXCEPTION
			'Workshop Asset rebaseline requires exact legacy Raw absence proof'
			USING ERRCODE = '55000';
	END IF;

	IF to_regclass('pg_temp.workshop_asset_rebaseline_raw_absence') IS NOT NULL THEN
		IF EXISTS (
			SELECT upload_intent_id, environment, quarantine_pathname
			FROM workshop_image_upload_intents
			EXCEPT
			SELECT upload_intent_id, environment, pathname
			FROM pg_temp.workshop_asset_rebaseline_raw_absence
		) OR EXISTS (
			SELECT upload_intent_id, environment, pathname
			FROM pg_temp.workshop_asset_rebaseline_raw_absence
			EXCEPT
			SELECT upload_intent_id, environment, quarantine_pathname
			FROM workshop_image_upload_intents
		) OR EXISTS (
			SELECT upload_intent_id
			FROM pg_temp.workshop_asset_rebaseline_raw_absence
			GROUP BY upload_intent_id
			HAVING count(*) <> 1
		) THEN
			RAISE EXCEPTION
				'Workshop legacy Raw absence proof does not exactly match Asset intents'
				USING ERRCODE = '55000';
		END IF;
	END IF;

	IF EXISTS (
		SELECT 1
		FROM workshop_private_image_objects AS object
		WHERE object.state <> 'active'
			AND (
				EXISTS (
					SELECT 1
					FROM workshop_draft_private_image_references AS reference
					WHERE reference.private_object_id = object.private_object_id
				) OR EXISTS (
					SELECT 1
					FROM workshop_submission_private_image_references AS reference
					WHERE reference.private_object_id = object.private_object_id
				)
			)
	) THEN
		RAISE EXCEPTION
			'Workshop Asset rebaseline found a real reference to a non-active canonical object'
			USING ERRCODE = '55000';
	END IF;

	IF EXISTS (
		SELECT 1
		FROM workshop_private_image_objects AS object
		WHERE NOT (
				object.state = 'active'
				AND (
					EXISTS (
						SELECT 1 FROM workshop_draft_private_image_references AS reference
						WHERE reference.private_object_id = object.private_object_id
					) OR EXISTS (
						SELECT 1 FROM workshop_submission_private_image_references AS reference
						WHERE reference.private_object_id = object.private_object_id
					)
				)
			)
			AND NOT (
				object.state = 'deleted'
				OR (object.state = 'abandoned' AND object.reconciled_at IS NOT NULL)
			)
	) AND to_regclass('pg_temp.workshop_asset_rebaseline_gc_outbox') IS NULL THEN
		RAISE EXCEPTION
			'Workshop Asset rebaseline requires staged GC outbox identities'
			USING ERRCODE = '55000';
	END IF;

	IF to_regclass('pg_temp.workshop_asset_rebaseline_gc_outbox') IS NOT NULL THEN
		IF EXISTS (
			SELECT object.private_object_id
			FROM workshop_private_image_objects AS object
			WHERE NOT (
					object.state = 'active'
					AND (
						EXISTS (
							SELECT 1 FROM workshop_draft_private_image_references AS reference
							WHERE reference.private_object_id = object.private_object_id
						) OR EXISTS (
							SELECT 1 FROM workshop_submission_private_image_references AS reference
							WHERE reference.private_object_id = object.private_object_id
						)
					)
				)
				AND NOT (
					object.state = 'deleted'
					OR (object.state = 'abandoned' AND object.reconciled_at IS NOT NULL)
				)
			EXCEPT
			SELECT private_object_id FROM pg_temp.workshop_asset_rebaseline_gc_outbox
		) OR EXISTS (
			SELECT private_object_id FROM pg_temp.workshop_asset_rebaseline_gc_outbox
			EXCEPT
			SELECT object.private_object_id
			FROM workshop_private_image_objects AS object
			WHERE NOT (
					object.state = 'active'
					AND (
						EXISTS (
							SELECT 1 FROM workshop_draft_private_image_references AS reference
							WHERE reference.private_object_id = object.private_object_id
						) OR EXISTS (
							SELECT 1 FROM workshop_submission_private_image_references AS reference
							WHERE reference.private_object_id = object.private_object_id
						)
					)
				)
				AND NOT (
					object.state = 'deleted'
					OR (object.state = 'abandoned' AND object.reconciled_at IS NOT NULL)
				)
		) OR EXISTS (
			SELECT private_object_id
			FROM pg_temp.workshop_asset_rebaseline_gc_outbox
			GROUP BY private_object_id
			HAVING count(*) <> 1
		) OR EXISTS (
			SELECT outbox_id
			FROM pg_temp.workshop_asset_rebaseline_gc_outbox
			GROUP BY outbox_id
			HAVING count(*) <> 1
		) OR EXISTS (
			SELECT 1 FROM pg_temp.workshop_asset_rebaseline_gc_outbox
			WHERE outbox_id::text !~
				'^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
		) THEN
			RAISE EXCEPTION
				'Workshop staged GC outbox identities do not exactly match cleanup debt'
				USING ERRCODE = '55000';
		END IF;
	END IF;

	IF to_regclass('pg_temp.workshop_asset_rebaseline_gc_outbox') IS NULL THEN
		CREATE TEMPORARY TABLE workshop_asset_rebaseline_gc_outbox (
			private_object_id uuid PRIMARY KEY,
			outbox_id uuid NOT NULL UNIQUE
		);
	END IF;
END;
$asset_rebaseline_gate$;--> statement-breakpoint
DROP TRIGGER workshop_image_upload_intents_guard_update ON workshop_image_upload_intents;--> statement-breakpoint
DROP TRIGGER workshop_image_upload_intents_ready_commit ON workshop_image_upload_intents;--> statement-breakpoint
DROP TRIGGER workshop_image_upload_intents_validate_usage_commit ON workshop_image_upload_intents;--> statement-breakpoint
DROP TRIGGER workshop_private_image_objects_guard_update ON workshop_private_image_objects;--> statement-breakpoint
DROP TRIGGER workshop_private_image_objects_reconciliation_guard ON workshop_private_image_objects;--> statement-breakpoint
DROP FUNCTION public.workshop_guard_private_image_reconciliation_update();--> statement-breakpoint
DROP TRIGGER workshop_private_images_activation_commit ON workshop_private_image_objects;--> statement-breakpoint
DROP TRIGGER workshop_private_images_validate_usage_commit ON workshop_private_image_objects;--> statement-breakpoint
DROP TRIGGER workshop_profile_usage_validate_unpublished_commit ON workshop_profile_usage;--> statement-breakpoint
DROP TRIGGER workshop_unpublished_private_image_allocations_sync_usage ON workshop_unpublished_private_image_allocations;--> statement-breakpoint
DROP TRIGGER workshop_packages_private_images_guard_delete ON workshop_packages;--> statement-breakpoint
DROP FUNCTION public.workshop_release_package_private_image_quota();--> statement-breakpoint
DROP FUNCTION public.workshop_release_private_image_quota_if_unallocated(uuid);--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_environment_path_unique";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_quarantine_path";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_uploaded_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_uploaded_mime";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_uploaded_metadata_shape";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_cleanup_lease_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_cleanup_shape";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_state_metadata";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_ttl";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_reserved_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_completion_shape";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_quota_release_shape";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_timestamp_order";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_lease_shape";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_attempt_count";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_failure_shape";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_attachment_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_storage_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_reference_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_deletion_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_delete_lease_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_delete_attempt_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_quota_release_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_timestamp_order";--> statement-breakpoint
ALTER TABLE "workshop_image_normalization_permits" DROP CONSTRAINT "workshop_image_normalization_permits_ttl";--> statement-breakpoint
DROP INDEX "workshop_upload_intents_expiry_idx";--> statement-breakpoint
DROP INDEX "workshop_upload_intents_cleanup_retry_idx";--> statement-breakpoint
DROP INDEX "workshop_upload_intents_lease_idx";--> statement-breakpoint
DROP INDEX "workshop_private_images_gc_idx";--> statement-breakpoint
DROP INDEX "workshop_private_images_delete_lease_idx";--> statement-breakpoint
DROP INDEX "workshop_image_normalization_permits_expiry_idx";--> statement-breakpoint
ALTER TABLE workshop_image_upload_intents ADD COLUMN declared_media_type text;--> statement-breakpoint
ALTER TABLE workshop_image_upload_intents ADD COLUMN upload_deadline_at timestamp with time zone;--> statement-breakpoint
DELETE FROM workshop_image_normalization_permits;--> statement-breakpoint
UPDATE workshop_image_upload_intents
SET declared_media_type = CASE
		WHEN uploaded_content_type IN ('image/jpeg', 'image/png', 'image/webp')
			THEN uploaded_content_type
		ELSE 'image/webp'
	END,
	upload_deadline_at = created_at + interval '3 minutes',
	ready_at = CASE
		WHEN state = 'attached' THEN created_at
		ELSE NULL
	END,
	attached_at = CASE
		WHEN state = 'attached' THEN created_at
		ELSE NULL
	END,
	state = CASE
		WHEN state IN ('reserved', 'uploaded', 'processing', 'ready') THEN 'expired'
		ELSE state::text
	END::workshop_image_upload_intent_state,
	lease_id = NULL,
	lease_acquired_at = NULL,
	reserved_bytes = 0,
	quota_released_at = coalesce(quota_released_at, statement_timestamp()),
	expired_at = CASE
		WHEN state IN ('reserved', 'uploaded', 'processing', 'ready')
			THEN coalesce(expired_at, statement_timestamp())
		ELSE expired_at
	END,
	updated_at = greatest(updated_at, statement_timestamp());--> statement-breakpoint
WITH reference_counts AS (
	SELECT object.private_object_id,
		(SELECT count(*)::integer
		 FROM workshop_draft_private_image_references AS reference
		 WHERE reference.private_object_id = object.private_object_id) AS draft_count,
		(SELECT count(*)::integer
		 FROM workshop_submission_private_image_references AS reference
		 WHERE reference.private_object_id = object.private_object_id) AS submission_count
	FROM workshop_private_image_objects AS object
), classified AS (
	SELECT object.private_object_id,
		counts.draft_count,
		counts.draft_count + counts.submission_count AS total_count,
		object.state = 'active'
			AND counts.draft_count + counts.submission_count > 0 AS retain_active,
		object.state = 'deleted'
			OR (object.state = 'abandoned' AND object.reconciled_at IS NOT NULL)
			AS trusted_deleted,
		greatest(
			object.created_at,
			object.updated_at,
			coalesce(object.unreferenced_at, object.created_at),
			coalesce(object.pending_delete_at, object.created_at),
			coalesce(object.deleted_at, object.created_at),
			coalesce(object.quota_released_at, object.created_at),
			statement_timestamp()
		) AS migration_time
	FROM workshop_private_image_objects AS object
	JOIN reference_counts AS counts USING (private_object_id)
)
UPDATE workshop_private_image_objects AS object
SET state = CASE
		WHEN classified.retain_active THEN 'active'
		WHEN classified.trusted_deleted THEN 'deleted'
		ELSE 'pending_delete'
	END::workshop_private_image_object_state,
	reference_count = CASE WHEN classified.retain_active
		THEN classified.total_count ELSE 0 END,
	mutable_reference_count = CASE WHEN classified.retain_active
		THEN classified.draft_count ELSE 0 END,
	unreferenced_at = CASE
		WHEN classified.retain_active THEN NULL
		WHEN object.unreferenced_at IS NOT NULL THEN object.unreferenced_at
		WHEN object.blob_url IS NOT NULL THEN object.created_at
		ELSE NULL
	END,
	pending_delete_at = CASE
		WHEN classified.retain_active THEN NULL
		WHEN classified.trusted_deleted THEN coalesce(
			object.pending_delete_at, object.deleted_at, classified.migration_time
		)
		ELSE classified.migration_time
	END,
	delete_lease_id = NULL,
	delete_lease_acquired_at = NULL,
	delete_lease_expires_at = NULL,
	delete_attempt_count = CASE
		WHEN classified.retain_active THEN 0
		WHEN classified.trusted_deleted THEN greatest(object.delete_attempt_count, 1)
		ELSE object.delete_attempt_count
	END,
	delete_failure_code = NULL,
	delete_next_attempt_at = CASE WHEN classified.retain_active
		OR classified.trusted_deleted THEN NULL ELSE classified.migration_time END,
	quota_released_at = CASE
		WHEN classified.trusted_deleted THEN coalesce(
			object.quota_released_at, classified.migration_time
		)
		ELSE NULL
	END,
	deleted_at = CASE
		WHEN classified.trusted_deleted THEN coalesce(
			object.deleted_at, classified.migration_time
		)
		ELSE NULL
	END,
	updated_at = greatest(object.updated_at, classified.migration_time)
FROM classified
WHERE classified.private_object_id = object.private_object_id;--> statement-breakpoint
DELETE FROM workshop_unpublished_private_image_allocations AS allocation
USING workshop_private_image_objects AS object
WHERE object.private_object_id = allocation.private_object_id
	AND object.state <> 'active';--> statement-breakpoint
INSERT INTO workshop_profile_usage (
	profile_id, unpublished_content_bytes, unpublished_private_blob_bytes,
	private_blob_reserved_bytes, updated_at
)
SELECT profile.profile_id,
	coalesce(content.total_bytes, 0),
	coalesce(private_object.total_bytes, 0),
	coalesce(intent.total_bytes, 0),
	statement_timestamp()
FROM workshop_publisher_profiles AS profile
LEFT JOIN LATERAL (
	SELECT sum(allocation.content_bytes)::bigint AS total_bytes
	FROM workshop_unpublished_quota_allocations AS allocation
	WHERE allocation.content_owner_profile_id = profile.profile_id
) AS content ON true
LEFT JOIN LATERAL (
	SELECT sum(object.byte_length)::bigint AS total_bytes
	FROM workshop_private_image_objects AS object
	WHERE object.owner_profile_id = profile.profile_id
		AND object.quota_released_at IS NULL
) AS private_object ON true
LEFT JOIN LATERAL (
	SELECT sum(intent.reserved_bytes)::bigint AS total_bytes
	FROM workshop_image_upload_intents AS intent
	WHERE intent.owner_profile_id = profile.profile_id
) AS intent ON true
ON CONFLICT (profile_id) DO UPDATE
SET unpublished_content_bytes = EXCLUDED.unpublished_content_bytes,
	unpublished_private_blob_bytes = EXCLUDED.unpublished_private_blob_bytes,
	private_blob_reserved_bytes = EXCLUDED.private_blob_reserved_bytes,
	updated_at = EXCLUDED.updated_at;--> statement-breakpoint
DELETE FROM workshop_cleanup_outbox
WHERE topic IN ('asset_expiry', 'asset_gc');--> statement-breakpoint
INSERT INTO workshop_cleanup_outbox (
	outbox_id, topic, aggregate_id, payload, available_at
)
SELECT staged.outbox_id,
	'asset_gc',
	object.private_object_id,
	jsonb_build_object(
		'schemaVersion', 1,
		'data', jsonb_build_object(
			'outboxId', staged.outbox_id::text,
			'privateObjectId', object.private_object_id::text
		)
	),
	object.delete_next_attempt_at
FROM workshop_private_image_objects AS object
JOIN pg_temp.workshop_asset_rebaseline_gc_outbox AS staged
	USING (private_object_id)
WHERE object.state = 'pending_delete';--> statement-breakpoint
ALTER TABLE workshop_image_upload_intents ALTER COLUMN state DROP DEFAULT;--> statement-breakpoint
ALTER TABLE workshop_image_upload_intents ALTER COLUMN state TYPE text USING state::text;--> statement-breakpoint
DROP TYPE public.workshop_image_upload_intent_state;--> statement-breakpoint
CREATE TYPE public.workshop_image_upload_intent_state AS ENUM('reserved', 'processing', 'ready', 'attached', 'failed', 'expired');--> statement-breakpoint
ALTER TABLE workshop_image_upload_intents ALTER COLUMN state TYPE public.workshop_image_upload_intent_state USING state::text::public.workshop_image_upload_intent_state;--> statement-breakpoint
ALTER TABLE workshop_image_upload_intents ALTER COLUMN state SET DEFAULT 'reserved'::public.workshop_image_upload_intent_state;--> statement-breakpoint
ALTER TABLE workshop_private_image_objects ALTER COLUMN state DROP DEFAULT;--> statement-breakpoint
ALTER TABLE workshop_private_image_objects ALTER COLUMN state TYPE text USING state::text;--> statement-breakpoint
DROP TYPE public.workshop_private_image_object_state;--> statement-breakpoint
CREATE TYPE public.workshop_private_image_object_state AS ENUM('planned', 'active', 'pending_delete', 'deleted');--> statement-breakpoint
ALTER TABLE workshop_private_image_objects ALTER COLUMN state TYPE public.workshop_private_image_object_state USING state::text::public.workshop_private_image_object_state;--> statement-breakpoint
ALTER TABLE workshop_private_image_objects ALTER COLUMN state SET DEFAULT 'planned'::public.workshop_private_image_object_state;--> statement-breakpoint
ALTER TABLE workshop_image_upload_intents ALTER COLUMN declared_media_type SET NOT NULL;--> statement-breakpoint
ALTER TABLE workshop_image_upload_intents ALTER COLUMN upload_deadline_at SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "quarantine_pathname";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "uploaded_byte_length";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "uploaded_content_type";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "uploaded_etag";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "cleanup_lease_id";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "cleanup_lease_acquired_at";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "cleanup_lease_expires_at";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "cleanup_attempt_count";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "cleanup_failure_code";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "cleanup_next_attempt_at";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "lease_expires_at";--> statement-breakpoint
ALTER TABLE "workshop_image_normalization_permits" DROP COLUMN "expires_at";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "upload_token_expires_at";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "expires_at";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "uploaded_at";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "raw_deleted_at";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "raw_reconcile_until_at";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP COLUMN "raw_reconciled_at";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP COLUMN "reconcile_until_at";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP COLUMN "reconciled_at";--> statement-breakpoint
CREATE INDEX "workshop_upload_intents_deadline_idx" ON "workshop_image_upload_intents" USING btree ("upload_deadline_at") WHERE "workshop_image_upload_intents"."state" in ('reserved', 'processing', 'ready');--> statement-breakpoint
CREATE INDEX "workshop_private_images_gc_idx" ON "workshop_private_image_objects" USING btree ("unreferenced_at") WHERE "workshop_private_image_objects"."state" = 'active' AND "workshop_private_image_objects"."reference_count" = 0;--> statement-breakpoint
CREATE INDEX "workshop_private_images_delete_lease_idx" ON "workshop_private_image_objects" USING btree ("delete_next_attempt_at","delete_lease_expires_at") WHERE "workshop_private_image_objects"."state" = 'pending_delete';--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_declared_mime" CHECK ("workshop_image_upload_intents"."declared_media_type" in ('image/jpeg', 'image/png', 'image/webp'));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_deadline" CHECK ("workshop_image_upload_intents"."upload_deadline_at" = "workshop_image_upload_intents"."created_at" + interval '3 minutes'
      and ("workshop_image_upload_intents"."ready_at" is null
        or "workshop_image_upload_intents"."ready_at" < "workshop_image_upload_intents"."upload_deadline_at")
      and ("workshop_image_upload_intents"."attached_at" is null
        or "workshop_image_upload_intents"."attached_at" < "workshop_image_upload_intents"."upload_deadline_at"));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_reserved_bytes_range" CHECK (("workshop_image_upload_intents"."state" = 'reserved'
        and "workshop_image_upload_intents"."reserved_bytes"
          = "workshop_image_upload_intents"."declared_byte_length" + 8388608)
      or ("workshop_image_upload_intents"."state" = 'processing'
        and "workshop_image_upload_intents"."reserved_bytes" in (
          0,
          8388608
        ))
      or ("workshop_image_upload_intents"."state" in ('ready', 'attached', 'failed', 'expired')
        and "workshop_image_upload_intents"."reserved_bytes" = 0));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_completion_shape" CHECK (("workshop_image_upload_intents"."state" not in ('ready', 'attached') or "workshop_image_upload_intents"."ready_at" is not null)
      and ("workshop_image_upload_intents"."state" not in ('reserved', 'processing')
        or "workshop_image_upload_intents"."ready_at" is null)
      and (("workshop_image_upload_intents"."state" = 'expired') = ("workshop_image_upload_intents"."expired_at" is not null)));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_quota_release_shape" CHECK (("workshop_image_upload_intents"."reserved_bytes" = 0) = ("workshop_image_upload_intents"."quota_released_at" is not null));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_timestamp_order" CHECK ("workshop_image_upload_intents"."updated_at" >= "workshop_image_upload_intents"."created_at"
      and ("workshop_image_upload_intents"."ready_at" is null or "workshop_image_upload_intents"."ready_at" >= "workshop_image_upload_intents"."created_at")
      and ("workshop_image_upload_intents"."attached_at" is null or "workshop_image_upload_intents"."attached_at" >= "workshop_image_upload_intents"."ready_at")
      and ("workshop_image_upload_intents"."quota_released_at" is null
        or "workshop_image_upload_intents"."quota_released_at" >= "workshop_image_upload_intents"."created_at")
      and ("workshop_image_upload_intents"."failed_at" is null or "workshop_image_upload_intents"."failed_at" >= "workshop_image_upload_intents"."created_at")
      and ("workshop_image_upload_intents"."expired_at" is null or "workshop_image_upload_intents"."expired_at" >= "workshop_image_upload_intents"."created_at"));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_lease_shape" CHECK (("workshop_image_upload_intents"."lease_id" is null) = ("workshop_image_upload_intents"."lease_acquired_at" is null)
      and (("workshop_image_upload_intents"."state" = 'processing') = ("workshop_image_upload_intents"."lease_id" is not null))
      and ("workshop_image_upload_intents"."lease_acquired_at" is null
        or "workshop_image_upload_intents"."lease_acquired_at" < "workshop_image_upload_intents"."upload_deadline_at"));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_attempt_count" CHECK ("workshop_image_upload_intents"."attempt_count" >= 0
      and ("workshop_image_upload_intents"."state" <> 'processing' or "workshop_image_upload_intents"."attempt_count" > 0));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_failure_shape" CHECK ((("workshop_image_upload_intents"."state" = 'failed') = ("workshop_image_upload_intents"."failure_code" is not null))
      and (("workshop_image_upload_intents"."state" = 'failed') = ("workshop_image_upload_intents"."failed_at" is not null))
      and ("workshop_image_upload_intents"."failure_code" is null or "workshop_image_upload_intents"."failure_code" ~ '^[A-Z][A-Z0-9_]{0,63}$'));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_attachment_shape" CHECK ((("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attachment_fingerprint" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_asset_id" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_draft_revision" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_at" is not null))
      and ("workshop_image_upload_intents"."attachment_fingerprint" is null or "workshop_image_upload_intents"."attachment_fingerprint" ~ '^[0-9a-f]{64}$')
      and ("workshop_image_upload_intents"."attached_asset_id" is null or "workshop_image_upload_intents"."attached_asset_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      and ("workshop_image_upload_intents"."attached_draft_revision" is null or "workshop_image_upload_intents"."attached_draft_revision" between 1 and 9007199254740991));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_storage_shape" CHECK ((("workshop_private_image_objects"."blob_url" is null) = ("workshop_private_image_objects"."etag" is null))
      and ("workshop_private_image_objects"."state" <> 'planned' or "workshop_private_image_objects"."blob_url" is null)
      and ("workshop_private_image_objects"."state" <> 'active' or "workshop_private_image_objects"."blob_url" is not null));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_reference_shape" CHECK ("workshop_private_image_objects"."reference_count" >= 0
      and "workshop_private_image_objects"."mutable_reference_count" between 0 and "workshop_private_image_objects"."reference_count"
      and ("workshop_private_image_objects"."state" = 'active' or (
        "workshop_private_image_objects"."reference_count" = 0
        and "workshop_private_image_objects"."mutable_reference_count" = 0
      ))
      and ("workshop_private_image_objects"."state" <> 'planned' or "workshop_private_image_objects"."unreferenced_at" is null)
      and ("workshop_private_image_objects"."state" <> 'active'
        or (("workshop_private_image_objects"."reference_count" = 0) = ("workshop_private_image_objects"."unreferenced_at" is not null)))
      and ("workshop_private_image_objects"."state" not in ('pending_delete', 'deleted')
        or "workshop_private_image_objects"."blob_url" is null
        or "workshop_private_image_objects"."unreferenced_at" is not null)
      and ("workshop_private_image_objects"."state" = 'active' or "workshop_private_image_objects"."reference_count" = 0)
      and ("workshop_private_image_objects"."mutable_reference_count" = 0 or "workshop_private_image_objects"."quota_released_at" is null));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_deletion_shape" CHECK ((("workshop_private_image_objects"."state" in ('pending_delete', 'deleted'))
        = ("workshop_private_image_objects"."pending_delete_at" is not null))
      and (("workshop_private_image_objects"."state" = 'deleted')
        = ("workshop_private_image_objects"."deleted_at" is not null)));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_delete_lease_shape" CHECK (("workshop_private_image_objects"."delete_lease_id" is null) = ("workshop_private_image_objects"."delete_lease_acquired_at" is null)
      and ("workshop_private_image_objects"."delete_lease_id" is null) = ("workshop_private_image_objects"."delete_lease_expires_at" is null)
      and ("workshop_private_image_objects"."delete_lease_id" is null
        or "workshop_private_image_objects"."state" = 'pending_delete')
      and ("workshop_private_image_objects"."delete_lease_expires_at" is null
        or "workshop_private_image_objects"."delete_lease_expires_at" > "workshop_private_image_objects"."delete_lease_acquired_at"));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_delete_attempt_shape" CHECK ("workshop_private_image_objects"."delete_attempt_count" >= 0
      and ("workshop_private_image_objects"."delete_lease_id" is null or "workshop_private_image_objects"."delete_attempt_count" > 0)
      and ("workshop_private_image_objects"."state" in ('pending_delete', 'deleted')
        or "workshop_private_image_objects"."delete_attempt_count" = 0)
      and ("workshop_private_image_objects"."state" <> 'deleted'
        or "workshop_private_image_objects"."delete_attempt_count" > 0)
      and ("workshop_private_image_objects"."delete_failure_code" is null or (
        "workshop_private_image_objects"."state" = 'pending_delete'
        and "workshop_private_image_objects"."delete_failure_code" ~ '^[A-Z][A-Z0-9_]{0,63}$'
      ))
      and (("workshop_private_image_objects"."state" = 'pending_delete')
        = ("workshop_private_image_objects"."delete_next_attempt_at" is not null)));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_quota_release_shape" CHECK (("workshop_private_image_objects"."quota_released_at" is not null)
      = ("workshop_private_image_objects"."state" = 'deleted'));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_timestamp_order" CHECK ("workshop_private_image_objects"."updated_at" >= "workshop_private_image_objects"."created_at"
      and ("workshop_private_image_objects"."unreferenced_at" is null or "workshop_private_image_objects"."unreferenced_at" >= "workshop_private_image_objects"."created_at")
      and ("workshop_private_image_objects"."pending_delete_at" is null
        or "workshop_private_image_objects"."pending_delete_at" >= coalesce("workshop_private_image_objects"."unreferenced_at", "workshop_private_image_objects"."created_at"))
      and ("workshop_private_image_objects"."delete_lease_acquired_at" is null
        or "workshop_private_image_objects"."delete_lease_acquired_at" >= "workshop_private_image_objects"."pending_delete_at")
      and ("workshop_private_image_objects"."delete_next_attempt_at" is null
        or "workshop_private_image_objects"."delete_next_attempt_at" >= "workshop_private_image_objects"."pending_delete_at")
      and ("workshop_private_image_objects"."delete_lease_acquired_at" is null
        or "workshop_private_image_objects"."delete_lease_acquired_at" >= "workshop_private_image_objects"."delete_next_attempt_at")
      and ("workshop_private_image_objects"."quota_released_at" is null
        or "workshop_private_image_objects"."quota_released_at" >= "workshop_private_image_objects"."created_at")
      and ("workshop_private_image_objects"."deleted_at" is null
        or "workshop_private_image_objects"."deleted_at" >= coalesce("workshop_private_image_objects"."pending_delete_at", "workshop_private_image_objects"."created_at")));--> statement-breakpoint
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
$function$;--> statement-breakpoint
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

	IF NEW.reserved_bytes > OLD.reserved_bytes THEN
		RAISE EXCEPTION 'Workshop image quota reservation cannot be restored'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.reserved_bytes IS DISTINCT FROM OLD.reserved_bytes
		AND NOT (
			OLD.state = 'reserved'
			AND OLD.reserved_bytes = peak_reservation_bytes
			AND NEW.reserved_bytes IN (normalized_reservation_bytes, 0)
			OR OLD.state = 'processing'
			AND OLD.reserved_bytes = normalized_reservation_bytes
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
	IF NEW.lease_id IS DISTINCT FROM OLD.lease_id
		AND NEW.lease_id IS NOT NULL
		AND NEW.attempt_count <= OLD.attempt_count THEN
		RAISE EXCEPTION 'Workshop image normalization lease requires a new attempt'
			USING ERRCODE = '23514';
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
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_private_image_reference_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	target_mutable_count integer;
BEGIN
	IF TG_OP = 'INSERT' THEN
		PERFORM 1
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

		SELECT object.mutable_reference_count
		INTO target_mutable_count
		FROM workshop_private_image_objects AS object
		WHERE object.private_object_id = NEW.private_object_id
			AND object.package_record_id = NEW.package_record_id
			AND object.state = 'active'
			AND object.quota_released_at IS NULL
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

	PERFORM 1
	FROM workshop_private_image_objects
	WHERE private_object_id = OLD.private_object_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private image object is missing during reference deletion'
			USING ERRCODE = '23514';
	END IF;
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
	RETURN OLD;
END;
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_submission_private_image_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	target_package_record_id uuid;
BEGIN
	IF TG_OP = 'INSERT' THEN
		SELECT submission.package_record_id
		INTO target_package_record_id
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

	PERFORM 1
	FROM workshop_private_image_objects
	WHERE private_object_id = OLD.private_object_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Submission private image object is missing during deletion'
			USING ERRCODE = '23514';
	END IF;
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
	RETURN OLD;
END;
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_unpublished_private_image_usage()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	PERFORM 1
	FROM workshop_private_image_objects
	WHERE private_object_id = NEW.private_object_id
		AND package_record_id = NEW.package_record_id
		AND state = 'active'
		AND quota_released_at IS NULL;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop allocated private image is not retained in its package'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_image_ready_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NEW.reserved_bytes <> 0
		OR NEW.quota_released_at IS NULL
		OR NEW.ready_at >= NEW.upload_deadline_at
		OR NOT EXISTS (
			SELECT 1
			FROM workshop_private_image_objects AS object
			WHERE object.source_upload_intent_id = NEW.upload_intent_id
				AND object.private_object_id = NEW.private_object_id
				AND object.owner_profile_id = NEW.owner_profile_id
				AND object.package_record_id IS NOT DISTINCT FROM NEW.package_record_id
				AND object.environment = NEW.environment
				AND object.state = 'active'
				AND object.reference_count = 0
				AND object.quota_released_at IS NULL
		) THEN
		RAISE EXCEPTION 'Workshop image ready state requires its active retained private object'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_private_image_activation_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM workshop_image_upload_intents AS intent
		JOIN workshop_private_image_objects AS object
			ON object.source_upload_intent_id = intent.upload_intent_id
		WHERE object.private_object_id = NEW.private_object_id
			AND object.owner_profile_id = intent.owner_profile_id
			AND object.package_record_id IS NOT DISTINCT FROM intent.package_record_id
			AND object.environment = intent.environment
			AND object.state = 'active'
			AND object.reference_count = 0
			AND object.quota_released_at IS NULL
			AND intent.state IN ('ready', 'attached')
			AND intent.reserved_bytes = 0
			AND intent.quota_released_at IS NOT NULL
	) THEN
		RAISE EXCEPTION 'Workshop private image activation and upload finalization must commit together'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;--> statement-breakpoint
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
		RAISE EXCEPTION 'Workshop private image plan requires a current normalization lease'
			USING ERRCODE = '23514';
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
$function$;--> statement-breakpoint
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
			AND pg_trigger_depth() > 1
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
	IF NEW.delete_attempt_count < OLD.delete_attempt_count THEN
		RAISE EXCEPTION 'Workshop private image delete attempt count cannot decrease'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.delete_next_attempt_at IS NOT NULL
		AND NEW.delete_next_attempt_at IS NOT NULL
		AND NEW.delete_next_attempt_at < OLD.delete_next_attempt_at THEN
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
	IF OLD.state = 'pending_delete' AND NEW.state = 'deleted' AND (
		OLD.delete_lease_id IS NULL
		OR OLD.delete_lease_expires_at < NEW.deleted_at
	) THEN
		RAISE EXCEPTION 'Workshop private image deletion requires a current delete lease'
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
$function$;--> statement-breakpoint
CREATE TRIGGER workshop_image_upload_intents_guard_update
BEFORE UPDATE ON workshop_image_upload_intents
FOR EACH ROW EXECUTE FUNCTION workshop_guard_image_upload_intent_update();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_image_upload_intents_ready_commit
AFTER UPDATE OF state ON workshop_image_upload_intents
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (OLD.state = 'processing'::workshop_image_upload_intent_state
	AND NEW.state = 'ready'::workshop_image_upload_intent_state)
EXECUTE FUNCTION workshop_validate_image_ready_commit();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_image_upload_intents_validate_usage_commit
AFTER INSERT OR DELETE OR UPDATE ON workshop_image_upload_intents
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_profile_usage_ledger_commit();--> statement-breakpoint
CREATE TRIGGER workshop_private_image_objects_guard_update
BEFORE UPDATE ON workshop_private_image_objects
FOR EACH ROW EXECUTE FUNCTION workshop_guard_private_image_object_update();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_private_images_activation_commit
AFTER UPDATE OF state ON workshop_private_image_objects
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (OLD.state = 'planned'::workshop_private_image_object_state
	AND NEW.state = 'active'::workshop_private_image_object_state)
EXECUTE FUNCTION workshop_validate_private_image_activation_commit();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_private_images_validate_usage_commit
AFTER INSERT OR UPDATE ON workshop_private_image_objects
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_profile_usage_ledger_commit();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_profile_usage_validate_unpublished_commit
AFTER INSERT OR DELETE OR UPDATE ON workshop_profile_usage
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION workshop_validate_profile_usage_ledger_commit();--> statement-breakpoint
CREATE TRIGGER workshop_unpublished_private_image_allocations_sync_usage
AFTER INSERT OR DELETE ON workshop_unpublished_private_image_allocations
FOR EACH ROW EXECUTE FUNCTION workshop_sync_unpublished_private_image_usage();--> statement-breakpoint
