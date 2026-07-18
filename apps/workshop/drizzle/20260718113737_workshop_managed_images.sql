CREATE TYPE "public"."workshop_blob_environment" AS ENUM('preview', 'production');--> statement-breakpoint
CREATE TYPE "public"."workshop_image_upload_intent_state" AS ENUM('reserved', 'uploaded', 'processing', 'ready', 'attached', 'failed', 'expired');--> statement-breakpoint
CREATE TYPE "public"."workshop_private_image_object_state" AS ENUM('planned', 'active', 'pending_delete', 'deleted', 'abandoning', 'abandoned');--> statement-breakpoint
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
CREATE TABLE "workshop_image_upload_intents" (
	"upload_intent_id" uuid PRIMARY KEY NOT NULL,
	"client_request_id" uuid NOT NULL,
	"owner_profile_id" uuid NOT NULL,
	"package_record_id" uuid,
	"draft_id" uuid,
	"environment" "workshop_blob_environment" NOT NULL,
	"state" "workshop_image_upload_intent_state" DEFAULT 'reserved' NOT NULL,
	"quarantine_pathname" text NOT NULL,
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
	CONSTRAINT "workshop_upload_intents_declared_bytes_range" CHECK ("workshop_image_upload_intents"."declared_byte_length" between 1
      and 10485760),
	CONSTRAINT "workshop_upload_intents_uploaded_bytes_range" CHECK ("workshop_image_upload_intents"."uploaded_byte_length" is null
      or "workshop_image_upload_intents"."uploaded_byte_length" between 1
        and 10485760
      and ("workshop_image_upload_intents"."uploaded_byte_length" is null
        or "workshop_image_upload_intents"."uploaded_byte_length" = "workshop_image_upload_intents"."declared_byte_length")),
	CONSTRAINT "workshop_upload_intents_reserved_bytes_range" CHECK (("workshop_image_upload_intents"."state" = 'reserved'
        and "workshop_image_upload_intents"."reserved_bytes" = 18874368)
      or ("workshop_image_upload_intents"."state" in ('uploaded', 'processing')
        and "workshop_image_upload_intents"."reserved_bytes" = 18874368)
      or ("workshop_image_upload_intents"."state" in ('ready', 'attached') and (
        ("workshop_image_upload_intents"."raw_reconciled_at" is null
          and "workshop_image_upload_intents"."reserved_bytes" = 10485760)
        or ("workshop_image_upload_intents"."raw_reconciled_at" is not null and "workshop_image_upload_intents"."reserved_bytes" = 0)
      ))
      or ("workshop_image_upload_intents"."state" in ('failed', 'expired') and (
        "workshop_image_upload_intents"."reserved_bytes" = 0
        or "workshop_image_upload_intents"."reserved_bytes" = 8388608
        or "workshop_image_upload_intents"."reserved_bytes" = 10485760
        or "workshop_image_upload_intents"."reserved_bytes" = 18874368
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
        or "workshop_image_upload_intents"."attached_draft_revision" > 0)),
	CONSTRAINT "workshop_upload_intents_state_metadata" CHECK (("workshop_image_upload_intents"."state" <> 'reserved' or "workshop_image_upload_intents"."uploaded_at" is null)
      and ("workshop_image_upload_intents"."state" not in ('uploaded', 'processing', 'ready', 'attached')
        or "workshop_image_upload_intents"."uploaded_at" is not null)),
	CONSTRAINT "workshop_upload_intents_ttl" CHECK ("workshop_image_upload_intents"."upload_token_expires_at" > "workshop_image_upload_intents"."created_at"
      and "workshop_image_upload_intents"."upload_token_expires_at" <= "workshop_image_upload_intents"."created_at" + interval '10 minutes'
      and "workshop_image_upload_intents"."expires_at" >= "workshop_image_upload_intents"."upload_token_expires_at"
      and "workshop_image_upload_intents"."expires_at" <= "workshop_image_upload_intents"."created_at" + interval '24 hours'),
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
	"etag" text,
	"reference_count" integer DEFAULT 0 NOT NULL,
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
	CONSTRAINT "workshop_private_images_normalizer_version" CHECK ("workshop_private_image_objects"."normalizer_version" = 'sharp-static-webp-v1'),
	CONSTRAINT "workshop_private_images_dimensions" CHECK ("workshop_private_image_objects"."width" between 1 and 4096
      and "workshop_private_image_objects"."height" between 1
        and 4096),
	CONSTRAINT "workshop_private_images_byte_length" CHECK ("workshop_private_image_objects"."byte_length" between 1
      and 8388608),
	CONSTRAINT "workshop_private_images_etag" CHECK ("workshop_private_image_objects"."etag" is null or char_length("workshop_private_image_objects"."etag") between 1 and 1024),
	CONSTRAINT "workshop_private_images_storage_shape" CHECK ((("workshop_private_image_objects"."state" in ('planned', 'abandoning', 'abandoned'))
        = ("workshop_private_image_objects"."blob_url" is null))
      and (("workshop_private_image_objects"."state" in ('planned', 'abandoning', 'abandoned'))
        = ("workshop_private_image_objects"."etag" is null))),
	CONSTRAINT "workshop_private_images_reference_shape" CHECK ("workshop_private_image_objects"."reference_count" >= 0
      and ("workshop_private_image_objects"."state" not in ('planned', 'abandoning', 'abandoned') or (
        "workshop_private_image_objects"."reference_count" = 0 and "workshop_private_image_objects"."unreferenced_at" is null
      ))
      and ("workshop_private_image_objects"."state" in ('planned', 'abandoning', 'abandoned') or (
        (("workshop_private_image_objects"."reference_count" = 0) = ("workshop_private_image_objects"."unreferenced_at" is not null))
      ))
      and ("workshop_private_image_objects"."state" = 'active' or "workshop_private_image_objects"."reference_count" = 0)
      and ("workshop_private_image_objects"."reference_count" = 0 or "workshop_private_image_objects"."quota_released_at" is null)),
	CONSTRAINT "workshop_private_images_deletion_shape" CHECK ((("workshop_private_image_objects"."state" in ('pending_delete', 'deleted', 'abandoning', 'abandoned'))
        = ("workshop_private_image_objects"."pending_delete_at" is not null))
      and (("workshop_private_image_objects"."state" in ('deleted', 'abandoned'))
        = ("workshop_private_image_objects"."deleted_at" is not null))
      and ("workshop_private_image_objects"."state" not in ('pending_delete', 'deleted')
        or "workshop_private_image_objects"."pending_delete_at" >= "workshop_private_image_objects"."unreferenced_at" + interval '7 days')
      and ("workshop_private_image_objects"."state" <> 'abandoning' or "workshop_private_image_objects"."delete_lease_acquired_at" is null
        or "workshop_private_image_objects"."delete_lease_acquired_at"
          >= "workshop_private_image_objects"."pending_delete_at" + interval '3 minutes')
      and ("workshop_private_image_objects"."state" <> 'abandoned'
        or "workshop_private_image_objects"."deleted_at" >= "workshop_private_image_objects"."pending_delete_at" + interval '3 minutes')
      and (("workshop_private_image_objects"."state" = 'abandoned') = ("workshop_private_image_objects"."reconcile_until_at" is not null))
      and ("workshop_private_image_objects"."reconciled_at" is null or "workshop_private_image_objects"."state" = 'abandoned')
      and ("workshop_private_image_objects"."reconcile_until_at" is null
        or "workshop_private_image_objects"."reconcile_until_at" = "workshop_private_image_objects"."pending_delete_at" + interval '24 hours')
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
ALTER TABLE "workshop_profile_usage" ADD COLUMN "private_blob_reserved_bytes" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_draft_private_image_references" ADD CONSTRAINT "workshop_draft_private_images_draft_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."workshop_authoring_drafts"("draft_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_private_image_references" ADD CONSTRAINT "workshop_draft_private_images_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_private_image_references" ADD CONSTRAINT "workshop_draft_private_images_asset_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_private_image_references" ADD CONSTRAINT "workshop_draft_private_images_object_fk" FOREIGN KEY ("private_object_id") REFERENCES "public"."workshop_private_image_objects"("private_object_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_owner_fk" FOREIGN KEY ("owner_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_draft_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."workshop_authoring_drafts"("draft_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_stable_source_fk" FOREIGN KEY ("source_upload_intent_id","private_object_id","owner_profile_id","environment") REFERENCES "public"."workshop_image_upload_intents"("upload_intent_id","private_object_id","owner_profile_id","environment") ON DELETE restrict ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_owner_fk" FOREIGN KEY ("owner_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_draft_private_images_object_idx" ON "workshop_draft_private_image_references" USING btree ("private_object_id");--> statement-breakpoint
CREATE INDEX "workshop_draft_private_images_asset_idx" ON "workshop_draft_private_image_references" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "workshop_draft_private_images_package_idx" ON "workshop_draft_private_image_references" USING btree ("package_record_id");--> statement-breakpoint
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
CREATE INDEX "workshop_package_version_workflows_package_created_idx" ON "workshop_package_version_workflows" USING btree ("package_record_id","created_at");--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_private_blob_reserved_bytes_range" CHECK ("workshop_profile_usage"."private_blob_reserved_bytes" between 0 and 134217728);--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_private_blob_total_range" CHECK ("workshop_profile_usage"."private_blob_bytes" + "workshop_profile_usage"."private_blob_reserved_bytes" <= 134217728);--> statement-breakpoint
CREATE FUNCTION "workshop_validate_image_upload_intent_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_image_upload_intents_validate_insert"
BEFORE INSERT ON "workshop_image_upload_intents"
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_image_upload_intent_insert"();--> statement-breakpoint
CREATE FUNCTION "workshop_guard_image_upload_intent_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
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
			(OLD.reserved_bytes = 18874368
				AND NEW.reserved_bytes IN (10485760, 8388608, 0))
			OR (OLD.reserved_bytes IN (10485760, 8388608)
				AND NEW.reserved_bytes = 0)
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
			(OLD.reserved_bytes = 18874368
				AND NEW.reserved_bytes = 10485760
				AND NOT EXISTS (
					SELECT 1
					FROM workshop_private_image_objects AS object
					WHERE object.source_upload_intent_id = NEW.upload_intent_id
						AND object.state IN ('planned', 'abandoning')
				))
			OR (OLD.reserved_bytes IN (18874368, 10485760)
				AND NEW.reserved_bytes = 0
				AND current_cleanup_completed)
			OR (OLD.reserved_bytes = 18874368
				AND NEW.reserved_bytes = 8388608
				AND current_cleanup_completed)
			OR (OLD.reserved_bytes = 8388608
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
		) AND NEW.reserved_bytes <> 8388608)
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
CREATE TRIGGER "workshop_image_upload_intents_guard_update"
BEFORE UPDATE ON "workshop_image_upload_intents"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_image_upload_intent_update"();--> statement-breakpoint
CREATE FUNCTION "workshop_validate_private_image_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_private_image_objects_validate_insert"
BEFORE INSERT ON "workshop_private_image_objects"
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_private_image_insert"();--> statement-breakpoint
CREATE FUNCTION "workshop_guard_private_image_object_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	reconciliation_horizon timestamp with time zone :=
		OLD.pending_delete_at + interval '24 hours';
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

	IF pg_trigger_depth() <= 1 AND NEW.reference_count IS DISTINCT FROM OLD.reference_count THEN
		RAISE EXCEPTION 'Workshop private image references own the reference count'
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
		RAISE EXCEPTION 'Workshop private image references own unreferenced time'
			USING ERRCODE = '23514';
	END IF;

	IF OLD.quota_released_at IS NOT NULL
		AND NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at
		AND NOT (
			pg_trigger_depth() > 1
			AND OLD.state = 'active'
			AND NEW.state = 'active'
			AND OLD.reference_count = 0
			AND NEW.reference_count > 0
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
				AND NEW.reference_count = 0)
			OR (pg_trigger_depth() > 1
				AND OLD.quota_released_at IS NOT NULL
				AND NEW.quota_released_at IS NULL
				AND OLD.state = 'active'
				AND NEW.state = 'active'
				AND OLD.reference_count = 0
				AND NEW.reference_count > 0)
		) THEN
		RAISE EXCEPTION 'Workshop private image quota transition is not reference-owned'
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
CREATE TRIGGER "workshop_private_image_objects_guard_update"
BEFORE UPDATE ON "workshop_private_image_objects"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_private_image_object_update"();--> statement-breakpoint
CREATE FUNCTION "workshop_guard_private_image_reconciliation_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	reconciliation_horizon timestamp with time zone :=
		OLD.pending_delete_at + interval '24 hours';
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
CREATE TRIGGER "workshop_private_image_objects_reconciliation_guard"
BEFORE UPDATE ON "workshop_private_image_objects"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_private_image_reconciliation_update"();--> statement-breakpoint
CREATE FUNCTION "workshop_validate_private_image_activation_commit"() RETURNS trigger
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
			AND intent.reserved_bytes = 10485760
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
CREATE CONSTRAINT TRIGGER "workshop_private_images_activation_commit"
AFTER UPDATE OF state ON "workshop_private_image_objects"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (OLD.state = 'planned' AND NEW.state = 'active')
EXECUTE FUNCTION "workshop_validate_private_image_activation_commit"();--> statement-breakpoint
CREATE FUNCTION "workshop_validate_image_ready_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.reserved_bytes <> 10485760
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
CREATE CONSTRAINT TRIGGER "workshop_image_upload_intents_ready_commit"
AFTER UPDATE OF state ON "workshop_image_upload_intents"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
WHEN (OLD.state = 'processing' AND NEW.state = 'ready')
EXECUTE FUNCTION "workshop_validate_image_ready_commit"();--> statement-breakpoint
CREATE FUNCTION "workshop_sync_private_image_reference_count"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	target_owner_profile_id uuid;
	target_byte_length bigint;
	target_quota_released_at timestamp with time zone;
	remaining_reference_count integer;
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

		SELECT object.owner_profile_id, object.byte_length, object.quota_released_at
		INTO target_owner_profile_id, target_byte_length, target_quota_released_at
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
		IF target_quota_released_at IS NOT NULL THEN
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
			unreferenced_at = NULL,
			quota_released_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id
			AND package_record_id = NEW.package_record_id
			AND state = 'active'
			AND quota_released_at IS NOT DISTINCT FROM target_quota_released_at
			AND (target_quota_released_at IS NULL OR reference_count = 0)
		RETURNING reference_count INTO remaining_reference_count;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image object is not active and referenceable'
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
		unreferenced_at = CASE
			WHEN reference_count = 1 THEN clock_timestamp()
			ELSE NULL
		END,
		quota_released_at = CASE
			WHEN reference_count = 1 THEN clock_timestamp()
			ELSE quota_released_at
		END,
		updated_at = clock_timestamp()
	WHERE private_object_id = OLD.private_object_id
		AND state = 'active'
		AND reference_count > 0
	RETURNING reference_count INTO remaining_reference_count;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private image reference count is inconsistent'
			USING ERRCODE = '23514';
	END IF;

	IF remaining_reference_count = 0 THEN
		UPDATE workshop_profile_usage
		SET private_blob_bytes = private_blob_bytes - target_byte_length,
			updated_at = clock_timestamp()
		WHERE profile_id = target_owner_profile_id
			AND private_blob_bytes >= target_byte_length;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image actual quota ledger is inconsistent'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	RETURN OLD;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_draft_private_images_sync_count"
AFTER INSERT OR DELETE ON "workshop_draft_private_image_references"
FOR EACH ROW EXECUTE FUNCTION "workshop_sync_private_image_reference_count"();--> statement-breakpoint
CREATE TRIGGER "workshop_draft_private_images_immutable"
BEFORE UPDATE ON "workshop_draft_private_image_references"
FOR EACH ROW EXECUTE FUNCTION "workshop_reject_row_update"();--> statement-breakpoint
CREATE TRIGGER "workshop_private_image_objects_no_delete"
BEFORE DELETE ON "workshop_private_image_objects"
FOR EACH ROW EXECUTE FUNCTION "workshop_reject_row_update"();--> statement-breakpoint
CREATE FUNCTION "workshop_release_package_private_image_quota"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_packages_private_images_guard_delete"
BEFORE DELETE ON "workshop_packages"
FOR EACH ROW EXECUTE FUNCTION "workshop_release_package_private_image_quota"();
