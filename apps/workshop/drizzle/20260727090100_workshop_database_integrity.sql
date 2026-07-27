-- Final Workshop database functions and triggers, exported from the pre-launch reference catalog.
-- Keep this migration after the Drizzle-generated structural baseline.

CREATE OR REPLACE FUNCTION public.workshop_guard_blob_cleanup_batch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup batches are durable audit records'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.deleted_item_count IS DISTINCT FROM 0
			OR NEW.terminated_run_count IS DISTINCT FROM 0
			OR NEW.failure_envelope IS NOT NULL
			OR NEW.started_at IS NOT NULL
			OR NEW.finished_at IS NOT NULL
			OR (NEW.run_count = 0 AND NEW.status IS DISTINCT FROM 'pending')
			OR (NEW.run_count > 0 AND NEW.status IS DISTINCT FROM 'waiting_for_workflows') THEN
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
		OR NEW.source_publication_count IS DISTINCT FROM OLD.source_publication_count
		OR NEW.item_count IS DISTINCT FROM OLD.item_count
		OR NEW.run_count IS DISTINCT FROM OLD.run_count
		OR NEW.requested_at IS DISTINCT FROM OLD.requested_at
		OR NEW.updated_at < OLD.updated_at
		OR NEW.deleted_item_count < OLD.deleted_item_count
		OR NEW.terminated_run_count < OLD.terminated_run_count THEN
		RAISE EXCEPTION 'Workshop Blob cleanup batch identity and counters are monotonic'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'waiting_for_workflows'
		AND NEW.status IN ('waiting_for_workflows', 'pending') THEN
		NULL;
	ELSIF OLD.status = 'pending' AND NEW.status = 'running' THEN
		NULL;
	ELSIF OLD.status = 'running' AND NEW.status IN ('running', 'failed', 'succeeded') THEN
		NULL;
	ELSIF OLD.status = 'failed' AND NEW.status = 'running' THEN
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
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	batch_status workshop_blob_cleanup_status;
	destination_frozen boolean;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup items are durable audit records'
			USING ERRCODE = '23514';
	END IF;
	SELECT status INTO batch_status
	FROM workshop_blob_cleanup_batches
	WHERE cleanup_batch_id = NEW.cleanup_batch_id
	FOR SHARE;
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.attempt_count IS DISTINCT FROM 0
			OR NEW.failure_envelope IS NOT NULL
			OR NEW.deleted_at IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop Blob cleanup item must begin as an immutable pending handoff'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF batch_status IS DISTINCT FROM 'running' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup items require a running terminal-safe batch'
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
		OR NEW.updated_at < OLD.updated_at
		OR NEW.attempt_count < OLD.attempt_count THEN
		RAISE EXCEPTION 'Workshop Blob cleanup item source identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF destination_frozen THEN
		IF OLD.source_object_status IS DISTINCT FROM 'planned'
			OR OLD.status NOT IN ('pending', 'failed')
			OR NEW.status IS DISTINCT FROM OLD.status
			OR OLD.url IS NOT NULL
			OR OLD.download_url IS NOT NULL
			OR OLD.etag IS NOT NULL
			OR OLD.content_type IS NOT NULL
			OR NEW.url IS NULL
			OR NEW.download_url IS NULL
			OR NEW.etag IS NULL
			OR NEW.content_type IS NULL
			OR NEW.attempt_count IS DISTINCT FROM OLD.attempt_count
			OR NEW.failure_envelope IS DISTINCT FROM OLD.failure_envelope
			OR NEW.failure_hash IS DISTINCT FROM OLD.failure_hash
			OR NEW.next_attempt_at IS DISTINCT FROM OLD.next_attempt_at
			OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
			RAISE EXCEPTION 'Workshop Blob cleanup provider destination may be frozen exactly once'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.url IS DISTINCT FROM OLD.url
		OR NEW.download_url IS DISTINCT FROM OLD.download_url
		OR NEW.etag IS DISTINCT FROM OLD.etag
		OR NEW.content_type IS DISTINCT FROM OLD.content_type THEN
		RAISE EXCEPTION 'Workshop Blob cleanup provider destination is immutable once known'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status IN ('deleting', 'deleted') THEN
		IF NEW.attempt_count IS DISTINCT FROM OLD.attempt_count + 1 THEN
			RAISE EXCEPTION 'Workshop Blob cleanup attempt must advance exactly once'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'deleting' AND NEW.status IN ('failed', 'deleted') THEN
		IF NEW.attempt_count IS DISTINCT FROM OLD.attempt_count THEN
			RAISE EXCEPTION 'Workshop Blob cleanup terminal result preserves its attempt count'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'failed' AND NEW.status IN ('deleting', 'deleted') THEN
		IF NEW.attempt_count IS DISTINCT FROM OLD.attempt_count + 1 THEN
			RAISE EXCEPTION 'Workshop Blob cleanup retry must advance exactly once'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		RAISE EXCEPTION 'Invalid Workshop Blob cleanup item state transition'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.status = 'deleting' AND (
		NEW.etag IS NULL OR NEW.sha256 IS NULL OR NEW.byte_length IS NULL
	) THEN
		RAISE EXCEPTION 'Conditional Blob deletion requires complete hash, length, and ETag identity'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_blob_cleanup_run()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup Workflow runs are durable audit records'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'active' OR NEW.terminal_at IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop Blob cleanup Workflow run must begin active'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.cleanup_run_id IS DISTINCT FROM OLD.cleanup_run_id
		OR NEW.cleanup_batch_id IS DISTINCT FROM OLD.cleanup_batch_id
		OR NEW.source_release_publication_id IS DISTINCT FROM OLD.source_release_publication_id
		OR NEW.source_attempt_id IS DISTINCT FROM OLD.source_attempt_id
		OR NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
		OR NEW.registered_at IS DISTINCT FROM OLD.registered_at
		OR NEW.updated_at < OLD.updated_at
		OR OLD.status IS DISTINCT FROM 'active'
		OR NEW.status IS DISTINCT FROM 'terminal' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup Workflow terminal evidence is immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_blob_cleanup_source()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup source identities are immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_canonical_attempt_lease_expiry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF OLD.status = 'running'
		AND NEW.status = 'failed'
		AND NEW.failure_envelope #>> '{data,code}' = 'PUBLICATION_EXECUTION_LEASE_EXPIRED'
		AND (
			NEW.failure_envelope #>> '{data,classification}'
				IS DISTINCT FROM 'infrastructure'
			OR (NEW.failure_envelope #>> '{data,retryable}')::boolean
				IS DISTINCT FROM true
			OR NEW.failure_envelope #>> '{data,safeMessage}'
				IS DISTINCT FROM
					'The publication execution lease expired before completion'
		) THEN
		RAISE EXCEPTION 'Workshop expired attempt failure must be canonical'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_draft_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	content_changed boolean := NEW.content_envelope IS DISTINCT FROM OLD.content_envelope
		OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
		OR NEW.payload_bytes IS DISTINCT FROM OLD.payload_bytes;
BEGIN
	IF OLD.frozen_at IS NOT NULL THEN
		RAISE EXCEPTION 'Frozen Workshop drafts are immutable' USING ERRCODE = '23514';
	END IF;
	IF NEW.draft_id IS DISTINCT FROM OLD.draft_id
		OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
		OR NEW.created_by_profile_id IS DISTINCT FROM OLD.created_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop draft identity is immutable' USING ERRCODE = '23514';
	END IF;
	IF content_changed AND NEW.revision <> OLD.revision + 1 THEN
		RAISE EXCEPTION 'Draft content updates must increment revision exactly once' USING ERRCODE = '23514';
	END IF;
	IF NOT content_changed AND NEW.revision IS DISTINCT FROM OLD.revision THEN
		RAISE EXCEPTION 'Draft revision cannot change without content' USING ERRCODE = '23514';
	END IF;
	IF NOT content_changed AND (
		NEW.updated_by_profile_id IS DISTINCT FROM OLD.updated_by_profile_id
		OR NEW.updated_at IS DISTINCT FROM OLD.updated_at
	) THEN
		RAISE EXCEPTION 'Draft update metadata cannot change without content' USING ERRCODE = '23514';
	END IF;
	IF OLD.frozen_at IS NULL AND NEW.frozen_at IS NOT NULL AND content_changed THEN
		RAISE EXCEPTION 'Draft freezing and content mutation must be separate operations' USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_image_upload_intent_purpose_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF NEW.purpose IS DISTINCT FROM OLD.purpose THEN
    RAISE EXCEPTION 'Workshop image upload intent purpose is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_image_upload_intent_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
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
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_availability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.deleted_at IS NOT NULL
			OR NEW.deleted_by_profile_id IS NOT NULL
			OR NEW.availability_revision <> 0
			OR NEW.availability_updated_at IS DISTINCT FROM NEW.created_at THEN
			RAISE EXCEPTION 'Workshop package must start active at availability revision zero'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	IF (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN
		IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
			OR NEW.deleted_by_profile_id IS DISTINCT FROM OLD.deleted_by_profile_id
			OR NEW.availability_revision IS DISTINCT FROM OLD.availability_revision
			OR NEW.availability_updated_at IS DISTINCT FROM OLD.availability_updated_at THEN
			RAISE EXCEPTION 'Workshop package availability tuple is immutable without a state transition'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	IF NEW.availability_revision IS DISTINCT FROM OLD.availability_revision + 1
		OR NEW.availability_updated_at <= OLD.availability_updated_at
		OR NEW.updated_at IS DISTINCT FROM NEW.availability_updated_at
		OR (
			NEW.deleted_at IS NOT NULL
			AND (
				NEW.deleted_at IS DISTINCT FROM NEW.availability_updated_at
				OR NEW.deleted_by_profile_id IS NULL
			)
		)
		OR (
			NEW.deleted_at IS NULL
			AND NEW.deleted_by_profile_id IS NOT NULL
		) THEN
		RAISE EXCEPTION 'Invalid Workshop package availability transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.type IS DISTINCT FROM OLD.type
		OR NEW.slug IS DISTINCT FROM OLD.slug
		OR NEW.owner_profile_id IS DISTINCT FROM OLD.owner_profile_id
		OR NEW.publisher_id IS DISTINCT FROM OLD.publisher_id THEN
		RAISE EXCEPTION 'Workshop package identity is immutable' USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_identity_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF pg_trigger_depth() <= 1 THEN
		RAISE EXCEPTION 'Workshop package identities can only be deleted with their unpublished package root'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_publication_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	source_count integer;
	object_count integer;
	registry_object_count integer;
	run_count integer;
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
	SELECT count(*)::integer INTO run_count
	FROM workshop_publication_attempts AS attempt
	JOIN workshop_release_publications AS publication
		ON publication.release_publication_id = attempt.release_publication_id
	WHERE publication.package_record_id = OLD.package_record_id
		AND attempt.workflow_run_id IS NOT NULL;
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
		SELECT attempt.release_publication_id
		FROM workshop_publication_attempts AS attempt
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = attempt.release_publication_id
		WHERE publication.package_record_id = OLD.package_record_id
			AND attempt.workflow_run_id IS NOT NULL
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
		OR batch_row.run_count IS DISTINCT FROM run_count
		OR batch_row.deleted_item_count IS DISTINCT FROM 0
		OR batch_row.terminated_run_count IS DISTINCT FROM 0
		OR (run_count = 0 AND batch_row.status IS DISTINCT FROM 'pending')
		OR (run_count > 0 AND batch_row.status IS DISTINCT FROM 'waiting_for_workflows') THEN
		RAISE EXCEPTION 'Unpublished Workshop package deletion requires its complete cleanup handoff'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_release_publication_objects AS object
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = object.release_publication_id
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
				OR item.owner_package_id IS DISTINCT FROM object.package_id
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
		FROM workshop_publication_attempts AS attempt
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = attempt.release_publication_id
		LEFT JOIN workshop_blob_cleanup_runs AS run
			ON run.cleanup_batch_id = batch_row.cleanup_batch_id
			AND run.source_attempt_id = attempt.attempt_id
		WHERE publication.package_record_id = OLD.package_record_id
			AND attempt.workflow_run_id IS NOT NULL
			AND (
				run.cleanup_run_id IS NULL
				OR run.source_release_publication_id IS DISTINCT FROM attempt.release_publication_id
				OR run.workflow_run_id IS DISTINCT FROM attempt.workflow_run_id
				OR run.status IS DISTINCT FROM 'active'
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
CREATE OR REPLACE FUNCTION public.workshop_guard_package_release_availability()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop PackageRelease rows are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.yanked_at IS NOT NULL
			OR NEW.yanked_by_profile_id IS NOT NULL
			OR NEW.availability_revision <> 0 THEN
			RAISE EXCEPTION 'Workshop PackageRelease must start available'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF (
		to_jsonb(NEW) - ARRAY[
			'yanked_at', 'yanked_by_profile_id',
			'availability_revision', 'availability_updated_at'
		]::text[]
	) IS DISTINCT FROM (
		to_jsonb(OLD) - ARRAY[
			'yanked_at', 'yanked_by_profile_id',
			'availability_revision', 'availability_updated_at'
		]::text[]
	) THEN
		RAISE EXCEPTION 'Workshop PackageRelease facts are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF (NEW.yanked_at IS NULL) = (OLD.yanked_at IS NULL)
		OR NEW.availability_revision IS DISTINCT FROM OLD.availability_revision + 1
		OR NEW.availability_updated_at <= OLD.availability_updated_at
		OR (
			NEW.yanked_at IS NOT NULL
			AND NEW.yanked_at IS DISTINCT FROM NEW.availability_updated_at
		) THEN
		RAISE EXCEPTION 'Invalid Workshop PackageRelease availability transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_release_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	package_row record;
	publication_row record;
	attempt_row record;
	build_row record;
	artifact_row record;
	object_count integer;
	verified_count integer;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		RAISE EXCEPTION 'Workshop PackageRelease rows are immutable'
			USING ERRCODE = '23514';
	END IF;
	-- Global publication lock order: package -> publication -> attempt -> objects.
	SELECT deleted_at INTO package_row
	FROM workshop_packages
	WHERE package_record_id = NEW.package_record_id
		AND package_id = NEW.package_id
	FOR UPDATE;
	IF NOT FOUND OR package_row.deleted_at IS NOT NULL THEN
		RAISE EXCEPTION 'Workshop PackageRelease requires an active package root'
			USING ERRCODE = '23514';
	END IF;
	SELECT * INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR UPDATE;
	IF NOT FOUND
		OR publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.execution_schema_version IS DISTINCT FROM 2
		OR publication_row.planned_release_id IS DISTINCT FROM NEW.release_id
		OR publication_row.approval_decision_id IS DISTINCT FROM NEW.approval_decision_id
		OR publication_row.submission_id IS DISTINCT FROM NEW.submission_id
		OR publication_row.package_record_id IS DISTINCT FROM NEW.package_record_id
		OR publication_row.work_item_id IS DISTINCT FROM NEW.work_item_id
		OR publication_row.snapshot_id IS DISTINCT FROM NEW.snapshot_id
		OR publication_row.snapshot_hash IS DISTINCT FROM NEW.snapshot_hash
		OR publication_row.validation_run_id IS DISTINCT FROM NEW.validation_run_id
		OR publication_row.ruleset_version IS DISTINCT FROM NEW.ruleset_version
		OR publication_row.ruleset_manifest_hash IS DISTINCT FROM NEW.ruleset_manifest_hash
		OR publication_row.report_hash IS DISTINCT FROM NEW.report_hash
		OR publication_row.content_hash IS DISTINCT FROM NEW.content_hash
		OR publication_row.package_id IS DISTINCT FROM NEW.package_id
		OR publication_row.version IS DISTINCT FROM NEW.version
		OR publication_row.input_envelope IS DISTINCT FROM NEW.build_plan_envelope
		OR publication_row.input_hash IS DISTINCT FROM NEW.build_plan_hash THEN
		RAISE EXCEPTION 'Workshop PackageRelease does not match its frozen publication lineage'
			USING ERRCODE = '23514';
	END IF;
	SELECT * INTO attempt_row
	FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND attempt_id = publication_row.active_attempt_id
		AND workflow_run_id = publication_row.active_workflow_run_id
		AND generation = publication_row.lease_generation
	FOR UPDATE;
	IF NOT FOUND
		OR attempt_row.status IS DISTINCT FROM 'running'
		OR attempt_row.lease_expires_at <= statement_timestamp() THEN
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
		OR build_row.build_plan_hash IS DISTINCT FROM NEW.build_plan_hash
		OR build_row.build_profile_hash IS DISTINCT FROM NEW.build_profile_hash
		OR build_row.build_envelope IS DISTINCT FROM NEW.build_envelope
		OR build_row.build_hash IS DISTINCT FROM NEW.build_hash
		OR build_row.artifact_object_id IS DISTINCT FROM NEW.artifact_object_id
		OR build_row.build_envelope #> '{data,signedManifest,manifest}'
			IS DISTINCT FROM NEW.manifest_envelope
		OR build_row.build_envelope #>> '{data,signedManifest,sha256}'
			IS DISTINCT FROM NEW.manifest_hash
		OR (build_row.build_envelope #>> '{data,signedManifest,byteLength}')::bigint
			IS DISTINCT FROM NEW.manifest_byte_length
		OR build_row.build_envelope #>> '{data,signedManifest,signature,algorithm}'
			IS DISTINCT FROM NEW.signature_algorithm
		OR build_row.build_envelope #>> '{data,signedManifest,signature,keyId}'
			IS DISTINCT FROM NEW.signing_key_id
		OR build_row.build_envelope #>> '{data,signedManifest,signature,trustDomain}'
			IS DISTINCT FROM NEW.trust_domain
		OR build_row.build_envelope #>> '{data,artifact,sha256}'
			IS DISTINCT FROM NEW.artifact_sha256
		OR (build_row.build_envelope #>> '{data,artifact,byteLength}')::bigint
			IS DISTINCT FROM NEW.artifact_byte_length THEN
		RAISE EXCEPTION 'Workshop PackageRelease must preserve its durable hostile-reader build'
			USING ERRCODE = '23514';
	END IF;
	SELECT * INTO artifact_row
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id
		AND object_id = NEW.artifact_object_id;
	IF artifact_row.kind IS DISTINCT FROM 'artifact'
		OR artifact_row.status IS DISTINCT FROM 'verified'
		OR artifact_row.store_identity IS DISTINCT FROM NEW.artifact_store_identity
		OR artifact_row.pathname IS DISTINCT FROM NEW.artifact_pathname
		OR artifact_row.url IS DISTINCT FROM NEW.artifact_url
		OR artifact_row.download_url IS DISTINCT FROM NEW.artifact_download_url
		OR artifact_row.etag IS DISTINCT FROM NEW.artifact_etag
		OR artifact_row.sha256 IS DISTINCT FROM NEW.artifact_sha256
		OR artifact_row.byte_length IS DISTINCT FROM NEW.artifact_byte_length
		OR artifact_row.content_type IS DISTINCT FROM NEW.artifact_content_type THEN
		RAISE EXCEPTION 'Workshop PackageRelease artifact identity is not verified'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.base_release_id::text IS DISTINCT FROM
		publication_row.input_envelope #>> '{data,sourceLineage,baseReleaseId}'
		OR NEW.environment::text IS DISTINCT FROM
			publication_row.input_envelope #>> '{data,environment}'
		OR NEW.signing_key_id IS DISTINCT FROM
			publication_row.input_envelope #>> '{data,keyId}'
		OR NEW.trust_domain IS DISTINCT FROM
			publication_row.input_envelope #>> '{data,trustDomain}' THEN
		RAISE EXCEPTION 'Workshop PackageRelease output does not match its configured build plan'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_release_projection()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	release_publication_status workshop_release_publication_status;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		RAISE EXCEPTION 'Workshop PackageRelease projections are immutable'
			USING ERRCODE = '23514';
	END IF;
	SELECT publication.status INTO release_publication_status
	FROM workshop_package_releases AS release
	JOIN workshop_release_publications AS publication
		ON publication.release_publication_id = release.release_publication_id
	WHERE release.release_id = NEW.release_id
		AND release.package_record_id = NEW.package_record_id;
	IF release_publication_status IS DISTINCT FROM 'running' THEN
		RAISE EXCEPTION 'Workshop PackageRelease projections may only be inserted during finalization'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_release_registry_state()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	document_status workshop_registry_object_status;
	document_kind workshop_registry_object_kind;
	document_release_publication_id uuid;
	snapshot_status workshop_registry_snapshot_status;
	request_status workshop_registry_request_status;
	request_kind workshop_registry_request_kind;
	request_release_publication_id uuid;
	request_planned_release_id uuid;
	request_package_record_id uuid;
	request_source_envelope jsonb;
	release_package_id text;
	release_version text;
	release_artifact_sha256 text;
	release_yanked_at timestamptz;
	head_snapshot_id uuid;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop PackageRelease Registry state cannot be deleted'
			USING ERRCODE = '23514';
	END IF;
	SELECT status, kind, release_publication_id
	INTO document_status, document_kind, document_release_publication_id
	FROM workshop_registry_objects
	WHERE object_id = NEW.release_document_object_id
		AND planned_release_id = NEW.release_id
	FOR SHARE;
	IF document_status IS DISTINCT FROM 'verified'
		OR document_kind IS DISTINCT FROM 'release_document' THEN
		RAISE EXCEPTION 'Workshop PackageRelease Registry state requires a verified ReleaseDocument'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.first_visible_snapshot_id IS NOT NULL THEN
		SELECT snapshot.status, request.status, request.kind,
			request.release_publication_id, request.planned_release_id,
			request.package_record_id, request.source_envelope
		INTO snapshot_status, request_status, request_kind,
			request_release_publication_id, request_planned_release_id,
			request_package_record_id, request_source_envelope
		FROM workshop_registry_snapshots AS snapshot
		JOIN workshop_registry_publication_requests AS request
			ON request.request_id = snapshot.request_id
		WHERE snapshot.snapshot_id = NEW.first_visible_snapshot_id
			AND snapshot.generation = NEW.first_visible_generation
		FOR SHARE OF snapshot, request;
		IF snapshot_status IS DISTINCT FROM 'current' THEN
			RAISE EXCEPTION 'Workshop PackageRelease first visibility requires a current snapshot'
				USING ERRCODE = '23514';
		END IF;
		IF request_kind IS DISTINCT FROM 'release_published'
			OR request_status NOT IN ('running', 'succeeded')
			OR request_release_publication_id IS DISTINCT FROM document_release_publication_id
			OR request_planned_release_id IS DISTINCT FROM NEW.release_id
			OR request_package_record_id IS DISTINCT FROM NEW.package_record_id THEN
			RAISE EXCEPTION 'Workshop PackageRelease first visibility requires its release publication request'
				USING ERRCODE = '23514';
		END IF;
		SELECT snapshot_id INTO head_snapshot_id
		FROM workshop_registry_heads
		WHERE snapshot_id = NEW.first_visible_snapshot_id
			AND generation = NEW.first_visible_generation
		FOR SHARE;
		IF head_snapshot_id IS DISTINCT FROM NEW.first_visible_snapshot_id THEN
			RAISE EXCEPTION 'Workshop PackageRelease first visibility requires the current Registry head'
				USING ERRCODE = '23514';
		END IF;
		SELECT package_id, version, artifact_sha256, yanked_at
		INTO release_package_id, release_version, release_artifact_sha256,
			release_yanked_at
		FROM workshop_package_releases
		WHERE release_id = NEW.release_id
			AND package_record_id = NEW.package_record_id
		FOR SHARE;
		IF NOT FOUND
			OR request_source_envelope #>> '{data,package,packageId}'
				IS DISTINCT FROM release_package_id
			OR request_source_envelope #>> '{data,release,version}'
				IS DISTINCT FROM release_version
			OR request_source_envelope #>> '{data,release,artifact,sha256}'
				IS DISTINCT FROM release_artifact_sha256
			OR request_source_envelope #>> '{data,release,availability}'
				IS DISTINCT FROM 'available'
			OR release_yanked_at IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop PackageRelease first visibility source does not match persisted release facts'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF TG_OP = 'INSERT' THEN
		RETURN NEW;
	END IF;
	IF NEW.release_id IS DISTINCT FROM OLD.release_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.release_document_object_id IS DISTINCT FROM OLD.release_document_object_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR OLD.first_visible_snapshot_id IS NOT NULL
		OR NEW.first_visible_snapshot_id IS NULL
		OR NEW.updated_at <= OLD.updated_at THEN
		RAISE EXCEPTION 'Invalid Workshop PackageRelease Registry visibility transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_private_image_object_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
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
    RAISE EXCEPTION 'Workshop private image references own the reference count and mutable count'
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
    AND NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at
    AND NOT (
      pg_trigger_depth() > 1
      AND OLD.state = 'active'
      AND NEW.state = 'active'
      AND OLD.mutable_reference_count = 0
      AND NEW.mutable_reference_count > 0
      AND NEW.quota_released_at IS NULL
    ) THEN
    RAISE EXCEPTION 'Workshop private image quota release fact is immutable'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at
    AND NOT (
      (OLD.quota_released_at IS NULL
        AND NEW.quota_released_at IS NOT NULL
        AND OLD.state = 'active'
        AND NEW.state IN ('active', 'pending_delete')
        AND NEW.mutable_reference_count = 0
        AND (OLD.mutable_reference_count > 0 OR NEW.reference_count = 0))
      OR (pg_trigger_depth() > 1
        AND OLD.quota_released_at IS NOT NULL
        AND NEW.quota_released_at IS NULL
        AND OLD.state = 'active'
        AND NEW.state = 'active'
        AND OLD.mutable_reference_count = 0
        AND NEW.mutable_reference_count > 0)
    ) THEN
    RAISE EXCEPTION 'Workshop private image quota transition is not mutable-reference-owned'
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
    (OLD.state = 'planned' AND NEW.state IN ('planned', 'active', 'abandoning'))
    OR (OLD.state = 'active' AND NEW.state IN ('active', 'pending_delete'))
    OR (OLD.state = 'pending_delete' AND NEW.state IN ('pending_delete', 'deleted'))
    OR (OLD.state = 'abandoning' AND NEW.state IN ('abandoning', 'abandoned'))
    OR (OLD.state = 'deleted' AND NEW.state = 'deleted')
    OR (OLD.state = 'abandoned' AND NEW.state = 'abandoned')
  ) THEN
    RAISE EXCEPTION 'Invalid Workshop private image object state transition'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_private_image_reconciliation_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
  reconciliation_horizon timestamp with time zone :=
    OLD.pending_delete_at + interval '30 minutes';
  effective_horizon timestamp with time zone :=
    coalesce(OLD.reconcile_until_at, reconciliation_horizon);
BEGIN
  IF NEW.reconcile_until_at IS DISTINCT FROM OLD.reconcile_until_at AND NOT (
    OLD.state = 'abandoning'
    AND NEW.state = 'abandoned'
    AND OLD.reconcile_until_at IS NULL
    AND NEW.reconcile_until_at = reconciliation_horizon
  ) THEN
    RAISE EXCEPTION 'Workshop private image reconciliation horizon is immutable'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.state = 'abandoning'
    AND NEW.updated_at < reconciliation_horizon
    AND NEW.delete_next_attempt_at > reconciliation_horizon THEN
    RAISE EXCEPTION 'Workshop abandoning private image retry exceeds its reconciliation horizon'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.state = 'abandoning' AND NEW.state = 'abandoned' AND (
    NEW.reconcile_until_at IS NULL
    OR NEW.delete_lease_id IS NOT NULL
    OR NEW.delete_lease_acquired_at IS NOT NULL
    OR NEW.delete_lease_expires_at IS NOT NULL
    OR NEW.delete_failure_code IS NOT NULL
    OR (
      NEW.reconciled_at IS NULL
      AND (
        NEW.updated_at >= reconciliation_horizon
        OR NEW.delete_next_attempt_at IS NULL
        OR NEW.delete_next_attempt_at > reconciliation_horizon
      )
    )
    OR (
      NEW.reconciled_at IS NOT NULL
      AND (
        NEW.reconciled_at < reconciliation_horizon
        OR NEW.delete_next_attempt_at IS NOT NULL
      )
    )
  ) THEN
    RAISE EXCEPTION 'Workshop abandoned private image requires a bounded reconciliation schedule'
      USING ERRCODE = '23514';
  END IF;

  IF OLD.reconciled_at IS NOT NULL
    AND NEW.reconciled_at IS DISTINCT FROM OLD.reconciled_at THEN
    RAISE EXCEPTION 'Workshop private image reconciliation fact is immutable'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.reconciled_at IS DISTINCT FROM OLD.reconciled_at AND NOT (
    OLD.state IN ('abandoning', 'abandoned')
    AND NEW.state = 'abandoned'
    AND OLD.reconciled_at IS NULL
    AND NEW.reconciled_at IS NOT NULL
    AND OLD.delete_lease_id IS NOT NULL
    AND OLD.delete_lease_expires_at >= NEW.reconciled_at
    AND NEW.reconciled_at >= effective_horizon
    AND NEW.delete_lease_id IS NULL
    AND NEW.delete_lease_acquired_at IS NULL
    AND NEW.delete_lease_expires_at IS NULL
    AND NEW.delete_failure_code IS NULL
    AND NEW.delete_next_attempt_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Workshop private image reconciliation requires a current final lease'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_profile_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop publisher profile identity is permanent' USING ERRCODE = '23514';
	END IF;
	IF NEW.profile_id IS DISTINCT FROM OLD.profile_id
		OR NEW.publisher_id IS DISTINCT FROM OLD.publisher_id THEN
		RAISE EXCEPTION 'Workshop publisher identity is immutable' USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_profile_public_projection()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.public_display_name IS NULL THEN
			NEW.public_display_name := coalesce(
				workshop_try_public_display_name(NEW.last_known_display_name),
				workshop_try_public_display_name(NEW.last_known_username)
			);
		END IF;
		NEW.public_projection_changed_at := NEW.created_at;
		IF NEW.public_display_name IS NULL
			OR NEW.public_projection_revision <> 0 THEN
			RAISE EXCEPTION 'Workshop publisher public projection must start at revision zero'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	IF NEW.public_display_name IS NOT DISTINCT FROM OLD.public_display_name THEN
		IF NEW.public_projection_revision IS DISTINCT FROM OLD.public_projection_revision
			OR NEW.public_projection_changed_at
				IS DISTINCT FROM OLD.public_projection_changed_at THEN
			RAISE EXCEPTION 'Workshop publisher public projection is immutable without a name change'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	IF OLD.public_projection_revision = 9007199254740991
		OR NEW.public_projection_revision IS DISTINCT FROM OLD.public_projection_revision + 1
		OR NEW.public_projection_changed_at <= OLD.public_projection_changed_at
		OR NEW.updated_at < NEW.public_projection_changed_at THEN
		RAISE EXCEPTION 'Invalid Workshop publisher public projection transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_publication_attempt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	publication_row record;
	database_now timestamp with time zone;
	success_published_at timestamp with time zone;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages AS package
				JOIN workshop_release_publications AS publication
					ON publication.package_record_id = package.package_record_id
				WHERE publication.release_publication_id = OLD.release_publication_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop publication attempts can only be deleted with an unpublished package root'
			USING ERRCODE = '23514';
	END IF;
	database_now := statement_timestamp();
	SELECT status, execution_schema_version, lease_generation
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR SHARE;
	IF NOT FOUND OR publication_row.execution_schema_version IS DISTINCT FROM 2 THEN
		RAISE EXCEPTION 'Workshop publication attempts require a configured V2 build plan'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending'
			OR (NEW.reason = 'initial' AND publication_row.status IS DISTINCT FROM 'pending')
			OR (NEW.reason = 'manual_retry' AND publication_row.status NOT IN ('pending', 'failed'))
			OR (NEW.reason = 'manual_retry' AND NOT EXISTS (
				SELECT 1 FROM workshop_publication_attempts
				WHERE release_publication_id = NEW.release_publication_id
					AND status = 'failed'
			)) THEN
			RAISE EXCEPTION 'Workshop publication attempt reason does not match its frozen history'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	NEW.updated_at := database_now;
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.initiated_by_profile_id IS DISTINCT FROM OLD.initiated_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop publication attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'pending' THEN
		IF OLD.workflow_run_id IS NOT NULL
			OR NEW.workflow_run_id IS NULL
			OR NEW.generation IS NOT NULL
			OR NEW.lease_acquired_at IS NOT NULL
			OR NEW.lease_renewed_at IS NOT NULL
			OR NEW.lease_expires_at IS NOT NULL
			OR NEW.started_at IS NOT NULL
			OR NEW.finished_at IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop dispatcher may register its Workflow run exactly once before claim'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'pending' AND NEW.status = 'running' THEN
		IF NEW.generation IS DISTINCT FROM publication_row.lease_generation + 1
			OR (OLD.workflow_run_id IS NOT NULL
				AND NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id) THEN
			RAISE EXCEPTION 'Workshop attempt claim must preserve run identity and freeze the next generation'
				USING ERRCODE = '23514';
		END IF;
		NEW.lease_acquired_at := database_now;
		NEW.lease_renewed_at := database_now;
		NEW.lease_expires_at := database_now + interval '10 minutes';
		NEW.started_at := database_now;
		NEW.finished_at := NULL;
	ELSIF OLD.status = 'pending' AND NEW.status = 'failed' THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS NOT NULL
			OR (OLD.workflow_run_id IS NULL
				AND NEW.failure_envelope #>> '{data,classification}'
					NOT IN ('workflow_start', 'publication_terminated'))
			OR (OLD.workflow_run_id IS NULL
				AND NEW.failure_envelope #>> '{data,classification}'
					= 'publication_terminated'
				AND (
					NEW.failure_envelope #>> '{data,code}'
						IS DISTINCT FROM 'PUBLICATION_ATTEMPT_SUPERSEDED'
					OR (NEW.failure_envelope #>> '{data,retryable}')::boolean
						IS DISTINCT FROM false
					OR NEW.failure_envelope #>> '{data,safeMessage}'
						IS DISTINCT FROM
							'The unclaimed publication run was superseded by a manual retry'
				))
			OR (OLD.workflow_run_id IS NOT NULL
				AND NEW.failure_envelope #>> '{data,classification}'
					NOT IN (
						'configuration', 'source_integrity',
						'infrastructure', 'publication_terminated'
					)) THEN
			RAISE EXCEPTION 'An unclaimed Workshop attempt failure must preserve its registered run identity'
				USING ERRCODE = '23514';
		END IF;
		NEW.lease_acquired_at := NULL;
		NEW.lease_renewed_at := NULL;
		NEW.lease_expires_at := NULL;
		NEW.started_at := NULL;
		NEW.finished_at := database_now;
	ELSIF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS DISTINCT FROM OLD.generation
			OR NEW.lease_acquired_at IS DISTINCT FROM OLD.lease_acquired_at
			OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
			RAISE EXCEPTION 'Workshop attempt lease renewal cannot change its fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.lease_acquired_at := OLD.lease_acquired_at;
		NEW.lease_renewed_at := database_now;
		NEW.lease_expires_at := database_now + interval '10 minutes';
		NEW.started_at := OLD.started_at;
		NEW.finished_at := NULL;
	ELSIF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS DISTINCT FROM OLD.generation
			OR (NEW.status = 'succeeded' AND OLD.lease_expires_at <= database_now)
			OR (NEW.status = 'failed'
				AND NEW.failure_envelope #>> '{data,code}'
					IS DISTINCT FROM 'PUBLICATION_EXECUTION_LEASE_EXPIRED'
				AND OLD.lease_expires_at <= database_now)
			OR (NEW.status = 'failed'
				AND NEW.failure_envelope #>> '{data,code}'
					= 'PUBLICATION_EXECUTION_LEASE_EXPIRED'
				AND OLD.lease_expires_at > database_now)
			OR (NEW.status = 'failed'
				AND NEW.failure_envelope #>> '{data,code}'
					= 'PUBLICATION_ATTEMPT_SUPERSEDED') THEN
			RAISE EXCEPTION 'Workshop attempt completion cannot change its frozen fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.lease_acquired_at := OLD.lease_acquired_at;
		NEW.lease_renewed_at := OLD.lease_renewed_at;
		NEW.lease_expires_at := OLD.lease_expires_at;
		NEW.started_at := OLD.started_at;
		IF NEW.status = 'succeeded' THEN
			SELECT published_at INTO success_published_at
			FROM workshop_package_releases
			WHERE release_publication_id = NEW.release_publication_id;
			IF NOT FOUND
				OR success_published_at < OLD.started_at
				OR success_published_at > database_now THEN
				RAISE EXCEPTION 'Workshop successful attempt requires its frozen PackageRelease time'
					USING ERRCODE = '23514';
			END IF;
			NEW.finished_at := success_published_at;
		ELSE
			NEW.finished_at := database_now;
		END IF;
	ELSE
		RAISE EXCEPTION 'Invalid Workshop publication attempt state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_publication_build()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	publication_row record;
	artifact_row record;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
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
	SELECT status, active_attempt_id, active_workflow_run_id, lease_generation,
		lease_expires_at, planned_release_id, input_hash, object_plan_hash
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
		OR publication_row.active_workflow_run_id IS DISTINCT FROM NEW.workflow_run_id
		OR publication_row.lease_generation IS DISTINCT FROM NEW.generation
		OR publication_row.lease_expires_at <= statement_timestamp()
		OR publication_row.planned_release_id IS DISTINCT FROM NEW.planned_release_id
		OR publication_row.input_hash IS DISTINCT FROM NEW.build_plan_hash
		OR publication_row.object_plan_hash IS DISTINCT FROM NEW.object_inventory_hash
		OR artifact_row.kind IS DISTINCT FROM 'artifact'
		OR artifact_row.status IS DISTINCT FROM 'planned'
		OR artifact_row.sha256 IS NULL
		OR artifact_row.byte_length IS NULL
		OR artifact_row.sha256 IS DISTINCT FROM
			NEW.build_envelope #>> '{data,artifact,sha256}'
		OR artifact_row.byte_length IS DISTINCT FROM
			(NEW.build_envelope #>> '{data,artifact,byteLength}')::bigint
		OR artifact_row.build_plan_hash IS DISTINCT FROM NEW.build_plan_hash
		OR artifact_row.object_inventory_hash IS DISTINCT FROM NEW.object_inventory_hash THEN
		RAISE EXCEPTION 'Workshop publication build must freeze under its active artifact fence'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.build_envelope #>> '{data,buildId}' IS DISTINCT FROM NEW.build_id::text
		OR NEW.build_envelope #>> '{data,releasePublicationId}'
			IS DISTINCT FROM NEW.release_publication_id::text
		OR NEW.build_envelope #>> '{data,attemptId}' IS DISTINCT FROM NEW.attempt_id::text
		OR (NEW.build_envelope #>> '{data,generation}')::bigint
			IS DISTINCT FROM NEW.generation
		OR NEW.build_envelope #>> '{data,buildPlanHash}' IS DISTINCT FROM NEW.build_plan_hash
		OR NEW.build_envelope #>> '{data,buildProfileHash}' IS DISTINCT FROM NEW.build_profile_hash
		OR NEW.build_envelope #>> '{data,objectInventoryHash}'
			IS DISTINCT FROM NEW.object_inventory_hash
		OR NEW.build_envelope #>> '{data,artifactObjectId}'
			IS DISTINCT FROM NEW.artifact_object_id::text
		OR (NEW.build_envelope #>> '{data,builtAt}')::timestamp with time zone
			IS DISTINCT FROM NEW.built_at THEN
		RAISE EXCEPTION 'Workshop publication build envelope does not match its relational identity'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_head()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	snapshot_status workshop_registry_snapshot_status;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Registry head cannot be deleted'
			USING ERRCODE = '23514';
	END IF;
	SELECT status INTO snapshot_status
	FROM workshop_registry_snapshots
	WHERE snapshot_id = NEW.snapshot_id
	FOR SHARE;
	IF snapshot_status IS DISTINCT FROM 'current' THEN
		RAISE EXCEPTION 'Workshop Registry head requires a current snapshot'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.revision <> 0 THEN
			RAISE EXCEPTION 'Workshop Registry head must start at revision zero'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.trust_domain IS DISTINCT FROM OLD.trust_domain
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.revision IS DISTINCT FROM OLD.revision + 1
		OR NEW.updated_at <= OLD.updated_at THEN
		RAISE EXCEPTION 'Invalid Workshop Registry head CAS transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_object()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	release_package_record_id uuid;
	release_version text;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Registry object ledger is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.kind = 'release_document' THEN
		SELECT package_record_id, version
		INTO release_package_record_id, release_version
		FROM workshop_release_publications
		WHERE release_publication_id = NEW.release_publication_id
			AND planned_release_id = NEW.planned_release_id;
		IF NOT FOUND OR NEW.pathname IS DISTINCT FROM
			'packages/' || release_package_record_id::text || '/releases/'
			|| release_version || '/release-document.json' THEN
			RAISE EXCEPTION 'Workshop ReleaseDocument pathname does not match its planned release identity'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'planned' THEN
			RAISE EXCEPTION 'Workshop Registry objects must start planned'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF (
		to_jsonb(NEW) - ARRAY[
			'status', 'url', 'etag', 'written_at', 'verified_at', 'updated_at'
		]::text[]
	) IS DISTINCT FROM (
		to_jsonb(OLD) - ARRAY[
			'status', 'url', 'etag', 'written_at', 'verified_at', 'updated_at'
		]::text[]
	) THEN
		RAISE EXCEPTION 'Workshop Registry object identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.updated_at <= OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop Registry object transition requires a newer timestamp'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'planned' AND NEW.status = 'written' THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'written'
		AND NEW.status = 'verified'
		AND NEW.url IS NOT DISTINCT FROM OLD.url
		AND NEW.etag IS NOT DISTINCT FROM OLD.etag
		AND NEW.written_at IS NOT DISTINCT FROM OLD.written_at THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop Registry object transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_object_cleanup_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF OLD.kind <> 'release_document' OR NOT EXISTS (
		SELECT 1
		FROM workshop_registry_publication_requests AS request
		JOIN workshop_packages AS package
			ON package.package_record_id = request.package_record_id
		WHERE request.kind = 'release_published'
			AND request.status IN ('pending', 'failed')
			AND request.release_publication_id = OLD.release_publication_id
			AND request.planned_release_id = OLD.planned_release_id
			AND package.first_published_at IS NULL
			AND NOT EXISTS (
				SELECT 1 FROM workshop_registry_snapshots AS snapshot
				WHERE snapshot.request_id = request.request_id
					AND snapshot.status IN ('ready', 'current', 'superseded')
			)
		FOR UPDATE OF package
	) THEN
		RAISE EXCEPTION 'Workshop Registry published or in-progress object history is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NOT EXISTS (
		SELECT 1
		FROM workshop_blob_cleanup_items AS item
		JOIN workshop_blob_cleanup_batches AS batch
			ON batch.cleanup_batch_id = item.cleanup_batch_id
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = OLD.release_publication_id
			AND publication.planned_release_id = OLD.planned_release_id
		WHERE item.source_object_id = OLD.object_id
			AND item.source_release_publication_id = OLD.release_publication_id
			AND item.source_object_status = OLD.status::text::workshop_publication_object_status
			AND item.kind = 'registry_release_document'
			AND item.owner_package_record_id = publication.package_record_id
			AND item.owner_package_id = publication.package_id
			AND item.owner_version = publication.version
			AND batch.source_package_record_id = publication.package_record_id
			AND item.pathname = OLD.pathname
			AND item.sha256 = OLD.representation_sha256
			AND item.byte_length = OLD.representation_byte_length
			AND item.mime_type = 'application/json'
			AND (
				(OLD.status = 'planned'
					AND item.url IS NULL
					AND item.download_url IS NULL
					AND item.etag IS NULL
					AND item.content_type IS NULL)
				OR (OLD.status IN ('written', 'verified')
					AND item.url = OLD.url
					AND item.etag = OLD.etag
					AND item.content_type = 'application/json')
			)
	) THEN
		RAISE EXCEPTION 'Workshop Registry object requires a durable cleanup handoff'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_publication_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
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
			OR NEW.attempt_count <> 0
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
			'status', 'allocated_generation', 'attempt_count', 'claim_token',
			'claimed_by', 'lease_expires_at', 'failure_envelope', 'failure_hash',
			'completed_at', 'updated_at'
		]::text[]
	) IS DISTINCT FROM (
		to_jsonb(OLD) - ARRAY[
			'status', 'allocated_generation', 'attempt_count', 'claim_token',
			'claimed_by', 'lease_expires_at', 'failure_envelope', 'failure_hash',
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
		AND NEW.attempt_count = OLD.attempt_count + 1
		AND NEW.allocated_generation IS NOT NULL THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'running'
		AND NEW.status = 'running'
		AND NEW.attempt_count = OLD.attempt_count
		AND NEW.allocated_generation IS NOT DISTINCT FROM OLD.allocated_generation
		AND NEW.claim_token IS NOT DISTINCT FROM OLD.claim_token
		AND NEW.claimed_by IS NOT DISTINCT FROM OLD.claimed_by
		AND NEW.lease_expires_at > OLD.lease_expires_at THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'running'
		AND NEW.status = 'running'
		AND OLD.lease_expires_at <= statement_timestamp()
		AND NEW.attempt_count = OLD.attempt_count + 1
		AND NEW.allocated_generation IS NOT DISTINCT FROM OLD.allocated_generation
		AND NEW.claim_token IS DISTINCT FROM OLD.claim_token
		AND NEW.lease_expires_at > statement_timestamp() THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'running'
		AND NEW.status IN ('failed', 'succeeded')
		AND NEW.attempt_count = OLD.attempt_count
		AND NEW.allocated_generation IS NOT DISTINCT FROM OLD.allocated_generation THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop Registry publication request transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_request_cleanup_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF OLD.kind <> 'release_published'
		OR OLD.status NOT IN ('pending', 'failed')
		OR NOT EXISTS (
			SELECT 1 FROM workshop_packages AS package
			WHERE package.package_record_id = OLD.package_record_id
				AND package.first_published_at IS NULL
			FOR UPDATE
		)
		OR EXISTS (
			SELECT 1 FROM workshop_registry_snapshots AS snapshot
			WHERE snapshot.request_id = OLD.request_id
		)
		OR EXISTS (
			SELECT 1 FROM workshop_registry_objects AS object
			WHERE object.kind = 'release_document'
				AND object.release_publication_id = OLD.release_publication_id
				AND object.planned_release_id = OLD.planned_release_id
		) THEN
		RAISE EXCEPTION 'Workshop Registry publication request history is immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	index_status workshop_registry_object_status;
	index_kind workshop_registry_object_kind;
	request_environment workshop_blob_environment;
	request_trust_domain text;
	request_generation bigint;
	request_source_hash text;
	request_status workshop_registry_request_status;
	head_snapshot_id uuid;
	head_current_etag text;
	head_revision bigint;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Registry snapshot history is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'building' THEN
			RAISE EXCEPTION 'Workshop Registry snapshots must start building'
				USING ERRCODE = '23514';
		END IF;
		SELECT environment, trust_domain, allocated_generation, source_hash, status
		INTO request_environment, request_trust_domain, request_generation,
			request_source_hash, request_status
		FROM workshop_registry_publication_requests
		WHERE request_id = NEW.request_id
		FOR UPDATE;
		IF request_status IS DISTINCT FROM 'running'
			OR request_environment IS DISTINCT FROM NEW.environment
			OR request_trust_domain IS DISTINCT FROM NEW.trust_domain
			OR request_generation IS DISTINCT FROM NEW.generation
			OR request_source_hash IS DISTINCT FROM NEW.source_hash THEN
			RAISE EXCEPTION 'Workshop Registry snapshot does not match its publication request'
				USING ERRCODE = '23514';
		END IF;
		SELECT snapshot_id, current_etag, revision
		INTO head_snapshot_id, head_current_etag, head_revision
		FROM workshop_registry_heads
		WHERE trust_domain = NEW.trust_domain
		FOR SHARE;
		IF NOT FOUND THEN
			IF NEW.previous_snapshot_id IS NOT NULL
				OR NEW.expected_current_etag IS NOT NULL
				OR NEW.expected_head_revision IS NOT NULL THEN
				RAISE EXCEPTION 'Workshop Registry bootstrap snapshot must not claim prior head lineage'
					USING ERRCODE = '23514';
			END IF;
		ELSIF NEW.previous_snapshot_id IS DISTINCT FROM head_snapshot_id
			OR NEW.expected_current_etag IS DISTINCT FROM head_current_etag
			OR NEW.expected_head_revision IS DISTINCT FROM head_revision THEN
			RAISE EXCEPTION 'Workshop Registry snapshot does not match the claimed current head'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF (
		to_jsonb(NEW) - ARRAY[
			'status', 'descriptor_envelope', 'descriptor_hash',
			'signature_algorithm', 'signing_key_id', 'descriptor_created_at',
			'descriptor_expires_at', 'current_etag', 'objects_verified_at',
			'pointer_switched_at', 'published_at', 'superseded_at', 'failed_at',
			'failure_envelope', 'failure_hash', 'updated_at'
		]::text[]
	) IS DISTINCT FROM (
		to_jsonb(OLD) - ARRAY[
			'status', 'descriptor_envelope', 'descriptor_hash',
			'signature_algorithm', 'signing_key_id', 'descriptor_created_at',
			'descriptor_expires_at', 'current_etag', 'objects_verified_at',
			'pointer_switched_at', 'published_at', 'superseded_at', 'failed_at',
			'failure_envelope', 'failure_hash', 'updated_at'
		]::text[]
	) THEN
		RAISE EXCEPTION 'Workshop Registry snapshot identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.updated_at <= OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop Registry snapshot transition requires a newer timestamp'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'building' AND NEW.status = 'ready' THEN
		SELECT status, kind INTO index_status, index_kind
		FROM workshop_registry_objects
		WHERE object_id = NEW.index_object_id
		FOR SHARE;
		IF index_status IS DISTINCT FROM 'verified' OR index_kind IS DISTINCT FROM 'index' THEN
			RAISE EXCEPTION 'Workshop Registry snapshot requires a verified Index'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.descriptor_envelope ->> 'trustDomain' IS DISTINCT FROM NEW.trust_domain
			OR NEW.descriptor_envelope ->> 'generation' IS DISTINCT FROM NEW.generation::text
			OR NEW.descriptor_envelope ->> 'indexPath' IS DISTINCT FROM NEW.index_pathname
			OR NEW.descriptor_envelope ->> 'indexSha256' IS DISTINCT FROM NEW.index_sha256
			OR NEW.descriptor_envelope ->> 'indexByteLength'
				IS DISTINCT FROM NEW.index_byte_length::text
			OR (NEW.descriptor_envelope ->> 'createdAt')::timestamptz
				IS DISTINCT FROM NEW.descriptor_created_at
			OR (NEW.descriptor_envelope ->> 'expiresAt')::timestamptz
				IS DISTINCT FROM NEW.descriptor_expires_at
			OR NEW.descriptor_envelope #>> '{signature,algorithm}'
				IS DISTINCT FROM NEW.signature_algorithm
			OR NEW.descriptor_envelope #>> '{signature,keyId}'
				IS DISTINCT FROM NEW.signing_key_id THEN
			RAISE EXCEPTION 'Workshop Registry descriptor does not match snapshot identity'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status = 'ready' AND NEW.status = 'current' THEN
		IF (
			to_jsonb(NEW) - ARRAY[
				'status', 'current_etag', 'pointer_switched_at',
				'published_at', 'updated_at'
			]::text[]
		) IS DISTINCT FROM (
			to_jsonb(OLD) - ARRAY[
				'status', 'current_etag', 'pointer_switched_at',
				'published_at', 'updated_at'
			]::text[]
		) THEN
			RAISE EXCEPTION 'Workshop Registry current switch cannot rewrite verified descriptor facts'
				USING ERRCODE = '23514';
		END IF;
		SELECT snapshot_id, current_etag, revision
		INTO head_snapshot_id, head_current_etag, head_revision
		FROM workshop_registry_heads
		WHERE trust_domain = NEW.trust_domain
		FOR SHARE;
		IF NOT FOUND THEN
			IF NEW.previous_snapshot_id IS NOT NULL
				OR NEW.expected_current_etag IS NOT NULL
				OR NEW.expected_head_revision IS NOT NULL THEN
				RAISE EXCEPTION 'Workshop Registry current switch lost its bootstrap lineage'
					USING ERRCODE = '23514';
			END IF;
		ELSIF NEW.previous_snapshot_id IS DISTINCT FROM head_snapshot_id
			OR NEW.expected_current_etag IS DISTINCT FROM head_current_etag
			OR NEW.expected_head_revision IS DISTINCT FROM head_revision THEN
			RAISE EXCEPTION 'Workshop Registry current switch lost its head CAS lineage'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status = 'current' AND NEW.status = 'superseded' THEN
		IF (
			to_jsonb(NEW) - ARRAY['status', 'superseded_at', 'updated_at']::text[]
		) IS DISTINCT FROM (
			to_jsonb(OLD) - ARRAY['status', 'superseded_at', 'updated_at']::text[]
		) THEN
			RAISE EXCEPTION 'Workshop Registry supersession cannot rewrite current facts'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status = 'building' AND NEW.status = 'failed' THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'ready' AND NEW.status = 'failed' THEN
		IF (
			to_jsonb(NEW) - ARRAY[
				'status', 'failed_at', 'failure_envelope', 'failure_hash', 'updated_at'
			]::text[]
		) IS DISTINCT FROM (
			to_jsonb(OLD) - ARRAY[
				'status', 'failed_at', 'failure_envelope', 'failure_hash', 'updated_at'
			]::text[]
		) THEN
			RAISE EXCEPTION 'Workshop Registry failure cannot rewrite verified snapshot facts'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop Registry snapshot transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_snapshot_cleanup_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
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
CREATE OR REPLACE FUNCTION public.workshop_guard_release_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	planned_count integer;
	planned_status_count integer;
	asset_count integer;
	artifact_count integer;
	plan_hash_count integer;
	minimum_ordinal integer;
	maximum_ordinal integer;
	attempt_row record;
	database_now timestamp with time zone;
	legacy_side_effect_count integer;
	legacy_workflow_status workshop_work_item_status;
	legacy_base_release_id uuid;
	legacy_package_deleted_at timestamp with time zone;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop release publications can only be deleted with an unpublished package root'
			USING ERRCODE = '23514';
	END IF;
	database_now := statement_timestamp();
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.lease_generation IS DISTINCT FROM 0
			OR NEW.active_attempt_id IS NOT NULL
			OR NEW.object_plan_sealed_at IS NOT NULL THEN
			RAISE EXCEPTION 'A Workshop release publication must start as an unclaimed pending plan'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	NEW.updated_at := database_now;
	IF OLD.execution_schema_version IS NULL THEN
		IF NEW.execution_schema_version IS NULL THEN
			IF NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
				OR NEW.approval_decision_id IS DISTINCT FROM OLD.approval_decision_id
				OR NEW.decision_outcome IS DISTINCT FROM OLD.decision_outcome
				OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
				OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
				OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
				OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
				OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
				OR NEW.validation_run_id IS DISTINCT FROM OLD.validation_run_id
				OR NEW.ruleset_version IS DISTINCT FROM OLD.ruleset_version
				OR NEW.ruleset_manifest_hash IS DISTINCT FROM OLD.ruleset_manifest_hash
				OR NEW.report_hash IS DISTINCT FROM OLD.report_hash
				OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
				OR NEW.package_id IS DISTINCT FROM OLD.package_id
				OR NEW.version IS DISTINCT FROM OLD.version
				OR NEW.planned_release_id IS DISTINCT FROM OLD.planned_release_id
				OR NEW.input_envelope IS DISTINCT FROM OLD.input_envelope
				OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
				OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
				RAISE EXCEPTION 'Workshop release publication identity and frozen build plan are immutable'
					USING ERRCODE = '23514';
			END IF;
			RAISE EXCEPTION 'Legacy unconfigured Workshop publications cannot execute'
				USING ERRCODE = '23514';
		END IF;
		SELECT package.deleted_at, workflow.status, workflow.base_release_id,
			(
				(SELECT count(*) FROM workshop_publication_attempts
					WHERE release_publication_id = OLD.release_publication_id)
				+ (SELECT count(*) FROM workshop_release_publication_objects
					WHERE release_publication_id = OLD.release_publication_id)
				+ (SELECT count(*) FROM workshop_publication_builds
					WHERE release_publication_id = OLD.release_publication_id)
				+ (SELECT count(*) FROM workshop_package_releases
					WHERE release_publication_id = OLD.release_publication_id)
			)::integer
		INTO legacy_package_deleted_at, legacy_workflow_status,
			legacy_base_release_id, legacy_side_effect_count
		FROM workshop_packages AS package
		JOIN workshop_package_version_workflows AS workflow
			ON workflow.package_record_id = package.package_record_id
			AND workflow.work_item_id = OLD.work_item_id
		WHERE package.package_record_id = OLD.package_record_id
			AND package.package_id = OLD.package_id;
		IF NOT FOUND
			OR legacy_package_deleted_at IS NOT NULL
			OR legacy_workflow_status IS DISTINCT FROM 'approved'
			OR legacy_side_effect_count IS DISTINCT FROM 0
			OR OLD.status IS DISTINCT FROM 'pending'
			OR NEW.status IS DISTINCT FROM 'pending'
			OR OLD.planned_release_id IS NOT NULL
			OR NEW.planned_release_id IS NULL
			OR NEW.execution_schema_version IS DISTINCT FROM 2
			OR OLD.lease_generation IS DISTINCT FROM 0
			OR NEW.lease_generation IS DISTINCT FROM 0
			OR OLD.active_attempt_id IS NOT NULL
			OR NEW.active_attempt_id IS NOT NULL
			OR OLD.active_workflow_run_id IS NOT NULL
			OR NEW.active_workflow_run_id IS NOT NULL
			OR OLD.lease_acquired_at IS NOT NULL
			OR NEW.lease_acquired_at IS NOT NULL
			OR OLD.lease_renewed_at IS NOT NULL
			OR NEW.lease_renewed_at IS NOT NULL
			OR OLD.lease_expires_at IS NOT NULL
			OR NEW.lease_expires_at IS NOT NULL
			OR OLD.object_plan_count IS NOT NULL
			OR NEW.object_plan_count IS NOT NULL
			OR OLD.object_plan_hash IS NOT NULL
			OR NEW.object_plan_hash IS NOT NULL
			OR OLD.object_plan_sealed_at IS NOT NULL
			OR NEW.object_plan_sealed_at IS NOT NULL
			OR OLD.input_envelope ->> 'schemaVersion' IS DISTINCT FROM '1'
			OR NEW.input_envelope ->> 'schemaVersion' IS DISTINCT FROM '2'
			OR NEW.input_envelope #>> '{data,configuration}'
				IS DISTINCT FROM 'configured'
			OR NEW.input_envelope #>> '{data,plannedReleaseId}'
				IS DISTINCT FROM NEW.planned_release_id::text
			OR NEW.input_envelope #>> '{data,sourceLineage,baseReleaseId}'
				IS DISTINCT FROM legacy_base_release_id::text
			OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
			OR NEW.approval_decision_id IS DISTINCT FROM OLD.approval_decision_id
			OR NEW.decision_outcome IS DISTINCT FROM OLD.decision_outcome
			OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
			OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
			OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
			OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
			OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
			OR NEW.validation_run_id IS DISTINCT FROM OLD.validation_run_id
			OR NEW.ruleset_version IS DISTINCT FROM OLD.ruleset_version
			OR NEW.ruleset_manifest_hash IS DISTINCT FROM OLD.ruleset_manifest_hash
			OR NEW.report_hash IS DISTINCT FROM OLD.report_hash
			OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
			OR NEW.package_id IS DISTINCT FROM OLD.package_id
			OR NEW.version IS DISTINCT FROM OLD.version
			OR NEW.created_at IS DISTINCT FROM OLD.created_at
			OR NEW.updated_at < OLD.updated_at THEN
			RAISE EXCEPTION 'Legacy Workshop publication configuration must be one pending side-effect-free transition'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.approval_decision_id IS DISTINCT FROM OLD.approval_decision_id
		OR NEW.decision_outcome IS DISTINCT FROM OLD.decision_outcome
		OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
		OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
		OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
		OR NEW.validation_run_id IS DISTINCT FROM OLD.validation_run_id
		OR NEW.ruleset_version IS DISTINCT FROM OLD.ruleset_version
		OR NEW.ruleset_manifest_hash IS DISTINCT FROM OLD.ruleset_manifest_hash
		OR NEW.report_hash IS DISTINCT FROM OLD.report_hash
		OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
		OR NEW.package_id IS DISTINCT FROM OLD.package_id
		OR NEW.version IS DISTINCT FROM OLD.version
		OR NEW.planned_release_id IS DISTINCT FROM OLD.planned_release_id
		OR NEW.execution_schema_version IS DISTINCT FROM OLD.execution_schema_version
		OR NEW.input_envelope IS DISTINCT FROM OLD.input_envelope
		OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop release publication identity and frozen build plan are immutable'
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
			RAISE EXCEPTION 'Workshop publication object plan must seal its complete canonical ledger'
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
		SELECT status, workflow_run_id, generation, lease_acquired_at,
			lease_renewed_at, lease_expires_at
		INTO attempt_row
		FROM workshop_publication_attempts
		WHERE release_publication_id = NEW.release_publication_id
			AND attempt_id = NEW.active_attempt_id
			AND workflow_run_id = NEW.active_workflow_run_id
			AND generation = NEW.lease_generation
		FOR SHARE;
		IF NOT FOUND
			OR attempt_row.status IS DISTINCT FROM 'running'
			OR attempt_row.lease_expires_at <= database_now THEN
			RAISE EXCEPTION 'Workshop publication lease must bind its exact live running attempt'
				USING ERRCODE = '23514';
		END IF;
		NEW.lease_acquired_at := attempt_row.lease_acquired_at;
		NEW.lease_renewed_at := attempt_row.lease_renewed_at;
		NEW.lease_expires_at := attempt_row.lease_expires_at;
	ELSE
		NEW.active_attempt_id := NULL;
		NEW.active_workflow_run_id := NULL;
		NEW.lease_acquired_at := NULL;
		NEW.lease_renewed_at := NULL;
		NEW.lease_expires_at := NULL;
	END IF;
	IF OLD.status IN ('pending', 'failed') AND NEW.status = 'running' THEN
		IF NEW.lease_generation IS DISTINCT FROM OLD.lease_generation + 1 THEN
			RAISE EXCEPTION 'Workshop publication generation must advance exactly once when claimed'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.lease_generation IS DISTINCT FROM OLD.lease_generation
			OR NEW.active_attempt_id IS DISTINCT FROM OLD.active_attempt_id
			OR NEW.active_workflow_run_id IS DISTINCT FROM OLD.active_workflow_run_id
			OR NEW.lease_acquired_at IS DISTINCT FROM OLD.lease_acquired_at
			OR NEW.lease_renewed_at < OLD.lease_renewed_at
			OR NEW.lease_expires_at < OLD.lease_expires_at
			OR ((NEW.lease_renewed_at = OLD.lease_renewed_at)
				<> (NEW.lease_expires_at = OLD.lease_expires_at)) THEN
			RAISE EXCEPTION 'Workshop publication lease update cannot change its fence'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		IF NEW.lease_generation IS DISTINCT FROM OLD.lease_generation THEN
			RAISE EXCEPTION 'Workshop publication completion cannot change its generation'
				USING ERRCODE = '23514';
		END IF;
	ELSE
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
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	publication_row record;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			)
			AND NOT EXISTS (
				SELECT 1 FROM workshop_package_releases
				WHERE release_publication_id = OLD.release_publication_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop publication objects can only be deleted with an unpublished package root'
			USING ERRCODE = '23514';
	END IF;
	PERFORM 1 FROM workshop_packages
	WHERE package_record_id = NEW.package_record_id
		AND deleted_at IS NULL
	FOR SHARE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop publication object package is unavailable'
			USING ERRCODE = '23514';
	END IF;
	SELECT status, active_attempt_id, active_workflow_run_id, lease_generation,
		lease_expires_at, input_hash, object_plan_hash, object_plan_sealed_at
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
		AND package_record_id = NEW.package_record_id
		AND package_id = NEW.package_id
		AND version = NEW.version
	FOR SHARE;
	IF NOT FOUND
		OR publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM NEW.updated_by_attempt_id
		OR publication_row.active_workflow_run_id IS DISTINCT FROM NEW.updated_by_workflow_run_id
		OR publication_row.lease_generation IS DISTINCT FROM NEW.updated_by_generation
		OR publication_row.lease_expires_at <= statement_timestamp()
		OR publication_row.input_hash IS DISTINCT FROM NEW.build_plan_hash
		OR (publication_row.object_plan_hash IS NOT NULL
			AND publication_row.object_plan_hash IS DISTINCT FROM NEW.object_inventory_hash) THEN
		RAISE EXCEPTION 'Workshop publication object mutation lost its generation fence'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF publication_row.object_plan_sealed_at IS NOT NULL
			OR NEW.status IS DISTINCT FROM 'planned' THEN
			RAISE EXCEPTION 'Workshop publication objects must be planned before the inventory is sealed'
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
		OR NEW.package_id IS DISTINCT FROM OLD.package_id
		OR NEW.version IS DISTINCT FROM OLD.version
		OR NEW.kind IS DISTINCT FROM OLD.kind
		OR NEW.asset_id IS DISTINCT FROM OLD.asset_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.store IS DISTINCT FROM OLD.store
		OR NEW.store_identity IS DISTINCT FROM OLD.store_identity
		OR NEW.public_origin IS DISTINCT FROM OLD.public_origin
		OR NEW.pathname IS DISTINCT FROM OLD.pathname
		OR NEW.blob_id IS DISTINCT FROM OLD.blob_id
		OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
		OR NEW.width IS DISTINCT FROM OLD.width
		OR NEW.height IS DISTINCT FROM OLD.height
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop publication object plan identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'planned' AND NEW.status = 'planned' THEN
		IF OLD.kind IS DISTINCT FROM 'artifact'
			OR OLD.sha256 IS NOT NULL
			OR OLD.byte_length IS NOT NULL
			OR NEW.sha256 IS NULL
			OR NEW.byte_length IS NULL
			OR NEW.url IS NOT NULL
			OR NEW.written_at IS NOT NULL THEN
			RAISE EXCEPTION 'Only artifact content identity may be frozen while still planned'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'planned' AND NEW.status = 'written' THEN
		IF publication_row.object_plan_sealed_at IS NULL
			OR OLD.sha256 IS NULL
			OR OLD.byte_length IS NULL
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
			RAISE EXCEPTION 'Workshop object verification must preserve its exact written identity'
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
CREATE OR REPLACE FUNCTION public.workshop_guard_review_decision()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	submission_row record;
	package_type workshop_package_type;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop review decisions are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop review decisions are immutable'
			USING ERRCODE = '23514';
	END IF;
	SELECT submission.validation_run_id, submission.ruleset_version,
		submission.ruleset_manifest_hash, package.type
	INTO submission_row
	FROM workshop_submissions AS submission
	JOIN workshop_packages AS package
		ON package.package_record_id = submission.package_record_id
	WHERE submission.submission_id = NEW.submission_id
		AND submission.package_record_id = NEW.package_record_id
		AND submission.work_item_id = NEW.work_item_id
		AND submission.snapshot_id = NEW.snapshot_id
		AND submission.snapshot_hash = NEW.snapshot_hash
		AND submission.content_hash = NEW.content_hash
		AND submission.package_id = NEW.package_id
		AND submission.version = NEW.version
		AND submission.report_hash = NEW.report_hash
	FOR SHARE OF submission, package;
	IF NOT FOUND
		OR submission_row.validation_run_id IS DISTINCT FROM NEW.validation_run_id
		OR submission_row.ruleset_version IS DISTINCT FROM NEW.ruleset_version
		OR submission_row.ruleset_manifest_hash IS DISTINCT FROM NEW.ruleset_manifest_hash THEN
		RAISE EXCEPTION 'Workshop review decision does not bind its immutable submission'
			USING ERRCODE = '23514';
	END IF;
	package_type := submission_row.type;
	IF package_type = 'dlc' AND NEW.reviewer_effective_role IS DISTINCT FROM 'admin'
		OR package_type = 'mod'
			AND NEW.reviewer_effective_role NOT IN ('moderator', 'admin') THEN
		RAISE EXCEPTION 'Workshop reviewer role is invalid for the package type'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_review_feedback()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop review feedback is immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_role_grant_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop role grant history is immutable' USING ERRCODE = '23514';
	END IF;
	IF NEW.role_grant_id IS DISTINCT FROM OLD.role_grant_id
		OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
		OR NEW.role IS DISTINCT FROM OLD.role
		OR NEW.grant_source IS DISTINCT FROM OLD.grant_source
		OR NEW.granted_at IS DISTINCT FROM OLD.granted_at
		OR NEW.granted_by_profile_id IS DISTINCT FROM OLD.granted_by_profile_id THEN
		RAISE EXCEPTION 'Workshop role grant identity is immutable' USING ERRCODE = '23514';
	END IF;
	IF OLD.revoked_at IS NOT NULL THEN
		RAISE EXCEPTION 'Revoked Workshop role grants are immutable' USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_ruleset_member()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	parent_sealed_at timestamp with time zone;
BEGIN
	IF TG_OP <> 'INSERT' THEN
		RAISE EXCEPTION 'Workshop validation ruleset membership is immutable'
			USING ERRCODE = '23514';
	END IF;
	SELECT ruleset.sealed_at INTO parent_sealed_at
	FROM workshop_validation_rulesets AS ruleset
	WHERE ruleset.ruleset_version = NEW.ruleset_version
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop validation ruleset is missing'
			USING ERRCODE = '23503';
	END IF;
	IF parent_sealed_at IS NOT NULL THEN
		RAISE EXCEPTION 'Sealed Workshop validation rulesets are immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_snapshot_private_source()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	snapshot_row record;
	object_row record;
	source_value jsonb;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop validation snapshot sources are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop validation snapshot sources are immutable'
			USING ERRCODE = '23514';
	END IF;
	SELECT snapshot.content_envelope, snapshot.draft_id
	INTO snapshot_row
	FROM workshop_validation_snapshots AS snapshot
	WHERE snapshot.snapshot_id = NEW.snapshot_id
		AND snapshot.package_record_id = NEW.package_record_id
	FOR SHARE;
	IF NOT FOUND OR EXISTS (
		SELECT 1 FROM workshop_validation_runs AS run
		WHERE run.snapshot_id = NEW.snapshot_id
	) THEN
		RAISE EXCEPTION 'Workshop validation snapshot sources are already sealed'
			USING ERRCODE = '23514';
	END IF;
	source_value := snapshot_row.content_envelope #>
		ARRAY['data', 'assetSources', 'asset_' || NEW.asset_id::text];
	SELECT object.environment, object.blob_id, object.sha256, object.mime_type,
		object.normalizer_version, object.width, object.height, object.byte_length,
		object.state
	INTO object_row
	FROM workshop_private_image_objects AS object
	WHERE object.package_record_id = NEW.package_record_id
		AND object.private_object_id = NEW.private_object_id
		AND object.blob_id = NEW.blob_id
	FOR SHARE;
	IF NOT FOUND
		OR object_row.state IS DISTINCT FROM 'active'
		OR source_value IS NULL
		OR source_value ->> 'kind' IS DISTINCT FROM 'draft_private'
		OR source_value ->> 'privateObjectId'
			IS DISTINCT FROM NEW.private_object_id::text
		OR source_value ->> 'environment'
			IS DISTINCT FROM object_row.environment::text
		OR source_value ->> 'blobId' IS DISTINCT FROM object_row.blob_id
		OR source_value ->> 'sha256' IS DISTINCT FROM object_row.sha256
		OR source_value ->> 'mimeType' IS DISTINCT FROM object_row.mime_type
		OR source_value ->> 'normalizerVersion'
			IS DISTINCT FROM object_row.normalizer_version
		OR source_value ->> 'width' IS DISTINCT FROM object_row.width::text
		OR source_value ->> 'height' IS DISTINCT FROM object_row.height::text
		OR source_value ->> 'byteLength'
			IS DISTINCT FROM object_row.byte_length::text
		OR NOT EXISTS (
			SELECT 1
			FROM workshop_draft_private_image_references AS reference
			WHERE reference.draft_id = snapshot_row.draft_id
				AND reference.package_record_id = NEW.package_record_id
				AND reference.asset_id = NEW.asset_id
				AND reference.private_object_id = NEW.private_object_id
		) THEN
		RAISE EXCEPTION 'Workshop validation snapshot private source is not verified'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	snapshot_row record;
	run_row record;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop submissions are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop submissions are immutable'
			USING ERRCODE = '23514';
	END IF;

	SELECT snapshot.content_envelope, snapshot.source_draft_hash
	INTO snapshot_row
	FROM workshop_validation_snapshots AS snapshot
	WHERE snapshot.snapshot_id = NEW.snapshot_id
		AND snapshot.package_record_id = NEW.package_record_id
		AND snapshot.work_item_id = NEW.work_item_id
		AND snapshot.draft_id = NEW.draft_id
		AND snapshot.revision = NEW.revision
		AND snapshot.snapshot_hash = NEW.snapshot_hash
	FOR SHARE;
	SELECT run.status, run.error_count, run.report_hash,
		run.ruleset_manifest_hash, run.submission_candidate_envelope,
		run.submission_content_hash, run.submission_payload_bytes
	INTO run_row
	FROM workshop_validation_runs AS run
	WHERE run.validation_run_id = NEW.validation_run_id
		AND run.snapshot_id = NEW.snapshot_id
		AND run.package_record_id = NEW.package_record_id
		AND run.work_item_id = NEW.work_item_id
		AND run.draft_id = NEW.draft_id
		AND run.revision = NEW.revision
		AND run.snapshot_hash = NEW.snapshot_hash
		AND run.ruleset_version = NEW.ruleset_version
		AND run.ruleset_manifest_hash = NEW.ruleset_manifest_hash
		AND run.report_hash = NEW.report_hash
	FOR SHARE;
	IF snapshot_row IS NULL
		OR run_row IS NULL
		OR run_row.status IS DISTINCT FROM 'completed'
		OR run_row.error_count IS DISTINCT FROM 0
		OR NEW.package_id
			IS DISTINCT FROM snapshot_row.content_envelope #>> '{data,packageId}'
		OR NEW.version
			IS DISTINCT FROM snapshot_row.content_envelope #>> '{data,draft,data,version}'
		OR NEW.content_envelope
			IS DISTINCT FROM run_row.submission_candidate_envelope
		OR NEW.content_hash IS DISTINCT FROM run_row.submission_content_hash
		OR NEW.payload_bytes IS DISTINCT FROM run_row.submission_payload_bytes THEN
		RAISE EXCEPTION 'Workshop submission does not bind a passing validated snapshot'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_submission_private_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'DELETE'
		AND pg_trigger_depth() > 1
		AND NOT EXISTS (
			SELECT 1 FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop submission private image references are immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_submission_review_claim()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	current_work_item_id uuid;
	current_snapshot_id uuid;
	current_status workshop_work_item_status;
BEGIN
	SELECT submission.work_item_id, submission.snapshot_id, workflow.status
	INTO current_work_item_id, current_snapshot_id, current_status
	FROM workshop_submissions AS submission
	JOIN workshop_package_version_workflows AS workflow
		ON workflow.work_item_id = submission.work_item_id
		AND workflow.package_record_id = submission.package_record_id
	WHERE submission.submission_id = NEW.submission_id
		AND submission.package_record_id = NEW.package_record_id
		AND submission.snapshot_hash = NEW.snapshot_hash
		AND submission.package_id = NEW.package_id
		AND submission.version = NEW.version
	FOR SHARE OF submission, workflow;
	IF NOT FOUND
		OR current_work_item_id IS DISTINCT FROM NEW.work_item_id
		OR current_snapshot_id IS DISTINCT FROM NEW.snapshot_id
		OR current_status IS DISTINCT FROM 'awaiting_review' THEN
		RAISE EXCEPTION 'Workshop review claim does not bind an awaiting submission'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.claimed_at < statement_timestamp() - interval '1 second'
		OR NEW.claimed_at > statement_timestamp() + interval '1 second'
		OR NEW.updated_at IS DISTINCT FROM NEW.claimed_at THEN
		RAISE EXCEPTION 'Workshop review claim must use the database clock'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.claim_generation IS DISTINCT FROM 1 THEN
			RAISE EXCEPTION 'Workshop review claim generation must start at one'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.claim_id IS NOT DISTINCT FROM OLD.claim_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
		OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
		OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
		OR NEW.package_id IS DISTINCT FROM OLD.package_id
		OR NEW.version IS DISTINCT FROM OLD.version
		OR NEW.claim_generation IS DISTINCT FROM OLD.claim_generation + 1 THEN
		RAISE EXCEPTION 'Workshop review claim identity, token, or generation is invalid'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.claimed_by_profile_id IS DISTINCT FROM NEW.claimed_by_profile_id
		AND OLD.expires_at > statement_timestamp() THEN
		RAISE EXCEPTION 'Active Workshop review claims can only be renewed by their reviewer'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_upload_retention_policy()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.retention_policy_version <> 2 THEN
    RAISE EXCEPTION 'New Workshop image uploads require the current retention policy'
      USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE'
    AND NEW.retention_policy_version IS DISTINCT FROM OLD.retention_policy_version THEN
    RAISE EXCEPTION 'Workshop image upload retention policy is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_rule()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	RAISE EXCEPTION 'Workshop validation rule identities are immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_ruleset()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	descriptor_rules jsonb;
	member_count integer;
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.sealed_at IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop validation rulesets must be assembled before sealing'
				USING ERRCODE = '23514';
		END IF;
		IF NOT ((
			jsonb_typeof(NEW.descriptor_envelope) = 'object'
			AND NEW.descriptor_envelope ?& ARRAY['schemaVersion', 'data']
			AND NEW.descriptor_envelope -> 'schemaVersion' = '1'::jsonb
			AND jsonb_typeof(NEW.descriptor_envelope -> 'data') = 'object'
			AND (NEW.descriptor_envelope -> 'data')
				?& ARRAY['rulesetVersion', 'manifestHash', 'rules']
			AND jsonb_typeof(NEW.descriptor_envelope #> '{data,rulesetVersion}') = 'string'
			AND NEW.descriptor_envelope #>> '{data,rulesetVersion}' = NEW.ruleset_version
			AND jsonb_typeof(NEW.descriptor_envelope #> '{data,manifestHash}') = 'string'
			AND NEW.descriptor_envelope #>> '{data,manifestHash}' = NEW.manifest_hash
			AND jsonb_typeof(NEW.descriptor_envelope #> '{data,rules}') = 'array'
			AND jsonb_array_length(NEW.descriptor_envelope #> '{data,rules}') > 0
		) IS TRUE) THEN
			RAISE EXCEPTION 'Workshop validation ruleset descriptor does not match its identity'
				USING ERRCODE = '23514';
		END IF;

		descriptor_rules := NEW.descriptor_envelope #> '{data,rules}';
		IF EXISTS (
			SELECT 1
			FROM jsonb_array_elements(descriptor_rules) WITH ORDINALITY AS item(value, position)
			WHERE CASE
				WHEN jsonb_typeof(item.value) IS DISTINCT FROM 'object' THEN TRUE
				ELSE NOT ((
					item.value ?& ARRAY[
						'ordinal', 'ruleId', 'ruleVersion', 'definitionHash', 'severity', 'target'
					]
					AND item.value - ARRAY[
						'ordinal', 'ruleId', 'ruleVersion', 'definitionHash', 'severity', 'target'
					] = '{}'::jsonb
					AND jsonb_typeof(item.value -> 'ordinal') = 'number'
					AND item.value ->> 'ordinal' ~ '^(0|[1-9][0-9]*)$'
					AND (item.value ->> 'ordinal')::numeric = item.position - 1
					AND jsonb_typeof(item.value -> 'ruleId') = 'string'
					AND char_length(item.value ->> 'ruleId') BETWEEN 1 AND 128
					AND item.value ->> 'ruleId'
						~ '^[a-z][a-z0-9]*([._-][a-z0-9]+)*$'
					AND jsonb_typeof(item.value -> 'ruleVersion') = 'string'
					AND char_length(item.value ->> 'ruleVersion') BETWEEN 1 AND 64
					AND item.value ->> 'ruleVersion' ~ '^[a-z0-9][a-z0-9._-]*$'
					AND jsonb_typeof(item.value -> 'definitionHash') = 'string'
					AND item.value ->> 'definitionHash' ~ '^[0-9a-f]{64}$'
					AND jsonb_typeof(item.value -> 'severity') = 'string'
					AND item.value ->> 'severity' IN ('error', 'warning', 'info')
					AND jsonb_typeof(item.value -> 'target') = 'string'
					AND item.value ->> 'target' IN (
						'snapshot', 'package', 'version', 'entries',
						'relations', 'resources', 'archive'
					)
				) IS TRUE)
			END
		) THEN
			RAISE EXCEPTION 'Workshop validation ruleset descriptor contains an invalid rule identity'
				USING ERRCODE = '23514';
		END IF;
		IF (
			SELECT count(*) <> count(DISTINCT item.value ->> 'ruleId')
			FROM jsonb_array_elements(descriptor_rules) AS item(value)
		) THEN
			RAISE EXCEPTION 'Workshop validation ruleset descriptor repeats a rule identity'
				USING ERRCODE = '23514';
		END IF;
		IF EXISTS (
			SELECT 1
			FROM jsonb_array_elements(descriptor_rules) AS item(value)
			LEFT JOIN workshop_validation_rules AS rule
				ON rule.rule_id = item.value ->> 'ruleId'
				AND rule.rule_version = item.value ->> 'ruleVersion'
				AND rule.definition_hash = item.value ->> 'definitionHash'
			WHERE rule.rule_id IS NULL
		) THEN
			RAISE EXCEPTION 'Workshop validation ruleset descriptor references an unknown rule identity'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop validation rulesets are permanent'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.sealed_at IS NOT NULL
		OR NEW.ruleset_version IS DISTINCT FROM OLD.ruleset_version
		OR NEW.manifest_hash IS DISTINCT FROM OLD.manifest_hash
		OR NEW.descriptor_envelope IS DISTINCT FROM OLD.descriptor_envelope
		OR NEW.registered_at IS DISTINCT FROM OLD.registered_at
		OR NEW.sealed_at IS NULL THEN
		RAISE EXCEPTION 'Workshop validation ruleset identity is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF NEW.descriptor_envelope ->> 'schemaVersion' IS DISTINCT FROM '1'
		OR NEW.descriptor_envelope #>> '{data,rulesetVersion}'
			IS DISTINCT FROM NEW.ruleset_version
		OR NEW.descriptor_envelope #>> '{data,manifestHash}'
			IS DISTINCT FROM NEW.manifest_hash
		OR jsonb_typeof(NEW.descriptor_envelope #> '{data,rules}')
			IS DISTINCT FROM 'array' THEN
		RAISE EXCEPTION 'Workshop validation ruleset descriptor does not match its identity'
			USING ERRCODE = '23514';
	END IF;
	descriptor_rules := NEW.descriptor_envelope #> '{data,rules}';
	SELECT count(*)::integer INTO member_count
	FROM workshop_validation_ruleset_rules AS member
	WHERE member.ruleset_version = NEW.ruleset_version;
	IF member_count = 0 OR member_count <> jsonb_array_length(descriptor_rules) THEN
		RAISE EXCEPTION 'Workshop validation ruleset descriptor membership is incomplete'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM jsonb_array_elements(descriptor_rules) WITH ORDINALITY AS item(value, position)
		LEFT JOIN workshop_validation_ruleset_rules AS member
			ON member.ruleset_version = NEW.ruleset_version
			AND member.ordinal = item.position - 1
			AND member.rule_id = item.value ->> 'ruleId'
			AND member.rule_version = item.value ->> 'ruleVersion'
			AND member.severity::text = item.value ->> 'severity'
			AND member.target = item.value ->> 'target'
		LEFT JOIN workshop_validation_rules AS rule
			ON rule.rule_id = member.rule_id
			AND rule.rule_version = member.rule_version
			AND rule.definition_hash = item.value ->> 'definitionHash'
		WHERE jsonb_typeof(item.value) IS DISTINCT FROM 'object'
			OR (item.value ->> 'ordinal')::integer IS DISTINCT FROM item.position - 1
			OR member.ruleset_version IS NULL
			OR rule.rule_id IS NULL
	) THEN
		RAISE EXCEPTION 'Workshop validation ruleset descriptor and rows disagree'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_run()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	source_draft_hash text;
	source_catalog_hash text;
	source_snapshot jsonb;
	finding_counts record;
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.status <> 'queued'
			OR NEW.claim_token IS NOT NULL
			OR NEW.claim_generation <> 0
			OR NEW.attempt_count <> 0
			OR NEW.report_envelope IS NOT NULL
			OR NEW.submission_candidate_envelope IS NOT NULL
			OR NEW.submission_content_hash IS NOT NULL
			OR NEW.submission_payload_bytes IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop validation runs must start queued'
				USING ERRCODE = '23514';
		END IF;
		PERFORM 1
		FROM workshop_validation_rulesets AS ruleset
		WHERE ruleset.ruleset_version = NEW.ruleset_version
			AND ruleset.manifest_hash = NEW.ruleset_manifest_hash
			AND ruleset.sealed_at IS NOT NULL
		FOR SHARE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop validation runs require a sealed code ruleset'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop validation run history is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF NEW.validation_run_id IS DISTINCT FROM OLD.validation_run_id
		OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
		OR NEW.draft_id IS DISTINCT FROM OLD.draft_id
		OR NEW.revision IS DISTINCT FROM OLD.revision
		OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
		OR NEW.ruleset_version IS DISTINCT FROM OLD.ruleset_version
		OR NEW.ruleset_manifest_hash IS DISTINCT FROM OLD.ruleset_manifest_hash
		OR NEW.created_by_profile_id IS DISTINCT FROM OLD.created_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.started_at IS DISTINCT FROM coalesce(OLD.started_at, NEW.started_at)
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop validation run identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status IN ('completed', 'failed') THEN
		RAISE EXCEPTION 'Terminal Workshop validation runs are immutable'
			USING ERRCODE = '23514';
	END IF;

	IF OLD.status = 'queued' AND NEW.status = 'running' THEN
		IF NEW.claim_token IS NULL
			OR NEW.claim_generation <> 1
			OR NEW.attempt_count <> 1
			OR NEW.claim_acquired_at IS DISTINCT FROM statement_timestamp()
			OR NEW.claim_expires_at
				IS DISTINCT FROM statement_timestamp() + interval '45 seconds'
			OR NEW.started_at IS DISTINCT FROM statement_timestamp()
			OR NEW.completed_at IS NOT NULL
			OR NEW.report_envelope IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop validation run claim is invalid'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	IF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.report_envelope IS NOT NULL
			OR NEW.completed_at IS NOT NULL
			OR NEW.submission_candidate_envelope IS NOT NULL
			OR NEW.submission_content_hash IS NOT NULL
			OR NEW.submission_payload_bytes IS NOT NULL THEN
			RAISE EXCEPTION 'Running Workshop validation runs cannot have a result'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.claim_token = OLD.claim_token
			AND NEW.claim_generation = OLD.claim_generation
			AND NEW.attempt_count = OLD.attempt_count
			AND OLD.claim_expires_at > statement_timestamp()
			AND NEW.claim_acquired_at = statement_timestamp()
			AND NEW.claim_expires_at = statement_timestamp() + interval '45 seconds'
			AND NEW.claim_expires_at > OLD.claim_expires_at THEN
			RETURN NEW;
		END IF;
		IF OLD.claim_expires_at <= statement_timestamp()
			AND NEW.claim_token IS DISTINCT FROM OLD.claim_token
			AND NEW.claim_generation = OLD.claim_generation + 1
			AND NEW.attempt_count = OLD.attempt_count + 1
			AND NEW.claim_acquired_at = statement_timestamp()
			AND NEW.claim_expires_at = statement_timestamp() + interval '45 seconds' THEN
			RETURN NEW;
		END IF;
		RAISE EXCEPTION 'Workshop validation run claim fence is invalid'
			USING ERRCODE = '23514';
	END IF;

	IF OLD.status = 'running' AND NEW.status IN ('completed', 'failed') THEN
		IF OLD.claim_expires_at <= statement_timestamp()
			OR NEW.claim_token IS DISTINCT FROM OLD.claim_token
			OR NEW.claim_generation <> OLD.claim_generation
			OR NEW.attempt_count <> OLD.attempt_count
			OR NEW.claim_acquired_at IS DISTINCT FROM OLD.claim_acquired_at
			OR NEW.claim_expires_at IS NOT NULL
			OR NEW.completed_at IS NULL
			OR NEW.report_envelope IS NULL
			OR NEW.report_hash IS NULL THEN
			RAISE EXCEPTION 'Workshop validation run finalization lost its claim fence'
				USING ERRCODE = '23514';
		END IF;
		SELECT snapshot.source_draft_hash,
			snapshot.content_envelope #>> '{data,catalogHash}',
			snapshot.content_envelope
		INTO source_draft_hash, source_catalog_hash, source_snapshot
		FROM workshop_validation_snapshots AS snapshot
		WHERE snapshot.snapshot_id = NEW.snapshot_id;
		IF NEW.report_envelope ->> 'schemaVersion' IS DISTINCT FROM '1'
			OR NEW.report_envelope #>> '{data,validationRunId}'
				IS DISTINCT FROM NEW.validation_run_id::text
			OR NEW.report_envelope #>> '{data,snapshotId}'
				IS DISTINCT FROM NEW.snapshot_id::text
			OR NEW.report_envelope #>> '{data,draftId}'
				IS DISTINCT FROM NEW.draft_id::text
			OR NEW.report_envelope #>> '{data,revision}'
				IS DISTINCT FROM NEW.revision::text
			OR NEW.report_envelope #>> '{data,sourceDraftHash}'
				IS DISTINCT FROM source_draft_hash
			OR NEW.report_envelope #>> '{data,snapshotHash}'
				IS DISTINCT FROM NEW.snapshot_hash
			OR NEW.report_envelope #>> '{data,catalogHash}'
				IS DISTINCT FROM source_catalog_hash
			OR NEW.report_envelope #>> '{data,rulesetVersion}'
				IS DISTINCT FROM NEW.ruleset_version
			OR NEW.report_envelope #>> '{data,rulesetManifestHash}'
				IS DISTINCT FROM NEW.ruleset_manifest_hash
			OR NEW.report_envelope #>> '{data,status}'
				IS DISTINCT FROM NEW.status::text THEN
			RAISE EXCEPTION 'Workshop validation report identity does not match its run'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.status = 'failed' THEN
			IF NEW.error_count IS NOT NULL
				OR NEW.warning_count IS NOT NULL
				OR NEW.info_count IS NOT NULL
				OR NEW.submission_candidate_envelope IS NOT NULL
				OR NEW.submission_content_hash IS NOT NULL
				OR NEW.submission_payload_bytes IS NOT NULL
				OR jsonb_typeof(NEW.report_envelope #> '{data,failure}')
					IS DISTINCT FROM 'object' THEN
				RAISE EXCEPTION 'Failed Workshop validation reports require an infrastructure failure'
					USING ERRCODE = '23514';
			END IF;
			RETURN NEW;
		END IF;
		IF jsonb_typeof(NEW.report_envelope #> '{data,findings}')
				IS DISTINCT FROM 'array'
			OR jsonb_array_length(NEW.report_envelope #> '{data,findings}') > 4096 THEN
			RAISE EXCEPTION 'Completed Workshop validation findings are invalid'
				USING ERRCODE = '23514';
		END IF;
		SELECT
			count(*) FILTER (WHERE finding.value ->> 'severity' = 'error')::integer AS errors,
			count(*) FILTER (WHERE finding.value ->> 'severity' = 'warning')::integer AS warnings,
			count(*) FILTER (WHERE finding.value ->> 'severity' = 'info')::integer AS infos
		INTO finding_counts
		FROM jsonb_array_elements(NEW.report_envelope #> '{data,findings}') AS finding(value);
		IF NEW.error_count <> finding_counts.errors
			OR NEW.warning_count <> finding_counts.warnings
			OR NEW.info_count <> finding_counts.infos
			OR NEW.report_envelope #>> '{data,summary,errorCount}'
				IS DISTINCT FROM NEW.error_count::text
			OR NEW.report_envelope #>> '{data,summary,warningCount}'
				IS DISTINCT FROM NEW.warning_count::text
			OR NEW.report_envelope #>> '{data,summary,infoCount}'
				IS DISTINCT FROM NEW.info_count::text
			OR NEW.report_envelope #>> '{data,summary,gate}' IS DISTINCT FROM
				(CASE WHEN NEW.error_count = 0 THEN 'passed' ELSE 'blocked' END)
			OR EXISTS (
				SELECT 1
				FROM jsonb_array_elements(NEW.report_envelope #> '{data,findings}') AS finding(value)
				LEFT JOIN workshop_validation_ruleset_rules AS member
					ON member.ruleset_version = NEW.ruleset_version
					AND member.rule_id = finding.value ->> 'ruleId'
					AND member.rule_version = finding.value ->> 'ruleVersion'
					AND member.severity::text = finding.value ->> 'severity'
				WHERE member.ruleset_version IS NULL
			) THEN
			RAISE EXCEPTION 'Workshop validation report findings do not match the sealed ruleset'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.error_count = 0 THEN
			IF NEW.submission_candidate_envelope IS NULL
				OR NEW.submission_content_hash IS NULL
				OR NEW.submission_payload_bytes IS NULL
				OR NEW.submission_candidate_envelope ->> 'schemaVersion'
					IS DISTINCT FROM '1'
				OR NEW.submission_candidate_envelope #>> '{data,package,id}'
					IS DISTINCT FROM source_snapshot #>> '{data,packageId}'
				OR NEW.submission_candidate_envelope #>> '{data,package,type}'
					IS DISTINCT FROM source_snapshot #>> '{data,packageType}'
				OR NEW.submission_candidate_envelope #>> '{data,package,version}'
					IS DISTINCT FROM source_snapshot #>> '{data,draft,data,version}'
				OR jsonb_typeof(
					NEW.submission_candidate_envelope #> '{data,entries}'
				) IS DISTINCT FROM 'object'
				OR jsonb_typeof(
					NEW.submission_candidate_envelope #> '{data,assets}'
				) IS DISTINCT FROM 'object' THEN
				RAISE EXCEPTION 'Passing Workshop validation requires its strict submission candidate'
					USING ERRCODE = '23514';
			END IF;
			IF EXISTS (
				SELECT 1
				FROM jsonb_each(
					NEW.submission_candidate_envelope #> '{data,assets}'
				) AS candidate_asset(asset_id, value)
				WHERE candidate_asset.value -> 'label' IS DISTINCT FROM
						source_snapshot #> ARRAY[
							'data', 'draft', 'data', 'assets',
							candidate_asset.asset_id, 'label'
						]
					OR candidate_asset.value -> 'path' IS DISTINCT FROM
						source_snapshot #> ARRAY[
							'data', 'draft', 'data', 'assets',
							candidate_asset.asset_id, 'path'
						]
					OR candidate_asset.value -> 'blobId' IS DISTINCT FROM
						source_snapshot #> ARRAY[
							'data', 'draft', 'data', 'assets',
							candidate_asset.asset_id, 'blobId'
						]
					OR candidate_asset.value -> 'source' IS DISTINCT FROM
						source_snapshot #> ARRAY[
							'data', 'assetSources', candidate_asset.asset_id
						]
			) THEN
				RAISE EXCEPTION 'Workshop submission candidate asset evidence is not frozen'
					USING ERRCODE = '23514';
			END IF;
		ELSIF NEW.submission_candidate_envelope IS NOT NULL
			OR NEW.submission_content_hash IS NOT NULL
			OR NEW.submission_payload_bytes IS NOT NULL THEN
			RAISE EXCEPTION 'Blocked Workshop validation cannot freeze a submission candidate'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop validation run state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'DELETE'
		AND pg_trigger_depth() > 1
		AND NOT EXISTS (
			SELECT 1 FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop validation snapshots are immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_work_item_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF pg_trigger_depth() > 1
		AND NOT EXISTS (
			SELECT 1 FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop version workflows can only be deleted with their package root'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_work_item_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.base_release_id IS DISTINCT FROM OLD.base_release_id
		OR NEW.revised_from_submission_id IS DISTINCT FROM OLD.revised_from_submission_id
		OR NEW.created_by_profile_id IS DISTINCT FROM OLD.created_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop version workflow identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = NEW.status THEN
		RETURN NEW;
	END IF;
	IF NOT (
		(OLD.status = 'draft' AND NEW.status = 'submitted')
		OR (OLD.status = 'submitted' AND NEW.status = 'awaiting_review')
		OR (OLD.status = 'awaiting_review' AND NEW.status IN ('rejected', 'approved'))
		OR (OLD.status = 'approved' AND NEW.status = 'publishing')
		OR (OLD.status = 'publishing' AND NEW.status IN ('publish_failed', 'published'))
		OR (OLD.status = 'publish_failed' AND NEW.status = 'publishing')
	) THEN
		RAISE EXCEPTION 'Invalid Workshop version workflow state transition'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.status = 'published' AND NOT EXISTS (
		SELECT 1 FROM workshop_package_releases
		WHERE package_record_id = NEW.package_record_id
			AND work_item_id = NEW.work_item_id
	) THEN
		RAISE EXCEPTION 'Workshop published workflow requires its PackageRelease transaction'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_reject_package_audit_event_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'DELETE'
		AND pg_trigger_depth() > 1
		AND NOT EXISTS (
			SELECT 1
			FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop package audit event history is immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_reject_row_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	RAISE EXCEPTION 'Workshop immutable row cannot be updated' USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_reject_security_audit_event_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	RAISE EXCEPTION 'Workshop security audit event history is immutable' USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_release_package_private_image_quota()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	owner_row record;
	object_row record;
	release_time timestamp with time zone := clock_timestamp();
BEGIN
	-- Global lock order: package row (held by DELETE), every affected usage row
	-- in profile-id order, then zero-reference private objects in stable order.
	FOR owner_row IN
		SELECT DISTINCT object.owner_profile_id
		FROM workshop_private_image_objects AS object
		WHERE object.package_record_id = OLD.package_record_id
		ORDER BY object.owner_profile_id
	LOOP
		PERFORM 1 FROM workshop_profile_usage
		WHERE profile_id = owner_row.owner_profile_id
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image owner usage ledger is missing during package deletion'
				USING ERRCODE = '23514';
		END IF;
	END LOOP;

	FOR object_row IN
		SELECT object.private_object_id, object.owner_profile_id, object.byte_length
		FROM workshop_private_image_objects AS object
		WHERE object.package_record_id = OLD.package_record_id
			AND object.state = 'active'
			AND object.reference_count = 0
			AND object.quota_released_at IS NULL
		ORDER BY object.owner_profile_id, object.private_object_id
		FOR UPDATE
	LOOP
		UPDATE workshop_profile_usage
		SET private_blob_bytes = private_blob_bytes - object_row.byte_length,
			updated_at = release_time
		WHERE profile_id = object_row.owner_profile_id
			AND private_blob_bytes >= object_row.byte_length;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image actual quota ledger is inconsistent during package deletion'
				USING ERRCODE = '23514';
		END IF;

		UPDATE workshop_private_image_objects
		SET unreferenced_at = coalesce(unreferenced_at, release_time),
			quota_released_at = release_time,
			updated_at = release_time
		WHERE private_object_id = object_row.private_object_id
			AND state = 'active'
			AND reference_count = 0
			AND quota_released_at IS NULL;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image changed during package deletion'
				USING ERRCODE = '23514';
		END IF;
	END LOOP;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_private_image_reference_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	target_owner_profile_id uuid;
	target_byte_length bigint;
	target_quota_released_at timestamp with time zone;
	target_mutable_count integer;
	remaining_reference_count integer;
	remaining_mutable_count integer;
BEGIN
	IF TG_OP = 'INSERT' THEN
		PERFORM 1
		FROM workshop_authoring_drafts AS draft
		JOIN workshop_package_version_workflows AS workflow
			ON workflow.work_item_id = draft.work_item_id
		WHERE draft.draft_id = NEW.draft_id
			AND workflow.package_record_id = NEW.package_record_id;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image reference draft does not belong to package'
				USING ERRCODE = '23514';
		END IF;

		SELECT object.owner_profile_id, object.byte_length
		INTO target_owner_profile_id, target_byte_length
		FROM workshop_private_image_objects AS object
		WHERE object.private_object_id = NEW.private_object_id
			AND object.package_record_id = NEW.package_record_id;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image object does not belong to package'
				USING ERRCODE = '23514';
		END IF;
		PERFORM 1 FROM workshop_profile_usage
		WHERE profile_id = target_owner_profile_id
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image owner usage ledger is missing'
				USING ERRCODE = '23514';
		END IF;
		SELECT object.quota_released_at, object.mutable_reference_count
		INTO target_quota_released_at, target_mutable_count
		FROM workshop_private_image_objects AS object
		WHERE object.private_object_id = NEW.private_object_id
			AND object.package_record_id = NEW.package_record_id
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image object is missing while locking references'
				USING ERRCODE = '23514';
		END IF;
		IF target_mutable_count = 0 AND target_quota_released_at IS NOT NULL THEN
			UPDATE workshop_profile_usage
			SET private_blob_bytes = private_blob_bytes + target_byte_length,
				updated_at = clock_timestamp()
			WHERE profile_id = target_owner_profile_id
				AND private_blob_bytes + private_blob_reserved_bytes + target_byte_length
					<= 134217728;
			IF NOT FOUND THEN
				RAISE EXCEPTION 'Private image quota is insufficient for re-reference'
					USING ERRCODE = '23514';
			END IF;
		END IF;

		UPDATE workshop_private_image_objects
		SET reference_count = reference_count + 1,
			mutable_reference_count = mutable_reference_count + 1,
			unreferenced_at = NULL,
			quota_released_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id
			AND package_record_id = NEW.package_record_id
			AND state = 'active'
			AND mutable_reference_count = target_mutable_count
			AND quota_released_at IS NOT DISTINCT FROM target_quota_released_at
		RETURNING reference_count, mutable_reference_count
		INTO remaining_reference_count, remaining_mutable_count;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image object is not active and referenceable as mutable'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	SELECT object.owner_profile_id, object.byte_length
	INTO target_owner_profile_id, target_byte_length
	FROM workshop_private_image_objects AS object
	WHERE object.private_object_id = OLD.private_object_id;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private image object is missing during reference deletion'
			USING ERRCODE = '23514';
	END IF;
	PERFORM 1 FROM workshop_profile_usage
	WHERE profile_id = target_owner_profile_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private image owner usage ledger is missing'
			USING ERRCODE = '23514';
	END IF;

	UPDATE workshop_private_image_objects
	SET reference_count = reference_count - 1,
		mutable_reference_count = mutable_reference_count - 1,
		unreferenced_at = CASE
			WHEN reference_count = 1 THEN clock_timestamp()
			ELSE NULL
		END,
		quota_released_at = CASE
			WHEN mutable_reference_count = 1 THEN clock_timestamp()
			ELSE quota_released_at
		END,
		updated_at = clock_timestamp()
	WHERE private_object_id = OLD.private_object_id
		AND state = 'active'
		AND reference_count > 0
		AND mutable_reference_count > 0
	RETURNING reference_count, mutable_reference_count
	INTO remaining_reference_count, remaining_mutable_count;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private image mutable reference counts are inconsistent'
			USING ERRCODE = '23514';
	END IF;

	IF remaining_mutable_count = 0 THEN
		UPDATE workshop_profile_usage
		SET private_blob_bytes = private_blob_bytes - target_byte_length,
			updated_at = clock_timestamp()
		WHERE profile_id = target_owner_profile_id
			AND private_blob_bytes >= target_byte_length;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image mutable quota ledger is inconsistent'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_submission_private_image_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	target_owner_profile_id uuid;
	remaining_reference_count integer;
BEGIN
	IF TG_OP = 'INSERT' THEN
		SELECT object.owner_profile_id INTO target_owner_profile_id
		FROM workshop_private_image_objects AS object
		WHERE object.private_object_id = NEW.private_object_id
			AND object.package_record_id = NEW.package_record_id
			AND object.blob_id = NEW.blob_id;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Submission private image source is missing'
				USING ERRCODE = '23514';
		END IF;
		PERFORM 1 FROM workshop_profile_usage
		WHERE profile_id = target_owner_profile_id
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Submission private image owner usage ledger is missing'
				USING ERRCODE = '23514';
		END IF;
		UPDATE workshop_private_image_objects
		SET reference_count = reference_count + 1,
			unreferenced_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id
			AND package_record_id = NEW.package_record_id
			AND blob_id = NEW.blob_id
			AND state = 'active'
			AND mutable_reference_count > 0
		RETURNING reference_count INTO remaining_reference_count;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Submission private references require an active mutable source first'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	SELECT object.owner_profile_id INTO target_owner_profile_id
	FROM workshop_private_image_objects AS object
	WHERE object.private_object_id = OLD.private_object_id;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Submission private image source is missing during release'
			USING ERRCODE = '23514';
	END IF;
	PERFORM 1 FROM workshop_profile_usage
	WHERE profile_id = target_owner_profile_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Submission private image owner usage ledger is missing during release'
			USING ERRCODE = '23514';
	END IF;
	UPDATE workshop_private_image_objects
	SET reference_count = reference_count - 1,
		unreferenced_at = CASE
			WHEN reference_count = 1 THEN clock_timestamp()
			ELSE NULL
		END,
		updated_at = clock_timestamp()
	WHERE private_object_id = OLD.private_object_id
		AND state = 'active'
		AND reference_count > mutable_reference_count
	RETURNING reference_count INTO remaining_reference_count;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Submission private image retention count is inconsistent'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_artifact_build_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	build_row record;
BEGIN
	IF OLD.kind IS DISTINCT FROM 'artifact'
		OR OLD.status IS DISTINCT FROM 'planned'
		OR NEW.status IS DISTINCT FROM 'planned'
		OR OLD.sha256 IS NOT NULL
		OR NEW.sha256 IS NULL THEN
		RETURN NEW;
	END IF;
	SELECT build_id, build_envelope INTO build_row
	FROM workshop_publication_builds
	WHERE release_publication_id = NEW.release_publication_id
		AND artifact_object_id = NEW.object_id;
	IF NOT FOUND
		OR build_row.build_envelope #>> '{data,artifact,sha256}'
			IS DISTINCT FROM NEW.sha256
		OR (build_row.build_envelope #>> '{data,artifact,byteLength}')::bigint
			IS DISTINCT FROM NEW.byte_length THEN
		RAISE EXCEPTION 'Workshop artifact identity must freeze atomically with its durable build'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_blob_cleanup_batch_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	batch_id uuid;
	batch_row record;
	source_count integer;
	item_count integer;
	deleted_count integer;
	run_count integer;
	terminal_count integer;
BEGIN
	batch_id := CASE TG_TABLE_NAME
		WHEN 'workshop_blob_cleanup_batches' THEN NEW.cleanup_batch_id
		ELSE NEW.cleanup_batch_id
	END;
	SELECT * INTO batch_row
	FROM workshop_blob_cleanup_batches
	WHERE cleanup_batch_id = batch_id;
	IF NOT FOUND THEN RETURN NEW; END IF;
	SELECT count(*)::integer INTO source_count
	FROM workshop_blob_cleanup_sources WHERE cleanup_batch_id = batch_id;
	SELECT count(*)::integer,
		count(*) FILTER (WHERE status = 'deleted')::integer
	INTO item_count, deleted_count
	FROM workshop_blob_cleanup_items WHERE cleanup_batch_id = batch_id;
	SELECT count(*)::integer,
		count(*) FILTER (WHERE status = 'terminal')::integer
	INTO run_count, terminal_count
	FROM workshop_blob_cleanup_runs WHERE cleanup_batch_id = batch_id;
	IF batch_row.source_publication_count IS DISTINCT FROM source_count
		OR batch_row.item_count IS DISTINCT FROM item_count
		OR (batch_row.status = 'running'
			AND batch_row.deleted_item_count > deleted_count)
		OR (batch_row.status <> 'running'
			AND batch_row.deleted_item_count IS DISTINCT FROM deleted_count)
		OR batch_row.run_count IS DISTINCT FROM run_count
		OR batch_row.terminated_run_count IS DISTINCT FROM terminal_count
		OR (batch_row.status = 'waiting_for_workflows' AND terminal_count >= run_count)
		OR (batch_row.status <> 'waiting_for_workflows' AND terminal_count < run_count)
		OR (batch_row.status = 'succeeded' AND deleted_count <> item_count) THEN
		RAISE EXCEPTION 'Workshop Blob cleanup batch counters must match its independent handoff rows'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_cleanup_handoff_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF EXISTS (
		SELECT 1 FROM workshop_packages
		WHERE package_record_id = NEW.source_package_record_id
	) THEN
		RAISE EXCEPTION 'Workshop cleanup handoff must commit with its package hard deletion'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_first_publication_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	release_count integer;
	first_release_at timestamp with time zone;
BEGIN
	IF NEW.first_published_at IS NOT DISTINCT FROM OLD.first_published_at THEN
		RETURN NEW;
	END IF;
	IF OLD.first_published_at IS NOT NULL OR NEW.first_published_at IS NULL THEN
		RAISE EXCEPTION 'Workshop first publication time is immutable'
			USING ERRCODE = '23514';
	END IF;
	SELECT count(*)::integer, min(published_at)
	INTO release_count, first_release_at
	FROM workshop_package_releases
	WHERE package_record_id = NEW.package_record_id;
	IF release_count IS DISTINCT FROM 1
		OR first_release_at IS DISTINCT FROM NEW.first_published_at THEN
		RAISE EXCEPTION 'Workshop first publication time requires its exact PackageRelease'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_image_ready_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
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
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_image_upload_intent_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	package_kind text;
	package_owner_id uuid;
BEGIN
	IF NEW.package_record_id IS NULL OR NEW.draft_id IS NULL THEN
		RAISE EXCEPTION 'Workshop image upload intent requires an owning draft'
			USING ERRCODE = '23514';
	END IF;

	SELECT package.type::text, package.owner_profile_id
	INTO package_kind, package_owner_id
	FROM workshop_authoring_drafts AS draft
	JOIN workshop_package_version_workflows AS workflow
		ON workflow.work_item_id = draft.work_item_id
	JOIN workshop_packages AS package
		ON package.package_record_id = workflow.package_record_id
	WHERE draft.draft_id = NEW.draft_id
		AND package.package_record_id = NEW.package_record_id
		AND package.deleted_at IS NULL;

	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop image upload intent draft does not belong to package'
			USING ERRCODE = '23514';
	END IF;
	IF package_kind = 'mod' AND package_owner_id IS DISTINCT FROM NEW.owner_profile_id THEN
		RAISE EXCEPTION 'Workshop image upload intent owner does not own MOD package'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_legacy_publication_configuration_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	publication_row record;
	initial_attempt_count integer;
BEGIN
	IF OLD.execution_schema_version IS NOT NULL
		OR NEW.execution_schema_version IS DISTINCT FROM 2 THEN
		RETURN NULL;
	END IF;
	SELECT status, execution_schema_version, planned_release_id, input_envelope,
		input_hash, lease_generation, active_attempt_id, object_plan_sealed_at
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id;
	IF NOT FOUND
		OR publication_row.status IS DISTINCT FROM 'pending'
		OR publication_row.execution_schema_version IS DISTINCT FROM 2
		OR publication_row.planned_release_id IS DISTINCT FROM NEW.planned_release_id
		OR publication_row.input_envelope IS DISTINCT FROM NEW.input_envelope
		OR publication_row.input_hash IS DISTINCT FROM NEW.input_hash
		OR publication_row.lease_generation IS DISTINCT FROM 0
		OR publication_row.active_attempt_id IS NOT NULL
		OR publication_row.object_plan_sealed_at IS NOT NULL THEN
		RAISE EXCEPTION 'Legacy Workshop publication configuration must remain pending at commit'
			USING ERRCODE = '23514';
	END IF;
	SELECT count(*)::integer INTO initial_attempt_count
	FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND reason = 'initial'
		AND status = 'pending'
		AND workflow_run_id IS NULL
		AND generation IS NULL;
	IF initial_attempt_count IS DISTINCT FROM 1 THEN
		RAISE EXCEPTION 'Legacy Workshop publication configuration requires one dispatchable initial attempt'
			USING ERRCODE = '23514';
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_package_release_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	publication_row record;
	build_row record;
	attempt_status workshop_publication_attempt_status;
	workflow_row record;
	package_first_published_at timestamp with time zone;
	snapshot_row record;
	relation_count integer;
	entry_count integer;
	asset_count integer;
	expected_relation_count integer;
	expected_entry_count integer;
	expected_asset_count integer;
	expected_blob_count integer;
	expected_build_asset_count integer;
BEGIN
	SELECT * INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id;
	SELECT * INTO build_row
	FROM workshop_publication_builds
	WHERE release_publication_id = NEW.release_publication_id
		AND build_id = NEW.build_id;
	SELECT status INTO attempt_status
	FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND generation = publication_row.lease_generation;
	SELECT status, completed_at INTO workflow_row
	FROM workshop_package_version_workflows
	WHERE work_item_id = NEW.work_item_id
		AND package_record_id = NEW.package_record_id;
	SELECT first_published_at INTO package_first_published_at
	FROM workshop_packages
	WHERE package_record_id = NEW.package_record_id;
	SELECT * INTO snapshot_row
	FROM workshop_package_release_authoring_snapshots
	WHERE release_id = NEW.release_id
		AND package_record_id = NEW.package_record_id;
	IF publication_row.status IS DISTINCT FROM 'succeeded'
		OR publication_row.active_attempt_id IS NOT NULL
		OR attempt_status IS DISTINCT FROM 'succeeded'
		OR workflow_row.status IS DISTINCT FROM 'published'
		OR workflow_row.completed_at IS NULL
		OR package_first_published_at IS NULL
		OR package_first_published_at > NEW.published_at
		OR snapshot_row.release_id IS NULL
		OR snapshot_row.source_submission_id IS DISTINCT FROM NEW.submission_id
		OR snapshot_row.source_content_hash IS DISTINCT FROM NEW.content_hash
		OR snapshot_row.snapshot_hash IS DISTINCT FROM NEW.authoring_snapshot_hash
		OR snapshot_row.snapshot_envelope #>> '{data,packageId}' IS DISTINCT FROM NEW.package_id
		OR snapshot_row.snapshot_envelope #>> '{data,version}' IS DISTINCT FROM NEW.version
		OR snapshot_row.snapshot_envelope #>> '{data,environment}'
			IS DISTINCT FROM NEW.environment::text
		OR build_row.build_id IS NULL
		OR build_row.build_envelope IS DISTINCT FROM NEW.build_envelope
		OR build_row.build_envelope #> '{data,signedManifest,manifest}'
			IS DISTINCT FROM NEW.manifest_envelope THEN
		RAISE EXCEPTION 'Workshop PackageRelease finalization is not atomically complete'
			USING ERRCODE = '23514';
	END IF;
	IF jsonb_typeof(snapshot_row.snapshot_envelope #> '{data,content,data,package}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(snapshot_row.snapshot_envelope #> '{data,content,data,dependencies}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(snapshot_row.snapshot_envelope #> '{data,content,data,conflicts}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(snapshot_row.snapshot_envelope #> '{data,content,data,entries}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(snapshot_row.snapshot_envelope #> '{data,content,data,assets}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.manifest_envelope #> '{payload,package}') IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.manifest_envelope #> '{payload,dependencies}') IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.manifest_envelope #> '{payload,conflicts}') IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.manifest_envelope #> '{payload,entries}') IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.manifest_envelope #> '{payload,assets}') IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.manifest_envelope #> '{payload,files}') IS DISTINCT FROM 'array'
		OR jsonb_typeof(NEW.manifest_envelope #> '{payload,blobs}') IS DISTINCT FROM 'array'
		OR jsonb_typeof(NEW.manifest_envelope #> '{payload,ordering,worldbookOrder}')
			IS DISTINCT FROM 'array'
		OR jsonb_typeof(NEW.manifest_envelope #> '{payload,ordering,regexOrder}')
			IS DISTINCT FROM 'array'
		OR jsonb_typeof(build_row.build_envelope #> '{data,assetObjectIds}')
			IS DISTINCT FROM 'array'
		OR NEW.manifest_envelope #> '{payload,package}' IS DISTINCT FROM
			snapshot_row.snapshot_envelope #> '{data,content,data,package}'
		OR NEW.manifest_envelope #> '{payload,dependencies}' IS DISTINCT FROM
			snapshot_row.snapshot_envelope #> '{data,content,data,dependencies}'
		OR NEW.manifest_envelope #> '{payload,conflicts}' IS DISTINCT FROM
			snapshot_row.snapshot_envelope #> '{data,content,data,conflicts}'
		OR NEW.manifest_envelope #> '{payload,ordering}' IS DISTINCT FROM
			snapshot_row.snapshot_envelope #> '{data,content,data,ordering}' THEN
		RAISE EXCEPTION 'Workshop PackageRelease manifest and authoring snapshot must be exact objects'
			USING ERRCODE = '23514';
	END IF;
	SELECT count(*)::integer INTO relation_count
	FROM workshop_package_release_relations
	WHERE release_id = NEW.release_id;
	SELECT count(*)::integer INTO entry_count
	FROM workshop_package_release_entries
	WHERE release_id = NEW.release_id;
	SELECT count(*)::integer INTO asset_count
	FROM workshop_package_release_assets
	WHERE release_id = NEW.release_id;
	SELECT count(*)::integer INTO expected_relation_count
	FROM (
		SELECT key FROM jsonb_object_keys(
			NEW.manifest_envelope #> '{payload,dependencies}'
		) AS keys(key)
		UNION ALL
		SELECT key FROM jsonb_object_keys(
			NEW.manifest_envelope #> '{payload,conflicts}'
		) AS keys(key)
	) AS expected_relations;
	SELECT count(*)::integer INTO expected_entry_count
	FROM jsonb_object_keys(NEW.manifest_envelope #> '{payload,entries}');
	SELECT count(*)::integer INTO expected_asset_count
	FROM jsonb_object_keys(NEW.manifest_envelope #> '{payload,assets}');
	expected_blob_count := jsonb_array_length(NEW.manifest_envelope #> '{payload,blobs}');
	expected_build_asset_count := jsonb_array_length(
		build_row.build_envelope #> '{data,assetObjectIds}'
	);
	IF relation_count IS DISTINCT FROM expected_relation_count
		OR entry_count IS DISTINCT FROM expected_entry_count
		OR asset_count IS DISTINCT FROM expected_asset_count
		OR asset_count IS DISTINCT FROM expected_blob_count
		OR asset_count IS DISTINCT FROM expected_build_asset_count
		OR EXISTS (
			SELECT 1
			FROM (
				SELECT 'dependency'::text AS relation_kind, key AS target_id, value AS version_range
				FROM jsonb_each_text(NEW.manifest_envelope #> '{payload,dependencies}')
				UNION ALL
				SELECT 'conflict'::text, key, value
				FROM jsonb_each_text(NEW.manifest_envelope #> '{payload,conflicts}')
			) AS expected
			LEFT JOIN workshop_package_release_relations AS relation
				ON relation.release_id = NEW.release_id
				AND relation.relation_kind::text = expected.relation_kind
				AND relation.target_id = expected.target_id
			WHERE relation.release_id IS NULL
				OR relation.package_record_id IS DISTINCT FROM NEW.package_record_id
				OR relation.version_range IS DISTINCT FROM expected.version_range
				OR relation.target_kind::text IS DISTINCT FROM CASE
					WHEN expected.target_id LIKE 'mod:%' OR expected.target_id LIKE 'dlc:%'
						THEN 'package'
					ELSE 'component'
				END
		) OR EXISTS (
			SELECT 1
			FROM jsonb_each(NEW.manifest_envelope #> '{payload,entries}') AS expected(entry_id, entry_data)
			LEFT JOIN workshop_package_release_entries AS entry
				ON entry.release_id = NEW.release_id
				AND entry.entry_id::text = substring(expected.entry_id from 7)
			LEFT JOIN LATERAL (
				SELECT file
				FROM jsonb_array_elements(NEW.manifest_envelope #> '{payload,files}') AS file
				WHERE file ->> 'path' = expected.entry_data ->> 'path'
				LIMIT 1
			) AS manifest_file ON true
			LEFT JOIN LATERAL (
				SELECT (position.ordinality - 1)::integer AS ordinal
				FROM jsonb_array_elements_text(
					NEW.manifest_envelope #> (
						CASE WHEN expected.entry_data ->> 'type' = 'regex'
							THEN '{payload,ordering,regexOrder}'
							ELSE '{payload,ordering,worldbookOrder}'
						END
					)::text[]
				) WITH ORDINALITY AS position(entry_id, ordinality)
				WHERE position.entry_id = expected.entry_id
			) AS expected_position ON true
			WHERE entry.release_id IS NULL
				OR entry.package_record_id IS DISTINCT FROM NEW.package_record_id
				OR entry.kind::text IS DISTINCT FROM expected.entry_data ->> 'type'
				OR entry.kind::text IS DISTINCT FROM
					snapshot_row.snapshot_envelope #>>
						ARRAY['data', 'content', 'data', 'entries', expected.entry_id, 'type']
				OR entry.order_group::text IS DISTINCT FROM CASE
					WHEN expected.entry_data ->> 'type' = 'regex' THEN 'regex'
					ELSE 'worldbook'
				END
				OR entry.ordinal IS DISTINCT FROM expected_position.ordinal
				OR entry.archive_path IS DISTINCT FROM expected.entry_data ->> 'path'
				OR entry.default_enabled IS DISTINCT FROM
					(expected.entry_data ->> 'defaultEnabled')::boolean
				OR entry.content_hash IS DISTINCT FROM manifest_file.file ->> 'sha256'
				OR entry.byte_length IS DISTINCT FROM
					(manifest_file.file ->> 'byteLength')::bigint
		) OR EXISTS (
			SELECT 1
			FROM jsonb_each(
				snapshot_row.snapshot_envelope #> '{data,content,data,assets}'
			) AS expected(asset_id, asset_data)
			LEFT JOIN workshop_package_release_assets AS asset
				ON asset.release_id = NEW.release_id
				AND asset.asset_id::text = substring(expected.asset_id from 7)
			LEFT JOIN workshop_release_publication_objects AS object
				ON object.object_id = asset.object_id
			LEFT JOIN LATERAL (
				SELECT manifest_asset.value AS asset_data
				FROM jsonb_each(NEW.manifest_envelope #> '{payload,assets}') AS manifest_asset
				WHERE manifest_asset.key = expected.asset_id
			) AS manifest_asset ON true
			LEFT JOIN LATERAL (
				SELECT blob
				FROM jsonb_array_elements(NEW.manifest_envelope #> '{payload,blobs}') AS blob
				WHERE blob ->> 'blobId' = expected.asset_data ->> 'blobId'
				LIMIT 1
			) AS manifest_blob ON true
			WHERE asset.release_id IS NULL
				OR asset.package_record_id IS DISTINCT FROM NEW.package_record_id
				OR asset.label IS DISTINCT FROM expected.asset_data ->> 'label'
				OR asset.virtual_path IS DISTINCT FROM expected.asset_data ->> 'path'
				OR asset.blob_id IS DISTINCT FROM expected.asset_data ->> 'blobId'
				OR asset.normalizer_version IS DISTINCT FROM
					expected.asset_data #>> '{source,normalizerVersion}'
				OR asset.sha256 IS DISTINCT FROM expected.asset_data #>> '{source,sha256}'
				OR asset.mime_type IS DISTINCT FROM expected.asset_data #>> '{source,mimeType}'
				OR asset.width IS DISTINCT FROM
					(expected.asset_data #>> '{source,width}')::integer
				OR asset.height IS DISTINCT FROM
					(expected.asset_data #>> '{source,height}')::integer
				OR asset.byte_length IS DISTINCT FROM
					(expected.asset_data #>> '{source,byteLength}')::bigint
				OR manifest_asset.asset_data IS NULL
				OR manifest_asset.asset_data ->> 'label' IS DISTINCT FROM asset.label
				OR manifest_asset.asset_data ->> 'path' IS DISTINCT FROM asset.virtual_path
				OR manifest_asset.asset_data ->> 'blobId' IS DISTINCT FROM asset.blob_id
				OR manifest_blob.blob IS NULL
				OR manifest_blob.blob ->> 'sha256' IS DISTINCT FROM asset.sha256
				OR manifest_blob.blob ->> 'url' IS DISTINCT FROM asset.url
				OR manifest_blob.blob ->> 'mimeType' IS DISTINCT FROM asset.mime_type
				OR (manifest_blob.blob ->> 'width')::integer IS DISTINCT FROM asset.width
				OR (manifest_blob.blob ->> 'height')::integer IS DISTINCT FROM asset.height
				OR (manifest_blob.blob ->> 'byteLength')::bigint IS DISTINCT FROM asset.byte_length
				OR object.release_publication_id IS DISTINCT FROM NEW.release_publication_id
				OR object.package_record_id IS DISTINCT FROM NEW.package_record_id
				OR object.status IS DISTINCT FROM 'verified'
				OR object.kind IS DISTINCT FROM 'asset'
				OR object.asset_id IS DISTINCT FROM asset.asset_id
				OR object.blob_id IS DISTINCT FROM asset.blob_id
				OR object.sha256 IS DISTINCT FROM asset.sha256
				OR object.normalizer_version IS DISTINCT FROM asset.normalizer_version
				OR object.mime_type IS DISTINCT FROM asset.mime_type
				OR object.width IS DISTINCT FROM asset.width
				OR object.height IS DISTINCT FROM asset.height
				OR object.byte_length IS DISTINCT FROM asset.byte_length
				OR object.store_identity IS DISTINCT FROM asset.store_identity
				OR object.pathname IS DISTINCT FROM asset.pathname
				OR object.url IS DISTINCT FROM asset.url
				OR object.download_url IS DISTINCT FROM asset.download_url
				OR object.etag IS DISTINCT FROM asset.etag
				OR object.content_type IS DISTINCT FROM 'image/webp'
		) OR EXISTS (
			SELECT 1
			FROM jsonb_array_elements_text(
				build_row.build_envelope #> '{data,assetObjectIds}'
			) AS expected(object_id)
			LEFT JOIN workshop_package_release_assets AS asset
				ON asset.release_id = NEW.release_id
				AND asset.object_id::text = expected.object_id
			WHERE asset.object_id IS NULL
		) THEN
		RAISE EXCEPTION 'Workshop PackageRelease projections do not exactly close over build, manifest, and snapshot'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_package_release_time_closure()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	workflow_completed_at timestamp with time zone;
	snapshot_created_at timestamp with time zone;
	package_first_published_at timestamp with time zone;
	previous_release_count integer;
	attempt_finished_at timestamp with time zone;
BEGIN
	SELECT completed_at INTO workflow_completed_at
	FROM workshop_package_version_workflows
	WHERE package_record_id = NEW.package_record_id
		AND work_item_id = NEW.work_item_id;
	SELECT created_at INTO snapshot_created_at
	FROM workshop_package_release_authoring_snapshots
	WHERE release_id = NEW.release_id
		AND package_record_id = NEW.package_record_id;
	SELECT first_published_at INTO package_first_published_at
	FROM workshop_packages
	WHERE package_record_id = NEW.package_record_id;
	SELECT count(*)::integer INTO previous_release_count
	FROM workshop_package_releases
	WHERE package_record_id = NEW.package_record_id
		AND release_id <> NEW.release_id;
	SELECT finished_at INTO attempt_finished_at
	FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND status = 'succeeded';
	IF workflow_completed_at IS DISTINCT FROM NEW.published_at
		OR snapshot_created_at IS DISTINCT FROM NEW.published_at
		OR attempt_finished_at IS DISTINCT FROM NEW.published_at
		OR (
			previous_release_count = 0
			AND package_first_published_at IS DISTINCT FROM NEW.published_at
		) THEN
		RAISE EXCEPTION 'Workshop PackageRelease immutable publication times must close exactly'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_private_image_activation_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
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
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_private_image_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	source_draft_id uuid;
BEGIN
	IF NEW.state <> 'planned' THEN
		RAISE EXCEPTION 'Workshop private image objects must begin as planned'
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
		AND intent.lease_expires_at > clock_timestamp()
		AND intent.expires_at > clock_timestamp()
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
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_publication_attempt_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	attempt_row record;
	publication_row record;
BEGIN
	SELECT status, attempt_id, workflow_run_id, generation,
		lease_acquired_at, lease_renewed_at, lease_expires_at
	INTO attempt_row
	FROM workshop_publication_attempts
	WHERE attempt_id = NEW.attempt_id
		AND release_publication_id = NEW.release_publication_id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	SELECT status, active_attempt_id, active_workflow_run_id, lease_generation,
		lease_acquired_at, lease_renewed_at, lease_expires_at
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	IF attempt_row.status = 'running' AND (
		publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM attempt_row.attempt_id
		OR publication_row.active_workflow_run_id IS DISTINCT FROM attempt_row.workflow_run_id
		OR publication_row.lease_generation IS DISTINCT FROM attempt_row.generation
		OR publication_row.lease_acquired_at IS DISTINCT FROM attempt_row.lease_acquired_at
		OR publication_row.lease_renewed_at IS DISTINCT FROM attempt_row.lease_renewed_at
		OR publication_row.lease_expires_at IS DISTINCT FROM attempt_row.lease_expires_at
	) THEN
		RAISE EXCEPTION 'Running Workshop attempt must own the exact publication lease at commit'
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
CREATE OR REPLACE FUNCTION public.workshop_validate_rejected_revision_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	source_row record;
BEGIN
	IF NEW.revised_from_submission_id IS NULL THEN
		RETURN NEW;
	END IF;
	SELECT source_workflow.status, source_workflow.base_release_id,
		decision.outcome
	INTO source_row
	FROM workshop_submissions AS submission
	JOIN workshop_package_version_workflows AS source_workflow
		ON source_workflow.work_item_id = submission.work_item_id
		AND source_workflow.package_record_id = submission.package_record_id
	JOIN workshop_review_decisions AS decision
		ON decision.submission_id = submission.submission_id
	WHERE submission.submission_id = NEW.revised_from_submission_id
		AND submission.package_record_id = NEW.package_record_id;
	IF source_row IS NULL
		OR source_row.status IS DISTINCT FROM 'rejected'
		OR source_row.outcome IS DISTINCT FROM 'rejected'
		OR NEW.base_release_id IS DISTINCT FROM source_row.base_release_id THEN
		RAISE EXCEPTION 'Workshop revision must derive from one rejected submission and preserve its base'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_release_publication_state_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	publication_row record;
	winner_status workshop_publication_attempt_status;
	workflow_status workshop_work_item_status;
	release_count integer;
BEGIN
	SELECT status, lease_generation, planned_release_id,
		package_record_id, work_item_id
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	SELECT status INTO winner_status
	FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND generation = publication_row.lease_generation;
	SELECT status INTO workflow_status
	FROM workshop_package_version_workflows
	WHERE package_record_id = publication_row.package_record_id
		AND work_item_id = publication_row.work_item_id;
	IF publication_row.status = 'running' THEN
		IF winner_status IS DISTINCT FROM 'running'
			OR workflow_status IS DISTINCT FROM 'publishing' THEN
			RAISE EXCEPTION 'Running Workshop publication requires its running winner and workflow'
				USING ERRCODE = '23514';
		END IF;
		RETURN NULL;
	END IF;
	IF publication_row.status = 'failed' THEN
		IF winner_status IS DISTINCT FROM 'failed'
			OR workflow_status IS DISTINCT FROM 'publish_failed' THEN
			RAISE EXCEPTION 'Failed Workshop publication requires its failed winner and workflow'
				USING ERRCODE = '23514';
		END IF;
		RETURN NULL;
	END IF;
	IF publication_row.status = 'succeeded' THEN
		SELECT count(*)::integer INTO release_count
		FROM workshop_package_releases
		WHERE release_publication_id = NEW.release_publication_id
			AND release_id = publication_row.planned_release_id
			AND package_record_id = publication_row.package_record_id
			AND work_item_id = publication_row.work_item_id;
		IF winner_status IS DISTINCT FROM 'succeeded'
			OR workflow_status IS DISTINCT FROM 'published'
			OR release_count IS DISTINCT FROM 1 THEN
			RAISE EXCEPTION 'Succeeded Workshop publication requires its winner, workflow, and exact release'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_review_audit_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF NEW.event_type NOT IN ('submission_review_approved', 'submission_review_rejected') THEN
		RETURN NEW;
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM workshop_review_decisions AS decision
		WHERE decision.audit_event_id = NEW.event_id
			AND decision.package_record_id = NEW.package_record_id
			AND decision.reviewer_profile_id = NEW.actor_profile_id
			AND decision.details_envelope = NEW.details_envelope
			AND NEW.event_type = CASE decision.outcome
				WHEN 'approved' THEN 'submission_review_approved'
				ELSE 'submission_review_rejected'
			END
	) THEN
		RAISE EXCEPTION 'Workshop review audit event requires its immutable decision'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_review_decision_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	workflow_status workshop_work_item_status;
	workflow_completed_at timestamp with time zone;
	audit_event_type text;
	audit_actor_profile_id uuid;
	audit_details_envelope jsonb;
	expected_event_type text;
	publication_count integer;
	publication_execution_schema integer;
	initial_attempt_count integer;
	feedback_count integer;
	matching_feedback_count integer;
BEGIN
	SELECT status, completed_at INTO workflow_status, workflow_completed_at
	FROM workshop_package_version_workflows
	WHERE work_item_id = NEW.work_item_id
		AND package_record_id = NEW.package_record_id;
	expected_event_type := CASE
		WHEN NEW.outcome = 'approved' THEN 'submission_review_approved'
		ELSE 'submission_review_rejected'
	END;
	SELECT event_type, actor_profile_id, details_envelope
	INTO audit_event_type, audit_actor_profile_id, audit_details_envelope
	FROM workshop_package_audit_events
	WHERE event_id = NEW.audit_event_id
		AND package_record_id = NEW.package_record_id;
	IF audit_event_type IS DISTINCT FROM expected_event_type
		OR audit_actor_profile_id IS DISTINCT FROM NEW.reviewer_profile_id
		OR audit_details_envelope IS DISTINCT FROM NEW.details_envelope THEN
		RAISE EXCEPTION 'Workshop review decision requires its exact audit event'
			USING ERRCODE = '23514';
	END IF;
	SELECT count(*)::integer, max(execution_schema_version)
	INTO publication_count, publication_execution_schema
	FROM workshop_release_publications
	WHERE approval_decision_id = NEW.decision_id
		AND submission_id = NEW.submission_id
		AND package_record_id = NEW.package_record_id
		AND work_item_id = NEW.work_item_id
		AND snapshot_id = NEW.snapshot_id
		AND snapshot_hash = NEW.snapshot_hash
		AND validation_run_id = NEW.validation_run_id
		AND ruleset_version = NEW.ruleset_version
		AND ruleset_manifest_hash = NEW.ruleset_manifest_hash
		AND report_hash = NEW.report_hash
		AND content_hash = NEW.content_hash
		AND package_id = NEW.package_id
		AND version = NEW.version
		AND status = 'pending';
	SELECT count(*)::integer INTO initial_attempt_count
	FROM workshop_publication_attempts AS attempt
	JOIN workshop_release_publications AS publication
		ON publication.release_publication_id = attempt.release_publication_id
	WHERE publication.approval_decision_id = NEW.decision_id
		AND attempt.reason = 'initial'
		AND attempt.status = 'pending';
	IF NEW.outcome = 'approved' THEN
		IF workflow_status IS DISTINCT FROM 'approved'
			OR workflow_completed_at IS NOT NULL
			OR publication_count IS DISTINCT FROM 1
			OR NOT (
				(publication_execution_schema IS NULL AND initial_attempt_count = 0)
				OR (publication_execution_schema = 2 AND initial_attempt_count = 1)
			)
			OR jsonb_array_length(coalesce(
				NEW.details_envelope #> '{data,feedback}', '[]'::jsonb
			)) <> 0
			OR EXISTS (
				SELECT 1 FROM workshop_review_feedback
				WHERE review_decision_id = NEW.decision_id
			) THEN
			RAISE EXCEPTION 'Approved Workshop review must atomically create one configured publication attempt'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	SELECT count(*)::integer INTO feedback_count
	FROM workshop_review_feedback
	WHERE review_decision_id = NEW.decision_id;
	SELECT count(*)::integer INTO matching_feedback_count
	FROM workshop_review_feedback AS feedback
	WHERE feedback.review_decision_id = NEW.decision_id
		AND feedback.feedback_envelope -> 'data'
			= (NEW.details_envelope #> '{data,feedback}') -> feedback.ordinal;
	IF workflow_status IS DISTINCT FROM 'rejected'
		OR workflow_completed_at IS NULL
		OR publication_count IS DISTINCT FROM 0
		OR initial_attempt_count IS DISTINCT FROM 0
		OR jsonb_array_length(NEW.details_envelope #> '{data,feedback}') <> feedback_count
		OR matching_feedback_count IS DISTINCT FROM feedback_count THEN
		RAISE EXCEPTION 'Rejected Workshop review must atomically persist its ordered feedback'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_review_feedback_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	decision_outcome workshop_review_decision_outcome;
	decision_details jsonb;
	expected_feedback_count integer;
	actual_feedback_count integer;
BEGIN
	SELECT outcome, details_envelope
	INTO decision_outcome, decision_details
	FROM workshop_review_decisions
	WHERE decision_id = NEW.review_decision_id;
	IF decision_outcome IS DISTINCT FROM 'rejected'
		OR jsonb_typeof(decision_details #> '{data,feedback}') IS DISTINCT FROM 'array' THEN
		RAISE EXCEPTION 'Workshop review feedback requires its frozen rejected decision'
			USING ERRCODE = '23514';
	END IF;
	expected_feedback_count := jsonb_array_length(
		decision_details #> '{data,feedback}'
	);
	SELECT count(*)::integer INTO actual_feedback_count
	FROM workshop_review_feedback
	WHERE review_decision_id = NEW.review_decision_id;
	IF NEW.ordinal >= expected_feedback_count
		OR NEW.feedback_envelope -> 'data' IS DISTINCT FROM
			(decision_details #> '{data,feedback}') -> NEW.ordinal
		OR actual_feedback_count IS DISTINCT FROM expected_feedback_count THEN
		RAISE EXCEPTION 'Workshop review feedback cannot be appended after its decision'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_review_workflow_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	decision_row record;
BEGIN
	IF NEW.status NOT IN ('approved', 'rejected') THEN
		RETURN NEW;
	END IF;
	SELECT outcome, decision_id INTO decision_row
	FROM workshop_review_decisions
	WHERE work_item_id = NEW.work_item_id
		AND package_record_id = NEW.package_record_id;
	IF decision_row IS NULL OR decision_row.outcome::text IS DISTINCT FROM NEW.status::text THEN
		RAISE EXCEPTION 'Workshop review workflow requires its matching immutable decision'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_snapshot_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	draft_row record;
	base_release_version text;
	base_release_environment text;
BEGIN
	SELECT draft.revision, draft.content_hash, draft.content_envelope,
		draft.frozen_at, workflow.status, workflow.base_release_id,
		package.package_id, package.type
	INTO draft_row
	FROM workshop_authoring_drafts AS draft
	JOIN workshop_package_version_workflows AS workflow
		ON workflow.work_item_id = draft.work_item_id
	JOIN workshop_packages AS package
		ON package.package_record_id = workflow.package_record_id
	WHERE draft.draft_id = NEW.draft_id
		AND draft.work_item_id = NEW.work_item_id
		AND workflow.package_record_id = NEW.package_record_id
	FOR SHARE OF draft, workflow, package;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop validation snapshot lineage is missing'
			USING ERRCODE = '23514';
	END IF;
	IF draft_row.status <> 'draft' OR draft_row.frozen_at IS NOT NULL THEN
		RAISE EXCEPTION 'Workshop validation snapshots require an editable draft'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.revision IS DISTINCT FROM draft_row.revision
		OR NEW.source_draft_hash IS DISTINCT FROM draft_row.content_hash
		OR NEW.content_envelope ->> 'schemaVersion' IS DISTINCT FROM '1'
		OR NEW.content_envelope #>> '{data,packageRecordId}'
			IS DISTINCT FROM NEW.package_record_id::text
		OR NEW.content_envelope #>> '{data,packageId}'
			IS DISTINCT FROM draft_row.package_id
		OR NEW.content_envelope #>> '{data,packageType}'
			IS DISTINCT FROM draft_row.type::text
		OR NEW.content_envelope #>> '{data,workItemId}'
			IS DISTINCT FROM NEW.work_item_id::text
		OR NEW.content_envelope #>> '{data,draftId}'
			IS DISTINCT FROM NEW.draft_id::text
		OR NEW.content_envelope #>> '{data,revision}'
			IS DISTINCT FROM NEW.revision::text
		OR NEW.content_envelope #>> '{data,sourceDraftHash}'
			IS DISTINCT FROM NEW.source_draft_hash
		OR NOT (draft_row.content_envelope @> (NEW.content_envelope #> '{data,draft}'))
		OR jsonb_typeof(draft_row.content_envelope #> '{data,assets}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.content_envelope #> '{data,assetSources}')
			IS DISTINCT FROM 'object'
		OR NEW.content_envelope #>> '{data,catalogHash}' !~ '^[0-9a-f]{64}$'
		OR jsonb_typeof(NEW.content_envelope #> '{data,trustedCatalog}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.content_envelope #> '{data,trustedCatalog,schemaVersion}')
			IS DISTINCT FROM 'number'
		OR (
			NEW.content_envelope #>> '{data,trustedCatalog,schemaVersion}' IS NULL
			OR NEW.content_envelope #>> '{data,trustedCatalog,schemaVersion}'
				NOT IN ('1', '2')
		)
		OR jsonb_typeof(NEW.content_envelope #> '{data,trustedCatalog,data}')
			IS DISTINCT FROM 'object' THEN
		RAISE EXCEPTION 'Workshop validation snapshot is not an exact Draft projection'
			USING ERRCODE = '23514';
	END IF;
	IF draft_row.base_release_id IS NULL THEN
		IF NEW.content_envelope #> '{data,baseRelease}' IS DISTINCT FROM 'null'::jsonb
			OR EXISTS (
				SELECT 1
				FROM jsonb_each(NEW.content_envelope #> '{data,assetSources}') AS source(asset_id, value)
				WHERE source.value ->> 'kind' IS DISTINCT FROM 'draft_private'
			) THEN
			RAISE EXCEPTION 'First-release validation cannot inherit release assets'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		SELECT version, environment::text
		INTO base_release_version, base_release_environment
		FROM workshop_package_releases
		WHERE release_id = draft_row.base_release_id
			AND package_record_id = NEW.package_record_id
		FOR SHARE;
		IF NOT FOUND
			OR NEW.content_envelope #>> '{data,baseRelease,releaseId}'
				IS DISTINCT FROM draft_row.base_release_id::text
			OR NEW.content_envelope #>> '{data,baseRelease,version}'
				IS DISTINCT FROM base_release_version THEN
			RAISE EXCEPTION 'Inherited validation must bind the exact latest PackageRelease'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF EXISTS (
		SELECT 1
		FROM jsonb_each(draft_row.content_envelope #> '{data,assets}')
			AS draft_asset(asset_id, value)
		FULL JOIN jsonb_each(NEW.content_envelope #> '{data,assetSources}')
			AS source(asset_id, value)
			USING (asset_id)
		LEFT JOIN workshop_package_release_assets AS inherited_asset
			ON draft_row.base_release_id IS NOT NULL
			AND inherited_asset.release_id = draft_row.base_release_id
			AND inherited_asset.package_record_id = NEW.package_record_id
			AND inherited_asset.asset_id::text = substring(source.asset_id from 7)
		WHERE draft_asset.asset_id IS NULL
			OR source.asset_id IS NULL
			OR draft_asset.asset_id
				!~ '^asset_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
			OR jsonb_typeof(draft_asset.value) IS DISTINCT FROM 'object'
			OR jsonb_typeof(source.value) IS DISTINCT FROM 'object'
			OR source.value ->> 'kind'
				IS DISTINCT FROM draft_asset.value #>> '{source,kind}'
			OR source.value ->> 'blobId'
				IS DISTINCT FROM draft_asset.value ->> 'blobId'
			OR (
				source.value ->> 'kind' = 'draft_private'
				AND source.value ->> 'privateObjectId'
					IS DISTINCT FROM draft_asset.value #>> '{source,privateObjectId}'
			) OR (
				source.value ->> 'kind' = 'inherited_release'
				AND (
					draft_row.base_release_id IS NULL
					OR inherited_asset.release_id IS NULL
					OR source.value ->> 'releaseId'
						IS DISTINCT FROM draft_row.base_release_id::text
					OR source.value ->> 'assetId' IS DISTINCT FROM source.asset_id
					OR draft_asset.value #>> '{source,releaseId}'
						IS DISTINCT FROM draft_row.base_release_id::text
					OR draft_asset.value #>> '{source,assetId}' IS DISTINCT FROM source.asset_id
					OR source.value ->> 'blobId' IS DISTINCT FROM inherited_asset.blob_id
					OR source.value ->> 'normalizerVersion'
						IS DISTINCT FROM inherited_asset.normalizer_version
					OR source.value ->> 'sha256' IS DISTINCT FROM inherited_asset.sha256
					OR source.value ->> 'mimeType' IS DISTINCT FROM inherited_asset.mime_type
					OR (source.value ->> 'width')::integer IS DISTINCT FROM inherited_asset.width
					OR (source.value ->> 'height')::integer IS DISTINCT FROM inherited_asset.height
					OR (source.value ->> 'byteLength')::bigint
						IS DISTINCT FROM inherited_asset.byte_length
					OR source.value ->> 'environment'
						IS DISTINCT FROM base_release_environment
				)
			) OR source.value ->> 'kind' NOT IN ('draft_private', 'inherited_release')
	) THEN
		RAISE EXCEPTION 'Workshop validation snapshot asset sources do not exactly cover its Draft'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_snapshot_sources_complete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	target_snapshot_id uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.snapshot_id ELSE NEW.snapshot_id END;
	target_content jsonb;
BEGIN
	SELECT snapshot.content_envelope INTO target_content
	FROM workshop_validation_snapshots AS snapshot
	WHERE snapshot.snapshot_id = target_snapshot_id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	IF EXISTS (
		SELECT 1
		FROM jsonb_each(target_content #> '{data,assetSources}') AS source(asset_id, value)
		LEFT JOIN workshop_validation_snapshot_private_image_sources AS projected
			ON projected.snapshot_id = target_snapshot_id
			AND 'asset_' || projected.asset_id::text = source.asset_id
			AND projected.private_object_id::text = source.value ->> 'privateObjectId'
			AND projected.blob_id = source.value ->> 'blobId'
		WHERE source.value ->> 'kind' = 'draft_private'
			AND projected.snapshot_id IS NULL
	) OR EXISTS (
		SELECT 1
		FROM workshop_validation_snapshot_private_image_sources AS projected
		WHERE projected.snapshot_id = target_snapshot_id
			AND (
				target_content #>> ARRAY[
					'data', 'assetSources', 'asset_' || projected.asset_id::text, 'kind'
				] IS DISTINCT FROM 'draft_private'
				OR target_content #>> ARRAY[
					'data', 'assetSources', 'asset_' || projected.asset_id::text,
					'privateObjectId'
				] IS DISTINCT FROM projected.private_object_id::text
				OR target_content #>> ARRAY[
					'data', 'assetSources', 'asset_' || projected.asset_id::text, 'blobId'
				] IS DISTINCT FROM projected.blob_id
			)
	) THEN
		RAISE EXCEPTION 'Workshop validation snapshot source projection is incomplete'
			USING ERRCODE = '23514';
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_submission_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	draft_row record;
	validation_snapshot jsonb;
	snapshot_base_release_id uuid;
	actual_mutable_bytes bigint;
	ledger_mutable_bytes bigint;
BEGIN
	SELECT draft.revision, draft.content_hash, draft.frozen_at,
		workflow.status, package.owner_profile_id
	INTO draft_row
	FROM workshop_authoring_drafts AS draft
	JOIN workshop_package_version_workflows AS workflow
		ON workflow.work_item_id = draft.work_item_id
	JOIN workshop_packages AS package
		ON package.package_record_id = workflow.package_record_id
	WHERE draft.draft_id = NEW.draft_id
		AND draft.work_item_id = NEW.work_item_id
		AND workflow.package_record_id = NEW.package_record_id;
	SELECT content_envelope INTO validation_snapshot
	FROM workshop_validation_snapshots
	WHERE snapshot_id = NEW.snapshot_id;
	snapshot_base_release_id := nullif(
		validation_snapshot #>> '{data,baseRelease,releaseId}', ''
	)::uuid;
	IF NOT FOUND
		OR draft_row.revision <> NEW.revision
		OR draft_row.content_hash <> validation_snapshot #>> '{data,sourceDraftHash}'
		OR draft_row.frozen_at IS NULL
		OR draft_row.status IS DISTINCT FROM 'awaiting_review'
		OR NOT EXISTS (
			SELECT 1
			FROM workshop_validation_runs AS run
			WHERE run.validation_run_id = NEW.validation_run_id
				AND run.status = 'completed'
				AND run.error_count = 0
				AND run.report_hash = NEW.report_hash
		) THEN
		RAISE EXCEPTION 'Workshop submission promotion is not atomic with its validated Draft'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_draft_private_image_references AS reference
		WHERE reference.draft_id = NEW.draft_id
	) THEN
		RAISE EXCEPTION 'Workshop submission promotion must release mutable image references'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM jsonb_each(NEW.content_envelope #> '{data,assets}') AS asset(asset_id, value)
		LEFT JOIN workshop_submission_private_image_references AS reference
			ON reference.submission_id = NEW.submission_id
			AND 'asset_' || reference.asset_id::text = asset.asset_id
			AND reference.private_object_id::text = asset.value #>> '{source,privateObjectId}'
			AND reference.blob_id = asset.value ->> 'blobId'
		LEFT JOIN workshop_package_releases AS base_release
			ON base_release.release_id = snapshot_base_release_id
			AND base_release.package_record_id = NEW.package_record_id
		LEFT JOIN workshop_package_release_assets AS inherited_asset
			ON inherited_asset.release_id = base_release.release_id
			AND inherited_asset.package_record_id = NEW.package_record_id
			AND inherited_asset.asset_id::text = substring(asset.asset_id from 7)
		WHERE asset.value -> 'source' IS DISTINCT FROM
			validation_snapshot #> ARRAY['data', 'assetSources', asset.asset_id]
			OR asset.value #>> '{source,kind}' NOT IN ('draft_private', 'inherited_release')
			OR (asset.value #>> '{source,kind}' = 'draft_private'
				AND reference.submission_id IS NULL)
			OR (asset.value #>> '{source,kind}' = 'inherited_release' AND (
				reference.submission_id IS NOT NULL
				OR base_release.release_id IS NULL
				OR inherited_asset.release_id IS NULL
				OR asset.value #>> '{source,releaseId}'
					IS DISTINCT FROM base_release.release_id::text
				OR asset.value #>> '{source,assetId}' IS DISTINCT FROM asset.asset_id
				OR asset.value ->> 'blobId' IS DISTINCT FROM inherited_asset.blob_id
				OR asset.value #>> '{source,blobId}' IS DISTINCT FROM inherited_asset.blob_id
				OR asset.value #>> '{source,normalizerVersion}'
					IS DISTINCT FROM inherited_asset.normalizer_version
				OR asset.value #>> '{source,sha256}' IS DISTINCT FROM inherited_asset.sha256
				OR asset.value #>> '{source,mimeType}' IS DISTINCT FROM inherited_asset.mime_type
				OR (asset.value #>> '{source,width}')::integer IS DISTINCT FROM inherited_asset.width
				OR (asset.value #>> '{source,height}')::integer IS DISTINCT FROM inherited_asset.height
				OR (asset.value #>> '{source,byteLength}')::bigint
					IS DISTINCT FROM inherited_asset.byte_length
				OR asset.value #>> '{source,environment}'
					IS DISTINCT FROM base_release.environment::text
			))
	) OR EXISTS (
		SELECT 1
		FROM workshop_submission_private_image_references AS reference
		WHERE reference.submission_id = NEW.submission_id
			AND (
				NEW.content_envelope #>> ARRAY[
					'data', 'assets', 'asset_' || reference.asset_id::text, 'source', 'kind'
				] IS DISTINCT FROM 'draft_private'
				OR NEW.content_envelope #>> ARRAY[
					'data', 'assets', 'asset_' || reference.asset_id::text,
					'source', 'privateObjectId'
				] IS DISTINCT FROM reference.private_object_id::text
				OR NEW.content_envelope #>> ARRAY[
					'data', 'assets', 'asset_' || reference.asset_id::text, 'blobId'
				] IS DISTINCT FROM reference.blob_id
			)
	) THEN
		RAISE EXCEPTION 'Workshop submission image retention is incomplete'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_submission_private_image_references AS reference
		JOIN workshop_private_image_objects AS object
			ON object.private_object_id = reference.private_object_id
			AND object.package_record_id = reference.package_record_id
			AND object.blob_id = reference.blob_id
		WHERE reference.submission_id = NEW.submission_id
			AND (
				object.state IS DISTINCT FROM 'active'
				OR object.reference_count <= 0
				OR object.mutable_reference_count <> 0
				OR object.quota_released_at IS NULL
				OR object.unreferenced_at IS NOT NULL
			)
	) THEN
		RAISE EXCEPTION 'Workshop submission private image quota was not released atomically'
			USING ERRCODE = '23514';
	END IF;
	IF draft_row.owner_profile_id IS NOT NULL THEN
		SELECT coalesce(sum(draft.payload_bytes), 0)::bigint
		INTO actual_mutable_bytes
		FROM workshop_authoring_drafts AS draft
		JOIN workshop_package_version_workflows AS workflow
			ON workflow.work_item_id = draft.work_item_id
		JOIN workshop_packages AS package
			ON package.package_record_id = workflow.package_record_id
		WHERE package.owner_profile_id = draft_row.owner_profile_id
			AND workflow.status = 'draft'
			AND draft.frozen_at IS NULL;
		SELECT usage.mutable_draft_bytes INTO ledger_mutable_bytes
		FROM workshop_profile_usage AS usage
		WHERE usage.profile_id = draft_row.owner_profile_id;
		IF ledger_mutable_bytes IS NULL OR ledger_mutable_bytes <> actual_mutable_bytes THEN
			RAISE EXCEPTION 'Workshop mutable Draft quota was not released atomically'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_work_item_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF NEW.status = 'draft' THEN
		RETURN NEW;
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM workshop_submissions AS submission
		WHERE submission.work_item_id = NEW.work_item_id
			AND submission.package_record_id = NEW.package_record_id
	) THEN
		RAISE EXCEPTION 'Workshop workflow state requires its immutable submission'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_workflow_publication_state_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	workflow_row record;
BEGIN
	SELECT status, package_record_id, work_item_id
	INTO workflow_row
	FROM workshop_package_version_workflows
	WHERE package_record_id = NEW.package_record_id
		AND work_item_id = NEW.work_item_id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_release_publications AS publication
		WHERE publication.package_record_id = workflow_row.package_record_id
			AND publication.work_item_id = workflow_row.work_item_id
			AND (
				(publication.status = 'running'
					AND workflow_row.status IS DISTINCT FROM 'publishing')
				OR (publication.status = 'failed'
					AND workflow_row.status IS DISTINCT FROM 'publish_failed')
				OR (publication.status = 'succeeded'
					AND workflow_row.status IS DISTINCT FROM 'published')
			)
	) THEN
		RAISE EXCEPTION 'Workshop workflow state must remain closed over its publication'
			USING ERRCODE = '23514';
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_authoring_drafts_guard_update BEFORE UPDATE ON workshop_authoring_drafts FOR EACH ROW EXECUTE FUNCTION workshop_guard_draft_update();
--> statement-breakpoint
CREATE TRIGGER workshop_blob_cleanup_batches_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_blob_cleanup_batches FOR EACH ROW EXECUTE FUNCTION workshop_guard_blob_cleanup_batch();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_blob_cleanup_batches_validate_commit AFTER INSERT OR UPDATE ON workshop_blob_cleanup_batches DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_blob_cleanup_batch_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_blob_cleanup_batches_validate_handoff AFTER INSERT ON workshop_blob_cleanup_batches DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_cleanup_handoff_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_blob_cleanup_items_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_blob_cleanup_items FOR EACH ROW EXECUTE FUNCTION workshop_guard_blob_cleanup_item();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_blob_cleanup_items_validate_commit AFTER INSERT OR UPDATE ON workshop_blob_cleanup_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_blob_cleanup_batch_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_blob_cleanup_runs_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_blob_cleanup_runs FOR EACH ROW EXECUTE FUNCTION workshop_guard_blob_cleanup_run();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_blob_cleanup_runs_validate_commit AFTER INSERT OR UPDATE ON workshop_blob_cleanup_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_blob_cleanup_batch_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_blob_cleanup_sources_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_blob_cleanup_sources FOR EACH ROW EXECUTE FUNCTION workshop_guard_blob_cleanup_source();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_blob_cleanup_sources_validate_commit AFTER INSERT ON workshop_blob_cleanup_sources DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_blob_cleanup_batch_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_draft_private_images_immutable BEFORE UPDATE ON workshop_draft_private_image_references FOR EACH ROW EXECUTE FUNCTION workshop_reject_row_update();
--> statement-breakpoint
CREATE TRIGGER workshop_draft_private_images_sync_count AFTER INSERT OR DELETE ON workshop_draft_private_image_references FOR EACH ROW EXECUTE FUNCTION workshop_sync_private_image_reference_count();
--> statement-breakpoint
CREATE TRIGGER workshop_image_upload_intents_guard_purpose_update BEFORE UPDATE OF purpose ON workshop_image_upload_intents FOR EACH ROW EXECUTE FUNCTION workshop_guard_image_upload_intent_purpose_update();
--> statement-breakpoint
CREATE TRIGGER workshop_image_upload_intents_guard_update BEFORE UPDATE ON workshop_image_upload_intents FOR EACH ROW EXECUTE FUNCTION workshop_guard_image_upload_intent_update();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_image_upload_intents_ready_commit AFTER UPDATE OF state ON workshop_image_upload_intents DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (old.state = 'processing'::workshop_image_upload_intent_state AND new.state = 'ready'::workshop_image_upload_intent_state) EXECUTE FUNCTION workshop_validate_image_ready_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_image_upload_intents_retention_policy_guard BEFORE INSERT OR UPDATE OF retention_policy_version ON workshop_image_upload_intents FOR EACH ROW EXECUTE FUNCTION workshop_guard_upload_retention_policy();
--> statement-breakpoint
CREATE TRIGGER workshop_image_upload_intents_validate_insert BEFORE INSERT ON workshop_image_upload_intents FOR EACH ROW EXECUTE FUNCTION workshop_validate_image_upload_intent_insert();
--> statement-breakpoint
CREATE TRIGGER workshop_package_asset_identities_guard_delete BEFORE DELETE ON workshop_package_asset_identities FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_identity_delete();
--> statement-breakpoint
CREATE TRIGGER workshop_package_asset_identities_immutable BEFORE UPDATE ON workshop_package_asset_identities FOR EACH ROW EXECUTE FUNCTION workshop_reject_row_update();
--> statement-breakpoint
CREATE TRIGGER workshop_package_audit_events_immutable BEFORE DELETE OR UPDATE ON workshop_package_audit_events FOR EACH ROW EXECUTE FUNCTION workshop_reject_package_audit_event_mutation();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_package_audit_events_review_commit AFTER INSERT ON workshop_package_audit_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_review_audit_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_package_entry_identities_guard_delete BEFORE DELETE ON workshop_package_entry_identities FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_identity_delete();
--> statement-breakpoint
CREATE TRIGGER workshop_package_entry_identities_immutable BEFORE UPDATE ON workshop_package_entry_identities FOR EACH ROW EXECUTE FUNCTION workshop_reject_row_update();
--> statement-breakpoint
CREATE TRIGGER workshop_package_release_assets_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_package_release_assets FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_release_projection();
--> statement-breakpoint
CREATE TRIGGER workshop_package_release_authoring_snapshots_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_package_release_authoring_snapshots FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_release_projection();
--> statement-breakpoint
CREATE TRIGGER workshop_package_release_entries_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_package_release_entries FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_release_projection();
--> statement-breakpoint
CREATE TRIGGER workshop_package_release_registry_states_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_package_release_registry_states FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_release_registry_state();
--> statement-breakpoint
CREATE TRIGGER workshop_package_release_relations_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_package_release_relations FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_release_projection();
--> statement-breakpoint
CREATE TRIGGER workshop_package_releases_availability_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_package_releases FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_release_availability();
--> statement-breakpoint
CREATE TRIGGER workshop_package_releases_insert_guard BEFORE INSERT ON workshop_package_releases FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_release_insert();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_package_releases_validate_commit AFTER INSERT ON workshop_package_releases DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_package_release_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_package_releases_validate_time_closure AFTER INSERT ON workshop_package_releases DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_package_release_time_closure();
--> statement-breakpoint
CREATE TRIGGER workshop_package_version_workflows_guard_delete BEFORE DELETE ON workshop_package_version_workflows FOR EACH ROW EXECUTE FUNCTION workshop_guard_work_item_delete();
--> statement-breakpoint
CREATE TRIGGER workshop_package_version_workflows_guard_update BEFORE UPDATE ON workshop_package_version_workflows FOR EACH ROW EXECUTE FUNCTION workshop_guard_work_item_transition();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_package_version_workflows_review_commit AFTER INSERT OR UPDATE OF status ON workshop_package_version_workflows DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_review_workflow_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_package_version_workflows_revision_commit AFTER INSERT OR UPDATE OF revised_from_submission_id ON workshop_package_version_workflows DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_rejected_revision_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_package_version_workflows_submission_commit AFTER INSERT OR UPDATE OF status ON workshop_package_version_workflows DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_work_item_submission();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_package_version_workflows_validate_publication_commit AFTER UPDATE ON workshop_package_version_workflows DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_workflow_publication_state_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_packages_availability_guard BEFORE INSERT OR UPDATE ON workshop_packages FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_availability();
--> statement-breakpoint
CREATE TRIGGER workshop_packages_identity_immutable BEFORE UPDATE ON workshop_packages FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_identity();
--> statement-breakpoint
CREATE TRIGGER workshop_packages_private_images_guard_delete BEFORE DELETE ON workshop_packages FOR EACH ROW EXECUTE FUNCTION workshop_release_package_private_image_quota();
--> statement-breakpoint
CREATE TRIGGER workshop_packages_publication_cleanup_guard_delete BEFORE DELETE ON workshop_packages FOR EACH ROW EXECUTE FUNCTION workshop_guard_package_publication_delete();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_packages_validate_first_publication AFTER UPDATE OF first_published_at ON workshop_packages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_first_publication_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_private_image_objects_guard_update BEFORE UPDATE ON workshop_private_image_objects FOR EACH ROW EXECUTE FUNCTION workshop_guard_private_image_object_update();
--> statement-breakpoint
CREATE TRIGGER workshop_private_image_objects_no_delete BEFORE DELETE ON workshop_private_image_objects FOR EACH ROW EXECUTE FUNCTION workshop_reject_row_update();
--> statement-breakpoint
CREATE TRIGGER workshop_private_image_objects_reconciliation_guard BEFORE UPDATE ON workshop_private_image_objects FOR EACH ROW EXECUTE FUNCTION workshop_guard_private_image_reconciliation_update();
--> statement-breakpoint
CREATE TRIGGER workshop_private_image_objects_validate_insert BEFORE INSERT ON workshop_private_image_objects FOR EACH ROW EXECUTE FUNCTION workshop_validate_private_image_insert();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_private_images_activation_commit AFTER UPDATE OF state ON workshop_private_image_objects DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (old.state = 'planned'::workshop_private_image_object_state AND new.state = 'active'::workshop_private_image_object_state) EXECUTE FUNCTION workshop_validate_private_image_activation_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_publication_attempts_canonical_lease_expiry_guard BEFORE UPDATE ON workshop_publication_attempts FOR EACH ROW EXECUTE FUNCTION workshop_guard_canonical_attempt_lease_expiry();
--> statement-breakpoint
CREATE TRIGGER workshop_publication_attempts_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_publication_attempts FOR EACH ROW EXECUTE FUNCTION workshop_guard_publication_attempt();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_publication_attempts_validate_commit AFTER INSERT OR UPDATE ON workshop_publication_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_publication_attempt_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_publication_builds_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_publication_builds FOR EACH ROW EXECUTE FUNCTION workshop_guard_publication_build();
--> statement-breakpoint
CREATE TRIGGER workshop_publisher_profiles_identity_immutable BEFORE DELETE OR UPDATE ON workshop_publisher_profiles FOR EACH ROW EXECUTE FUNCTION workshop_guard_profile_identity();
--> statement-breakpoint
CREATE TRIGGER workshop_publisher_profiles_public_projection_guard BEFORE INSERT OR UPDATE ON workshop_publisher_profiles FOR EACH ROW EXECUTE FUNCTION workshop_guard_profile_public_projection();
--> statement-breakpoint
CREATE TRIGGER workshop_registry_heads_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_registry_heads FOR EACH ROW EXECUTE FUNCTION workshop_guard_registry_head();
--> statement-breakpoint
CREATE TRIGGER workshop_registry_objects_cleanup_delete_guard BEFORE DELETE ON workshop_registry_objects FOR EACH ROW EXECUTE FUNCTION workshop_guard_registry_object_cleanup_delete();
--> statement-breakpoint
CREATE TRIGGER workshop_registry_objects_write_guard BEFORE INSERT OR UPDATE ON workshop_registry_objects FOR EACH ROW EXECUTE FUNCTION workshop_guard_registry_object();
--> statement-breakpoint
CREATE TRIGGER workshop_registry_publication_requests_cleanup_delete_guard BEFORE DELETE ON workshop_registry_publication_requests FOR EACH ROW EXECUTE FUNCTION workshop_guard_registry_request_cleanup_delete();
--> statement-breakpoint
CREATE TRIGGER workshop_registry_publication_requests_write_guard BEFORE INSERT OR UPDATE ON workshop_registry_publication_requests FOR EACH ROW EXECUTE FUNCTION workshop_guard_registry_publication_request();
--> statement-breakpoint
CREATE TRIGGER workshop_registry_snapshots_cleanup_delete_guard BEFORE DELETE ON workshop_registry_snapshots FOR EACH ROW EXECUTE FUNCTION workshop_guard_registry_snapshot_cleanup_delete();
--> statement-breakpoint
CREATE TRIGGER workshop_registry_snapshots_write_guard BEFORE INSERT OR UPDATE ON workshop_registry_snapshots FOR EACH ROW EXECUTE FUNCTION workshop_guard_registry_snapshot();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_release_publication_artifact_build_validate_commit AFTER UPDATE ON workshop_release_publication_objects DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_artifact_build_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_release_publication_objects_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_release_publication_objects FOR EACH ROW EXECUTE FUNCTION workshop_guard_release_publication_object();
--> statement-breakpoint
CREATE TRIGGER workshop_release_publications_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_release_publications FOR EACH ROW EXECUTE FUNCTION workshop_guard_release_publication();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_release_publications_validate_legacy_configuration AFTER UPDATE OF execution_schema_version ON workshop_release_publications DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_legacy_publication_configuration_commit();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_release_publications_validate_state_commit AFTER UPDATE ON workshop_release_publications DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_release_publication_state_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_review_decisions_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_review_decisions FOR EACH ROW EXECUTE FUNCTION workshop_guard_review_decision();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_review_decisions_validate_commit AFTER INSERT ON workshop_review_decisions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_review_decision_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_review_feedback_immutable BEFORE DELETE OR UPDATE ON workshop_review_feedback FOR EACH ROW EXECUTE FUNCTION workshop_guard_review_feedback();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_review_feedback_validate_commit AFTER INSERT ON workshop_review_feedback DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_review_feedback_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_role_grants_guard_update BEFORE DELETE OR UPDATE ON workshop_role_grants FOR EACH ROW EXECUTE FUNCTION workshop_guard_role_grant_update();
--> statement-breakpoint
CREATE TRIGGER workshop_security_audit_events_immutable BEFORE DELETE OR UPDATE ON workshop_security_audit_events FOR EACH ROW EXECUTE FUNCTION workshop_reject_security_audit_event_mutation();
--> statement-breakpoint
CREATE TRIGGER workshop_submission_private_images_immutable BEFORE DELETE OR UPDATE ON workshop_submission_private_image_references FOR EACH ROW EXECUTE FUNCTION workshop_guard_submission_private_reference();
--> statement-breakpoint
CREATE TRIGGER workshop_submission_private_images_sync_count AFTER INSERT OR DELETE ON workshop_submission_private_image_references FOR EACH ROW EXECUTE FUNCTION workshop_sync_submission_private_image_reference();
--> statement-breakpoint
CREATE TRIGGER workshop_submission_review_claims_guard BEFORE INSERT OR UPDATE ON workshop_submission_review_claims FOR EACH ROW EXECUTE FUNCTION workshop_guard_submission_review_claim();
--> statement-breakpoint
CREATE TRIGGER workshop_submissions_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_submissions FOR EACH ROW EXECUTE FUNCTION workshop_guard_submission();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_submissions_validate_commit AFTER INSERT ON workshop_submissions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_submission_commit();
--> statement-breakpoint
CREATE TRIGGER workshop_validation_rules_immutable BEFORE DELETE OR UPDATE ON workshop_validation_rules FOR EACH ROW EXECUTE FUNCTION workshop_guard_validation_rule();
--> statement-breakpoint
CREATE TRIGGER workshop_validation_ruleset_rules_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_validation_ruleset_rules FOR EACH ROW EXECUTE FUNCTION workshop_guard_ruleset_member();
--> statement-breakpoint
CREATE TRIGGER workshop_validation_rulesets_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_validation_rulesets FOR EACH ROW EXECUTE FUNCTION workshop_guard_validation_ruleset();
--> statement-breakpoint
CREATE TRIGGER workshop_validation_runs_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_validation_runs FOR EACH ROW EXECUTE FUNCTION workshop_guard_validation_run();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_validation_snapshot_private_images_complete AFTER INSERT OR DELETE ON workshop_validation_snapshot_private_image_sources DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_snapshot_sources_complete();
--> statement-breakpoint
CREATE TRIGGER workshop_validation_snapshot_private_images_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_validation_snapshot_private_image_sources FOR EACH ROW EXECUTE FUNCTION workshop_guard_snapshot_private_source();
--> statement-breakpoint
CREATE TRIGGER workshop_validation_snapshots_immutable BEFORE DELETE OR UPDATE ON workshop_validation_snapshots FOR EACH ROW EXECUTE FUNCTION workshop_guard_validation_snapshot();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_validation_snapshots_sources_complete AFTER INSERT ON workshop_validation_snapshots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workshop_validate_snapshot_sources_complete();
--> statement-breakpoint
CREATE TRIGGER workshop_validation_snapshots_validate_insert BEFORE INSERT ON workshop_validation_snapshots FOR EACH ROW EXECUTE FUNCTION workshop_validate_snapshot_insert();
--> statement-breakpoint
ALTER TABLE workshop_publisher_profiles
  ENABLE ALWAYS TRIGGER workshop_publisher_profiles_public_projection_guard;
