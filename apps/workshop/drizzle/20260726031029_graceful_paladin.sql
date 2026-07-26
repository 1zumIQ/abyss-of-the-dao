ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_ttl";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_deletion_shape";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD COLUMN "retention_policy_version" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ALTER COLUMN "retention_policy_version" SET DEFAULT 2;--> statement-breakpoint
CREATE FUNCTION "workshop_guard_upload_retention_policy"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_image_upload_intents_retention_policy_guard"
BEFORE INSERT OR UPDATE OF "retention_policy_version"
ON "workshop_image_upload_intents"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_upload_retention_policy"();--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects"
  DISABLE TRIGGER "workshop_private_image_objects_guard_update";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects"
  DISABLE TRIGGER "workshop_private_image_objects_reconciliation_guard";--> statement-breakpoint
UPDATE "workshop_private_image_objects"
SET
  "reconcile_until_at" = "pending_delete_at" + interval '30 minutes',
  "delete_next_attempt_at" = CASE
    WHEN "reconciled_at" IS NULL THEN least(
      "delete_next_attempt_at",
      "pending_delete_at" + interval '30 minutes'
    )
    ELSE "delete_next_attempt_at"
  END,
  "updated_at" = greatest("updated_at", statement_timestamp())
WHERE "state" = 'abandoned';--> statement-breakpoint
UPDATE "workshop_private_image_objects"
SET
  "delete_next_attempt_at" = least(
    "delete_next_attempt_at",
    "pending_delete_at" + interval '30 minutes'
  ),
  "updated_at" = greatest("updated_at", statement_timestamp())
WHERE "state" = 'abandoning';--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_private_image_object_update"()
RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_private_image_reconciliation_update"()
RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects"
  ENABLE TRIGGER "workshop_private_image_objects_guard_update";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects"
  ENABLE TRIGGER "workshop_private_image_objects_reconciliation_guard";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_retention_policy_version" CHECK ("workshop_image_upload_intents"."retention_policy_version" in (
      1,
      2
    ));--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_ttl" CHECK ("workshop_image_upload_intents"."upload_token_expires_at" > "workshop_image_upload_intents"."created_at"
      and "workshop_image_upload_intents"."upload_token_expires_at" <= "workshop_image_upload_intents"."created_at" + interval '10 minutes'
      and "workshop_image_upload_intents"."expires_at" >= "workshop_image_upload_intents"."upload_token_expires_at"
      and (
        ("workshop_image_upload_intents"."retention_policy_version"
          = 1
          and "workshop_image_upload_intents"."expires_at" <= "workshop_image_upload_intents"."created_at" + interval '24 hours')
        or ("workshop_image_upload_intents"."retention_policy_version"
          = 2
          and "workshop_image_upload_intents"."expires_at" <= "workshop_image_upload_intents"."created_at" + interval '6 hours')
      ));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_deletion_shape" CHECK ((("workshop_private_image_objects"."state" in ('pending_delete', 'deleted', 'abandoning', 'abandoned'))
        = ("workshop_private_image_objects"."pending_delete_at" is not null))
      and (("workshop_private_image_objects"."state" in ('deleted', 'abandoned'))
        = ("workshop_private_image_objects"."deleted_at" is not null))
      and ("workshop_private_image_objects"."state" not in ('pending_delete', 'deleted')
        or "workshop_private_image_objects"."pending_delete_at" >= "workshop_private_image_objects"."unreferenced_at" + interval '24 hours')
      and ("workshop_private_image_objects"."state" <> 'abandoning' or "workshop_private_image_objects"."delete_lease_acquired_at" is null
        or "workshop_private_image_objects"."delete_lease_acquired_at"
          >= "workshop_private_image_objects"."pending_delete_at" + interval '3 minutes')
      and ("workshop_private_image_objects"."state" <> 'abandoned'
        or "workshop_private_image_objects"."deleted_at" >= "workshop_private_image_objects"."pending_delete_at" + interval '3 minutes')
      and (("workshop_private_image_objects"."state" = 'abandoned') = ("workshop_private_image_objects"."reconcile_until_at" is not null))
      and ("workshop_private_image_objects"."reconciled_at" is null or "workshop_private_image_objects"."state" = 'abandoned')
      and ("workshop_private_image_objects"."reconcile_until_at" is null
        or "workshop_private_image_objects"."reconcile_until_at" = "workshop_private_image_objects"."pending_delete_at" + interval '30 minutes')
      and ("workshop_private_image_objects"."reconciled_at" is null
        or "workshop_private_image_objects"."reconciled_at" >= "workshop_private_image_objects"."reconcile_until_at"));
