CREATE TYPE "public"."workshop_blob_cleanup_item_status" AS ENUM('pending', 'deleting', 'failed', 'deleted');--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_cleanup_object_kind" AS ENUM('asset', 'artifact', 'registry_release_document');--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_cleanup_run_status" AS ENUM('active', 'terminal');--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_cleanup_status" AS ENUM('waiting_for_workflows', 'pending', 'running', 'failed', 'succeeded');--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_environment" AS ENUM('preview', 'production');--> statement-breakpoint
CREATE TYPE "public"."workshop_cleanup_outbox_topic" AS ENUM('asset_expiry', 'asset_gc', 'publication_cleanup');--> statement-breakpoint
CREATE TYPE "public"."workshop_image_upload_intent_state" AS ENUM('reserved', 'uploaded', 'processing', 'ready', 'attached', 'failed', 'expired');--> statement-breakpoint
CREATE TYPE "public"."workshop_package_release_entry_kind" AS ENUM('worldbook', 'character', 'regex');--> statement-breakpoint
CREATE TYPE "public"."workshop_package_release_entry_order_group" AS ENUM('worldbook', 'regex');--> statement-breakpoint
CREATE TYPE "public"."workshop_package_release_relation_kind" AS ENUM('dependency', 'conflict');--> statement-breakpoint
CREATE TYPE "public"."workshop_package_release_relation_target_kind" AS ENUM('component', 'package');--> statement-breakpoint
CREATE TYPE "public"."workshop_package_type" AS ENUM('dlc', 'mod');--> statement-breakpoint
CREATE TYPE "public"."workshop_private_image_object_state" AS ENUM('planned', 'active', 'pending_delete', 'deleted', 'abandoning', 'abandoned');--> statement-breakpoint
CREATE TYPE "public"."workshop_profile_status" AS ENUM('active', 'banned');--> statement-breakpoint
CREATE TYPE "public"."workshop_publication_attempt_reason" AS ENUM('initial', 'manual_retry');--> statement-breakpoint
CREATE TYPE "public"."workshop_publication_attempt_status" AS ENUM('pending', 'running', 'failed', 'succeeded');--> statement-breakpoint
CREATE TYPE "public"."workshop_publication_object_kind" AS ENUM('asset', 'artifact');--> statement-breakpoint
CREATE TYPE "public"."workshop_publication_object_status" AS ENUM('planned', 'written', 'verified');--> statement-breakpoint
CREATE TYPE "public"."workshop_registry_object_kind" AS ENUM('index', 'release_document');--> statement-breakpoint
CREATE TYPE "public"."workshop_registry_object_status" AS ENUM('planned', 'written', 'verified');--> statement-breakpoint
CREATE TYPE "public"."workshop_registry_request_kind" AS ENUM('release_published', 'package_withdrawn', 'package_restored', 'release_yanked', 'release_restored', 'publisher_profile_changed', 'card_manifests_changed', 'snapshot_renewal');--> statement-breakpoint
CREATE TYPE "public"."workshop_registry_request_status" AS ENUM('pending', 'running', 'failed', 'succeeded');--> statement-breakpoint
CREATE TYPE "public"."workshop_registry_snapshot_status" AS ENUM('building', 'ready', 'published', 'failed');--> statement-breakpoint
CREATE TYPE "public"."workshop_release_publication_status" AS ENUM('pending', 'running', 'failed', 'succeeded');--> statement-breakpoint
CREATE TYPE "public"."workshop_review_decision_outcome" AS ENUM('approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."workshop_role" AS ENUM('moderator', 'admin');--> statement-breakpoint
CREATE TYPE "public"."workshop_role_grant_source" AS ENUM('bootstrap', 'admin', 'operator');--> statement-breakpoint
CREATE TYPE "public"."workshop_validation_run_status" AS ENUM('queued', 'running', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."workshop_validation_severity" AS ENUM('error', 'warning', 'info');--> statement-breakpoint
CREATE TYPE "public"."workshop_work_item_status" AS ENUM('draft', 'submitted', 'awaiting_review', 'rejected', 'approved', 'publishing', 'publish_failed', 'published');--> statement-breakpoint
CREATE SEQUENCE "public"."workshop_registry_generation_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."workshop_registry_queue_ordinal_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_try_public_display_name(value text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE STRICT
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	character_index integer;
	code_point integer;
	projected text;
	trim_characters constant text := chr(9) || chr(10) || chr(11) || chr(12)
		|| chr(13) || chr(32) || chr(160) || chr(5760) || chr(8192) || chr(8193)
		|| chr(8194) || chr(8195) || chr(8196) || chr(8197) || chr(8198)
		|| chr(8199) || chr(8200) || chr(8201) || chr(8202) || chr(8232)
		|| chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279);
BEGIN
	FOR character_index IN 1..char_length("value") LOOP
		code_point := ascii(substr("value", character_index, 1));
		IF code_point BETWEEN 0 AND 31
			OR code_point BETWEEN 127 AND 159
			OR code_point IN (1564, 8206, 8207, 8232, 8233)
			OR code_point BETWEEN 8234 AND 8238
			OR code_point BETWEEN 8294 AND 8297 THEN
			RETURN NULL;
		END IF;
	END LOOP;

	projected := normalize(btrim("value", trim_characters), NFC);
	IF workshop_utf16_length(projected) NOT BETWEEN 1 AND 100 THEN
		RETURN NULL;
	END IF;
	RETURN projected;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_utf16_length(value text)
 RETURNS integer
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE STRICT
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	character_index integer;
	code_point integer;
	result integer := char_length("value");
BEGIN
	FOR character_index IN 1..char_length("value") LOOP
		code_point := ascii(substr("value", character_index, 1));
		IF code_point > 65535 THEN
			result := result + 1;
		END IF;
	END LOOP;
	RETURN result;
END;
$function$;
--> statement-breakpoint
CREATE TABLE "workshop_package_audit_events" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"actor_profile_id" uuid,
	"details_envelope" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_audit_events_review_actor_unique" UNIQUE("event_id","package_record_id","actor_profile_id"),
	CONSTRAINT "workshop_package_audit_events_event_id_v7" CHECK ("workshop_package_audit_events"."event_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_package_audit_events_details_envelope" CHECK ((
    jsonb_typeof("workshop_package_audit_events"."details_envelope") = 'object'
    and jsonb_typeof("workshop_package_audit_events"."details_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_audit_events"."details_envelope" -> 'data') = 'object'
  ) is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_authoring_draft_slices" (
	"draft_id" uuid NOT NULL,
	"draft_revision" bigint NOT NULL,
	"kind" text NOT NULL,
	"item_key" text DEFAULT '' NOT NULL,
	"value_envelope" jsonb NOT NULL,
	"value_hash" text NOT NULL,
	"value_bytes" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_authoring_draft_slices_pk" PRIMARY KEY("draft_id","kind","item_key"),
	CONSTRAINT "workshop_authoring_draft_slices_revision_positive" CHECK ("workshop_authoring_draft_slices"."draft_revision" > 0 and "workshop_authoring_draft_slices"."draft_revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_authoring_draft_slices_address" CHECK ((
      "workshop_authoring_draft_slices"."kind" in ('basic', 'relations', 'readme', 'ordering', 'assets')
      and "workshop_authoring_draft_slices"."item_key" = ''
    ) or (
      "workshop_authoring_draft_slices"."kind" = 'entry'
      and "workshop_authoring_draft_slices"."item_key" ~ '^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    ) or (
      "workshop_authoring_draft_slices"."kind" = 'style'
      and "workshop_authoring_draft_slices"."item_key" ~ '^assets/[a-z][a-z0-9_-]*\.css$'
    )),
	CONSTRAINT "workshop_authoring_draft_slices_value_envelope" CHECK ((
    jsonb_typeof("workshop_authoring_draft_slices"."value_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'data') = 'object'
  ) is true),
	CONSTRAINT "workshop_authoring_draft_slices_value_hash_format" CHECK ("workshop_authoring_draft_slices"."value_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_authoring_draft_slices_value_bytes_nonnegative" CHECK ("workshop_authoring_draft_slices"."value_bytes" between 0 and 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "workshop_authoring_drafts" (
	"draft_id" uuid PRIMARY KEY NOT NULL,
	"work_item_id" uuid NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"content_envelope" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"payload_bytes" bigint NOT NULL,
	"base_content_hash" text NOT NULL,
	"base_payload_bytes" bigint NOT NULL,
	"created_by_profile_id" uuid NOT NULL,
	"updated_by_profile_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"frozen_at" timestamp with time zone,
	CONSTRAINT "workshop_authoring_drafts_draft_work_item_unique" UNIQUE("draft_id","work_item_id"),
	CONSTRAINT "workshop_authoring_drafts_draft_id_v7" CHECK ("workshop_authoring_drafts"."draft_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_authoring_drafts_revision_nonnegative" CHECK ("workshop_authoring_drafts"."revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_authoring_drafts_content_envelope" CHECK ((
    jsonb_typeof("workshop_authoring_drafts"."content_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'data') = 'object'
  ) is true),
	CONSTRAINT "workshop_authoring_drafts_content_hash_format" CHECK ("workshop_authoring_drafts"."content_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_authoring_drafts_payload_bytes_nonnegative" CHECK ("workshop_authoring_drafts"."payload_bytes" between 0 and 9007199254740991),
	CONSTRAINT "workshop_authoring_drafts_base_content_hash_format" CHECK ("workshop_authoring_drafts"."base_content_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_authoring_drafts_base_payload_bytes_nonnegative" CHECK ("workshop_authoring_drafts"."base_payload_bytes" between 0 and 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "workshop_package_version_workflows" (
	"work_item_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"base_release_id" uuid,
	"revised_from_submission_id" uuid,
	"status" "workshop_work_item_status" DEFAULT 'draft' NOT NULL,
	"created_by_profile_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "workshop_package_version_workflows_package_work_item_unique" UNIQUE("package_record_id","work_item_id"),
	CONSTRAINT "workshop_package_version_workflows_work_item_id_v7" CHECK ("workshop_package_version_workflows"."work_item_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_package_version_workflows_base_release_id_v7" CHECK ("workshop_package_version_workflows"."base_release_id" is null or "workshop_package_version_workflows"."base_release_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_package_version_workflows_revised_submission_id_v7" CHECK ("workshop_package_version_workflows"."revised_from_submission_id" is null or "workshop_package_version_workflows"."revised_from_submission_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_package_version_workflows_terminal_state" CHECK ((
      "workshop_package_version_workflows"."status" in ('rejected', 'published')
      and "workshop_package_version_workflows"."completed_at" is not null
    ) or (
      "workshop_package_version_workflows"."status" not in ('rejected', 'published')
      and "workshop_package_version_workflows"."completed_at" is null
    ))
);
--> statement-breakpoint
CREATE TABLE "workshop_draft_private_image_references" (
	"draft_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"private_object_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_draft_private_image_references_pk" PRIMARY KEY("draft_id","asset_id"),
	CONSTRAINT "workshop_draft_private_images_draft_object_unique" UNIQUE("draft_id","private_object_id")
);
--> statement-breakpoint
CREATE TABLE "workshop_image_normalization_permits" (
	"permit_id" uuid PRIMARY KEY NOT NULL,
	"upload_intent_id" uuid NOT NULL,
	"owner_profile_id" uuid NOT NULL,
	"environment" "workshop_blob_environment" NOT NULL,
	"global_slot" smallint NOT NULL,
	"owner_slot" smallint NOT NULL,
	"acquired_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "workshop_image_normalization_permits_intent_unique" UNIQUE("upload_intent_id"),
	CONSTRAINT "workshop_image_normalization_permits_global_slot_unique" UNIQUE("environment","global_slot"),
	CONSTRAINT "workshop_image_normalization_permits_owner_slot_unique" UNIQUE("environment","owner_profile_id","owner_slot"),
	CONSTRAINT "workshop_image_normalization_permits_id_v7" CHECK ("workshop_image_normalization_permits"."permit_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_image_normalization_permits_global_slot" CHECK ("workshop_image_normalization_permits"."global_slot" between 1
        and 2),
	CONSTRAINT "workshop_image_normalization_permits_owner_slot" CHECK ("workshop_image_normalization_permits"."owner_slot" between 1
        and 1),
	CONSTRAINT "workshop_image_normalization_permits_ttl" CHECK ("workshop_image_normalization_permits"."expires_at" > "workshop_image_normalization_permits"."acquired_at"
        and "workshop_image_normalization_permits"."expires_at" <= "workshop_image_normalization_permits"."acquired_at" + interval '2 minutes')
);
--> statement-breakpoint
CREATE TABLE "workshop_image_upload_intents" (
	"upload_intent_id" uuid PRIMARY KEY NOT NULL,
	"client_request_id" uuid NOT NULL,
	"owner_profile_id" uuid NOT NULL,
	"package_record_id" uuid,
	"draft_id" uuid,
	"environment" "workshop_blob_environment" NOT NULL,
	"state" "workshop_image_upload_intent_state" DEFAULT 'reserved' NOT NULL,
	"quarantine_pathname" text NOT NULL,
	"purpose" text DEFAULT 'asset' NOT NULL,
	"declared_byte_length" bigint NOT NULL,
	"uploaded_byte_length" bigint,
	"reserved_bytes" bigint NOT NULL,
	"uploaded_content_type" text,
	"uploaded_etag" text,
	"private_object_id" uuid NOT NULL,
	"lease_id" uuid,
	"lease_acquired_at" timestamp with time zone,
	"lease_expires_at" timestamp with time zone,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"failure_code" text,
	"cleanup_lease_id" uuid,
	"cleanup_lease_acquired_at" timestamp with time zone,
	"cleanup_lease_expires_at" timestamp with time zone,
	"cleanup_attempt_count" integer DEFAULT 0 NOT NULL,
	"cleanup_failure_code" text,
	"cleanup_next_attempt_at" timestamp with time zone,
	"upload_token_expires_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"uploaded_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"attachment_fingerprint" text,
	"attached_asset_id" uuid,
	"attached_draft_revision" bigint,
	"attached_at" timestamp with time zone,
	"raw_deleted_at" timestamp with time zone,
	"raw_reconcile_until_at" timestamp with time zone NOT NULL,
	"raw_reconciled_at" timestamp with time zone,
	"quota_released_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"expired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_upload_intents_environment_path_unique" UNIQUE("environment","quarantine_pathname"),
	CONSTRAINT "workshop_upload_intents_owner_request_unique" UNIQUE("owner_profile_id","client_request_id"),
	CONSTRAINT "workshop_upload_intents_private_object_unique" UNIQUE("private_object_id"),
	CONSTRAINT "workshop_upload_intents_object_lineage_unique" UNIQUE("upload_intent_id","private_object_id","owner_profile_id","package_record_id","environment"),
	CONSTRAINT "workshop_upload_intents_stable_lineage_unique" UNIQUE("upload_intent_id","private_object_id","owner_profile_id","environment"),
	CONSTRAINT "workshop_upload_intents_id_v7" CHECK ("workshop_image_upload_intents"."upload_intent_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_upload_intents_client_request_id_v7" CHECK ("workshop_image_upload_intents"."client_request_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_upload_intents_private_object_id_v7" CHECK ("workshop_image_upload_intents"."private_object_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_upload_intents_lease_id_v7" CHECK ("workshop_image_upload_intents"."lease_id" is null or "workshop_image_upload_intents"."lease_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_upload_intents_quarantine_path" CHECK ("workshop_image_upload_intents"."quarantine_pathname"
      = 'quarantine/' || "workshop_image_upload_intents"."upload_intent_id"::text || '/source'),
	CONSTRAINT "workshop_upload_intents_purpose" CHECK ("workshop_image_upload_intents"."purpose" in ('asset', 'cover')),
	CONSTRAINT "workshop_upload_intents_declared_bytes_range" CHECK ("workshop_image_upload_intents"."declared_byte_length" between 1
      and 10485760),
	CONSTRAINT "workshop_upload_intents_uploaded_bytes_range" CHECK ("workshop_image_upload_intents"."uploaded_byte_length" is null
      or "workshop_image_upload_intents"."uploaded_byte_length" between 1
        and 10485760
      and ("workshop_image_upload_intents"."uploaded_byte_length" is null
        or "workshop_image_upload_intents"."uploaded_byte_length" = "workshop_image_upload_intents"."declared_byte_length")),
	CONSTRAINT "workshop_upload_intents_reserved_bytes_range" CHECK (("workshop_image_upload_intents"."state" = 'reserved'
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
      ))),
	CONSTRAINT "workshop_upload_intents_uploaded_mime" CHECK ("workshop_image_upload_intents"."uploaded_content_type" is null
      or "workshop_image_upload_intents"."uploaded_content_type" in ('image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "workshop_upload_intents_uploaded_metadata_shape" CHECK (("workshop_image_upload_intents"."uploaded_byte_length" is null)
      = ("workshop_image_upload_intents"."uploaded_content_type" is null)
      and ("workshop_image_upload_intents"."uploaded_byte_length" is null)
      = ("workshop_image_upload_intents"."uploaded_etag" is null)
      and ("workshop_image_upload_intents"."uploaded_byte_length" is null)
      = ("workshop_image_upload_intents"."uploaded_at" is null)),
	CONSTRAINT "workshop_upload_intents_lease_shape" CHECK (("workshop_image_upload_intents"."lease_id" is null) = ("workshop_image_upload_intents"."lease_acquired_at" is null)
      and ("workshop_image_upload_intents"."lease_id" is null) = ("workshop_image_upload_intents"."lease_expires_at" is null)
      and (("workshop_image_upload_intents"."state" = 'processing') = ("workshop_image_upload_intents"."lease_id" is not null))
      and ("workshop_image_upload_intents"."lease_expires_at" is null
        or "workshop_image_upload_intents"."lease_expires_at" > "workshop_image_upload_intents"."lease_acquired_at")),
	CONSTRAINT "workshop_upload_intents_attempt_count" CHECK ("workshop_image_upload_intents"."attempt_count" >= 0
      and ("workshop_image_upload_intents"."state" <> 'processing' or "workshop_image_upload_intents"."attempt_count" > 0)),
	CONSTRAINT "workshop_upload_intents_cleanup_lease_id_v7" CHECK ("workshop_image_upload_intents"."cleanup_lease_id" is null or "workshop_image_upload_intents"."cleanup_lease_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_upload_intents_cleanup_shape" CHECK (("workshop_image_upload_intents"."cleanup_lease_id" is null) = ("workshop_image_upload_intents"."cleanup_lease_acquired_at" is null)
      and ("workshop_image_upload_intents"."cleanup_lease_id" is null) = ("workshop_image_upload_intents"."cleanup_lease_expires_at" is null)
      and ("workshop_image_upload_intents"."cleanup_lease_id" is null or (
        "workshop_image_upload_intents"."state" in ('ready', 'attached', 'failed', 'expired')
        and "workshop_image_upload_intents"."raw_reconciled_at" is null
        and "workshop_image_upload_intents"."cleanup_next_attempt_at" is not null
      ))
      and ("workshop_image_upload_intents"."cleanup_lease_expires_at" is null
        or "workshop_image_upload_intents"."cleanup_lease_expires_at" > "workshop_image_upload_intents"."cleanup_lease_acquired_at")
      and "workshop_image_upload_intents"."cleanup_attempt_count" >= 0
      and ("workshop_image_upload_intents"."cleanup_lease_id" is null or "workshop_image_upload_intents"."cleanup_attempt_count" > 0)
      and ("workshop_image_upload_intents"."cleanup_failure_code" is null or (
        "workshop_image_upload_intents"."state" in ('ready', 'attached', 'failed', 'expired')
        and "workshop_image_upload_intents"."raw_reconciled_at" is null
        and "workshop_image_upload_intents"."cleanup_failure_code" ~ '^[A-Z][A-Z0-9_]{0,63}$'
      ))
      and (("workshop_image_upload_intents"."state" in ('ready', 'attached', 'failed', 'expired')
        and "workshop_image_upload_intents"."raw_reconciled_at" is null)
        = ("workshop_image_upload_intents"."cleanup_next_attempt_at" is not null))),
	CONSTRAINT "workshop_upload_intents_failure_shape" CHECK ((("workshop_image_upload_intents"."state" = 'failed') = ("workshop_image_upload_intents"."failure_code" is not null))
      and (("workshop_image_upload_intents"."state" = 'failed') = ("workshop_image_upload_intents"."failed_at" is not null))
      and ("workshop_image_upload_intents"."failure_code" is null or "workshop_image_upload_intents"."failure_code" ~ '^[A-Z][A-Z0-9_]{0,63}$')),
	CONSTRAINT "workshop_upload_intents_completion_shape" CHECK (("workshop_image_upload_intents"."state" not in ('ready', 'attached') or "workshop_image_upload_intents"."ready_at" is not null)
      and ("workshop_image_upload_intents"."state" not in ('reserved', 'uploaded', 'processing')
        or "workshop_image_upload_intents"."ready_at" is null)
      and (("workshop_image_upload_intents"."state" = 'expired') = ("workshop_image_upload_intents"."expired_at" is not null))),
	CONSTRAINT "workshop_upload_intents_attachment_shape" CHECK ((("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attachment_fingerprint" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_asset_id" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_draft_revision" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_at" is not null))
      and ("workshop_image_upload_intents"."attachment_fingerprint" is null
        or "workshop_image_upload_intents"."attachment_fingerprint" ~ '^[0-9a-f]{64}$')
      and ("workshop_image_upload_intents"."attached_asset_id" is null or "workshop_image_upload_intents"."attached_asset_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      and ("workshop_image_upload_intents"."attached_draft_revision" is null
        or "workshop_image_upload_intents"."attached_draft_revision" between 1 and 9007199254740991)),
	CONSTRAINT "workshop_upload_intents_state_metadata" CHECK (("workshop_image_upload_intents"."state" <> 'reserved' or "workshop_image_upload_intents"."uploaded_at" is null)
      and ("workshop_image_upload_intents"."state" not in ('uploaded', 'processing', 'ready', 'attached')
        or "workshop_image_upload_intents"."uploaded_at" is not null)),
	CONSTRAINT "workshop_upload_intents_ttl" CHECK ("workshop_image_upload_intents"."upload_token_expires_at" > "workshop_image_upload_intents"."created_at"
      and "workshop_image_upload_intents"."upload_token_expires_at" <= "workshop_image_upload_intents"."created_at" + interval '10 minutes'
      and "workshop_image_upload_intents"."expires_at" >= "workshop_image_upload_intents"."upload_token_expires_at"
      and "workshop_image_upload_intents"."expires_at" <= "workshop_image_upload_intents"."created_at" + interval '6 hours'),
	CONSTRAINT "workshop_upload_intents_quota_release_shape" CHECK (("workshop_image_upload_intents"."reserved_bytes" = 0) = ("workshop_image_upload_intents"."quota_released_at" is not null)
      and ("workshop_image_upload_intents"."quota_released_at" is null or "workshop_image_upload_intents"."raw_reconciled_at" is not null)
      and ("workshop_image_upload_intents"."raw_deleted_at" is null or "workshop_image_upload_intents"."raw_reconciled_at" is not null)
      and ("workshop_image_upload_intents"."raw_reconciled_at" is null or "workshop_image_upload_intents"."raw_deleted_at" is not null)
      and "workshop_image_upload_intents"."raw_reconcile_until_at" = "workshop_image_upload_intents"."expires_at"),
	CONSTRAINT "workshop_upload_intents_timestamp_order" CHECK ("workshop_image_upload_intents"."updated_at" >= "workshop_image_upload_intents"."created_at"
      and ("workshop_image_upload_intents"."uploaded_at" is null or "workshop_image_upload_intents"."uploaded_at" >= "workshop_image_upload_intents"."created_at")
      and ("workshop_image_upload_intents"."ready_at" is null or "workshop_image_upload_intents"."ready_at" >= "workshop_image_upload_intents"."uploaded_at")
      and ("workshop_image_upload_intents"."ready_at" is null or "workshop_image_upload_intents"."ready_at" <= "workshop_image_upload_intents"."expires_at")
      and ("workshop_image_upload_intents"."attached_at" is null or "workshop_image_upload_intents"."attached_at" >= "workshop_image_upload_intents"."ready_at")
      and ("workshop_image_upload_intents"."raw_deleted_at" is null
        or "workshop_image_upload_intents"."raw_deleted_at" >= "workshop_image_upload_intents"."raw_reconcile_until_at")
      and ("workshop_image_upload_intents"."raw_reconciled_at" is null
        or "workshop_image_upload_intents"."raw_reconciled_at" >= "workshop_image_upload_intents"."raw_deleted_at")
      and ("workshop_image_upload_intents"."quota_released_at" is null
        or "workshop_image_upload_intents"."quota_released_at" >= "workshop_image_upload_intents"."raw_deleted_at")
      and ("workshop_image_upload_intents"."failed_at" is null or "workshop_image_upload_intents"."failed_at" >= "workshop_image_upload_intents"."created_at")
      and ("workshop_image_upload_intents"."expired_at" is null or "workshop_image_upload_intents"."expired_at" >= "workshop_image_upload_intents"."created_at")
      and ("workshop_image_upload_intents"."cleanup_next_attempt_at" is null
        or "workshop_image_upload_intents"."cleanup_next_attempt_at"
          >= "workshop_image_upload_intents"."upload_token_expires_at" + interval '3 minutes')
      and ("workshop_image_upload_intents"."cleanup_lease_acquired_at" is null
        or "workshop_image_upload_intents"."cleanup_lease_acquired_at" >= "workshop_image_upload_intents"."cleanup_next_attempt_at"))
);
--> statement-breakpoint
CREATE TABLE "workshop_private_image_objects" (
	"private_object_id" uuid PRIMARY KEY NOT NULL,
	"source_upload_intent_id" uuid NOT NULL,
	"owner_profile_id" uuid NOT NULL,
	"package_record_id" uuid,
	"environment" "workshop_blob_environment" NOT NULL,
	"state" "workshop_private_image_object_state" DEFAULT 'planned' NOT NULL,
	"pathname" text NOT NULL,
	"blob_url" text,
	"blob_id" text NOT NULL,
	"sha256" text NOT NULL,
	"mime_type" text DEFAULT 'image/webp' NOT NULL,
	"normalizer_version" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"byte_length" bigint NOT NULL,
	"blur_data_url" text NOT NULL,
	"etag" text,
	"reference_count" integer DEFAULT 0 NOT NULL,
	"mutable_reference_count" integer DEFAULT 0 NOT NULL,
	"unreferenced_at" timestamp with time zone,
	"pending_delete_at" timestamp with time zone,
	"delete_lease_id" uuid,
	"delete_lease_acquired_at" timestamp with time zone,
	"delete_lease_expires_at" timestamp with time zone,
	"delete_attempt_count" integer DEFAULT 0 NOT NULL,
	"delete_failure_code" text,
	"delete_next_attempt_at" timestamp with time zone,
	"quota_released_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"reconcile_until_at" timestamp with time zone,
	"reconciled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_private_images_environment_path_unique" UNIQUE("environment","pathname"),
	CONSTRAINT "workshop_private_images_source_unique" UNIQUE("source_upload_intent_id"),
	CONSTRAINT "workshop_private_images_package_object_unique" UNIQUE("package_record_id","private_object_id"),
	CONSTRAINT "workshop_private_images_package_object_blob_unique" UNIQUE("package_record_id","private_object_id","blob_id"),
	CONSTRAINT "workshop_private_images_object_blob_unique" UNIQUE("private_object_id","blob_id"),
	CONSTRAINT "workshop_private_images_id_v7" CHECK ("workshop_private_image_objects"."private_object_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_private_images_delete_lease_id_v7" CHECK ("workshop_private_image_objects"."delete_lease_id" is null or "workshop_private_image_objects"."delete_lease_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_private_images_pathname" CHECK ("workshop_private_image_objects"."package_record_id" is null or (
      split_part("workshop_private_image_objects"."pathname", '/', 1) = 'packages'
      and split_part("workshop_private_image_objects"."pathname", '/', 2) = "workshop_private_image_objects"."package_record_id"::text
      and split_part("workshop_private_image_objects"."pathname", '/', 3) = 'drafts'
      and split_part("workshop_private_image_objects"."pathname", '/', 4)
        ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      and split_part("workshop_private_image_objects"."pathname", '/', 5) = 'assets'
      and split_part("workshop_private_image_objects"."pathname", '/', 6) = "workshop_private_image_objects"."private_object_id"::text
      and split_part("workshop_private_image_objects"."pathname", '/', 7) = "workshop_private_image_objects"."sha256" || '.webp'
      and split_part("workshop_private_image_objects"."pathname", '/', 8) = ''
    )),
	CONSTRAINT "workshop_private_images_blob_identity" CHECK ("workshop_private_image_objects"."sha256" ~ '^[0-9a-f]{64}$'
      and "workshop_private_image_objects"."blob_id" = 'sha256:' || "workshop_private_image_objects"."sha256"),
	CONSTRAINT "workshop_private_images_blob_url" CHECK ("workshop_private_image_objects"."blob_url" is null or (
      char_length("workshop_private_image_objects"."blob_url") between 1 and 2048
      and "workshop_private_image_objects"."blob_url" ~ '^https://'
    )),
	CONSTRAINT "workshop_private_images_mime" CHECK ("workshop_private_image_objects"."mime_type" = 'image/webp'),
	CONSTRAINT "workshop_private_images_normalizer_version" CHECK ("workshop_private_image_objects"."normalizer_version" in (
      'sharp-static-webp-v1',
      'sharp-static-lossless-webp-v2',
      'sharp-static-cover-webp-v1'
    )),
	CONSTRAINT "workshop_private_images_dimensions" CHECK ("workshop_private_image_objects"."width" between 1 and 4096
      and "workshop_private_image_objects"."height" between 1
        and 4096),
	CONSTRAINT "workshop_private_images_byte_length" CHECK ("workshop_private_image_objects"."byte_length" between 1
      and 8388608),
	CONSTRAINT "workshop_private_images_blur_data_url" CHECK (char_length("workshop_private_image_objects"."blur_data_url") between 1 and 2048
      and "workshop_private_image_objects"."blur_data_url"
        ~ ('^data:image/webp' || chr(59)
          || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')),
	CONSTRAINT "workshop_private_images_etag" CHECK ("workshop_private_image_objects"."etag" is null or char_length("workshop_private_image_objects"."etag") between 1 and 1024),
	CONSTRAINT "workshop_private_images_storage_shape" CHECK ((("workshop_private_image_objects"."state" in ('planned', 'abandoning', 'abandoned'))
        = ("workshop_private_image_objects"."blob_url" is null))
      and (("workshop_private_image_objects"."state" in ('planned', 'abandoning', 'abandoned'))
        = ("workshop_private_image_objects"."etag" is null))),
	CONSTRAINT "workshop_private_images_reference_shape" CHECK ("workshop_private_image_objects"."reference_count" >= 0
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
      and ("workshop_private_image_objects"."mutable_reference_count" = 0 or "workshop_private_image_objects"."quota_released_at" is null)),
	CONSTRAINT "workshop_private_images_deletion_shape" CHECK ((("workshop_private_image_objects"."state" in ('pending_delete', 'deleted', 'abandoning', 'abandoned'))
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
        or "workshop_private_image_objects"."reconciled_at" >= "workshop_private_image_objects"."reconcile_until_at")),
	CONSTRAINT "workshop_private_images_delete_lease_shape" CHECK (("workshop_private_image_objects"."delete_lease_id" is null) = ("workshop_private_image_objects"."delete_lease_acquired_at" is null)
      and ("workshop_private_image_objects"."delete_lease_id" is null) = ("workshop_private_image_objects"."delete_lease_expires_at" is null)
      and ("workshop_private_image_objects"."delete_lease_id" is null
        or "workshop_private_image_objects"."state" in ('pending_delete', 'abandoning')
        or ("workshop_private_image_objects"."state" = 'abandoned' and "workshop_private_image_objects"."reconciled_at" is null))
      and ("workshop_private_image_objects"."delete_lease_expires_at" is null
        or "workshop_private_image_objects"."delete_lease_expires_at" > "workshop_private_image_objects"."delete_lease_acquired_at")),
	CONSTRAINT "workshop_private_images_delete_attempt_shape" CHECK ("workshop_private_image_objects"."delete_attempt_count" >= 0
      and ("workshop_private_image_objects"."delete_lease_id" is null or "workshop_private_image_objects"."delete_attempt_count" > 0)
      and ("workshop_private_image_objects"."state" in ('pending_delete', 'deleted', 'abandoning', 'abandoned')
        or "workshop_private_image_objects"."delete_attempt_count" = 0)
      and ("workshop_private_image_objects"."state" not in ('deleted', 'abandoned')
        or "workshop_private_image_objects"."delete_attempt_count" > 0)
      and ("workshop_private_image_objects"."delete_failure_code" is null or (
        ("workshop_private_image_objects"."state" in ('pending_delete', 'abandoning')
          or ("workshop_private_image_objects"."state" = 'abandoned' and "workshop_private_image_objects"."reconciled_at" is null))
        and "workshop_private_image_objects"."delete_failure_code" ~ '^[A-Z][A-Z0-9_]{0,63}$'
      ))
      and (("workshop_private_image_objects"."state" in ('pending_delete', 'abandoning')
          or ("workshop_private_image_objects"."state" = 'abandoned' and "workshop_private_image_objects"."reconciled_at" is null))
        = ("workshop_private_image_objects"."delete_next_attempt_at" is not null))),
	CONSTRAINT "workshop_private_images_quota_release_shape" CHECK (("workshop_private_image_objects"."state" not in ('planned', 'abandoning', 'abandoned')
        or "workshop_private_image_objects"."quota_released_at" is null)
      and ("workshop_private_image_objects"."state" not in ('pending_delete', 'deleted')
        or "workshop_private_image_objects"."quota_released_at" is not null)),
	CONSTRAINT "workshop_private_images_timestamp_order" CHECK ("workshop_private_image_objects"."updated_at" >= "workshop_private_image_objects"."created_at"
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
        or "workshop_private_image_objects"."deleted_at" >= coalesce("workshop_private_image_objects"."pending_delete_at", "workshop_private_image_objects"."created_at"))
      and ("workshop_private_image_objects"."reconciled_at" is null
        or "workshop_private_image_objects"."reconciled_at" >= "workshop_private_image_objects"."reconcile_until_at"))
);
--> statement-breakpoint
CREATE TABLE "workshop_cleanup_outbox" (
	"outbox_id" uuid PRIMARY KEY NOT NULL,
	"topic" "workshop_cleanup_outbox_topic" NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"available_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_cleanup_outbox_aggregate_unique" UNIQUE("topic","aggregate_id"),
	CONSTRAINT "workshop_cleanup_outbox_id_v7" CHECK ("workshop_cleanup_outbox"."outbox_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_cleanup_outbox_aggregate_id_v7" CHECK ("workshop_cleanup_outbox"."aggregate_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_cleanup_outbox_payload_envelope" CHECK ((
    jsonb_typeof("workshop_cleanup_outbox"."payload") = 'object'
    and jsonb_typeof("workshop_cleanup_outbox"."payload" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_cleanup_outbox"."payload" -> 'data') = 'object'
  ) is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_package_asset_identities" (
	"asset_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_asset_identities_package_asset_unique" UNIQUE("package_record_id","asset_id"),
	CONSTRAINT "workshop_package_asset_identities_asset_id_v7" CHECK ("workshop_package_asset_identities"."asset_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
);
--> statement-breakpoint
CREATE TABLE "workshop_package_entry_identities" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_entry_identities_package_entry_unique" UNIQUE("package_record_id","entry_id"),
	CONSTRAINT "workshop_package_entry_identities_entry_id_v7" CHECK ("workshop_package_entry_identities"."entry_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
);
--> statement-breakpoint
CREATE TABLE "workshop_packages" (
	"package_record_id" uuid PRIMARY KEY NOT NULL,
	"type" "workshop_package_type" NOT NULL,
	"slug" text NOT NULL,
	"owner_profile_id" uuid,
	"publisher_id" text,
	"package_id" text GENERATED ALWAYS AS (
    case
      when "type" = 'dlc' then 'dlc:daoyuan.' || "slug"
      else 'mod:' || "publisher_id" || '.' || "slug"
    end
  ) STORED NOT NULL,
	"created_by_profile_id" uuid NOT NULL,
	"first_published_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"deleted_by_profile_id" uuid,
	"availability_revision" bigint DEFAULT 0 NOT NULL,
	"availability_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_packages_record_package_id_unique" UNIQUE("package_record_id","package_id"),
	CONSTRAINT "workshop_packages_package_record_id_v7" CHECK ("workshop_packages"."package_record_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_packages_slug_format" CHECK ("workshop_packages"."slug" ~ '^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$'),
	CONSTRAINT "workshop_packages_slug_length" CHECK (char_length("workshop_packages"."slug") between 1 and 64),
	CONSTRAINT "workshop_packages_owner_shape" CHECK ((
      "workshop_packages"."type" = 'mod'
      and "workshop_packages"."owner_profile_id" is not null
      and "workshop_packages"."publisher_id" is not null
      and "workshop_packages"."created_by_profile_id" = "workshop_packages"."owner_profile_id"
    ) or (
      "workshop_packages"."type" = 'dlc'
      and "workshop_packages"."owner_profile_id" is null
      and "workshop_packages"."publisher_id" is null
    )),
	CONSTRAINT "workshop_packages_soft_delete_pair" CHECK (("workshop_packages"."deleted_at" is null) = ("workshop_packages"."deleted_by_profile_id" is null)),
	CONSTRAINT "workshop_packages_delete_requires_release" CHECK ("workshop_packages"."deleted_at" is null or "workshop_packages"."first_published_at" is not null),
	CONSTRAINT "workshop_packages_availability_revision_range" CHECK ("workshop_packages"."availability_revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_packages_availability_revision_parity" CHECK (("workshop_packages"."availability_revision" % 2 = 0) = ("workshop_packages"."deleted_at" is null)),
	CONSTRAINT "workshop_packages_availability_time" CHECK ("workshop_packages"."availability_updated_at" >= "workshop_packages"."created_at"
      and "workshop_packages"."updated_at" >= "workshop_packages"."availability_updated_at"
      and ("workshop_packages"."deleted_at" is null
        or "workshop_packages"."deleted_at" = "workshop_packages"."availability_updated_at")),
	CONSTRAINT "workshop_packages_unpublished_availability" CHECK ("workshop_packages"."first_published_at" is not null
      or ("workshop_packages"."deleted_at" is null and "workshop_packages"."availability_revision" = 0))
);
--> statement-breakpoint
CREATE TABLE "workshop_profile_usage" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"unpublished_content_bytes" bigint DEFAULT 0 NOT NULL,
	"unpublished_private_blob_bytes" bigint DEFAULT 0 NOT NULL,
	"private_blob_reserved_bytes" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_profile_usage_private_blob_reserved_bytes_range" CHECK ("workshop_profile_usage"."private_blob_reserved_bytes" between 0 and 134217728),
	CONSTRAINT "workshop_profile_usage_unpublished_content_bytes_range" CHECK ("workshop_profile_usage"."unpublished_content_bytes" between 0 and 8388608),
	CONSTRAINT "workshop_profile_usage_unpublished_private_blob_bytes_range" CHECK ("workshop_profile_usage"."unpublished_private_blob_bytes" between 0 and 134217728),
	CONSTRAINT "workshop_profile_usage_private_blob_total_range" CHECK ("workshop_profile_usage"."unpublished_private_blob_bytes"
      + "workshop_profile_usage"."private_blob_reserved_bytes" <= 134217728)
);
--> statement-breakpoint
CREATE TABLE "workshop_publisher_profiles" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"discord_subject_key" text NOT NULL,
	"publisher_id" text NOT NULL,
	"last_known_username" text NOT NULL,
	"last_known_display_name" text NOT NULL,
	"last_known_avatar_hash" text,
	"public_display_name" text NOT NULL,
	"public_projection_revision" bigint DEFAULT 0 NOT NULL,
	"public_projection_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"identity_snapshot_observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" "workshop_profile_status" DEFAULT 'active' NOT NULL,
	"security_revision" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_publisher_profiles_discord_subject_key_unique" UNIQUE("discord_subject_key"),
	CONSTRAINT "workshop_publisher_profiles_publisher_id_unique" UNIQUE("publisher_id"),
	CONSTRAINT "workshop_publisher_profiles_profile_publisher_unique" UNIQUE("profile_id","publisher_id"),
	CONSTRAINT "workshop_publisher_profiles_profile_id_v7" CHECK ("workshop_publisher_profiles"."profile_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_publisher_profiles_discord_subject_key_format" CHECK ("workshop_publisher_profiles"."discord_subject_key" ~ '^dsk_v[1-9][0-9]*_[0-9a-f]{64}$'),
	CONSTRAINT "workshop_publisher_profiles_publisher_id_format" CHECK ("workshop_publisher_profiles"."publisher_id" ~ '^pub_v[1-9][0-9]*_[0-9a-f]{32}$'),
	CONSTRAINT "workshop_publisher_profiles_security_revision_range" CHECK ("workshop_publisher_profiles"."security_revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_publisher_profiles_public_display_name" CHECK ("workshop_publisher_profiles"."public_display_name" is not distinct from
      workshop_try_public_display_name("workshop_publisher_profiles"."public_display_name")),
	CONSTRAINT "workshop_publisher_profiles_public_projection_source" CHECK ("workshop_publisher_profiles"."public_display_name" is not distinct from coalesce(
      workshop_try_public_display_name("workshop_publisher_profiles"."last_known_display_name"),
      workshop_try_public_display_name("workshop_publisher_profiles"."last_known_username")
    )),
	CONSTRAINT "workshop_publisher_profiles_public_projection_revision_range" CHECK ("workshop_publisher_profiles"."public_projection_revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_publisher_profiles_public_projection_time" CHECK ("workshop_publisher_profiles"."public_projection_changed_at" >= "workshop_publisher_profiles"."created_at"
      and "workshop_publisher_profiles"."updated_at" >= "workshop_publisher_profiles"."public_projection_changed_at")
);
--> statement-breakpoint
CREATE TABLE "workshop_role_grants" (
	"role_grant_id" uuid PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"role" "workshop_role" NOT NULL,
	"grant_source" "workshop_role_grant_source" NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"granted_by_profile_id" uuid,
	"revoked_at" timestamp with time zone,
	"revoked_by_profile_id" uuid,
	CONSTRAINT "workshop_role_grants_role_grant_id_v7" CHECK ("workshop_role_grants"."role_grant_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_role_grants_source_actor" CHECK ((
      "workshop_role_grants"."grant_source"::text = 'bootstrap'
      and "workshop_role_grants"."role" = 'admin'
      and "workshop_role_grants"."granted_by_profile_id" is null
    ) or (
      "workshop_role_grants"."grant_source"::text = 'admin'
      and "workshop_role_grants"."granted_by_profile_id" is not null
    ) or (
      "workshop_role_grants"."grant_source"::text = 'operator'
      and "workshop_role_grants"."granted_by_profile_id" is null
    )),
	CONSTRAINT "workshop_role_grants_revocation_pair" CHECK (("workshop_role_grants"."revoked_at" is null) = ("workshop_role_grants"."revoked_by_profile_id" is null)),
	CONSTRAINT "workshop_role_grants_revoked_after_granted" CHECK ("workshop_role_grants"."revoked_at" is null or "workshop_role_grants"."revoked_at" >= "workshop_role_grants"."granted_at")
);
--> statement-breakpoint
CREATE TABLE "workshop_security_audit_events" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"event_type" text NOT NULL,
	"actor_profile_id" uuid,
	"subject_profile_id" uuid,
	"details_envelope" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_security_audit_events_event_id_v7" CHECK ("workshop_security_audit_events"."event_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_security_audit_events_details_envelope" CHECK ((
    jsonb_typeof("workshop_security_audit_events"."details_envelope") = 'object'
    and jsonb_typeof("workshop_security_audit_events"."details_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_security_audit_events"."details_envelope" -> 'data') = 'object'
  ) is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_blob_cleanup_batches" (
	"cleanup_batch_id" uuid PRIMARY KEY NOT NULL,
	"source_package_record_id" uuid NOT NULL,
	"environment" "workshop_blob_environment" NOT NULL,
	"store" text DEFAULT 'public' NOT NULL,
	"store_identity" text NOT NULL,
	"status" "workshop_blob_cleanup_status" NOT NULL,
	"source_publication_count" integer NOT NULL,
	"item_count" integer NOT NULL,
	"deleted_item_count" integer DEFAULT 0 NOT NULL,
	"run_count" integer NOT NULL,
	"terminated_run_count" integer DEFAULT 0 NOT NULL,
	"failure_envelope" jsonb,
	"failure_hash" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_blob_cleanup_batches_package_unique" UNIQUE("source_package_record_id"),
	CONSTRAINT "workshop_blob_cleanup_batches_id_v7" CHECK ("workshop_blob_cleanup_batches"."cleanup_batch_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_blob_cleanup_batches_store" CHECK ((("workshop_blob_cleanup_batches"."store" = 'public'
        and (
  ("workshop_blob_cleanup_batches"."environment" = 'production' and "workshop_blob_cleanup_batches"."store_identity" = 'workshop-blob-public')
  or ("workshop_blob_cleanup_batches"."environment" = 'preview' and "workshop_blob_cleanup_batches"."store_identity" = 'workshop-preview-blob-public')
))
      or ("workshop_blob_cleanup_batches"."store" = 'mixed'
        and "workshop_blob_cleanup_batches"."store_identity" = 'workshop-publication-mixed-v1'))),
	CONSTRAINT "workshop_blob_cleanup_batches_counts" CHECK ("workshop_blob_cleanup_batches"."source_publication_count" > 0
      and "workshop_blob_cleanup_batches"."item_count" between 0 and 102
      and "workshop_blob_cleanup_batches"."deleted_item_count" between 0 and "workshop_blob_cleanup_batches"."item_count"
      and "workshop_blob_cleanup_batches"."run_count" >= 0
      and "workshop_blob_cleanup_batches"."terminated_run_count" between 0 and "workshop_blob_cleanup_batches"."run_count"),
	CONSTRAINT "workshop_blob_cleanup_batches_failure" CHECK (((("workshop_blob_cleanup_batches"."failure_envelope" is null) = ("workshop_blob_cleanup_batches"."failure_hash" is null))
      and ("workshop_blob_cleanup_batches"."failure_hash" is null or "workshop_blob_cleanup_batches"."failure_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_batches"."failure_envelope" is null or (
    jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope" -> 'data') = 'object'
  ) is true)
      and (("workshop_blob_cleanup_batches"."status" = 'failed') = ("workshop_blob_cleanup_batches"."failure_envelope" is not null))) is true),
	CONSTRAINT "workshop_blob_cleanup_batches_state" CHECK ((("workshop_blob_cleanup_batches"."status" = 'waiting_for_workflows'
        and "workshop_blob_cleanup_batches"."terminated_run_count" < "workshop_blob_cleanup_batches"."run_count"
        and "workshop_blob_cleanup_batches"."started_at" is null
        and "workshop_blob_cleanup_batches"."finished_at" is null)
      or ("workshop_blob_cleanup_batches"."status" = 'pending'
        and "workshop_blob_cleanup_batches"."terminated_run_count" = "workshop_blob_cleanup_batches"."run_count"
        and "workshop_blob_cleanup_batches"."started_at" is null
        and "workshop_blob_cleanup_batches"."finished_at" is null)
      or ("workshop_blob_cleanup_batches"."status" in ('running', 'failed')
        and "workshop_blob_cleanup_batches"."terminated_run_count" = "workshop_blob_cleanup_batches"."run_count"
        and "workshop_blob_cleanup_batches"."started_at" is not null
        and (("workshop_blob_cleanup_batches"."status" = 'running' and "workshop_blob_cleanup_batches"."finished_at" is null)
          or ("workshop_blob_cleanup_batches"."status" = 'failed' and "workshop_blob_cleanup_batches"."finished_at" is not null)))
      or ("workshop_blob_cleanup_batches"."status" = 'succeeded'
        and "workshop_blob_cleanup_batches"."terminated_run_count" = "workshop_blob_cleanup_batches"."run_count"
        and "workshop_blob_cleanup_batches"."deleted_item_count" = "workshop_blob_cleanup_batches"."item_count"
        and "workshop_blob_cleanup_batches"."started_at" is not null
        and "workshop_blob_cleanup_batches"."finished_at" is not null)) is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_blob_cleanup_items" (
	"cleanup_item_id" uuid PRIMARY KEY NOT NULL,
	"cleanup_batch_id" uuid NOT NULL,
	"source_release_publication_id" uuid NOT NULL,
	"source_object_id" uuid NOT NULL,
	"source_object_status" "workshop_publication_object_status" NOT NULL,
	"ordinal" integer NOT NULL,
	"build_plan_hash" text,
	"object_inventory_hash" text,
	"owner_package_record_id" uuid NOT NULL,
	"owner_package_id" text NOT NULL,
	"owner_version" text NOT NULL,
	"kind" "workshop_blob_cleanup_object_kind" NOT NULL,
	"asset_id" uuid,
	"environment" "workshop_blob_environment" NOT NULL,
	"store" text NOT NULL,
	"store_identity" text NOT NULL,
	"public_origin" text NOT NULL,
	"pathname" text NOT NULL,
	"url" text,
	"download_url" text,
	"etag" text,
	"blob_id" text,
	"sha256" text,
	"byte_length" bigint,
	"normalizer_version" text,
	"mime_type" text NOT NULL,
	"content_type" text,
	"width" integer,
	"height" integer,
	"status" "workshop_blob_cleanup_item_status" DEFAULT 'pending' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"failure_envelope" jsonb,
	"failure_hash" text,
	"next_attempt_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_blob_cleanup_items_source_object_unique" UNIQUE("source_object_id"),
	CONSTRAINT "workshop_blob_cleanup_items_destination_unique" UNIQUE("environment","store_identity","pathname"),
	CONSTRAINT "workshop_blob_cleanup_items_id_v7" CHECK ("workshop_blob_cleanup_items"."cleanup_item_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_blob_cleanup_items_store" CHECK ((("workshop_blob_cleanup_items"."kind" in ('asset', 'registry_release_document')
        and "workshop_blob_cleanup_items"."store" = 'public'
        and (
  ("workshop_blob_cleanup_items"."environment" = 'production' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-blob-public')
  or ("workshop_blob_cleanup_items"."environment" = 'preview' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-preview-blob-public')
))
      or ("workshop_blob_cleanup_items"."kind" = 'artifact'
        and (
          ("workshop_blob_cleanup_items"."store" = 'public'
            and (
  ("workshop_blob_cleanup_items"."environment" = 'production' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-blob-public')
  or ("workshop_blob_cleanup_items"."environment" = 'preview' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-preview-blob-public')
))
          or ("workshop_blob_cleanup_items"."store" = 'private'
            and (
  ("workshop_blob_cleanup_items"."environment" = 'production' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-blob-private')
  or ("workshop_blob_cleanup_items"."environment" = 'preview' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-preview-blob-private')
))
        )))),
	CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."ordinal" between 0 and 101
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
          'sharp-static-lossless-webp-v2',
          'sharp-static-cover-webp-v1'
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
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned' or "workshop_blob_cleanup_items"."url" is not null)) is true),
	CONSTRAINT "workshop_blob_cleanup_items_state" CHECK (("workshop_blob_cleanup_items"."attempt_count" >= 0
      and ("workshop_blob_cleanup_items"."status" = 'pending' or "workshop_blob_cleanup_items"."attempt_count" > 0)
      and (("workshop_blob_cleanup_items"."status" = 'failed') = ("workshop_blob_cleanup_items"."failure_envelope" is not null))
      and ("workshop_blob_cleanup_items"."status" in ('deleting', 'deleted') or "workshop_blob_cleanup_items"."next_attempt_at" is null
        or "workshop_blob_cleanup_items"."next_attempt_at" >= "workshop_blob_cleanup_items"."updated_at")
      and (("workshop_blob_cleanup_items"."status" = 'deleted') = ("workshop_blob_cleanup_items"."deleted_at" is not null))
      and ("workshop_blob_cleanup_items"."failure_envelope" is null
        or (
    jsonb_typeof("workshop_blob_cleanup_items"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_blob_cleanup_items"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_blob_cleanup_items"."failure_envelope" -> 'data') = 'object'
  ) is true)
      and ("workshop_blob_cleanup_items"."failure_hash" is null or "workshop_blob_cleanup_items"."failure_hash" ~ '^[0-9a-f]{64}$')
      and (("workshop_blob_cleanup_items"."failure_envelope" is null) = ("workshop_blob_cleanup_items"."failure_hash" is null))) is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_blob_cleanup_runs" (
	"cleanup_run_id" uuid PRIMARY KEY NOT NULL,
	"cleanup_batch_id" uuid NOT NULL,
	"source_release_publication_id" uuid NOT NULL,
	"source_attempt_id" uuid NOT NULL,
	"workflow_run_id" text NOT NULL,
	"status" "workshop_blob_cleanup_run_status" DEFAULT 'active' NOT NULL,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"terminal_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_blob_cleanup_runs_workflow_unique" UNIQUE("workflow_run_id"),
	CONSTRAINT "workshop_blob_cleanup_runs_source_attempt_unique" UNIQUE("source_attempt_id"),
	CONSTRAINT "workshop_blob_cleanup_runs_id_v7" CHECK ("workshop_blob_cleanup_runs"."cleanup_run_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_blob_cleanup_runs_identity" CHECK ((char_length("workshop_blob_cleanup_runs"."workflow_run_id") between 1 and 512
      and (("workshop_blob_cleanup_runs"."status" = 'terminal') = ("workshop_blob_cleanup_runs"."terminal_at" is not null))
      and ("workshop_blob_cleanup_runs"."terminal_at" is null
        or "workshop_blob_cleanup_runs"."terminal_at" >= "workshop_blob_cleanup_runs"."registered_at")) is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_blob_cleanup_sources" (
	"cleanup_batch_id" uuid NOT NULL,
	"source_release_publication_id" uuid NOT NULL,
	CONSTRAINT "workshop_blob_cleanup_sources_pk" PRIMARY KEY("cleanup_batch_id","source_release_publication_id")
);
--> statement-breakpoint
CREATE TABLE "workshop_package_release_assets" (
	"release_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"object_id" uuid NOT NULL,
	"label" text NOT NULL,
	"virtual_path" text NOT NULL,
	CONSTRAINT "workshop_package_release_assets_pk" PRIMARY KEY("release_id","asset_id"),
	CONSTRAINT "workshop_package_release_assets_object_unique" UNIQUE("object_id"),
	CONSTRAINT "workshop_package_release_assets_path_unique" UNIQUE("release_id","virtual_path"),
	CONSTRAINT "workshop_package_release_assets_identity" CHECK (char_length(btrim("workshop_package_release_assets"."label")) between 1 and 120
        and octet_length("workshop_package_release_assets"."virtual_path") between 1 and 240)
);
--> statement-breakpoint
CREATE TABLE "workshop_package_release_authoring_snapshots" (
	"release_id" uuid PRIMARY KEY NOT NULL,
	"source_submission_id" uuid NOT NULL,
	"source_content_hash" text NOT NULL,
	"snapshot_envelope" jsonb NOT NULL,
	"snapshot_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_release_authoring_snapshots_submission_unique" UNIQUE("source_submission_id"),
	CONSTRAINT "workshop_package_release_authoring_snapshots_hashes" CHECK ("workshop_package_release_authoring_snapshots"."source_content_hash" ~ '^[0-9a-f]{64}$' and "workshop_package_release_authoring_snapshots"."snapshot_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_package_release_authoring_snapshots_envelope" CHECK (((
    jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope") = 'object'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" ->> 'schemaVersion' = '1'
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,releaseId}' = "workshop_package_release_authoring_snapshots"."release_id"::text
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,sourceSubmissionId}'
          = "workshop_package_release_authoring_snapshots"."source_submission_id"::text
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,sourceContentHash}'
          = "workshop_package_release_authoring_snapshots"."source_content_hash") is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_package_release_entries" (
	"release_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"kind" "workshop_package_release_entry_kind" NOT NULL,
	"order_group" "workshop_package_release_entry_order_group" NOT NULL,
	"ordinal" integer NOT NULL,
	"archive_path" text NOT NULL,
	"default_enabled" boolean NOT NULL,
	"content_hash" text NOT NULL,
	"byte_length" bigint NOT NULL,
	CONSTRAINT "workshop_package_release_entries_pk" PRIMARY KEY("release_id","entry_id"),
	CONSTRAINT "workshop_package_release_entries_order_unique" UNIQUE("release_id","order_group","ordinal"),
	CONSTRAINT "workshop_package_release_entries_path_unique" UNIQUE("release_id","archive_path"),
	CONSTRAINT "workshop_package_release_entries_order_shape" CHECK ("workshop_package_release_entries"."ordinal" >= 0
        and "workshop_package_release_entries"."byte_length" between 1 and 9007199254740991
        and "workshop_package_release_entries"."content_hash" ~ '^[0-9a-f]{64}$'
        and (
          ("workshop_package_release_entries"."kind" in ('worldbook', 'character') and "workshop_package_release_entries"."order_group" = 'worldbook')
          or ("workshop_package_release_entries"."kind" = 'regex' and "workshop_package_release_entries"."order_group" = 'regex')
        )),
	CONSTRAINT "workshop_package_release_entries_path" CHECK ("workshop_package_release_entries"."archive_path" ~ '^(worldbooks|characters|regex)/entry_[0-9a-f-]+\.json$'
        and octet_length("workshop_package_release_entries"."archive_path") <= 240)
);
--> statement-breakpoint
CREATE TABLE "workshop_package_release_relations" (
	"release_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"relation_kind" "workshop_package_release_relation_kind" NOT NULL,
	"target_kind" "workshop_package_release_relation_target_kind" NOT NULL,
	"target_id" text NOT NULL,
	"target_package_record_id" uuid,
	"version_range" text NOT NULL,
	CONSTRAINT "workshop_package_release_relations_pk" PRIMARY KEY("release_id","relation_kind","target_id"),
	CONSTRAINT "workshop_package_release_relations_target_shape" CHECK (("workshop_package_release_relations"."target_kind" = 'component' and "workshop_package_release_relations"."target_package_record_id" is null)
        or ("workshop_package_release_relations"."target_kind" = 'package' and "workshop_package_release_relations"."target_package_record_id" is not null)),
	CONSTRAINT "workshop_package_release_relations_values" CHECK (char_length("workshop_package_release_relations"."target_id") between 1 and 255
        and char_length("workshop_package_release_relations"."version_range") between 1 and 255)
);
--> statement-breakpoint
CREATE TABLE "workshop_package_releases" (
	"release_id" uuid PRIMARY KEY NOT NULL,
	"release_publication_id" uuid NOT NULL,
	"build_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"version" text NOT NULL,
	"display_name" text NOT NULL,
	"summary" text NOT NULL,
	"base_release_id" uuid,
	"environment" "workshop_blob_environment" NOT NULL,
	"manifest_envelope" jsonb NOT NULL,
	"manifest_hash" text NOT NULL,
	"manifest_byte_length" bigint NOT NULL,
	"signature_algorithm" text NOT NULL,
	"signing_key_id" text NOT NULL,
	"trust_domain" text NOT NULL,
	"artifact_object_id" uuid NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"yanked_at" timestamp with time zone,
	"yanked_by_profile_id" uuid,
	"availability_revision" bigint DEFAULT 0 NOT NULL,
	"availability_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_releases_package_release_unique" UNIQUE("package_record_id","release_id"),
	CONSTRAINT "workshop_package_releases_publication_unique" UNIQUE("release_publication_id"),
	CONSTRAINT "workshop_package_releases_package_version_unique" UNIQUE("package_record_id","version"),
	CONSTRAINT "workshop_package_releases_artifact_object_unique" UNIQUE("artifact_object_id"),
	CONSTRAINT "workshop_package_releases_build_unique" UNIQUE("build_id"),
	CONSTRAINT "workshop_package_releases_id_v7" CHECK ("workshop_package_releases"."release_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_package_releases_version_format" CHECK ("workshop_package_releases"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'),
	CONSTRAINT "workshop_package_releases_public_summary" CHECK (char_length("workshop_package_releases"."display_name") between 1 and 120
      and char_length("workshop_package_releases"."summary") between 1 and 120
      and btrim("workshop_package_releases"."display_name") = "workshop_package_releases"."display_name"
      and btrim("workshop_package_releases"."summary") = "workshop_package_releases"."summary"
      and position(chr(13) in "workshop_package_releases"."display_name") = 0
      and position(chr(13) in "workshop_package_releases"."summary") = 0),
	CONSTRAINT "workshop_package_releases_hashes" CHECK ("workshop_package_releases"."content_hash" ~ '^[0-9a-f]{64}$' and "workshop_package_releases"."manifest_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_package_releases_envelopes" CHECK ((jsonb_typeof("workshop_package_releases"."manifest_envelope") = 'object'
      and jsonb_typeof("workshop_package_releases"."manifest_envelope" -> 'schemaVersion') = 'number'
      and jsonb_typeof("workshop_package_releases"."manifest_envelope" -> 'payload') = 'object'
      and jsonb_typeof("workshop_package_releases"."manifest_envelope" -> 'signature') = 'object') is true),
	CONSTRAINT "workshop_package_releases_manifest" CHECK ("workshop_package_releases"."manifest_byte_length" between 1 and 9007199254740991
      and "workshop_package_releases"."signature_algorithm" = 'Ed25519'
      and char_length("workshop_package_releases"."signing_key_id") between 1 and 64
      and "workshop_package_releases"."trust_domain" = "workshop_package_releases"."environment"::text),
	CONSTRAINT "workshop_package_releases_yank_pair" CHECK (("workshop_package_releases"."yanked_at" is null) = ("workshop_package_releases"."yanked_by_profile_id" is null)),
	CONSTRAINT "workshop_package_releases_availability_revision_range" CHECK ("workshop_package_releases"."availability_revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_package_releases_availability_time" CHECK ("workshop_package_releases"."yanked_at" is null or (
      "workshop_package_releases"."availability_updated_at" >= "workshop_package_releases"."published_at"
      and "workshop_package_releases"."yanked_at" = "workshop_package_releases"."availability_updated_at"
    ))
);
--> statement-breakpoint
CREATE TABLE "workshop_publication_attempts" (
	"attempt_id" uuid PRIMARY KEY NOT NULL,
	"release_publication_id" uuid NOT NULL,
	"reason" "workshop_publication_attempt_reason" NOT NULL,
	"initiated_by_profile_id" uuid NOT NULL,
	"status" "workshop_publication_attempt_status" DEFAULT 'pending' NOT NULL,
	"workflow_run_id" text,
	"dispatch_attempt_count" integer DEFAULT 0 NOT NULL,
	"next_dispatch_at" timestamp with time zone DEFAULT now(),
	"dispatch_lease_token" uuid,
	"dispatch_lease_expires_at" timestamp with time zone,
	"dispatch_failure_envelope" jsonb,
	"dispatch_failure_hash" text,
	"dispatch_acknowledged_at" timestamp with time zone,
	"dispatch_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"generation" bigint,
	"lease_acquired_at" timestamp with time zone,
	"lease_renewed_at" timestamp with time zone,
	"lease_expires_at" timestamp with time zone,
	"failure_envelope" jsonb,
	"failure_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_publication_attempts_publication_attempt_unique" UNIQUE("release_publication_id","attempt_id"),
	CONSTRAINT "workshop_publication_attempts_fence_unique" UNIQUE("release_publication_id","attempt_id","workflow_run_id","generation"),
	CONSTRAINT "workshop_publication_attempts_id_v7" CHECK ("workshop_publication_attempts"."attempt_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_publication_attempts_dispatch_lease_token_v7" CHECK ("workshop_publication_attempts"."dispatch_lease_token" is null or "workshop_publication_attempts"."dispatch_lease_token"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_publication_attempts_dispatch_shape" CHECK ("workshop_publication_attempts"."dispatch_attempt_count" >= 0
      and ("workshop_publication_attempts"."dispatch_lease_token" is null)
        = ("workshop_publication_attempts"."dispatch_lease_expires_at" is null)
      and ("workshop_publication_attempts"."dispatch_lease_expires_at" is null or (
        "workshop_publication_attempts"."dispatch_lease_expires_at" > "workshop_publication_attempts"."dispatch_updated_at"
        and "workshop_publication_attempts"."dispatch_lease_expires_at"
          <= "workshop_publication_attempts"."dispatch_updated_at" + interval '30 seconds'
      ))
      and ("workshop_publication_attempts"."dispatch_failure_envelope" is null)
        = ("workshop_publication_attempts"."dispatch_failure_hash" is null)
      and ("workshop_publication_attempts"."dispatch_failure_hash" is null
        or "workshop_publication_attempts"."dispatch_failure_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_publication_attempts"."dispatch_failure_envelope" is null or (
        (
    jsonb_typeof("workshop_publication_attempts"."dispatch_failure_envelope") = 'object'
    and jsonb_typeof("workshop_publication_attempts"."dispatch_failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_publication_attempts"."dispatch_failure_envelope" -> 'data') = 'object'
  ) is true
        and octet_length("workshop_publication_attempts"."dispatch_failure_envelope"::text) <= 1024
      ))
      and ("workshop_publication_attempts"."workflow_run_id" is null
        or "workshop_publication_attempts"."dispatch_acknowledged_at" is not null)
      and ("workshop_publication_attempts"."workflow_run_id" is null or (
        "workshop_publication_attempts"."next_dispatch_at" is null
        and "workshop_publication_attempts"."dispatch_lease_token" is null
        and "workshop_publication_attempts"."dispatch_failure_envelope" is null
      ))
      and ("workshop_publication_attempts"."workflow_run_id" is not null
        or "workshop_publication_attempts"."status" <> 'pending'
        or "workshop_publication_attempts"."next_dispatch_at" is not null)
      and "workshop_publication_attempts"."dispatch_updated_at" >= "workshop_publication_attempts"."created_at"),
	CONSTRAINT "workshop_publication_attempts_failure_shape" CHECK (("workshop_publication_attempts"."failure_envelope" is null) = ("workshop_publication_attempts"."failure_hash" is null)
      and ("workshop_publication_attempts"."failure_hash" is null or "workshop_publication_attempts"."failure_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_publication_attempts"."failure_envelope" is null or (
    jsonb_typeof("workshop_publication_attempts"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_publication_attempts"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_publication_attempts"."failure_envelope" -> 'data') = 'object'
  ) is true)),
	CONSTRAINT "workshop_publication_attempts_execution_shape" CHECK (((
      "workshop_publication_attempts"."status" = 'pending'
      and ("workshop_publication_attempts"."workflow_run_id" is null
        or char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512)
      and "workshop_publication_attempts"."generation" is null
      and "workshop_publication_attempts"."lease_acquired_at" is null
      and "workshop_publication_attempts"."lease_renewed_at" is null
      and "workshop_publication_attempts"."lease_expires_at" is null
      and "workshop_publication_attempts"."started_at" is null
      and "workshop_publication_attempts"."finished_at" is null
      and "workshop_publication_attempts"."failure_envelope" is null
    ) or (
      "workshop_publication_attempts"."status" = 'running'
      and "workshop_publication_attempts"."workflow_run_id" is not null
      and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
      and "workshop_publication_attempts"."generation" between 1 and 9007199254740991
      and "workshop_publication_attempts"."lease_acquired_at" is not null
      and "workshop_publication_attempts"."lease_renewed_at" is not null
      and "workshop_publication_attempts"."lease_expires_at" is not null
      and "workshop_publication_attempts"."started_at" is not null
      and "workshop_publication_attempts"."finished_at" is null
      and "workshop_publication_attempts"."failure_envelope" is null
    ) or (
      "workshop_publication_attempts"."status" = 'failed'
      and "workshop_publication_attempts"."finished_at" is not null
      and "workshop_publication_attempts"."failure_envelope" is not null
      and (
        ("workshop_publication_attempts"."workflow_run_id" is null
          and "workshop_publication_attempts"."generation" is null
          and "workshop_publication_attempts"."lease_acquired_at" is null
          and "workshop_publication_attempts"."lease_renewed_at" is null
          and "workshop_publication_attempts"."lease_expires_at" is null
          and "workshop_publication_attempts"."started_at" is null)
        or ("workshop_publication_attempts"."workflow_run_id" is not null
          and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
          and "workshop_publication_attempts"."generation" is null
          and "workshop_publication_attempts"."lease_acquired_at" is null
          and "workshop_publication_attempts"."lease_renewed_at" is null
          and "workshop_publication_attempts"."lease_expires_at" is null
          and "workshop_publication_attempts"."started_at" is null)
        or ("workshop_publication_attempts"."workflow_run_id" is not null
          and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
          and "workshop_publication_attempts"."generation" between 1 and 9007199254740991
          and "workshop_publication_attempts"."lease_acquired_at" is not null
          and "workshop_publication_attempts"."lease_renewed_at" is not null
          and "workshop_publication_attempts"."lease_expires_at" is not null
          and "workshop_publication_attempts"."started_at" is not null)
      )
    ) or (
      "workshop_publication_attempts"."status" = 'succeeded'
      and "workshop_publication_attempts"."workflow_run_id" is not null
      and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
      and "workshop_publication_attempts"."generation" between 1 and 9007199254740991
      and "workshop_publication_attempts"."lease_acquired_at" is not null
      and "workshop_publication_attempts"."lease_renewed_at" is not null
      and "workshop_publication_attempts"."lease_expires_at" is not null
      and "workshop_publication_attempts"."started_at" is not null
      and "workshop_publication_attempts"."finished_at" is not null
      and "workshop_publication_attempts"."failure_envelope" is null
    )) is true),
	CONSTRAINT "workshop_publication_attempts_lease_window" CHECK (("workshop_publication_attempts"."lease_renewed_at" is null or (
      "workshop_publication_attempts"."lease_renewed_at" >= "workshop_publication_attempts"."lease_acquired_at"
      and "workshop_publication_attempts"."lease_expires_at" > "workshop_publication_attempts"."lease_renewed_at"
      and "workshop_publication_attempts"."lease_expires_at" <= "workshop_publication_attempts"."lease_renewed_at" + interval '15 minutes'
    )) is true),
	CONSTRAINT "workshop_publication_attempts_timestamps" CHECK (("workshop_publication_attempts"."updated_at" >= "workshop_publication_attempts"."created_at"
      and ("workshop_publication_attempts"."started_at" is null or "workshop_publication_attempts"."started_at" >= "workshop_publication_attempts"."created_at")
      and ("workshop_publication_attempts"."finished_at" is null
        or "workshop_publication_attempts"."finished_at" >= coalesce("workshop_publication_attempts"."started_at", "workshop_publication_attempts"."created_at"))) is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_publication_builds" (
	"build_id" uuid PRIMARY KEY NOT NULL,
	"release_publication_id" uuid NOT NULL,
	"planned_release_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"generation" bigint NOT NULL,
	"workflow_run_id" text NOT NULL,
	"artifact_object_id" uuid NOT NULL,
	"build_plan_hash" text NOT NULL,
	"build_profile_hash" text NOT NULL,
	"object_inventory_hash" text NOT NULL,
	"build_envelope" jsonb NOT NULL,
	"build_hash" text NOT NULL,
	"built_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_publication_builds_publication_unique" UNIQUE("release_publication_id"),
	CONSTRAINT "workshop_publication_builds_planned_release_unique" UNIQUE("planned_release_id"),
	CONSTRAINT "workshop_publication_builds_publication_build_unique" UNIQUE("release_publication_id","build_id"),
	CONSTRAINT "workshop_publication_builds_id_v7" CHECK ("workshop_publication_builds"."build_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_publication_builds_release_id_v7" CHECK ("workshop_publication_builds"."planned_release_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_publication_builds_hashes" CHECK ("workshop_publication_builds"."generation" between 1 and 9007199254740991
      and char_length("workshop_publication_builds"."workflow_run_id") between 1 and 512
      and "workshop_publication_builds"."build_plan_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_publication_builds"."build_profile_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_publication_builds"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_publication_builds"."build_hash" ~ '^[0-9a-f]{64}$'
      and (
    jsonb_typeof("workshop_publication_builds"."build_envelope") = 'object'
    and jsonb_typeof("workshop_publication_builds"."build_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_publication_builds"."build_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_publication_builds"."build_envelope" ->> 'schemaVersion' = '1'
      and "workshop_publication_builds"."built_at" >= "workshop_publication_builds"."created_at")
);
--> statement-breakpoint
CREATE TABLE "workshop_release_publication_objects" (
	"object_id" uuid PRIMARY KEY NOT NULL,
	"release_publication_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"build_plan_hash" text NOT NULL,
	"object_inventory_hash" text NOT NULL,
	"package_record_id" uuid NOT NULL,
	"version" text NOT NULL,
	"kind" "workshop_publication_object_kind" NOT NULL,
	"asset_id" uuid,
	"environment" "workshop_blob_environment" NOT NULL,
	"store" text DEFAULT 'public' NOT NULL,
	"store_identity" text NOT NULL,
	"public_origin" text NOT NULL,
	"pathname" text NOT NULL,
	"blob_id" text,
	"sha256" text,
	"byte_length" bigint,
	"normalizer_version" text,
	"mime_type" text NOT NULL,
	"width" integer,
	"height" integer,
	"blur_data_url" text,
	"status" "workshop_publication_object_status" DEFAULT 'planned' NOT NULL,
	"url" text,
	"download_url" text,
	"etag" text,
	"content_type" text,
	"updated_by_attempt_id" uuid NOT NULL,
	"updated_by_generation" bigint NOT NULL,
	"updated_by_workflow_run_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"written_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_release_publication_objects_publication_object_unique" UNIQUE("release_publication_id","object_id"),
	CONSTRAINT "workshop_release_publication_objects_ordinal_unique" UNIQUE("release_publication_id","ordinal"),
	CONSTRAINT "workshop_release_publication_objects_id_v7" CHECK ("workshop_release_publication_objects"."object_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_release_publication_objects_inventory" CHECK ("workshop_release_publication_objects"."ordinal" between 0 and 100
        and "workshop_release_publication_objects"."build_plan_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_release_publication_objects"."object_inventory_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_release_publication_objects_version_format" CHECK ("workshop_release_publication_objects"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'),
	CONSTRAINT "workshop_release_publication_objects_store" CHECK (((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."store" = 'public'
        and (
  ("workshop_release_publication_objects"."environment" = 'production' and "workshop_release_publication_objects"."store_identity" = 'workshop-blob-public')
  or ("workshop_release_publication_objects"."environment" = 'preview' and "workshop_release_publication_objects"."store_identity" = 'workshop-preview-blob-public')
)
      ) or (
        "workshop_release_publication_objects"."kind" = 'artifact'
        and (
          ("workshop_release_publication_objects"."store" = 'public'
            and (
  ("workshop_release_publication_objects"."environment" = 'production' and "workshop_release_publication_objects"."store_identity" = 'workshop-blob-public')
  or ("workshop_release_publication_objects"."environment" = 'preview' and "workshop_release_publication_objects"."store_identity" = 'workshop-preview-blob-public')
))
          or ("workshop_release_publication_objects"."store" = 'private'
            and (
  ("workshop_release_publication_objects"."environment" = 'production' and "workshop_release_publication_objects"."store_identity" = 'workshop-blob-private')
  or ("workshop_release_publication_objects"."environment" = 'preview' and "workshop_release_publication_objects"."store_identity" = 'workshop-preview-blob-private')
))
        )
      )) is true),
	CONSTRAINT "workshop_release_publication_objects_pathname" CHECK ((octet_length("workshop_release_publication_objects"."pathname") between 1 and 512
        and "workshop_release_publication_objects"."pathname" = 'packages/' || "workshop_release_publication_objects"."package_record_id"::text
          || '/releases/' || "workshop_release_publication_objects"."version" || '/'
          || case when "workshop_release_publication_objects"."kind" = 'artifact'
            then 'artifact.dymod'
            else 'assets/' || "workshop_release_publication_objects"."sha256" || '.webp' end) is true),
	CONSTRAINT "workshop_release_publication_objects_origin" CHECK ("workshop_release_publication_objects"."public_origin" ~ '^https://[^/?#]+$'
        and char_length("workshop_release_publication_objects"."public_origin") <= 2048),
	CONSTRAINT "workshop_release_publication_objects_descriptor" CHECK (((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."asset_id" is not null
        and "workshop_release_publication_objects"."blob_id" is not null
        and "workshop_release_publication_objects"."blob_id" = 'sha256:' || "workshop_release_publication_objects"."sha256"
        and "workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991
        and "workshop_release_publication_objects"."normalizer_version" in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2',
          'sharp-static-cover-webp-v1'
        )
        and "workshop_release_publication_objects"."mime_type" = 'image/webp'
        and "workshop_release_publication_objects"."width" > 0
        and "workshop_release_publication_objects"."height" > 0
        and "workshop_release_publication_objects"."blur_data_url"
          ~ ('^data:image/webp' || chr(59)
            || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')
        and char_length("workshop_release_publication_objects"."blur_data_url") <= 2048
      ) or (
        "workshop_release_publication_objects"."kind" = 'artifact'
        and "workshop_release_publication_objects"."asset_id" is null
        and "workshop_release_publication_objects"."blob_id" is null
        and "workshop_release_publication_objects"."normalizer_version" is null
        and "workshop_release_publication_objects"."width" is null
        and "workshop_release_publication_objects"."height" is null
        and "workshop_release_publication_objects"."blur_data_url" is null
        and (
          ("workshop_release_publication_objects"."sha256" is null and "workshop_release_publication_objects"."byte_length" is null)
          or ("workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
            and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991)
        )
      )) is true),
	CONSTRAINT "workshop_release_publication_objects_provider_identity" CHECK (((
        "workshop_release_publication_objects"."status" = 'planned'
        and "workshop_release_publication_objects"."url" is null
        and "workshop_release_publication_objects"."download_url" is null
        and "workshop_release_publication_objects"."etag" is null
        and "workshop_release_publication_objects"."content_type" is null
        and "workshop_release_publication_objects"."written_at" is null
        and "workshop_release_publication_objects"."verified_at" is null
      ) or (
        "workshop_release_publication_objects"."status" = 'written'
        and "workshop_release_publication_objects"."url" is not null
        and (("workshop_release_publication_objects"."store" = 'public' and "workshop_release_publication_objects"."download_url" is not null)
          or ("workshop_release_publication_objects"."store" = 'private' and "workshop_release_publication_objects"."download_url" is null))
        and "workshop_release_publication_objects"."etag" is not null
        and "workshop_release_publication_objects"."content_type" is not null
        and "workshop_release_publication_objects"."written_at" is not null
        and "workshop_release_publication_objects"."verified_at" is null
      ) or (
        "workshop_release_publication_objects"."status" = 'verified'
        and "workshop_release_publication_objects"."url" is not null
        and (("workshop_release_publication_objects"."store" = 'public' and "workshop_release_publication_objects"."download_url" is not null)
          or ("workshop_release_publication_objects"."store" = 'private' and "workshop_release_publication_objects"."download_url" is null))
        and "workshop_release_publication_objects"."etag" is not null
        and "workshop_release_publication_objects"."content_type" is not null
        and "workshop_release_publication_objects"."written_at" is not null
        and "workshop_release_publication_objects"."verified_at" is not null
      )) is true),
	CONSTRAINT "workshop_release_publication_objects_timestamps" CHECK (("workshop_release_publication_objects"."updated_at" >= "workshop_release_publication_objects"."created_at"
        and ("workshop_release_publication_objects"."written_at" is null or "workshop_release_publication_objects"."written_at" >= "workshop_release_publication_objects"."created_at")
        and ("workshop_release_publication_objects"."verified_at" is null
          or "workshop_release_publication_objects"."verified_at" >= "workshop_release_publication_objects"."written_at")) is true),
	CONSTRAINT "workshop_release_publication_objects_generation_range" CHECK ("workshop_release_publication_objects"."updated_by_generation" between 1 and 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "workshop_release_publications" (
	"release_publication_id" uuid PRIMARY KEY NOT NULL,
	"approval_decision_id" uuid NOT NULL,
	"decision_outcome" "workshop_review_decision_outcome" DEFAULT 'approved' NOT NULL,
	"submission_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"version" text NOT NULL,
	"planned_release_id" uuid,
	"status" "workshop_release_publication_status" DEFAULT 'pending' NOT NULL,
	"input_envelope" jsonb NOT NULL,
	"input_hash" text NOT NULL,
	"lease_generation" bigint DEFAULT 0 NOT NULL,
	"active_attempt_id" uuid,
	"active_workflow_run_id" text,
	"lease_acquired_at" timestamp with time zone,
	"lease_renewed_at" timestamp with time zone,
	"lease_expires_at" timestamp with time zone,
	"object_plan_count" integer,
	"object_plan_hash" text,
	"object_plan_sealed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_release_publications_decision_unique" UNIQUE("approval_decision_id"),
	CONSTRAINT "workshop_release_publications_submission_unique" UNIQUE("submission_id"),
	CONSTRAINT "workshop_release_publications_package_version_unique" UNIQUE("package_record_id","version"),
	CONSTRAINT "workshop_release_publications_planned_release_unique" UNIQUE("planned_release_id"),
	CONSTRAINT "workshop_release_publications_planned_release_lineage_unique" UNIQUE("release_publication_id","planned_release_id"),
	CONSTRAINT "workshop_release_publications_object_lineage_unique" UNIQUE("release_publication_id","package_record_id","version"),
	CONSTRAINT "workshop_release_publications_id_v7" CHECK ("workshop_release_publications"."release_publication_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_release_publications_approved_only" CHECK ("workshop_release_publications"."decision_outcome" = 'approved'),
	CONSTRAINT "workshop_release_publications_hashes_format" CHECK ("workshop_release_publications"."input_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_release_publications_execution_input" CHECK ((
      (
    jsonb_typeof("workshop_release_publications"."input_envelope") = 'object'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '2'
      and "workshop_release_publications"."input_envelope" #>> '{data,configuration}' = 'configured'
      and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog}') = 'object'
      and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog,schemaVersion}')
        = 'number'
      and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog,data}') = 'object'
      and "workshop_release_publications"."input_envelope" #>> '{data,approvalCatalog,schemaVersion}' = '2'
      and "workshop_release_publications"."input_envelope" #>> '{data,approvalCatalogHash}' ~ '^[0-9a-f]{64}$'
      and "workshop_release_publications"."planned_release_id" is not null
      and "workshop_release_publications"."input_envelope" #>> '{data,plannedReleaseId}'
        = "workshop_release_publications"."planned_release_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,releasePublicationId}'
        = "workshop_release_publications"."release_publication_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,approvalDecisionId}'
        = "workshop_release_publications"."approval_decision_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,submissionId}'
        = "workshop_release_publications"."submission_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,packageRecordId}'
        = "workshop_release_publications"."package_record_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,version}' = "workshop_release_publications"."version"
    ) is true),
	CONSTRAINT "workshop_release_publications_planned_release_id_v7" CHECK ("workshop_release_publications"."planned_release_id" is null or "workshop_release_publications"."planned_release_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_release_publications_lease_shape" CHECK (("workshop_release_publications"."lease_generation" between 0 and 9007199254740991
      and (
        ("workshop_release_publications"."status" = 'running'
          and "workshop_release_publications"."lease_generation" between 1 and 9007199254740991
          and "workshop_release_publications"."active_attempt_id" is not null
          and "workshop_release_publications"."active_workflow_run_id" is not null
          and char_length("workshop_release_publications"."active_workflow_run_id") between 1 and 512
          and "workshop_release_publications"."lease_acquired_at" is not null
          and "workshop_release_publications"."lease_renewed_at" is not null
          and "workshop_release_publications"."lease_expires_at" is not null
          and "workshop_release_publications"."lease_renewed_at" >= "workshop_release_publications"."lease_acquired_at"
          and "workshop_release_publications"."lease_expires_at" > "workshop_release_publications"."lease_renewed_at"
          and "workshop_release_publications"."lease_expires_at" <= "workshop_release_publications"."lease_renewed_at" + interval '15 minutes')
        or ("workshop_release_publications"."status" <> 'running'
          and "workshop_release_publications"."active_attempt_id" is null
          and "workshop_release_publications"."active_workflow_run_id" is null
          and "workshop_release_publications"."lease_acquired_at" is null
          and "workshop_release_publications"."lease_renewed_at" is null
          and "workshop_release_publications"."lease_expires_at" is null)
      )) is true),
	CONSTRAINT "workshop_release_publications_object_plan_shape" CHECK (("workshop_release_publications"."object_plan_count" is null) = ("workshop_release_publications"."object_plan_hash" is null)
      and ("workshop_release_publications"."object_plan_count" is null) = ("workshop_release_publications"."object_plan_sealed_at" is null)
      and ("workshop_release_publications"."object_plan_count" is null
        or "workshop_release_publications"."object_plan_count" between 1 and 101)
      and ("workshop_release_publications"."object_plan_hash" is null or "workshop_release_publications"."object_plan_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_release_publications"."object_plan_sealed_at" is null
        or "workshop_release_publications"."object_plan_sealed_at" >= "workshop_release_publications"."created_at")
      and ("workshop_release_publications"."status" <> 'succeeded'
        or "workshop_release_publications"."object_plan_sealed_at" is not null)),
	CONSTRAINT "workshop_release_publications_timestamps" CHECK ("workshop_release_publications"."updated_at" >= "workshop_release_publications"."created_at"),
	CONSTRAINT "workshop_release_publications_version_format" CHECK ("workshop_release_publications"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$')
);
--> statement-breakpoint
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
CREATE TABLE "workshop_package_release_registry_states" (
	"release_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"release_document_object_id" uuid NOT NULL,
	"first_visible_snapshot_id" uuid,
	"first_visible_generation" bigint,
	"first_visible_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_release_registry_states_document_unique" UNIQUE("release_document_object_id"),
	CONSTRAINT "workshop_package_release_registry_states_visible_shape" CHECK ((
        "workshop_package_release_registry_states"."first_visible_snapshot_id" is null
        and "workshop_package_release_registry_states"."first_visible_generation" is null
        and "workshop_package_release_registry_states"."first_visible_at" is null
      ) or (
        "workshop_package_release_registry_states"."first_visible_snapshot_id" is not null
        and "workshop_package_release_registry_states"."first_visible_generation" > 0
        and "workshop_package_release_registry_states"."first_visible_at" is not null
      )),
	CONSTRAINT "workshop_package_release_registry_states_updated" CHECK ("workshop_package_release_registry_states"."updated_at" >= "workshop_package_release_registry_states"."created_at")
);
--> statement-breakpoint
CREATE TABLE "workshop_registry_heads" (
	"trust_domain" text PRIMARY KEY NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_registry_heads_snapshot_unique" UNIQUE("snapshot_id"),
	CONSTRAINT "workshop_registry_heads_revision" CHECK ("workshop_registry_heads"."revision" between 0 and 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE "workshop_registry_objects" (
	"object_id" uuid PRIMARY KEY NOT NULL,
	"environment" "workshop_blob_environment" NOT NULL,
	"trust_domain" text NOT NULL,
	"store_identity" text NOT NULL,
	"kind" "workshop_registry_object_kind" NOT NULL,
	"release_publication_id" uuid,
	"planned_release_id" uuid,
	"pathname" text NOT NULL,
	"canonical_sha256" text NOT NULL,
	"canonical_byte_length" bigint NOT NULL,
	"representation_sha256" text NOT NULL,
	"representation_byte_length" bigint NOT NULL,
	"media_type" text DEFAULT 'application/json' NOT NULL,
	"content_encoding" text,
	"status" "workshop_registry_object_status" DEFAULT 'planned' NOT NULL,
	"url" text,
	"etag" text,
	"written_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_registry_objects_store_path_unique" UNIQUE("environment","store_identity","pathname"),
	CONSTRAINT "workshop_registry_objects_content_identity_unique" UNIQUE("environment","kind","canonical_sha256"),
	CONSTRAINT "workshop_registry_objects_snapshot_identity_unique" UNIQUE("object_id","environment","pathname","canonical_sha256","canonical_byte_length"),
	CONSTRAINT "workshop_registry_objects_release_identity_unique" UNIQUE("object_id","planned_release_id"),
	CONSTRAINT "workshop_registry_objects_id_v7" CHECK ("workshop_registry_objects"."object_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_registry_objects_environment" CHECK ("workshop_registry_objects"."trust_domain" = "workshop_registry_objects"."environment"::text
        and (
  ("workshop_registry_objects"."environment" = 'production' and "workshop_registry_objects"."store_identity" = 'workshop-blob-public')
  or ("workshop_registry_objects"."environment" = 'preview' and "workshop_registry_objects"."store_identity" = 'workshop-preview-blob-public')
)),
	CONSTRAINT "workshop_registry_objects_identity" CHECK ("workshop_registry_objects"."canonical_sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_registry_objects"."representation_sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_registry_objects"."canonical_byte_length" between 1 and 9007199254740991
        and "workshop_registry_objects"."representation_byte_length" between 1 and 9007199254740991
        and "workshop_registry_objects"."media_type" = 'application/json'
        and ("workshop_registry_objects"."content_encoding" is null or "workshop_registry_objects"."content_encoding" = 'br')),
	CONSTRAINT "workshop_registry_objects_kind_shape" CHECK ((
        "workshop_registry_objects"."kind" = 'index'
        and "workshop_registry_objects"."release_publication_id" is null
        and "workshop_registry_objects"."planned_release_id" is null
        and "workshop_registry_objects"."pathname" = 'workshop-static/registry/v1/indexes/'
          || "workshop_registry_objects"."canonical_sha256" || '.json'
      ) or (
        "workshop_registry_objects"."kind" = 'release_document'
        and "workshop_registry_objects"."release_publication_id" is not null
        and "workshop_registry_objects"."planned_release_id" is not null
        and "workshop_registry_objects"."pathname" ~ '^packages/[0-9a-f-]+/releases/[^/]+/release-document\.json$'
      )),
	CONSTRAINT "workshop_registry_objects_state_shape" CHECK ((
        "workshop_registry_objects"."status" = 'planned'
        and "workshop_registry_objects"."url" is null
        and "workshop_registry_objects"."etag" is null
        and "workshop_registry_objects"."written_at" is null
        and "workshop_registry_objects"."verified_at" is null
      ) or (
        "workshop_registry_objects"."status" = 'written'
        and "workshop_registry_objects"."url" is not null
        and "workshop_registry_objects"."etag" is not null
        and "workshop_registry_objects"."written_at" is not null
        and "workshop_registry_objects"."verified_at" is null
      ) or (
        "workshop_registry_objects"."status" = 'verified'
        and "workshop_registry_objects"."url" is not null
        and "workshop_registry_objects"."etag" is not null
        and "workshop_registry_objects"."written_at" is not null
        and "workshop_registry_objects"."verified_at" is not null
        and "workshop_registry_objects"."verified_at" >= "workshop_registry_objects"."written_at"
      )),
	CONSTRAINT "workshop_registry_objects_updated_after_created" CHECK ("workshop_registry_objects"."updated_at" >= "workshop_registry_objects"."created_at")
);
--> statement-breakpoint
CREATE TABLE "workshop_registry_publication_requests" (
	"request_id" uuid PRIMARY KEY NOT NULL,
	"environment" "workshop_blob_environment" NOT NULL,
	"trust_domain" text NOT NULL,
	"kind" "workshop_registry_request_kind" NOT NULL,
	"idempotency_key" text NOT NULL,
	"package_record_id" uuid,
	"release_id" uuid,
	"release_publication_id" uuid,
	"planned_release_id" uuid,
	"source_availability_revision" bigint,
	"source_changed_at" timestamp with time zone,
	"source_envelope" jsonb NOT NULL,
	"source_hash" text NOT NULL,
	"queue_ordinal" bigint DEFAULT nextval('workshop_registry_queue_ordinal_seq') NOT NULL,
	"status" "workshop_registry_request_status" DEFAULT 'pending' NOT NULL,
	"allocated_generation" bigint,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"claim_token" uuid,
	"claimed_by" text,
	"lease_expires_at" timestamp with time zone,
	"failure_envelope" jsonb,
	"failure_hash" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_registry_requests_environment_idempotency_unique" UNIQUE("environment","idempotency_key"),
	CONSTRAINT "workshop_registry_requests_queue_ordinal_unique" UNIQUE("queue_ordinal"),
	CONSTRAINT "workshop_registry_requests_id_v7" CHECK ("workshop_registry_publication_requests"."request_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_registry_requests_environment" CHECK ("workshop_registry_publication_requests"."trust_domain" = "workshop_registry_publication_requests"."environment"::text),
	CONSTRAINT "workshop_registry_requests_idempotency_key" CHECK (char_length("workshop_registry_publication_requests"."idempotency_key") between 1 and 255
        and btrim("workshop_registry_publication_requests"."idempotency_key") = "workshop_registry_publication_requests"."idempotency_key"),
	CONSTRAINT "workshop_registry_requests_source" CHECK ((
    jsonb_typeof("workshop_registry_publication_requests"."source_envelope") = 'object'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' = '3'
        and "workshop_registry_publication_requests"."source_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_registry_requests_source_revision" CHECK ("workshop_registry_publication_requests"."source_availability_revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_registry_requests_source_shape" CHECK ((case "workshop_registry_publication_requests"."kind"
        when 'release_published' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is not null
          and "workshop_registry_publication_requests"."planned_release_id" is not null
          and "workshop_registry_publication_requests"."source_availability_revision" = 0
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'release_published'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,releasePublicationId}'
            = "workshop_registry_publication_requests"."release_publication_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,plannedReleaseId}'
            = "workshop_registry_publication_requests"."planned_release_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,packageRecordId}'
            = "workshop_registry_publication_requests"."package_record_id"::text
          and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" #> '{data,package,packageId}')
            = 'string'
          and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" #> '{data,release,version}')
            = 'string'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,release,availability}' = 'available'
          and jsonb_typeof(
            "workshop_registry_publication_requests"."source_envelope" #> '{data,release,artifact,sha256}'
          ) = 'string'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,targetPackage,availability}' = 'available'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,targetPackage,packageId}'
            = "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,packageId}'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,publisherAuthority,type}'
            = "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,type}'
        when 'package_withdrawn' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'package_withdrawn'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,packageRecordId}'
            = "workshop_registry_publication_requests"."package_record_id"::text
          and "workshop_registry_publication_requests"."source_availability_revision" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityRevision}'
            = "workshop_registry_publication_requests"."source_availability_revision"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,availability}' = 'withdrawn'
        when 'package_restored' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'package_restored'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,packageRecordId}'
            = "workshop_registry_publication_requests"."package_record_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,availability}' = 'available'
          and "workshop_registry_publication_requests"."source_availability_revision" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityRevision}'
            = "workshop_registry_publication_requests"."source_availability_revision"::text
        when 'release_yanked' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is not null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is not null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'release_yanked'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,releaseId}' = "workshop_registry_publication_requests"."release_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityRevision}'
            = "workshop_registry_publication_requests"."source_availability_revision"::text
          and jsonb_typeof(
            "workshop_registry_publication_requests"."source_envelope" #> '{data,availabilityUpdatedAt}'
          ) = 'string'
          and (
            "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityUpdatedAt}'
          )::timestamp with time zone = "workshop_registry_publication_requests"."source_changed_at"
          and "workshop_registry_publication_requests"."source_availability_revision" % 2 = 1
        when 'release_restored' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is not null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is not null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'release_restored'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,releaseId}' = "workshop_registry_publication_requests"."release_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityRevision}'
            = "workshop_registry_publication_requests"."source_availability_revision"::text
          and jsonb_typeof(
            "workshop_registry_publication_requests"."source_envelope" #> '{data,availabilityUpdatedAt}'
          ) = 'string'
          and (
            "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityUpdatedAt}'
          )::timestamp with time zone = "workshop_registry_publication_requests"."source_changed_at"
          and "workshop_registry_publication_requests"."source_availability_revision" % 2 = 0
        when 'publisher_profile_changed' then
          "workshop_registry_publication_requests"."package_record_id" is null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}'
            = 'publisher_profile_changed'
          and jsonb_typeof(
            "workshop_registry_publication_requests"."source_envelope" #> '{data,publisherId}'
          ) = 'string'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,publisher,publisherId}'
            = "workshop_registry_publication_requests"."source_envelope" #>> '{data,publisherId}'
          and jsonb_typeof(
            "workshop_registry_publication_requests"."source_envelope" #> '{data,publicProjectionRevision}'
          ) = 'number'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,publicProjectionRevision}'
            ~ '^(0|[1-9][0-9]*)$'
          and (
            "workshop_registry_publication_requests"."source_envelope" #>> '{data,publicProjectionRevision}'
          )::numeric between 0 and 9007199254740991
          and jsonb_typeof(
            "workshop_registry_publication_requests"."source_envelope" #> '{data,publicProjectionChangedAt}'
          ) = 'string'
          and (
            "workshop_registry_publication_requests"."source_envelope" #>> '{data,publicProjectionChangedAt}'
          )::timestamp with time zone = "workshop_registry_publication_requests"."source_changed_at"
        else
          "workshop_registry_publication_requests"."package_record_id" is null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
      end) is true),
	CONSTRAINT "workshop_registry_requests_generation" CHECK ("workshop_registry_publication_requests"."allocated_generation" is null or "workshop_registry_publication_requests"."allocated_generation" > 0),
	CONSTRAINT "workshop_registry_requests_queue_ordinal" CHECK ("workshop_registry_publication_requests"."queue_ordinal" > 0),
	CONSTRAINT "workshop_registry_requests_attempt_count" CHECK ("workshop_registry_publication_requests"."attempt_count" >= 0),
	CONSTRAINT "workshop_registry_requests_claim_shape" CHECK ((
        ("workshop_registry_publication_requests"."status" = 'running'
          and "workshop_registry_publication_requests"."claim_token" is not null
          and "workshop_registry_publication_requests"."claimed_by" is not null
          and "workshop_registry_publication_requests"."lease_expires_at" is not null
          and "workshop_registry_publication_requests"."completed_at" is null)
        or
        ("workshop_registry_publication_requests"."status" <> 'running'
          and "workshop_registry_publication_requests"."claim_token" is null
          and "workshop_registry_publication_requests"."claimed_by" is null
          and "workshop_registry_publication_requests"."lease_expires_at" is null
          and (("workshop_registry_publication_requests"."status" = 'pending' and "workshop_registry_publication_requests"."completed_at" is null)
            or ("workshop_registry_publication_requests"."status" in ('failed', 'succeeded')
              and "workshop_registry_publication_requests"."completed_at" is not null)))
      )),
	CONSTRAINT "workshop_registry_requests_failure_shape" CHECK ((
        "workshop_registry_publication_requests"."status" = 'failed'
        and "workshop_registry_publication_requests"."failure_envelope" is not null
        and (
    jsonb_typeof("workshop_registry_publication_requests"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_registry_publication_requests"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_registry_publication_requests"."failure_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_registry_publication_requests"."failure_hash" is not null
        and "workshop_registry_publication_requests"."failure_hash" ~ '^[0-9a-f]{64}$'
      ) or (
        "workshop_registry_publication_requests"."status" <> 'failed'
        and "workshop_registry_publication_requests"."failure_envelope" is null
        and "workshop_registry_publication_requests"."failure_hash" is null
      )),
	CONSTRAINT "workshop_registry_requests_success_generation" CHECK ("workshop_registry_publication_requests"."status" <> 'succeeded'
        or "workshop_registry_publication_requests"."allocated_generation" is not null),
	CONSTRAINT "workshop_registry_requests_updated_after_created" CHECK ("workshop_registry_publication_requests"."updated_at" >= "workshop_registry_publication_requests"."created_at")
);
--> statement-breakpoint
CREATE TABLE "workshop_registry_snapshots" (
	"snapshot_id" uuid PRIMARY KEY NOT NULL,
	"request_id" uuid NOT NULL,
	"previous_snapshot_id" uuid,
	"environment" "workshop_blob_environment" NOT NULL,
	"trust_domain" text NOT NULL,
	"generation" bigint NOT NULL,
	"source_hash" text NOT NULL,
	"index_object_id" uuid NOT NULL,
	"index_pathname" text NOT NULL,
	"index_sha256" text NOT NULL,
	"index_byte_length" bigint NOT NULL,
	"status" "workshop_registry_snapshot_status" DEFAULT 'building' NOT NULL,
	"descriptor_envelope" jsonb,
	"descriptor_hash" text,
	"signature_algorithm" text,
	"signing_key_id" text,
	"descriptor_created_at" timestamp with time zone,
	"descriptor_expires_at" timestamp with time zone,
	"expected_current_etag" text,
	"expected_head_revision" bigint,
	"published_pointer_etag" text,
	"objects_verified_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"failure_envelope" jsonb,
	"failure_hash" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_registry_snapshots_request_unique" UNIQUE("request_id"),
	CONSTRAINT "workshop_registry_snapshots_generation_unique" UNIQUE("trust_domain","generation"),
	CONSTRAINT "workshop_registry_snapshots_id_generation_unique" UNIQUE("snapshot_id","generation"),
	CONSTRAINT "workshop_registry_snapshots_head_identity_unique" UNIQUE("trust_domain","snapshot_id"),
	CONSTRAINT "workshop_registry_snapshots_id_v7" CHECK ("workshop_registry_snapshots"."snapshot_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_registry_snapshots_environment" CHECK ("workshop_registry_snapshots"."trust_domain" = "workshop_registry_snapshots"."environment"::text),
	CONSTRAINT "workshop_registry_snapshots_generation" CHECK ("workshop_registry_snapshots"."generation" > 0),
	CONSTRAINT "workshop_registry_snapshots_expected_head_shape" CHECK (("workshop_registry_snapshots"."previous_snapshot_id" is null) = ("workshop_registry_snapshots"."expected_current_etag" is null)
        and ("workshop_registry_snapshots"."previous_snapshot_id" is null) = ("workshop_registry_snapshots"."expected_head_revision" is null)
        and ("workshop_registry_snapshots"."expected_current_etag" is null
          or char_length("workshop_registry_snapshots"."expected_current_etag") between 1 and 512)
        and ("workshop_registry_snapshots"."expected_head_revision" is null
          or "workshop_registry_snapshots"."expected_head_revision" between 0 and 9007199254740991)),
	CONSTRAINT "workshop_registry_snapshots_hashes" CHECK ("workshop_registry_snapshots"."source_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_registry_snapshots"."index_sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_registry_snapshots"."index_byte_length" between 1 and 9007199254740991),
	CONSTRAINT "workshop_registry_snapshots_descriptor_shape" CHECK ((
        "workshop_registry_snapshots"."descriptor_envelope" is null
        and "workshop_registry_snapshots"."descriptor_hash" is null
        and "workshop_registry_snapshots"."signature_algorithm" is null
        and "workshop_registry_snapshots"."signing_key_id" is null
        and "workshop_registry_snapshots"."descriptor_created_at" is null
        and "workshop_registry_snapshots"."descriptor_expires_at" is null
      ) or (
        jsonb_typeof("workshop_registry_snapshots"."descriptor_envelope") = 'object'
        and "workshop_registry_snapshots"."descriptor_envelope" ->> 'schemaVersion' = '1'
        and "workshop_registry_snapshots"."descriptor_hash" is not null
        and "workshop_registry_snapshots"."descriptor_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_registry_snapshots"."signature_algorithm" = 'Ed25519'
        and "workshop_registry_snapshots"."signing_key_id" ~ '^[a-z0-9][a-z0-9._-]{0,63}$'
        and "workshop_registry_snapshots"."descriptor_envelope" #>> '{signature,value}'
          ~ '^[A-Za-z0-9_-]{85}[AQgw]$'
        and "workshop_registry_snapshots"."descriptor_created_at" is not null
        and "workshop_registry_snapshots"."descriptor_expires_at"
          = "workshop_registry_snapshots"."descriptor_created_at" + interval '7 days'
      )),
	CONSTRAINT "workshop_registry_snapshots_status_shape" CHECK (case "workshop_registry_snapshots"."status"
        when 'building' then
          "workshop_registry_snapshots"."descriptor_envelope" is null
          and "workshop_registry_snapshots"."objects_verified_at" is null
          and "workshop_registry_snapshots"."published_pointer_etag" is null
          and "workshop_registry_snapshots"."published_at" is null
          and "workshop_registry_snapshots"."failed_at" is null
        when 'ready' then
          "workshop_registry_snapshots"."descriptor_envelope" is not null
          and "workshop_registry_snapshots"."objects_verified_at" is not null
          and "workshop_registry_snapshots"."published_pointer_etag" is null
          and "workshop_registry_snapshots"."published_at" is null
          and "workshop_registry_snapshots"."failed_at" is null
        when 'published' then
          "workshop_registry_snapshots"."descriptor_envelope" is not null
          and "workshop_registry_snapshots"."objects_verified_at" is not null
          and "workshop_registry_snapshots"."published_pointer_etag" is not null
          and "workshop_registry_snapshots"."published_at" is not null
          and "workshop_registry_snapshots"."failed_at" is null
        else
          "workshop_registry_snapshots"."failed_at" is not null
          and "workshop_registry_snapshots"."published_pointer_etag" is null
          and "workshop_registry_snapshots"."published_at" is null
      end),
	CONSTRAINT "workshop_registry_snapshots_failure_shape" CHECK ((
        "workshop_registry_snapshots"."status" = 'failed'
        and "workshop_registry_snapshots"."failure_envelope" is not null
        and (
    jsonb_typeof("workshop_registry_snapshots"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_registry_snapshots"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_registry_snapshots"."failure_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_registry_snapshots"."failure_hash" is not null
        and "workshop_registry_snapshots"."failure_hash" ~ '^[0-9a-f]{64}$'
      ) or (
        "workshop_registry_snapshots"."status" <> 'failed'
        and "workshop_registry_snapshots"."failure_envelope" is null
        and "workshop_registry_snapshots"."failure_hash" is null
      )),
	CONSTRAINT "workshop_registry_snapshots_updated_after_recorded" CHECK ("workshop_registry_snapshots"."updated_at" >= "workshop_registry_snapshots"."recorded_at")
);
--> statement-breakpoint
CREATE TABLE "workshop_review_decisions" (
	"decision_id" uuid PRIMARY KEY NOT NULL,
	"submission_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"outcome" "workshop_review_decision_outcome" NOT NULL,
	"reviewer_profile_id" uuid NOT NULL,
	"reviewer_effective_role" "workshop_role" NOT NULL,
	"details_envelope" jsonb NOT NULL,
	"details_hash" text NOT NULL,
	"audit_event_id" uuid NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_review_decisions_submission_unique" UNIQUE("submission_id"),
	CONSTRAINT "workshop_review_decisions_audit_unique" UNIQUE("audit_event_id"),
	CONSTRAINT "workshop_review_decisions_outcome_unique" UNIQUE("decision_id","outcome"),
	CONSTRAINT "workshop_review_decisions_approved_identity_unique" UNIQUE("decision_id","outcome","submission_id","package_record_id"),
	CONSTRAINT "workshop_review_decisions_id_v7" CHECK ("workshop_review_decisions"."decision_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_review_decisions_audit_id_v7" CHECK ("workshop_review_decisions"."audit_event_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_review_decisions_details_hash_format" CHECK ("workshop_review_decisions"."details_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_review_decisions_details_envelope" CHECK ((
      (
    jsonb_typeof("workshop_review_decisions"."details_envelope") = 'object'
    and jsonb_typeof("workshop_review_decisions"."details_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_review_decisions"."details_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_review_decisions"."details_envelope" ->> 'schemaVersion' = '1'
      and "workshop_review_decisions"."details_envelope" #>> '{data,outcome}' = "workshop_review_decisions"."outcome"::text
      and (
        ("workshop_review_decisions"."outcome" = 'approved'
          and jsonb_typeof("workshop_review_decisions"."details_envelope" #> '{data,note}')
            in ('null', 'string')
          and (jsonb_typeof("workshop_review_decisions"."details_envelope" #> '{data,note}') = 'null'
            or char_length("workshop_review_decisions"."details_envelope" #>> '{data,note}') <= 2000))
        or ("workshop_review_decisions"."outcome" = 'rejected'
          and jsonb_typeof("workshop_review_decisions"."details_envelope" #> '{data,reason}') = 'string'
          and char_length(btrim("workshop_review_decisions"."details_envelope" #>> '{data,reason}')) > 0
          and char_length("workshop_review_decisions"."details_envelope" #>> '{data,reason}') <= 4000
          and jsonb_typeof("workshop_review_decisions"."details_envelope" #> '{data,feedback}') = 'array'
          and jsonb_array_length("workshop_review_decisions"."details_envelope" #> '{data,feedback}') <= 256)
      )
      and octet_length("workshop_review_decisions"."details_envelope"::text) <= 32768
    ) is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_submission_review_claims" (
	"submission_id" uuid PRIMARY KEY NOT NULL,
	"claim_id" uuid NOT NULL,
	"claimed_by_profile_id" uuid NOT NULL,
	"claim_generation" integer DEFAULT 1 NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_submission_review_claims_claim_id_unique" UNIQUE("claim_id"),
	CONSTRAINT "workshop_submission_review_claims_shape" CHECK ("workshop_submission_review_claims"."claim_generation" > 0
      and "workshop_submission_review_claims"."expires_at" > "workshop_submission_review_claims"."claimed_at"
      and "workshop_submission_review_claims"."expires_at" <= "workshop_submission_review_claims"."claimed_at" + interval '10 minutes'
      and "workshop_submission_review_claims"."updated_at" >= "workshop_submission_review_claims"."claimed_at"),
	CONSTRAINT "workshop_submission_review_claims_claim_id_v7" CHECK ("workshop_submission_review_claims"."claim_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
);
--> statement-breakpoint
CREATE TABLE "workshop_submission_private_image_references" (
	"submission_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"private_object_id" uuid NOT NULL,
	"blob_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_submission_private_images_pk" PRIMARY KEY("submission_id","asset_id"),
	CONSTRAINT "workshop_submission_private_images_submission_object_unique" UNIQUE("submission_id","private_object_id")
);
--> statement-breakpoint
CREATE TABLE "workshop_submissions" (
	"submission_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"package_id" text NOT NULL,
	"work_item_id" uuid NOT NULL,
	"validation_run_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"review_queue_summary_envelope" jsonb NOT NULL,
	"version" text NOT NULL,
	"submitted_by_profile_id" uuid NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_submissions_work_item_unique" UNIQUE("work_item_id"),
	CONSTRAINT "workshop_submissions_run_unique" UNIQUE("validation_run_id"),
	CONSTRAINT "workshop_submissions_package_submission_unique" UNIQUE("package_record_id","submission_id"),
	CONSTRAINT "workshop_submissions_submission_package_unique" UNIQUE("submission_id","package_record_id"),
	CONSTRAINT "workshop_submissions_content_identity_unique" UNIQUE("submission_id","content_hash"),
	CONSTRAINT "workshop_submissions_review_identity_unique" UNIQUE("submission_id","package_record_id","version"),
	CONSTRAINT "workshop_submissions_id_v7" CHECK ("workshop_submissions"."submission_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_submissions_content_hash_format" CHECK ("workshop_submissions"."content_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_submissions_review_queue_summary" CHECK ((
      (
    jsonb_typeof("workshop_submissions"."review_queue_summary_envelope") = 'object'
    and jsonb_typeof("workshop_submissions"."review_queue_summary_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_submissions"."review_queue_summary_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_submissions"."review_queue_summary_envelope" ->> 'schemaVersion' = '1'
      and jsonb_typeof(
        "workshop_submissions"."review_queue_summary_envelope" #> '{data,packageId}'
      ) = 'string'
      and "workshop_submissions"."review_queue_summary_envelope" #>> '{data,packageId}'
        = "workshop_submissions"."package_id"
      and jsonb_typeof(
        "workshop_submissions"."review_queue_summary_envelope" #> '{data,packageType}'
      ) = 'string'
      and "workshop_submissions"."review_queue_summary_envelope" #>> '{data,packageType}'
        in ('dlc', 'mod')
      and jsonb_typeof(
        "workshop_submissions"."review_queue_summary_envelope" #> '{data,version}'
      ) = 'string'
      and "workshop_submissions"."review_queue_summary_envelope" #>> '{data,version}'
        = "workshop_submissions"."version"
      and jsonb_typeof(
        "workshop_submissions"."review_queue_summary_envelope" #> '{data,displayName}'
      ) = 'string'
      and char_length(btrim(
        "workshop_submissions"."review_queue_summary_envelope" #>> '{data,displayName}'
      )) > 0
      and workshop_utf16_length(
        "workshop_submissions"."review_queue_summary_envelope" #>> '{data,displayName}'
      ) <= 120
      and octet_length("workshop_submissions"."review_queue_summary_envelope"::text) <= 1024
    ) is true),
	CONSTRAINT "workshop_submissions_version_format" CHECK ("workshop_submissions"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$')
);
--> statement-breakpoint
CREATE TABLE "workshop_validation_admission_windows" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_validation_admission_windows_count" CHECK ("workshop_validation_admission_windows"."accepted_count" between 0 and 12),
	CONSTRAINT "workshop_validation_admission_windows_timestamps" CHECK ("workshop_validation_admission_windows"."updated_at" >= "workshop_validation_admission_windows"."window_started_at")
);
--> statement-breakpoint
CREATE TABLE "workshop_validation_rulesets" (
	"ruleset_version" text PRIMARY KEY NOT NULL,
	"manifest_hash" text NOT NULL,
	"descriptor_envelope" jsonb NOT NULL,
	"sealed_at" timestamp with time zone,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_validation_rulesets_version_manifest_unique" UNIQUE("ruleset_version","manifest_hash"),
	CONSTRAINT "workshop_validation_rulesets_version_format" CHECK (char_length("workshop_validation_rulesets"."ruleset_version") between 1 and 64
      and "workshop_validation_rulesets"."ruleset_version" ~ '^[a-z0-9][a-z0-9._-]*$'),
	CONSTRAINT "workshop_validation_rulesets_manifest_hash_format" CHECK ("workshop_validation_rulesets"."manifest_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_validation_rulesets_descriptor_envelope" CHECK ((
      (
    jsonb_typeof("workshop_validation_rulesets"."descriptor_envelope") = 'object'
    and jsonb_typeof("workshop_validation_rulesets"."descriptor_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_rulesets"."descriptor_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_validation_rulesets"."descriptor_envelope" ->> 'schemaVersion' = '1'
      and "workshop_validation_rulesets"."descriptor_envelope" #>> '{data,rulesetVersion}'
        = "workshop_validation_rulesets"."ruleset_version"
      and "workshop_validation_rulesets"."descriptor_envelope" #>> '{data,manifestHash}'
        = "workshop_validation_rulesets"."manifest_hash"
      and jsonb_typeof("workshop_validation_rulesets"."descriptor_envelope" #> '{data,rules}') = 'array'
    ) is true),
	CONSTRAINT "workshop_validation_rulesets_sealed_after_registration" CHECK ("workshop_validation_rulesets"."sealed_at" is null or "workshop_validation_rulesets"."sealed_at" >= "workshop_validation_rulesets"."registered_at")
);
--> statement-breakpoint
CREATE TABLE "workshop_validation_runs" (
	"validation_run_id" uuid PRIMARY KEY NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"ruleset_version" text NOT NULL,
	"status" "workshop_validation_run_status" DEFAULT 'queued' NOT NULL,
	"workflow_run_id" text,
	"dispatch_attempt_count" integer DEFAULT 0 NOT NULL,
	"next_dispatch_at" timestamp with time zone DEFAULT now(),
	"dispatch_lease_token" uuid,
	"dispatch_lease_expires_at" timestamp with time zone,
	"dispatch_failure_envelope" jsonb,
	"dispatch_failure_hash" text,
	"dispatch_acknowledged_at" timestamp with time zone,
	"dispatch_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claim_token" uuid,
	"claim_generation" integer DEFAULT 0 NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"claim_acquired_at" timestamp with time zone,
	"claim_expires_at" timestamp with time zone,
	"report_envelope" jsonb,
	"report_hash" text,
	"error_count" integer,
	"warning_count" integer,
	"info_count" integer,
	"submission_candidate_envelope" jsonb,
	"submission_content_hash" text,
	"submission_payload_bytes" bigint,
	"created_by_profile_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deadline_at" timestamp with time zone DEFAULT now() + interval '180 seconds' NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_validation_runs_submission_candidate_unique" UNIQUE("validation_run_id","submission_content_hash"),
	CONSTRAINT "workshop_validation_runs_id_v7" CHECK ("workshop_validation_runs"."validation_run_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_validation_runs_claim_token_v7" CHECK ("workshop_validation_runs"."claim_token" is null or "workshop_validation_runs"."claim_token"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_validation_runs_dispatch_lease_token_v7" CHECK ("workshop_validation_runs"."dispatch_lease_token" is null or "workshop_validation_runs"."dispatch_lease_token"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_validation_runs_dispatch_shape" CHECK ("workshop_validation_runs"."dispatch_attempt_count" >= 0
      and ("workshop_validation_runs"."dispatch_lease_token" is null)
        = ("workshop_validation_runs"."dispatch_lease_expires_at" is null)
      and ("workshop_validation_runs"."dispatch_lease_expires_at" is null or (
        "workshop_validation_runs"."dispatch_lease_expires_at" > "workshop_validation_runs"."dispatch_updated_at"
        and "workshop_validation_runs"."dispatch_lease_expires_at"
          <= "workshop_validation_runs"."dispatch_updated_at" + interval '30 seconds'
      ))
      and ("workshop_validation_runs"."dispatch_failure_envelope" is null)
        = ("workshop_validation_runs"."dispatch_failure_hash" is null)
      and ("workshop_validation_runs"."dispatch_failure_hash" is null
        or "workshop_validation_runs"."dispatch_failure_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_validation_runs"."dispatch_failure_envelope" is null or (
        (
    jsonb_typeof("workshop_validation_runs"."dispatch_failure_envelope") = 'object'
    and jsonb_typeof("workshop_validation_runs"."dispatch_failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_runs"."dispatch_failure_envelope" -> 'data') = 'object'
  ) is true
        and octet_length("workshop_validation_runs"."dispatch_failure_envelope"::text) <= 1024
      ))
      and ("workshop_validation_runs"."workflow_run_id" is null
        or "workshop_validation_runs"."dispatch_acknowledged_at" is not null)
      and ("workshop_validation_runs"."workflow_run_id" is null or (
        "workshop_validation_runs"."next_dispatch_at" is null
        and "workshop_validation_runs"."dispatch_lease_token" is null
        and "workshop_validation_runs"."dispatch_failure_envelope" is null
      ))
      and ("workshop_validation_runs"."workflow_run_id" is not null
        or "workshop_validation_runs"."status" <> 'queued'
        or "workshop_validation_runs"."next_dispatch_at" is not null)
      and "workshop_validation_runs"."dispatch_updated_at" >= "workshop_validation_runs"."created_at"),
	CONSTRAINT "workshop_validation_runs_claim_shape" CHECK ("workshop_validation_runs"."claim_generation" >= 0 and "workshop_validation_runs"."attempt_count" >= 0
      and "workshop_validation_runs"."attempt_count" = "workshop_validation_runs"."claim_generation"
      and "workshop_validation_runs"."attempt_count" <= 3
      and (("workshop_validation_runs"."claim_generation" = 0) = ("workshop_validation_runs"."claim_token" is null))
      and (("workshop_validation_runs"."claim_generation" = 0) = ("workshop_validation_runs"."claim_acquired_at" is null))
      and ("workshop_validation_runs"."status" <> 'queued' or "workshop_validation_runs"."claim_generation" = 0)
      and ("workshop_validation_runs"."status" <> 'completed' or "workshop_validation_runs"."claim_generation" > 0)
      and ("workshop_validation_runs"."status" <> 'running' or "workshop_validation_runs"."workflow_run_id" is not null)
      and (("workshop_validation_runs"."status" = 'running') = ("workshop_validation_runs"."claim_expires_at" is not null))
      and ("workshop_validation_runs"."claim_expires_at" is null
        or (
          "workshop_validation_runs"."claim_expires_at" > "workshop_validation_runs"."claim_acquired_at"
          and "workshop_validation_runs"."claim_expires_at"
            <= "workshop_validation_runs"."claim_acquired_at" + interval '45 seconds'
        ))
      and ("workshop_validation_runs"."status" <> 'running' or "workshop_validation_runs"."claim_generation" > 0)),
	CONSTRAINT "workshop_validation_runs_workflow_run_id" CHECK ("workshop_validation_runs"."workflow_run_id" is null or (
      char_length("workshop_validation_runs"."workflow_run_id") between 1 and 512
      and "workshop_validation_runs"."workflow_run_id" = btrim("workshop_validation_runs"."workflow_run_id")
    )),
	CONSTRAINT "workshop_validation_runs_result_shape" CHECK (("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."report_envelope" is not null)
      and ("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."report_hash" is not null)
      and ("workshop_validation_runs"."status" = 'completed') = ("workshop_validation_runs"."error_count" is not null)
      and ("workshop_validation_runs"."status" = 'completed') = ("workshop_validation_runs"."warning_count" is not null)
      and ("workshop_validation_runs"."status" = 'completed') = ("workshop_validation_runs"."info_count" is not null)
      and ("workshop_validation_runs"."error_count" is null or "workshop_validation_runs"."error_count" >= 0)
      and ("workshop_validation_runs"."warning_count" is null or "workshop_validation_runs"."warning_count" >= 0)
      and ("workshop_validation_runs"."info_count" is null or "workshop_validation_runs"."info_count" >= 0)
      and ("workshop_validation_runs"."report_hash" is null or "workshop_validation_runs"."report_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_validation_runs"."report_envelope" is null or (
        (
    jsonb_typeof("workshop_validation_runs"."report_envelope") = 'object'
    and jsonb_typeof("workshop_validation_runs"."report_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_runs"."report_envelope" -> 'data') = 'object'
  ) is true
      ))
      and ((
        "workshop_validation_runs"."status" = 'completed' and "workshop_validation_runs"."error_count" = 0
      ) = ("workshop_validation_runs"."submission_candidate_envelope" is not null))
      and (("workshop_validation_runs"."submission_candidate_envelope" is not null)
        = ("workshop_validation_runs"."submission_content_hash" is not null))
      and (("workshop_validation_runs"."submission_candidate_envelope" is not null)
        = ("workshop_validation_runs"."submission_payload_bytes" is not null))
      and ("workshop_validation_runs"."submission_content_hash" is null
        or "workshop_validation_runs"."submission_content_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_validation_runs"."submission_payload_bytes" is null
        or "workshop_validation_runs"."submission_payload_bytes" between 1 and 9007199254740991)
      and ("workshop_validation_runs"."submission_candidate_envelope" is null or (
        (
    jsonb_typeof("workshop_validation_runs"."submission_candidate_envelope") = 'object'
    and jsonb_typeof("workshop_validation_runs"."submission_candidate_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_runs"."submission_candidate_envelope" -> 'data') = 'object'
  ) is true
      ))),
	CONSTRAINT "workshop_validation_runs_timestamp_shape" CHECK ("workshop_validation_runs"."updated_at" >= "workshop_validation_runs"."created_at"
      and "workshop_validation_runs"."deadline_at" > "workshop_validation_runs"."created_at"
      and "workshop_validation_runs"."deadline_at"
        <= "workshop_validation_runs"."created_at" + interval '180 seconds'
      and (("workshop_validation_runs"."status" = 'queued') = ("workshop_validation_runs"."started_at" is null))
      and (("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."completed_at" is not null))
      and ("workshop_validation_runs"."started_at" is null or "workshop_validation_runs"."started_at" >= "workshop_validation_runs"."created_at")
      and ("workshop_validation_runs"."completed_at" is null or "workshop_validation_runs"."completed_at" >= "workshop_validation_runs"."started_at"))
);
--> statement-breakpoint
CREATE TABLE "workshop_validation_snapshot_private_image_sources" (
	"snapshot_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"private_object_id" uuid NOT NULL,
	"blob_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_validation_snapshot_private_images_pk" PRIMARY KEY("snapshot_id","asset_id"),
	CONSTRAINT "workshop_validation_snapshot_private_images_object_unique" UNIQUE("snapshot_id","private_object_id"),
	CONSTRAINT "workshop_validation_snapshot_private_images_lineage_unique" UNIQUE("snapshot_id","package_record_id","asset_id","private_object_id","blob_id")
);
--> statement-breakpoint
CREATE TABLE "workshop_validation_snapshots" (
	"snapshot_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"work_item_id" uuid NOT NULL,
	"draft_id" uuid NOT NULL,
	"revision" bigint NOT NULL,
	"source_draft_hash" text NOT NULL,
	"snapshot_hash" text NOT NULL,
	"content_envelope" jsonb NOT NULL,
	"payload_bytes" bigint NOT NULL,
	"created_by_profile_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_validation_snapshots_draft_revision_hash_unique" UNIQUE("draft_id","revision","snapshot_hash"),
	CONSTRAINT "workshop_validation_snapshots_package_snapshot_unique" UNIQUE("snapshot_id","package_record_id"),
	CONSTRAINT "workshop_validation_snapshots_lineage_unique" UNIQUE("snapshot_id","package_record_id","work_item_id","draft_id","revision","snapshot_hash"),
	CONSTRAINT "workshop_validation_snapshots_id_v7" CHECK ("workshop_validation_snapshots"."snapshot_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_validation_snapshots_revision" CHECK ("workshop_validation_snapshots"."revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_validation_snapshots_source_hash_format" CHECK ("workshop_validation_snapshots"."source_draft_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_validation_snapshots_hash_format" CHECK ("workshop_validation_snapshots"."snapshot_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_validation_snapshots_content_envelope" CHECK ((
    jsonb_typeof("workshop_validation_snapshots"."content_envelope") = 'object'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'data') = 'object'
  ) is true),
	CONSTRAINT "workshop_validation_snapshots_frozen_evidence" CHECK ((
      "workshop_validation_snapshots"."content_envelope" ->> 'schemaVersion' = '1'
      and ("workshop_validation_snapshots"."content_envelope" #>> '{data,catalogHash}') ~ '^[0-9a-f]{64}$'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,trustedCatalog}') = 'object'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,trustedCatalog,schemaVersion}')
        = 'number'
      and "workshop_validation_snapshots"."content_envelope" #>> '{data,trustedCatalog,schemaVersion}' = '2'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,trustedCatalog,data}') = 'object'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,assetSources}') = 'object'
    ) is true),
	CONSTRAINT "workshop_validation_snapshots_payload_bytes" CHECK ("workshop_validation_snapshots"."payload_bytes" between 1 and 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" ADD CONSTRAINT "workshop_package_audit_events_package_record_id_workshop_packages_package_record_id_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" ADD CONSTRAINT "workshop_package_audit_events_actor_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("actor_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" ADD CONSTRAINT "workshop_authoring_draft_slices_draft_id_workshop_authoring_drafts_draft_id_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."workshop_authoring_drafts"("draft_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_work_item_id_workshop_package_version_workflows_work_item_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."workshop_package_version_workflows"("work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_created_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_updated_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("updated_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_package_record_id_workshop_packages_package_record_id_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_created_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_base_release_fk" FOREIGN KEY ("package_record_id","base_release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_revised_submission_fk" FOREIGN KEY ("package_record_id","revised_from_submission_id") REFERENCES "public"."workshop_submissions"("package_record_id","submission_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_private_image_references" ADD CONSTRAINT "workshop_draft_private_images_draft_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."workshop_authoring_drafts"("draft_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_private_image_references" ADD CONSTRAINT "workshop_draft_private_images_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_private_image_references" ADD CONSTRAINT "workshop_draft_private_images_asset_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_private_image_references" ADD CONSTRAINT "workshop_draft_private_images_object_fk" FOREIGN KEY ("private_object_id") REFERENCES "public"."workshop_private_image_objects"("private_object_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_image_normalization_permits" ADD CONSTRAINT "workshop_image_normalization_permits_intent_fk" FOREIGN KEY ("upload_intent_id") REFERENCES "public"."workshop_image_upload_intents"("upload_intent_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_image_normalization_permits" ADD CONSTRAINT "workshop_image_normalization_permits_owner_fk" FOREIGN KEY ("owner_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_owner_fk" FOREIGN KEY ("owner_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_draft_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."workshop_authoring_drafts"("draft_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_stable_source_fk" FOREIGN KEY ("source_upload_intent_id","private_object_id","owner_profile_id","environment") REFERENCES "public"."workshop_image_upload_intents"("upload_intent_id","private_object_id","owner_profile_id","environment") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_owner_fk" FOREIGN KEY ("owner_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_asset_identities" ADD CONSTRAINT "workshop_package_asset_identities_package_record_id_workshop_packages_package_record_id_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_entry_identities" ADD CONSTRAINT "workshop_package_entry_identities_package_record_id_workshop_packages_package_record_id_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_packages" ADD CONSTRAINT "workshop_packages_created_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_packages" ADD CONSTRAINT "workshop_packages_deleted_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("deleted_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_packages" ADD CONSTRAINT "workshop_packages_mod_owner_publisher_fk" FOREIGN KEY ("owner_profile_id","publisher_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id","publisher_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_role_grants" ADD CONSTRAINT "workshop_role_grants_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_role_grants" ADD CONSTRAINT "workshop_role_grants_granted_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("granted_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_role_grants" ADD CONSTRAINT "workshop_role_grants_revoked_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("revoked_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_security_audit_events" ADD CONSTRAINT "workshop_security_audit_events_actor_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("actor_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_security_audit_events" ADD CONSTRAINT "workshop_security_audit_events_subject_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("subject_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_cleanup_batch_id_workshop_blob_cleanup_batches_cleanup_batch_id_fk" FOREIGN KEY ("cleanup_batch_id") REFERENCES "public"."workshop_blob_cleanup_batches"("cleanup_batch_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_fk" FOREIGN KEY ("cleanup_batch_id","source_release_publication_id") REFERENCES "public"."workshop_blob_cleanup_sources"("cleanup_batch_id","source_release_publication_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ADD CONSTRAINT "workshop_blob_cleanup_runs_cleanup_batch_id_workshop_blob_cleanup_batches_cleanup_batch_id_fk" FOREIGN KEY ("cleanup_batch_id") REFERENCES "public"."workshop_blob_cleanup_batches"("cleanup_batch_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ADD CONSTRAINT "workshop_blob_cleanup_runs_source_fk" FOREIGN KEY ("cleanup_batch_id","source_release_publication_id") REFERENCES "public"."workshop_blob_cleanup_sources"("cleanup_batch_id","source_release_publication_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_sources" ADD CONSTRAINT "workshop_blob_cleanup_sources_cleanup_batch_id_workshop_blob_cleanup_batches_cleanup_batch_id_fk" FOREIGN KEY ("cleanup_batch_id") REFERENCES "public"."workshop_blob_cleanup_batches"("cleanup_batch_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_identity_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_object_fk" FOREIGN KEY ("object_id") REFERENCES "public"."workshop_release_publication_objects"("object_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" ADD CONSTRAINT "workshop_package_release_authoring_snapshots_release_fk" FOREIGN KEY ("release_id") REFERENCES "public"."workshop_package_releases"("release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" ADD CONSTRAINT "workshop_package_release_authoring_snapshots_submission_fk" FOREIGN KEY ("source_submission_id","source_content_hash") REFERENCES "public"."workshop_submissions"("submission_id","content_hash") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD CONSTRAINT "workshop_package_release_entries_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD CONSTRAINT "workshop_package_release_entries_identity_fk" FOREIGN KEY ("package_record_id","entry_id") REFERENCES "public"."workshop_package_entry_identities"("package_record_id","entry_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_relations" ADD CONSTRAINT "workshop_package_release_relations_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_relations" ADD CONSTRAINT "workshop_package_release_relations_target_package_fk" FOREIGN KEY ("target_package_record_id","target_id") REFERENCES "public"."workshop_packages"("package_record_id","package_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_yanked_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("yanked_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_publication_fk" FOREIGN KEY ("release_publication_id","package_record_id","version") REFERENCES "public"."workshop_release_publications"("release_publication_id","package_record_id","version") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_planned_identity_fk" FOREIGN KEY ("release_publication_id","release_id") REFERENCES "public"."workshop_release_publications"("release_publication_id","planned_release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_build_fk" FOREIGN KEY ("release_publication_id","build_id") REFERENCES "public"."workshop_publication_builds"("release_publication_id","build_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_artifact_object_fk" FOREIGN KEY ("release_publication_id","artifact_object_id") REFERENCES "public"."workshop_release_publication_objects"("release_publication_id","object_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_release_publication_id_workshop_release_publications_release_publication_id_fk" FOREIGN KEY ("release_publication_id") REFERENCES "public"."workshop_release_publications"("release_publication_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_initiated_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("initiated_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_publication_fk" FOREIGN KEY ("release_publication_id","planned_release_id") REFERENCES "public"."workshop_release_publications"("release_publication_id","planned_release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_attempt_fence_fk" FOREIGN KEY ("release_publication_id","attempt_id","workflow_run_id","generation") REFERENCES "public"."workshop_publication_attempts"("release_publication_id","attempt_id","workflow_run_id","generation") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_artifact_object_fk" FOREIGN KEY ("release_publication_id","artifact_object_id") REFERENCES "public"."workshop_release_publication_objects"("release_publication_id","object_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_publication_fk" FOREIGN KEY ("release_publication_id","package_record_id","version") REFERENCES "public"."workshop_release_publications"("release_publication_id","package_record_id","version") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_attempt_fence_fk" FOREIGN KEY ("release_publication_id","updated_by_attempt_id","updated_by_workflow_run_id","updated_by_generation") REFERENCES "public"."workshop_publication_attempts"("release_publication_id","attempt_id","workflow_run_id","generation") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_asset_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_approved_decision_fk" FOREIGN KEY ("approval_decision_id","decision_outcome","submission_id","package_record_id") REFERENCES "public"."workshop_review_decisions"("decision_id","outcome","submission_id","package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_submission_fk" FOREIGN KEY ("submission_id","package_record_id","version") REFERENCES "public"."workshop_submissions"("submission_id","package_record_id","version") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_private_image_allocations" ADD CONSTRAINT "workshop_unpublished_private_image_allocations_quota_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_unpublished_quota_allocations"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_private_image_allocations" ADD CONSTRAINT "workshop_unpublished_private_image_allocations_object_fk" FOREIGN KEY ("package_record_id","private_object_id") REFERENCES "public"."workshop_private_image_objects"("package_record_id","private_object_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_quota_allocations" ADD CONSTRAINT "workshop_unpublished_quota_allocations_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_quota_allocations" ADD CONSTRAINT "workshop_unpublished_quota_allocations_workflow_fk" FOREIGN KEY ("package_record_id","work_item_id") REFERENCES "public"."workshop_package_version_workflows"("package_record_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_quota_allocations" ADD CONSTRAINT "workshop_unpublished_quota_allocations_content_owner_fk" FOREIGN KEY ("content_owner_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_registry_states" ADD CONSTRAINT "workshop_package_release_registry_states_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_registry_states" ADD CONSTRAINT "workshop_package_release_registry_states_document_fk" FOREIGN KEY ("release_document_object_id","release_id") REFERENCES "public"."workshop_registry_objects"("object_id","planned_release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_registry_states" ADD CONSTRAINT "workshop_package_release_registry_states_snapshot_fk" FOREIGN KEY ("first_visible_snapshot_id","first_visible_generation") REFERENCES "public"."workshop_registry_snapshots"("snapshot_id","generation") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_heads" ADD CONSTRAINT "workshop_registry_heads_snapshot_fk" FOREIGN KEY ("trust_domain","snapshot_id") REFERENCES "public"."workshop_registry_snapshots"("trust_domain","snapshot_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" ADD CONSTRAINT "workshop_registry_objects_planned_release_fk" FOREIGN KEY ("release_publication_id","planned_release_id") REFERENCES "public"."workshop_release_publications"("release_publication_id","planned_release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_publication_requests_package_record_id_workshop_packages_package_record_id_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_planned_release_fk" FOREIGN KEY ("release_publication_id","planned_release_id") REFERENCES "public"."workshop_release_publications"("release_publication_id","planned_release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_request_id_workshop_registry_publication_requests_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."workshop_registry_publication_requests"("request_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_previous_fk" FOREIGN KEY ("previous_snapshot_id") REFERENCES "public"."workshop_registry_snapshots"("snapshot_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_index_object_fk" FOREIGN KEY ("index_object_id","environment","index_pathname","index_sha256","index_byte_length") REFERENCES "public"."workshop_registry_objects"("object_id","environment","pathname","canonical_sha256","canonical_byte_length") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" ADD CONSTRAINT "workshop_review_decisions_submission_fk" FOREIGN KEY ("submission_id","package_record_id") REFERENCES "public"."workshop_submissions"("submission_id","package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" ADD CONSTRAINT "workshop_review_decisions_reviewer_fk" FOREIGN KEY ("reviewer_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" ADD CONSTRAINT "workshop_review_decisions_audit_fk" FOREIGN KEY ("audit_event_id","package_record_id","reviewer_profile_id") REFERENCES "public"."workshop_package_audit_events"("event_id","package_record_id","actor_profile_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_review_claims" ADD CONSTRAINT "workshop_submission_review_claims_submission_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."workshop_submissions"("submission_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_review_claims" ADD CONSTRAINT "workshop_submission_review_claims_reviewer_fk" FOREIGN KEY ("claimed_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_private_image_references" ADD CONSTRAINT "workshop_submission_private_images_submission_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."workshop_submissions"("submission_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_private_image_references" ADD CONSTRAINT "workshop_submission_private_images_asset_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."workshop_package_asset_identities"("asset_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_private_image_references" ADD CONSTRAINT "workshop_submission_private_images_object_fk" FOREIGN KEY ("private_object_id","blob_id") REFERENCES "public"."workshop_private_image_objects"("private_object_id","blob_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_package_fk" FOREIGN KEY ("package_record_id","package_id") REFERENCES "public"."workshop_packages"("package_record_id","package_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_workflow_fk" FOREIGN KEY ("package_record_id","work_item_id") REFERENCES "public"."workshop_package_version_workflows"("package_record_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_run_fk" FOREIGN KEY ("validation_run_id","content_hash") REFERENCES "public"."workshop_validation_runs"("validation_run_id","submission_content_hash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_actor_fk" FOREIGN KEY ("submitted_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_admission_windows" ADD CONSTRAINT "workshop_validation_admission_windows_profile_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_snapshot_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."workshop_validation_snapshots"("snapshot_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_ruleset_fk" FOREIGN KEY ("ruleset_version") REFERENCES "public"."workshop_validation_rulesets"("ruleset_version") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_actor_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_private_image_sources" ADD CONSTRAINT "workshop_validation_snapshot_private_images_snapshot_fk" FOREIGN KEY ("snapshot_id","package_record_id") REFERENCES "public"."workshop_validation_snapshots"("snapshot_id","package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_private_image_sources" ADD CONSTRAINT "workshop_validation_snapshot_private_images_asset_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_private_image_sources" ADD CONSTRAINT "workshop_validation_snapshot_private_images_object_fk" FOREIGN KEY ("package_record_id","private_object_id","blob_id") REFERENCES "public"."workshop_private_image_objects"("package_record_id","private_object_id","blob_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_workflow_fk" FOREIGN KEY ("package_record_id","work_item_id") REFERENCES "public"."workshop_package_version_workflows"("package_record_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_draft_fk" FOREIGN KEY ("draft_id","work_item_id") REFERENCES "public"."workshop_authoring_drafts"("draft_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_actor_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_package_audit_events_package_time_idx" ON "workshop_package_audit_events" USING btree ("package_record_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_authoring_drafts_work_item_unique" ON "workshop_authoring_drafts" USING btree ("work_item_id");--> statement-breakpoint
CREATE INDEX "workshop_authoring_drafts_updated_idx" ON "workshop_authoring_drafts" USING btree ("updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_package_version_workflows_active_package_unique" ON "workshop_package_version_workflows" USING btree ("package_record_id") WHERE "workshop_package_version_workflows"."completed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_package_version_workflows_revised_submission_unique" ON "workshop_package_version_workflows" USING btree ("revised_from_submission_id") WHERE "workshop_package_version_workflows"."revised_from_submission_id" is not null;--> statement-breakpoint
CREATE INDEX "workshop_package_version_workflows_package_created_idx" ON "workshop_package_version_workflows" USING btree ("package_record_id","created_at");--> statement-breakpoint
CREATE INDEX "workshop_package_version_workflows_status_created_idx" ON "workshop_package_version_workflows" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "workshop_draft_private_images_object_idx" ON "workshop_draft_private_image_references" USING btree ("private_object_id");--> statement-breakpoint
CREATE INDEX "workshop_draft_private_images_asset_idx" ON "workshop_draft_private_image_references" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "workshop_draft_private_images_package_idx" ON "workshop_draft_private_image_references" USING btree ("package_record_id");--> statement-breakpoint
CREATE INDEX "workshop_image_normalization_permits_expiry_idx" ON "workshop_image_normalization_permits" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "workshop_upload_intents_owner_state_idx" ON "workshop_image_upload_intents" USING btree ("owner_profile_id","state","created_at");--> statement-breakpoint
CREATE INDEX "workshop_upload_intents_draft_state_idx" ON "workshop_image_upload_intents" USING btree ("draft_id","state");--> statement-breakpoint
CREATE INDEX "workshop_upload_intents_package_idx" ON "workshop_image_upload_intents" USING btree ("package_record_id");--> statement-breakpoint
CREATE INDEX "workshop_upload_intents_expiry_idx" ON "workshop_image_upload_intents" USING btree ("expires_at") WHERE "workshop_image_upload_intents"."state" not in ('attached', 'failed', 'expired');--> statement-breakpoint
CREATE INDEX "workshop_upload_intents_lease_idx" ON "workshop_image_upload_intents" USING btree ("lease_expires_at") WHERE "workshop_image_upload_intents"."state" = 'processing';--> statement-breakpoint
CREATE INDEX "workshop_upload_intents_cleanup_retry_idx" ON "workshop_image_upload_intents" USING btree ("cleanup_next_attempt_at","cleanup_lease_expires_at") WHERE "workshop_image_upload_intents"."state" in ('ready', 'attached', 'failed', 'expired')
      and "workshop_image_upload_intents"."raw_reconciled_at" is null;--> statement-breakpoint
CREATE INDEX "workshop_private_images_owner_state_idx" ON "workshop_private_image_objects" USING btree ("owner_profile_id","state","created_at");--> statement-breakpoint
CREATE INDEX "workshop_private_images_gc_idx" ON "workshop_private_image_objects" USING btree ("unreferenced_at") WHERE "workshop_private_image_objects"."state" = 'active' and "workshop_private_image_objects"."reference_count" = 0;--> statement-breakpoint
CREATE INDEX "workshop_private_images_delete_lease_idx" ON "workshop_private_image_objects" USING btree ("delete_next_attempt_at","delete_lease_expires_at") WHERE "workshop_private_image_objects"."state" in ('pending_delete', 'abandoning')
      or ("workshop_private_image_objects"."state" = 'abandoned' and "workshop_private_image_objects"."reconciled_at" is null);--> statement-breakpoint
CREATE INDEX "workshop_cleanup_outbox_pending_idx" ON "workshop_cleanup_outbox" USING btree ("topic","created_at","outbox_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_packages_package_id_unique" ON "workshop_packages" USING btree ("package_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_packages_mod_owner_slug_unique" ON "workshop_packages" USING btree ("owner_profile_id","slug") WHERE "workshop_packages"."type" = 'mod';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_packages_dlc_slug_unique" ON "workshop_packages" USING btree ("slug") WHERE "workshop_packages"."type" = 'dlc';--> statement-breakpoint
CREATE INDEX "workshop_packages_public_catalog_idx" ON "workshop_packages" USING btree ("type","first_published_at") WHERE "workshop_packages"."deleted_at" is null and "workshop_packages"."first_published_at" is not null;--> statement-breakpoint
CREATE INDEX "workshop_packages_public_mod_publisher_idx" ON "workshop_packages" USING btree ("publisher_id","package_id") WHERE "workshop_packages"."type" = 'mod'
      and "workshop_packages"."deleted_at" is null
      and "workshop_packages"."first_published_at" is not null;--> statement-breakpoint
CREATE INDEX "workshop_publisher_profiles_status_idx" ON "workshop_publisher_profiles" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_role_grants_active_profile_role_unique" ON "workshop_role_grants" USING btree ("profile_id","role") WHERE "workshop_role_grants"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_role_grants_bootstrap_once_unique" ON "workshop_role_grants" USING btree ("grant_source") WHERE "workshop_role_grants"."grant_source" = 'bootstrap';--> statement-breakpoint
CREATE INDEX "workshop_role_grants_active_role_idx" ON "workshop_role_grants" USING btree ("role","profile_id") WHERE "workshop_role_grants"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "workshop_security_audit_events_subject_time_idx" ON "workshop_security_audit_events" USING btree ("subject_profile_id","occurred_at");--> statement-breakpoint
CREATE INDEX "workshop_blob_cleanup_batches_status_idx" ON "workshop_blob_cleanup_batches" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "workshop_blob_cleanup_items_retry_idx" ON "workshop_blob_cleanup_items" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "workshop_blob_cleanup_runs_waiting_idx" ON "workshop_blob_cleanup_runs" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "workshop_package_release_relations_target_idx" ON "workshop_package_release_relations" USING btree ("target_kind","target_id");--> statement-breakpoint
CREATE INDEX "workshop_package_releases_package_published_idx" ON "workshop_package_releases" USING btree ("package_record_id","published_at" DESC NULLS LAST,"release_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "workshop_package_releases_catalog_idx" ON "workshop_package_releases" USING btree ("published_at" DESC NULLS LAST,"package_record_id");--> statement-breakpoint
CREATE INDEX "workshop_package_releases_available_package_idx" ON "workshop_package_releases" USING btree ("package_record_id","published_at" DESC NULLS LAST,"release_id" DESC NULLS LAST) WHERE "workshop_package_releases"."yanked_at" is null;--> statement-breakpoint
CREATE INDEX "workshop_package_releases_yanked_idx" ON "workshop_package_releases" USING btree ("yanked_at" DESC NULLS LAST,"release_id") WHERE "workshop_package_releases"."yanked_at" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_publication_attempts_initial_unique" ON "workshop_publication_attempts" USING btree ("release_publication_id") WHERE "workshop_publication_attempts"."reason" = 'initial';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_publication_attempts_generation_unique" ON "workshop_publication_attempts" USING btree ("release_publication_id","generation") WHERE "workshop_publication_attempts"."generation" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_publication_attempts_workflow_run_unique" ON "workshop_publication_attempts" USING btree ("workflow_run_id") WHERE "workshop_publication_attempts"."workflow_run_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_publication_attempts_active_unique" ON "workshop_publication_attempts" USING btree ("release_publication_id") WHERE "workshop_publication_attempts"."status" in ('pending', 'running');--> statement-breakpoint
CREATE INDEX "workshop_publication_attempts_publication_created_idx" ON "workshop_publication_attempts" USING btree ("release_publication_id","created_at");--> statement-breakpoint
CREATE INDEX "workshop_publication_attempts_dispatch_due_idx" ON "workshop_publication_attempts" USING btree ("next_dispatch_at","created_at","attempt_id") WHERE "workshop_publication_attempts"."status" = 'pending' and "workshop_publication_attempts"."workflow_run_id" is null;--> statement-breakpoint
CREATE INDEX "workshop_publication_attempts_dispatch_reconcile_idx" ON "workshop_publication_attempts" USING btree ("dispatch_acknowledged_at","attempt_id") WHERE "workshop_publication_attempts"."status" = 'pending' and "workshop_publication_attempts"."workflow_run_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_destination_unique" ON "workshop_release_publication_objects" USING btree ("environment","store_identity","pathname");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_publication_path_unique" ON "workshop_release_publication_objects" USING btree ("release_publication_id","pathname");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_asset_unique" ON "workshop_release_publication_objects" USING btree ("release_publication_id","asset_id") WHERE "workshop_release_publication_objects"."kind" = 'asset';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_blob_unique" ON "workshop_release_publication_objects" USING btree ("release_publication_id","blob_id") WHERE "workshop_release_publication_objects"."kind" = 'asset';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_asset_sha_unique" ON "workshop_release_publication_objects" USING btree ("release_publication_id","sha256") WHERE "workshop_release_publication_objects"."kind" = 'asset';--> statement-breakpoint
CREATE INDEX "workshop_release_publication_objects_status_idx" ON "workshop_release_publication_objects" USING btree ("release_publication_id","status");--> statement-breakpoint
CREATE INDEX "workshop_release_publications_status_created_idx" ON "workshop_release_publications" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "workshop_unpublished_private_image_allocations_package_idx" ON "workshop_unpublished_private_image_allocations" USING btree ("package_record_id");--> statement-breakpoint
CREATE INDEX "workshop_unpublished_quota_allocations_owner_idx" ON "workshop_unpublished_quota_allocations" USING btree ("content_owner_profile_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_registry_objects_release_unique" ON "workshop_registry_objects" USING btree ("environment","planned_release_id") WHERE "workshop_registry_objects"."kind" = 'release_document';--> statement-breakpoint
CREATE INDEX "workshop_registry_objects_pending_idx" ON "workshop_registry_objects" USING btree ("environment","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_registry_requests_running_unique" ON "workshop_registry_publication_requests" USING btree ("trust_domain") WHERE "workshop_registry_publication_requests"."status" = 'running';--> statement-breakpoint
CREATE INDEX "workshop_registry_requests_claim_idx" ON "workshop_registry_publication_requests" USING btree ("environment","status","queue_ordinal");--> statement-breakpoint
CREATE INDEX "workshop_registry_requests_package_idx" ON "workshop_registry_publication_requests" USING btree ("package_record_id","created_at");--> statement-breakpoint
CREATE INDEX "workshop_registry_snapshots_status_idx" ON "workshop_registry_snapshots" USING btree ("environment","status","generation");--> statement-breakpoint
CREATE INDEX "workshop_review_decisions_package_decided_idx" ON "workshop_review_decisions" USING btree ("package_record_id","decided_at");--> statement-breakpoint
CREATE INDEX "workshop_submission_review_claims_expiry_idx" ON "workshop_submission_review_claims" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "workshop_submission_review_claims_reviewer_idx" ON "workshop_submission_review_claims" USING btree ("claimed_by_profile_id","expires_at");--> statement-breakpoint
CREATE INDEX "workshop_submission_private_images_object_idx" ON "workshop_submission_private_image_references" USING btree ("private_object_id");--> statement-breakpoint
CREATE INDEX "workshop_submissions_package_submitted_idx" ON "workshop_submissions" USING btree ("package_record_id","submitted_at");--> statement-breakpoint
CREATE INDEX "workshop_submissions_review_queue_keyset_idx" ON "workshop_submissions" USING btree ("submitted_at" DESC NULLS LAST,"submission_id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_validation_runs_reusable_unique" ON "workshop_validation_runs" USING btree ("snapshot_id","ruleset_version") WHERE "workshop_validation_runs"."status" in ('queued', 'running', 'completed');--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_validation_runs_workflow_run_unique" ON "workshop_validation_runs" USING btree ("workflow_run_id") WHERE "workshop_validation_runs"."workflow_run_id" is not null;--> statement-breakpoint
CREATE INDEX "workshop_validation_runs_snapshot_created_idx" ON "workshop_validation_runs" USING btree ("snapshot_id","created_at");--> statement-breakpoint
CREATE INDEX "workshop_validation_runs_profile_status_created_idx" ON "workshop_validation_runs" USING btree ("created_by_profile_id","status","created_at");--> statement-breakpoint
CREATE INDEX "workshop_validation_runs_claim_expiry_idx" ON "workshop_validation_runs" USING btree ("claim_expires_at") WHERE "workshop_validation_runs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "workshop_validation_runs_dispatch_due_idx" ON "workshop_validation_runs" USING btree ("next_dispatch_at","created_at","validation_run_id") WHERE "workshop_validation_runs"."status" = 'queued' and "workshop_validation_runs"."workflow_run_id" is null;--> statement-breakpoint
CREATE INDEX "workshop_validation_runs_dispatch_reconcile_idx" ON "workshop_validation_runs" USING btree ("dispatch_acknowledged_at","validation_run_id") WHERE "workshop_validation_runs"."status" = 'queued' and "workshop_validation_runs"."workflow_run_id" is not null;--> statement-breakpoint
CREATE INDEX "workshop_validation_snapshot_private_images_object_idx" ON "workshop_validation_snapshot_private_image_sources" USING btree ("private_object_id");--> statement-breakpoint
CREATE INDEX "workshop_validation_snapshots_package_created_idx" ON "workshop_validation_snapshots" USING btree ("package_record_id","created_at");--> statement-breakpoint
CREATE INDEX "workshop_validation_snapshots_profile_created_idx" ON "workshop_validation_snapshots" USING btree ("created_by_profile_id","created_at");--> statement-breakpoint
CREATE VIEW "public"."workshop_package_release_asset_lineage" AS (select "workshop_package_release_assets"."release_id", "workshop_package_release_assets"."package_record_id", "workshop_package_release_assets"."asset_id", "workshop_package_release_assets"."object_id", "workshop_package_release_assets"."label", "workshop_package_release_assets"."virtual_path", "workshop_release_publication_objects"."blob_id" as "blob_id", "workshop_release_publication_objects"."sha256" as "sha256", "workshop_release_publication_objects"."normalizer_version" as "normalizer_version", "workshop_release_publication_objects"."mime_type", "workshop_release_publication_objects"."width" as "width", "workshop_release_publication_objects"."height" as "height", "workshop_release_publication_objects"."byte_length" as "byte_length", "workshop_release_publication_objects"."blur_data_url" as "blur_data_url", "workshop_release_publication_objects"."store_identity", "workshop_release_publication_objects"."pathname", "workshop_release_publication_objects"."url" as "url", "workshop_release_publication_objects"."download_url" as "download_url", "workshop_release_publication_objects"."etag" as "etag" from "workshop_package_release_assets" inner join "workshop_release_publication_objects" on "workshop_release_publication_objects"."object_id"
    = "workshop_package_release_assets"."object_id");--> statement-breakpoint
CREATE VIEW "public"."workshop_package_release_lineage" AS (select "workshop_package_releases"."release_id", "workshop_package_releases"."release_publication_id", "workshop_package_releases"."build_id", "workshop_package_releases"."package_record_id", "workshop_package_releases"."content_hash", "workshop_package_releases"."version", "workshop_package_releases"."display_name", "workshop_package_releases"."summary", "workshop_package_releases"."base_release_id", "workshop_package_releases"."environment", "workshop_package_releases"."manifest_envelope", "workshop_package_releases"."manifest_hash", "workshop_package_releases"."manifest_byte_length", "workshop_package_releases"."signature_algorithm", "workshop_package_releases"."signing_key_id", "workshop_package_releases"."trust_domain", "workshop_package_releases"."artifact_object_id", "workshop_package_releases"."published_at", "workshop_package_releases"."yanked_at", "workshop_package_releases"."yanked_by_profile_id", "workshop_package_releases"."availability_revision", "workshop_package_releases"."availability_updated_at", "workshop_release_publications"."approval_decision_id", "workshop_release_publications"."submission_id", "workshop_submissions"."work_item_id", "workshop_validation_runs"."snapshot_id", "workshop_validation_snapshots"."snapshot_hash" as "validation_snapshot_hash", "workshop_submissions"."validation_run_id", "workshop_validation_runs"."ruleset_version", "workshop_validation_rulesets"."manifest_hash" as "ruleset_manifest_hash", "workshop_validation_runs"."report_hash", "workshop_packages"."package_id", "workshop_release_publications"."input_envelope", "workshop_release_publications"."input_hash", "workshop_publication_builds"."build_envelope", "workshop_publication_builds"."build_hash", "workshop_publication_builds"."build_profile_hash", 
    "workshop_package_release_authoring_snapshots"."snapshot_hash"
   as "authoring_snapshot_hash", "workshop_release_publication_objects"."store", "workshop_release_publication_objects"."store_identity", "workshop_release_publication_objects"."pathname", "workshop_release_publication_objects"."url" as "artifact_url", "workshop_release_publication_objects"."download_url" as "artifact_download_url", "workshop_release_publication_objects"."etag" as "artifact_etag", "workshop_release_publication_objects"."sha256" as "artifact_sha256", "workshop_release_publication_objects"."byte_length" as "artifact_byte_length", "workshop_release_publication_objects"."content_type" as "artifact_content_type" from "workshop_package_releases" inner join "workshop_release_publications" on "workshop_release_publications"."release_publication_id"
    = "workshop_package_releases"."release_publication_id" inner join "workshop_submissions" on "workshop_submissions"."submission_id"
    = "workshop_release_publications"."submission_id" inner join "workshop_validation_runs" on "workshop_validation_runs"."validation_run_id"
    = "workshop_submissions"."validation_run_id" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id" inner join "workshop_validation_rulesets" on "workshop_validation_rulesets"."ruleset_version"
    = "workshop_validation_runs"."ruleset_version" inner join "workshop_publication_builds" on "workshop_publication_builds"."build_id" = "workshop_package_releases"."build_id" inner join "workshop_release_publication_objects" on "workshop_release_publication_objects"."object_id"
    = "workshop_package_releases"."artifact_object_id" inner join "workshop_package_release_authoring_snapshots" on "workshop_package_release_authoring_snapshots"."release_id"
    = "workshop_package_releases"."release_id" inner join "workshop_packages" on "workshop_packages"."package_record_id" = "workshop_package_releases"."package_record_id");--> statement-breakpoint
CREATE VIEW "public"."workshop_registry_head_projection" AS (select "workshop_registry_heads"."trust_domain", "workshop_registry_heads"."snapshot_id", "workshop_registry_heads"."revision", "workshop_registry_heads"."updated_at", "workshop_registry_snapshots"."environment", "workshop_registry_snapshots"."generation", "workshop_registry_snapshots"."index_pathname", "workshop_registry_snapshots"."index_sha256", "workshop_registry_snapshots"."descriptor_hash", "workshop_registry_snapshots"."published_pointer_etag" from "workshop_registry_heads" inner join "workshop_registry_snapshots" on "workshop_registry_snapshots"."snapshot_id" = "workshop_registry_heads"."snapshot_id");--> statement-breakpoint
CREATE VIEW "public"."workshop_release_publication_lineage" AS (select "workshop_release_publications"."release_publication_id", "workshop_release_publications"."approval_decision_id", "workshop_release_publications"."decision_outcome", "workshop_release_publications"."submission_id", "workshop_release_publications"."package_record_id", "workshop_release_publications"."version", "workshop_release_publications"."planned_release_id", "workshop_release_publications"."status", "workshop_release_publications"."input_envelope", "workshop_release_publications"."input_hash", "workshop_release_publications"."lease_generation", "workshop_release_publications"."active_attempt_id", "workshop_release_publications"."active_workflow_run_id", "workshop_release_publications"."lease_acquired_at", "workshop_release_publications"."lease_renewed_at", "workshop_release_publications"."lease_expires_at", "workshop_release_publications"."object_plan_count", "workshop_release_publications"."object_plan_hash", "workshop_release_publications"."object_plan_sealed_at", "workshop_release_publications"."created_at", "workshop_release_publications"."updated_at", "workshop_submissions"."work_item_id", "workshop_validation_runs"."snapshot_id", "workshop_validation_snapshots"."snapshot_hash", "workshop_submissions"."validation_run_id", "workshop_validation_runs"."ruleset_version", "workshop_validation_rulesets"."manifest_hash", "workshop_validation_runs"."report_hash", "workshop_submissions"."content_hash", "workshop_submissions"."package_id" from "workshop_release_publications" inner join "workshop_submissions" on "workshop_submissions"."submission_id"
    = "workshop_release_publications"."submission_id" inner join "workshop_validation_runs" on "workshop_validation_runs"."validation_run_id"
    = "workshop_submissions"."validation_run_id" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id" inner join "workshop_validation_rulesets" on "workshop_validation_rulesets"."ruleset_version"
    = "workshop_validation_runs"."ruleset_version");--> statement-breakpoint
CREATE VIEW "public"."workshop_release_publication_object_lineage" AS (select "workshop_release_publication_objects"."object_id", "workshop_release_publication_objects"."release_publication_id", "workshop_release_publication_objects"."ordinal", "workshop_release_publication_objects"."build_plan_hash", "workshop_release_publication_objects"."object_inventory_hash", "workshop_release_publication_objects"."package_record_id", "workshop_release_publication_objects"."version", "workshop_release_publication_objects"."kind", "workshop_release_publication_objects"."asset_id", "workshop_release_publication_objects"."environment", "workshop_release_publication_objects"."store", "workshop_release_publication_objects"."store_identity", "workshop_release_publication_objects"."public_origin", "workshop_release_publication_objects"."pathname", "workshop_release_publication_objects"."blob_id", "workshop_release_publication_objects"."sha256", "workshop_release_publication_objects"."byte_length", "workshop_release_publication_objects"."normalizer_version", "workshop_release_publication_objects"."mime_type", "workshop_release_publication_objects"."width", "workshop_release_publication_objects"."height", "workshop_release_publication_objects"."blur_data_url", "workshop_release_publication_objects"."status", "workshop_release_publication_objects"."url", "workshop_release_publication_objects"."download_url", "workshop_release_publication_objects"."etag", "workshop_release_publication_objects"."content_type", "workshop_release_publication_objects"."updated_by_attempt_id", "workshop_release_publication_objects"."updated_by_generation", "workshop_release_publication_objects"."updated_by_workflow_run_id", "workshop_release_publication_objects"."created_at", "workshop_release_publication_objects"."written_at", "workshop_release_publication_objects"."verified_at", "workshop_release_publication_objects"."updated_at", "workshop_packages"."package_id" from "workshop_release_publication_objects" inner join "workshop_packages" on "workshop_packages"."package_record_id"
    = "workshop_release_publication_objects"."package_record_id");--> statement-breakpoint
CREATE VIEW "public"."workshop_submission_lineage" AS (select "workshop_submissions"."submission_id", "workshop_submissions"."package_record_id", "workshop_submissions"."package_id", "workshop_submissions"."work_item_id", "workshop_submissions"."validation_run_id", "workshop_submissions"."content_hash", "workshop_submissions"."review_queue_summary_envelope", "workshop_submissions"."version", "workshop_submissions"."submitted_by_profile_id", "workshop_submissions"."submitted_at", "workshop_validation_snapshots"."draft_id", "workshop_validation_snapshots"."revision", "workshop_validation_runs"."snapshot_id", "workshop_validation_snapshots"."snapshot_hash", "workshop_validation_runs"."ruleset_version", "workshop_validation_rulesets"."manifest_hash", "workshop_validation_runs"."report_hash", "workshop_validation_runs"."report_envelope", "workshop_validation_runs"."status", "workshop_validation_runs"."submission_candidate_envelope", "workshop_validation_runs"."submission_payload_bytes" from "workshop_submissions" inner join "workshop_validation_runs" on "workshop_validation_runs"."validation_run_id"
    = "workshop_submissions"."validation_run_id" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id" inner join "workshop_validation_rulesets" on "workshop_validation_rulesets"."ruleset_version"
    = "workshop_validation_runs"."ruleset_version");--> statement-breakpoint
CREATE VIEW "public"."workshop_validation_run_lineage" AS (select "workshop_validation_runs"."validation_run_id", "workshop_validation_runs"."snapshot_id", "workshop_validation_runs"."ruleset_version", "workshop_validation_runs"."status", "workshop_validation_runs"."workflow_run_id", "workshop_validation_runs"."dispatch_attempt_count", "workshop_validation_runs"."next_dispatch_at", "workshop_validation_runs"."dispatch_lease_token", "workshop_validation_runs"."dispatch_lease_expires_at", "workshop_validation_runs"."dispatch_failure_envelope", "workshop_validation_runs"."dispatch_failure_hash", "workshop_validation_runs"."dispatch_acknowledged_at", "workshop_validation_runs"."dispatch_updated_at", "workshop_validation_runs"."claim_token", "workshop_validation_runs"."claim_generation", "workshop_validation_runs"."attempt_count", "workshop_validation_runs"."claim_acquired_at", "workshop_validation_runs"."claim_expires_at", "workshop_validation_runs"."report_envelope", "workshop_validation_runs"."report_hash", "workshop_validation_runs"."error_count", "workshop_validation_runs"."warning_count", "workshop_validation_runs"."info_count", "workshop_validation_runs"."submission_candidate_envelope", "workshop_validation_runs"."submission_content_hash", "workshop_validation_runs"."submission_payload_bytes", "workshop_validation_runs"."created_by_profile_id", "workshop_validation_runs"."created_at", "workshop_validation_runs"."deadline_at", "workshop_validation_runs"."started_at", "workshop_validation_runs"."completed_at", "workshop_validation_runs"."updated_at", "workshop_validation_snapshots"."package_record_id", "workshop_validation_snapshots"."work_item_id", "workshop_validation_snapshots"."draft_id", "workshop_validation_snapshots"."revision", "workshop_validation_snapshots"."snapshot_hash" as "validation_snapshot_hash", "workshop_validation_rulesets"."manifest_hash" as "ruleset_manifest_hash" from "workshop_validation_runs" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id" inner join "workshop_validation_rulesets" on "workshop_validation_rulesets"."ruleset_version"
    = "workshop_validation_runs"."ruleset_version");