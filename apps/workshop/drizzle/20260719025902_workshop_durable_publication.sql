CREATE TYPE "public"."workshop_blob_cleanup_item_status" AS ENUM('pending', 'deleting', 'failed', 'deleted');--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_cleanup_run_status" AS ENUM('waiting', 'terminated');--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_cleanup_status" AS ENUM('waiting_for_workflow', 'pending', 'running', 'failed', 'completed');--> statement-breakpoint
CREATE TYPE "public"."workshop_package_release_entry_kind" AS ENUM('worldbook', 'character', 'regex');--> statement-breakpoint
CREATE TYPE "public"."workshop_package_release_entry_order_group" AS ENUM('worldbook', 'regex');--> statement-breakpoint
CREATE TYPE "public"."workshop_package_release_relation_kind" AS ENUM('dependency', 'conflict');--> statement-breakpoint
CREATE TYPE "public"."workshop_package_release_relation_target_kind" AS ENUM('component', 'package');--> statement-breakpoint
CREATE TYPE "public"."workshop_publication_attempt_reason" AS ENUM('initial', 'manual_retry');--> statement-breakpoint
CREATE TYPE "public"."workshop_publication_attempt_status" AS ENUM('pending', 'running', 'failed', 'succeeded');--> statement-breakpoint
CREATE TYPE "public"."workshop_publication_object_kind" AS ENUM('asset', 'artifact');--> statement-breakpoint
CREATE TYPE "public"."workshop_publication_object_status" AS ENUM('planned', 'written', 'verified');--> statement-breakpoint
CREATE TABLE "workshop_blob_cleanup_batches" (
	"cleanup_batch_id" uuid PRIMARY KEY NOT NULL,
	"source_package_record_id" uuid NOT NULL,
	"environment" "workshop_blob_environment" NOT NULL,
	"store" text DEFAULT 'public' NOT NULL,
	"store_identity" text NOT NULL,
	"status" "workshop_blob_cleanup_status" DEFAULT 'waiting_for_workflow' NOT NULL,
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
	CONSTRAINT "workshop_blob_cleanup_batches_store" CHECK ("workshop_blob_cleanup_batches"."store" = 'public'
      and (
  ("workshop_blob_cleanup_batches"."environment" = 'production' and "workshop_blob_cleanup_batches"."store_identity" = 'workshop-blob-public')
  or ("workshop_blob_cleanup_batches"."environment" = 'preview' and "workshop_blob_cleanup_batches"."store_identity" = 'workshop-preview-blob-public')
)),
	CONSTRAINT "workshop_blob_cleanup_batches_counts" CHECK ("workshop_blob_cleanup_batches"."item_count" between 0 and 101
      and "workshop_blob_cleanup_batches"."deleted_item_count" between 0 and "workshop_blob_cleanup_batches"."item_count"
      and "workshop_blob_cleanup_batches"."run_count" >= 0
      and "workshop_blob_cleanup_batches"."terminated_run_count" between 0 and "workshop_blob_cleanup_batches"."run_count"),
	CONSTRAINT "workshop_blob_cleanup_batches_failure" CHECK (("workshop_blob_cleanup_batches"."failure_envelope" is null) = ("workshop_blob_cleanup_batches"."failure_hash" is null)
      and ("workshop_blob_cleanup_batches"."failure_hash" is null or "workshop_blob_cleanup_batches"."failure_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_batches"."failure_envelope" is null or (
    jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope" -> 'data') = 'object'
  ) is true)
      and (("workshop_blob_cleanup_batches"."status" = 'failed') = ("workshop_blob_cleanup_batches"."failure_envelope" is not null))),
	CONSTRAINT "workshop_blob_cleanup_batches_state" CHECK (("workshop_blob_cleanup_batches"."status" = 'waiting_for_workflow'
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
        and "workshop_blob_cleanup_batches"."finished_at" is null)
      or ("workshop_blob_cleanup_batches"."status" = 'completed'
        and "workshop_blob_cleanup_batches"."terminated_run_count" = "workshop_blob_cleanup_batches"."run_count"
        and "workshop_blob_cleanup_batches"."deleted_item_count" = "workshop_blob_cleanup_batches"."item_count"
        and "workshop_blob_cleanup_batches"."started_at" is not null
        and "workshop_blob_cleanup_batches"."finished_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "workshop_blob_cleanup_items" (
	"cleanup_item_id" uuid PRIMARY KEY NOT NULL,
	"cleanup_batch_id" uuid NOT NULL,
	"source_release_publication_id" uuid NOT NULL,
	"source_object_id" uuid NOT NULL,
	"source_object_status" "workshop_publication_object_status" NOT NULL,
	"kind" "workshop_publication_object_kind" NOT NULL,
	"asset_id" uuid,
	"environment" "workshop_blob_environment" NOT NULL,
	"store" text NOT NULL,
	"store_identity" text NOT NULL,
	"pathname" text NOT NULL,
	"url" text,
	"download_url" text,
	"etag" text,
	"sha256" text,
	"byte_length" bigint,
	"mime_type" text NOT NULL,
	"content_type" text,
	"width" integer,
	"height" integer,
	"status" "workshop_blob_cleanup_item_status" DEFAULT 'pending' NOT NULL,
	"delete_attempt_count" integer DEFAULT 0 NOT NULL,
	"failure_envelope" jsonb,
	"failure_hash" text,
	"next_attempt_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_blob_cleanup_items_source_object_unique" UNIQUE("source_object_id"),
	CONSTRAINT "workshop_blob_cleanup_items_destination_unique" UNIQUE("environment","store_identity","pathname"),
	CONSTRAINT "workshop_blob_cleanup_items_id_v7" CHECK ("workshop_blob_cleanup_items"."cleanup_item_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_blob_cleanup_items_store" CHECK ("workshop_blob_cleanup_items"."store" = 'public'
      and (
  ("workshop_blob_cleanup_items"."environment" = 'production' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-blob-public')
  or ("workshop_blob_cleanup_items"."environment" = 'preview' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-preview-blob-public')
)),
	CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."sha256" is null) = ("workshop_blob_cleanup_items"."byte_length" is null)
      and ("workshop_blob_cleanup_items"."sha256" is null or "workshop_blob_cleanup_items"."sha256" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_items"."kind" = 'asset'
        and "workshop_blob_cleanup_items"."asset_id" is not null
        and "workshop_blob_cleanup_items"."sha256" is not null
        and "workshop_blob_cleanup_items"."width" > 0
        and "workshop_blob_cleanup_items"."height" > 0
        and "workshop_blob_cleanup_items"."mime_type" = 'image/webp'
        or "workshop_blob_cleanup_items"."kind" = 'artifact'
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null)
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned'
        or ("workshop_blob_cleanup_items"."url" is not null
          and "workshop_blob_cleanup_items"."download_url" is not null
          and "workshop_blob_cleanup_items"."etag" is not null
          and "workshop_blob_cleanup_items"."content_type" is not null))),
	CONSTRAINT "workshop_blob_cleanup_items_state" CHECK ("workshop_blob_cleanup_items"."delete_attempt_count" >= 0
      and (("workshop_blob_cleanup_items"."status" = 'failed') = ("workshop_blob_cleanup_items"."failure_envelope" is not null))
      and (("workshop_blob_cleanup_items"."status" = 'failed') = ("workshop_blob_cleanup_items"."next_attempt_at" is not null))
      and (("workshop_blob_cleanup_items"."status" = 'deleted') = ("workshop_blob_cleanup_items"."deleted_at" is not null))
      and ("workshop_blob_cleanup_items"."failure_envelope" is null
        or (
    jsonb_typeof("workshop_blob_cleanup_items"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_blob_cleanup_items"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_blob_cleanup_items"."failure_envelope" -> 'data') = 'object'
  ) is true)
      and ("workshop_blob_cleanup_items"."failure_hash" is null or "workshop_blob_cleanup_items"."failure_hash" ~ '^[0-9a-f]{64}$')
      and (("workshop_blob_cleanup_items"."failure_envelope" is null) = ("workshop_blob_cleanup_items"."failure_hash" is null)))
);
--> statement-breakpoint
CREATE TABLE "workshop_blob_cleanup_runs" (
	"cleanup_run_id" uuid PRIMARY KEY NOT NULL,
	"cleanup_batch_id" uuid NOT NULL,
	"source_release_publication_id" uuid NOT NULL,
	"source_attempt_id" uuid NOT NULL,
	"workflow_run_id" text NOT NULL,
	"status" "workshop_blob_cleanup_run_status" DEFAULT 'waiting' NOT NULL,
	"terminal_status" text,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_blob_cleanup_runs_workflow_unique" UNIQUE("workflow_run_id"),
	CONSTRAINT "workshop_blob_cleanup_runs_source_attempt_unique" UNIQUE("source_attempt_id"),
	CONSTRAINT "workshop_blob_cleanup_runs_id_v7" CHECK ("workshop_blob_cleanup_runs"."cleanup_run_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_blob_cleanup_runs_identity" CHECK (char_length("workshop_blob_cleanup_runs"."workflow_run_id") between 1 and 512
      and (("workshop_blob_cleanup_runs"."status" = 'terminated') = ("workshop_blob_cleanup_runs"."confirmed_at" is not null))
      and (("workshop_blob_cleanup_runs"."status" = 'terminated') = ("workshop_blob_cleanup_runs"."terminal_status" is not null)))
);
--> statement-breakpoint
CREATE TABLE "workshop_package_release_assets" (
	"release_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"object_id" uuid NOT NULL,
	"label" text NOT NULL,
	"virtual_path" text NOT NULL,
	"blob_id" text NOT NULL,
	"sha256" text NOT NULL,
	"mime_type" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"byte_length" bigint NOT NULL,
	"store_identity" text NOT NULL,
	"pathname" text NOT NULL,
	"url" text NOT NULL,
	"download_url" text NOT NULL,
	"etag" text NOT NULL,
	CONSTRAINT "workshop_package_release_assets_pk" PRIMARY KEY("release_id","asset_id"),
	CONSTRAINT "workshop_package_release_assets_object_unique" UNIQUE("object_id"),
	CONSTRAINT "workshop_package_release_assets_path_unique" UNIQUE("release_id","virtual_path"),
	CONSTRAINT "workshop_package_release_assets_blob_unique" UNIQUE("release_id","blob_id"),
	CONSTRAINT "workshop_package_release_assets_sha_unique" UNIQUE("release_id","sha256"),
	CONSTRAINT "workshop_package_release_assets_identity" CHECK ("workshop_package_release_assets"."blob_id" = 'sha256:' || "workshop_package_release_assets"."sha256"
        and "workshop_package_release_assets"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_package_release_assets"."mime_type" = 'image/webp'
        and "workshop_package_release_assets"."width" > 0
        and "workshop_package_release_assets"."height" > 0
        and "workshop_package_release_assets"."byte_length" > 0
        and octet_length("workshop_package_release_assets"."virtual_path") between 1 and 240)
);
--> statement-breakpoint
CREATE TABLE "workshop_package_release_authoring_snapshots" (
	"release_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"source_submission_id" uuid NOT NULL,
	"source_content_hash" text NOT NULL,
	"content_envelope" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_release_authoring_snapshots_submission_unique" UNIQUE("source_submission_id"),
	CONSTRAINT "workshop_package_release_authoring_snapshots_hashes" CHECK ("workshop_package_release_authoring_snapshots"."source_content_hash" ~ '^[0-9a-f]{64}$' and "workshop_package_release_authoring_snapshots"."content_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_package_release_authoring_snapshots_envelope" CHECK ((
    jsonb_typeof("workshop_package_release_authoring_snapshots"."content_envelope") = 'object'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."content_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_package_release_authoring_snapshots"."content_envelope" ->> 'schemaVersion' = '1')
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
        and "workshop_package_release_entries"."byte_length" > 0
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
	"approval_decision_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"work_item_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"snapshot_hash" text NOT NULL,
	"validation_run_id" uuid NOT NULL,
	"ruleset_version" text NOT NULL,
	"ruleset_manifest_hash" text NOT NULL,
	"report_hash" text NOT NULL,
	"content_hash" text NOT NULL,
	"package_id" text NOT NULL,
	"version" text NOT NULL,
	"base_release_id" uuid,
	"environment" "workshop_blob_environment" NOT NULL,
	"build_plan_envelope" jsonb NOT NULL,
	"build_plan_hash" text NOT NULL,
	"build_envelope" jsonb NOT NULL,
	"build_hash" text NOT NULL,
	"build_profile_hash" text NOT NULL,
	"authoring_snapshot_hash" text NOT NULL,
	"manifest_envelope" jsonb NOT NULL,
	"manifest_hash" text NOT NULL,
	"manifest_byte_length" bigint NOT NULL,
	"signature_algorithm" text NOT NULL,
	"signing_key_id" text NOT NULL,
	"trust_domain" text NOT NULL,
	"artifact_object_id" uuid NOT NULL,
	"artifact_store_identity" text NOT NULL,
	"artifact_pathname" text NOT NULL,
	"artifact_url" text NOT NULL,
	"artifact_download_url" text NOT NULL,
	"artifact_etag" text NOT NULL,
	"artifact_sha256" text NOT NULL,
	"artifact_byte_length" bigint NOT NULL,
	"artifact_content_type" text NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_releases_package_release_unique" UNIQUE("package_record_id","release_id"),
	CONSTRAINT "workshop_package_releases_publication_unique" UNIQUE("release_publication_id"),
	CONSTRAINT "workshop_package_releases_package_version_unique" UNIQUE("package_record_id","version"),
	CONSTRAINT "workshop_package_releases_public_identity_unique" UNIQUE("package_id","version"),
	CONSTRAINT "workshop_package_releases_artifact_object_unique" UNIQUE("artifact_object_id"),
	CONSTRAINT "workshop_package_releases_id_v7" CHECK ("workshop_package_releases"."release_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_package_releases_version_format" CHECK ("workshop_package_releases"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'),
	CONSTRAINT "workshop_package_releases_hashes" CHECK ("workshop_package_releases"."snapshot_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_package_releases"."ruleset_manifest_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_package_releases"."report_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_package_releases"."content_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_package_releases"."build_plan_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_package_releases"."build_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_package_releases"."build_profile_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_package_releases"."authoring_snapshot_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_package_releases"."manifest_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_package_releases"."artifact_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_package_releases_envelopes" CHECK ((
    jsonb_typeof("workshop_package_releases"."build_plan_envelope") = 'object'
    and jsonb_typeof("workshop_package_releases"."build_plan_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_releases"."build_plan_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_package_releases"."build_plan_envelope" ->> 'schemaVersion' = '2'
      and "workshop_package_releases"."build_plan_envelope" #>> '{data,configuration}' = 'configured'
      and (
    jsonb_typeof("workshop_package_releases"."build_envelope") = 'object'
    and jsonb_typeof("workshop_package_releases"."build_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_releases"."build_envelope" -> 'data') = 'object'
  ) is true
      and jsonb_typeof("workshop_package_releases"."manifest_envelope") = 'object'
      and jsonb_typeof("workshop_package_releases"."manifest_envelope" -> 'schemaVersion') = 'number'
      and jsonb_typeof("workshop_package_releases"."manifest_envelope" -> 'payload') = 'object'
      and jsonb_typeof("workshop_package_releases"."manifest_envelope" -> 'signature') = 'object'),
	CONSTRAINT "workshop_package_releases_artifact" CHECK ("workshop_package_releases"."manifest_byte_length" > 0
      and "workshop_package_releases"."artifact_byte_length" > 0
      and "workshop_package_releases"."signature_algorithm" = 'Ed25519'
      and char_length("workshop_package_releases"."signing_key_id") between 1 and 64
      and "workshop_package_releases"."trust_domain" = "workshop_package_releases"."environment"::text
      and (
  ("workshop_package_releases"."environment" = 'production' and "workshop_package_releases"."artifact_store_identity" = 'workshop-blob-public')
  or ("workshop_package_releases"."environment" = 'preview' and "workshop_package_releases"."artifact_store_identity" = 'workshop-preview-blob-public')
)
      and "workshop_package_releases"."artifact_pathname" = 'packages/' || "workshop_package_releases"."package_record_id"::text
        || '/releases/' || "workshop_package_releases"."version" || '/artifact.dymod')
);
--> statement-breakpoint
CREATE TABLE "workshop_publication_attempts" (
	"attempt_id" uuid PRIMARY KEY NOT NULL,
	"release_publication_id" uuid NOT NULL,
	"reason" "workshop_publication_attempt_reason" NOT NULL,
	"initiated_by_profile_id" uuid,
	"status" "workshop_publication_attempt_status" DEFAULT 'pending' NOT NULL,
	"workflow_run_id" text,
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
	CONSTRAINT "workshop_publication_attempts_failure_shape" CHECK (("workshop_publication_attempts"."failure_envelope" is null) = ("workshop_publication_attempts"."failure_hash" is null)
      and ("workshop_publication_attempts"."failure_hash" is null or "workshop_publication_attempts"."failure_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_publication_attempts"."failure_envelope" is null or (
    jsonb_typeof("workshop_publication_attempts"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_publication_attempts"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_publication_attempts"."failure_envelope" -> 'data') = 'object'
  ) is true)),
	CONSTRAINT "workshop_publication_attempts_execution_shape" CHECK ((
      "workshop_publication_attempts"."status" = 'pending'
      and "workshop_publication_attempts"."workflow_run_id" is null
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
      and "workshop_publication_attempts"."generation" > 0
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
          and "workshop_publication_attempts"."generation" > 0
          and "workshop_publication_attempts"."lease_acquired_at" is not null
          and "workshop_publication_attempts"."lease_renewed_at" is not null
          and "workshop_publication_attempts"."lease_expires_at" is not null
          and "workshop_publication_attempts"."started_at" is not null)
      )
    ) or (
      "workshop_publication_attempts"."status" = 'succeeded'
      and "workshop_publication_attempts"."workflow_run_id" is not null
      and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
      and "workshop_publication_attempts"."generation" > 0
      and "workshop_publication_attempts"."lease_acquired_at" is not null
      and "workshop_publication_attempts"."lease_renewed_at" is not null
      and "workshop_publication_attempts"."lease_expires_at" is not null
      and "workshop_publication_attempts"."started_at" is not null
      and "workshop_publication_attempts"."finished_at" is not null
      and "workshop_publication_attempts"."failure_envelope" is null
    )),
	CONSTRAINT "workshop_publication_attempts_lease_window" CHECK ("workshop_publication_attempts"."lease_renewed_at" is null or (
      "workshop_publication_attempts"."lease_renewed_at" >= "workshop_publication_attempts"."lease_acquired_at"
      and "workshop_publication_attempts"."lease_expires_at" > "workshop_publication_attempts"."lease_renewed_at"
      and "workshop_publication_attempts"."lease_expires_at" <= "workshop_publication_attempts"."lease_renewed_at" + interval '15 minutes'
    )),
	CONSTRAINT "workshop_publication_attempts_timestamps" CHECK ("workshop_publication_attempts"."updated_at" >= "workshop_publication_attempts"."created_at"
      and ("workshop_publication_attempts"."started_at" is null or "workshop_publication_attempts"."started_at" >= "workshop_publication_attempts"."created_at")
      and ("workshop_publication_attempts"."finished_at" is null
        or "workshop_publication_attempts"."finished_at" >= coalesce("workshop_publication_attempts"."started_at", "workshop_publication_attempts"."created_at")))
);
--> statement-breakpoint
CREATE TABLE "workshop_release_publication_objects" (
	"object_id" uuid PRIMARY KEY NOT NULL,
	"release_publication_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"package_id" text NOT NULL,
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
	"mime_type" text NOT NULL,
	"width" integer,
	"height" integer,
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
	CONSTRAINT "workshop_release_publication_objects_id_v7" CHECK ("workshop_release_publication_objects"."object_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_release_publication_objects_version_format" CHECK ("workshop_release_publication_objects"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'),
	CONSTRAINT "workshop_release_publication_objects_store" CHECK ("workshop_release_publication_objects"."store" = 'public'
        and (
  ("workshop_release_publication_objects"."environment" = 'production' and "workshop_release_publication_objects"."store_identity" = 'workshop-blob-public')
  or ("workshop_release_publication_objects"."environment" = 'preview' and "workshop_release_publication_objects"."store_identity" = 'workshop-preview-blob-public')
)),
	CONSTRAINT "workshop_release_publication_objects_pathname" CHECK (octet_length("workshop_release_publication_objects"."pathname") between 1 and 512
        and "workshop_release_publication_objects"."pathname" = 'packages/' || "workshop_release_publication_objects"."package_record_id"::text
          || '/releases/' || "workshop_release_publication_objects"."version" || '/'
          || case when "workshop_release_publication_objects"."kind" = 'artifact'
            then 'artifact.dymod'
            else 'assets/' || "workshop_release_publication_objects"."sha256" || '.webp' end),
	CONSTRAINT "workshop_release_publication_objects_origin" CHECK ("workshop_release_publication_objects"."public_origin" ~ '^https://[^/?#]+$'
        and char_length("workshop_release_publication_objects"."public_origin") <= 2048),
	CONSTRAINT "workshop_release_publication_objects_descriptor" CHECK ((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."asset_id" is not null
        and "workshop_release_publication_objects"."blob_id" is not null
        and "workshop_release_publication_objects"."blob_id" = 'sha256:' || "workshop_release_publication_objects"."sha256"
        and "workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_release_publication_objects"."byte_length" > 0
        and "workshop_release_publication_objects"."mime_type" = 'image/webp'
        and "workshop_release_publication_objects"."width" > 0
        and "workshop_release_publication_objects"."height" > 0
      ) or (
        "workshop_release_publication_objects"."kind" = 'artifact'
        and "workshop_release_publication_objects"."asset_id" is null
        and "workshop_release_publication_objects"."blob_id" is null
        and "workshop_release_publication_objects"."width" is null
        and "workshop_release_publication_objects"."height" is null
        and (
          ("workshop_release_publication_objects"."sha256" is null and "workshop_release_publication_objects"."byte_length" is null)
          or ("workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$' and "workshop_release_publication_objects"."byte_length" > 0)
        )
      )),
	CONSTRAINT "workshop_release_publication_objects_provider_identity" CHECK ((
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
        and "workshop_release_publication_objects"."download_url" is not null
        and "workshop_release_publication_objects"."etag" is not null
        and "workshop_release_publication_objects"."content_type" is not null
        and "workshop_release_publication_objects"."written_at" is not null
        and "workshop_release_publication_objects"."verified_at" is null
      ) or (
        "workshop_release_publication_objects"."status" = 'verified'
        and "workshop_release_publication_objects"."url" is not null
        and "workshop_release_publication_objects"."download_url" is not null
        and "workshop_release_publication_objects"."etag" is not null
        and "workshop_release_publication_objects"."content_type" is not null
        and "workshop_release_publication_objects"."written_at" is not null
        and "workshop_release_publication_objects"."verified_at" is not null
      )),
	CONSTRAINT "workshop_release_publication_objects_timestamps" CHECK ("workshop_release_publication_objects"."updated_at" >= "workshop_release_publication_objects"."created_at"
        and ("workshop_release_publication_objects"."written_at" is null or "workshop_release_publication_objects"."written_at" >= "workshop_release_publication_objects"."created_at")
        and ("workshop_release_publication_objects"."verified_at" is null or "workshop_release_publication_objects"."verified_at" >= "workshop_release_publication_objects"."written_at"))
);
--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" DROP CONSTRAINT "workshop_package_version_workflows_release_lineage_closed";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_input_envelope";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "execution_schema_version" integer;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "lease_generation" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "active_attempt_id" uuid;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "active_workflow_run_id" text;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "lease_acquired_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "lease_renewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "lease_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "object_plan_count" integer;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "object_plan_hash" text;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "object_plan_sealed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_object_lineage_unique" UNIQUE("release_publication_id","package_record_id","package_id","version");--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_release_lineage_unique" UNIQUE("release_publication_id","approval_decision_id","submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","content_hash","package_id","version");--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_cleanup_batch_id_workshop_blob_cleanup_batches_cleanup_batch_id_fk" FOREIGN KEY ("cleanup_batch_id") REFERENCES "public"."workshop_blob_cleanup_batches"("cleanup_batch_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ADD CONSTRAINT "workshop_blob_cleanup_runs_cleanup_batch_id_workshop_blob_cleanup_batches_cleanup_batch_id_fk" FOREIGN KEY ("cleanup_batch_id") REFERENCES "public"."workshop_blob_cleanup_batches"("cleanup_batch_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_identity_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_object_fk" FOREIGN KEY ("object_id") REFERENCES "public"."workshop_release_publication_objects"("object_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" ADD CONSTRAINT "workshop_package_release_authoring_snapshots_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD CONSTRAINT "workshop_package_release_entries_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD CONSTRAINT "workshop_package_release_entries_identity_fk" FOREIGN KEY ("package_record_id","entry_id") REFERENCES "public"."workshop_package_entry_identities"("package_record_id","entry_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_relations" ADD CONSTRAINT "workshop_package_release_relations_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_relations" ADD CONSTRAINT "workshop_package_release_relations_target_package_fk" FOREIGN KEY ("target_package_record_id","target_id") REFERENCES "public"."workshop_packages"("package_record_id","package_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_package_fk" FOREIGN KEY ("package_record_id","package_id") REFERENCES "public"."workshop_packages"("package_record_id","package_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_publication_fk" FOREIGN KEY ("release_publication_id","approval_decision_id","submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","content_hash","package_id","version") REFERENCES "public"."workshop_release_publications"("release_publication_id","approval_decision_id","submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","content_hash","package_id","version") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_artifact_object_fk" FOREIGN KEY ("release_publication_id","artifact_object_id") REFERENCES "public"."workshop_release_publication_objects"("release_publication_id","object_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_release_publication_id_workshop_release_publications_release_publication_id_fk" FOREIGN KEY ("release_publication_id") REFERENCES "public"."workshop_release_publications"("release_publication_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_initiated_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("initiated_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_publication_fk" FOREIGN KEY ("release_publication_id","package_record_id","package_id","version") REFERENCES "public"."workshop_release_publications"("release_publication_id","package_record_id","package_id","version") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_attempt_fence_fk" FOREIGN KEY ("release_publication_id","updated_by_attempt_id","updated_by_workflow_run_id","updated_by_generation") REFERENCES "public"."workshop_publication_attempts"("release_publication_id","attempt_id","workflow_run_id","generation") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_asset_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_blob_cleanup_batches_status_idx" ON "workshop_blob_cleanup_batches" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "workshop_blob_cleanup_items_retry_idx" ON "workshop_blob_cleanup_items" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "workshop_blob_cleanup_runs_waiting_idx" ON "workshop_blob_cleanup_runs" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "workshop_package_release_relations_target_idx" ON "workshop_package_release_relations" USING btree ("target_kind","target_id");--> statement-breakpoint
CREATE INDEX "workshop_package_releases_package_published_idx" ON "workshop_package_releases" USING btree ("package_record_id","published_at");--> statement-breakpoint
CREATE INDEX "workshop_package_releases_catalog_idx" ON "workshop_package_releases" USING btree ("published_at","package_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_publication_attempts_initial_unique" ON "workshop_publication_attempts" USING btree ("release_publication_id") WHERE "workshop_publication_attempts"."reason" = 'initial';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_publication_attempts_generation_unique" ON "workshop_publication_attempts" USING btree ("release_publication_id","generation") WHERE "workshop_publication_attempts"."generation" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_publication_attempts_workflow_run_unique" ON "workshop_publication_attempts" USING btree ("workflow_run_id") WHERE "workshop_publication_attempts"."workflow_run_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_publication_attempts_active_unique" ON "workshop_publication_attempts" USING btree ("release_publication_id") WHERE "workshop_publication_attempts"."status" in ('pending', 'running');--> statement-breakpoint
CREATE INDEX "workshop_publication_attempts_publication_created_idx" ON "workshop_publication_attempts" USING btree ("release_publication_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_destination_unique" ON "workshop_release_publication_objects" USING btree ("environment","store_identity","pathname");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_publication_path_unique" ON "workshop_release_publication_objects" USING btree ("release_publication_id","pathname");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_asset_unique" ON "workshop_release_publication_objects" USING btree ("release_publication_id","asset_id") WHERE "workshop_release_publication_objects"."kind" = 'asset';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_blob_unique" ON "workshop_release_publication_objects" USING btree ("release_publication_id","blob_id") WHERE "workshop_release_publication_objects"."kind" = 'asset';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_asset_sha_unique" ON "workshop_release_publication_objects" USING btree ("release_publication_id","sha256") WHERE "workshop_release_publication_objects"."kind" = 'asset';--> statement-breakpoint
CREATE INDEX "workshop_release_publication_objects_status_idx" ON "workshop_release_publication_objects" USING btree ("release_publication_id","status");--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_base_release_fk" FOREIGN KEY ("package_record_id","base_release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_execution_schema" CHECK ((
      "workshop_release_publications"."execution_schema_version" is null
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '1'
    ) or (
      "workshop_release_publications"."execution_schema_version" = 2
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '2'
      and "workshop_release_publications"."input_envelope" #>> '{data,configuration}' = 'configured'
    ));--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_lease_shape" CHECK ("workshop_release_publications"."lease_generation" >= 0
      and (
        ("workshop_release_publications"."status" = 'running'
          and "workshop_release_publications"."execution_schema_version" = 2
          and "workshop_release_publications"."lease_generation" > 0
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
      ));--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_object_plan_shape" CHECK (("workshop_release_publications"."object_plan_count" is null) = ("workshop_release_publications"."object_plan_hash" is null)
      and ("workshop_release_publications"."object_plan_count" is null) = ("workshop_release_publications"."object_plan_sealed_at" is null)
      and ("workshop_release_publications"."object_plan_count" is null
        or "workshop_release_publications"."object_plan_count" between 1 and 101)
      and ("workshop_release_publications"."object_plan_hash" is null or "workshop_release_publications"."object_plan_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_release_publications"."object_plan_sealed_at" is null
        or "workshop_release_publications"."object_plan_sealed_at" >= "workshop_release_publications"."created_at")
      and ("workshop_release_publications"."status" <> 'succeeded'
        or "workshop_release_publications"."object_plan_sealed_at" is not null));--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_timestamps" CHECK ("workshop_release_publications"."updated_at" >= "workshop_release_publications"."created_at");--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_input_envelope" CHECK ((
      (
    jsonb_typeof("workshop_release_publications"."input_envelope") = 'object'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'data') = 'object'
  ) is true
      and (
        ("workshop_release_publications"."execution_schema_version" is null
          and "workshop_release_publications"."input_envelope" #>> '{data,releasePublicationId}'
            = "workshop_release_publications"."release_publication_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,approvalDecisionId}'
            = "workshop_release_publications"."approval_decision_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,submissionId}' = "workshop_release_publications"."submission_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,packageRecordId}'
            = "workshop_release_publications"."package_record_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,workItemId}' = "workshop_release_publications"."work_item_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,snapshotId}' = "workshop_release_publications"."snapshot_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,snapshotHash}' = "workshop_release_publications"."snapshot_hash"
          and "workshop_release_publications"."input_envelope" #>> '{data,validationRunId}'
            = "workshop_release_publications"."validation_run_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,rulesetVersion}' = "workshop_release_publications"."ruleset_version"
          and "workshop_release_publications"."input_envelope" #>> '{data,rulesetManifestHash}'
            = "workshop_release_publications"."ruleset_manifest_hash"
          and "workshop_release_publications"."input_envelope" #>> '{data,reportHash}' = "workshop_release_publications"."report_hash"
          and "workshop_release_publications"."input_envelope" #>> '{data,contentHash}' = "workshop_release_publications"."content_hash"
          and "workshop_release_publications"."input_envelope" #>> '{data,packageId}' = "workshop_release_publications"."package_id"
          and "workshop_release_publications"."input_envelope" #>> '{data,version}' = "workshop_release_publications"."version")
        or ("workshop_release_publications"."execution_schema_version" = 2
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,releasePublicationId}'
            = "workshop_release_publications"."release_publication_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,approvalDecisionId}'
            = "workshop_release_publications"."approval_decision_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,submissionId}'
            = "workshop_release_publications"."submission_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,packageRecordId}'
            = "workshop_release_publications"."package_record_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,workItemId}'
            = "workshop_release_publications"."work_item_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,snapshotId}'
            = "workshop_release_publications"."snapshot_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,snapshotHash}'
            = "workshop_release_publications"."snapshot_hash"
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,validationRunId}'
            = "workshop_release_publications"."validation_run_id"::text
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,rulesetVersion}'
            = "workshop_release_publications"."ruleset_version"
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,rulesetManifestHash}'
            = "workshop_release_publications"."ruleset_manifest_hash"
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,reportHash}'
            = "workshop_release_publications"."report_hash"
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,contentHash}'
            = "workshop_release_publications"."content_hash"
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,packageId}' = "workshop_release_publications"."package_id"
          and "workshop_release_publications"."input_envelope" #>> '{data,sourceLineage,version}' = "workshop_release_publications"."version")
      )
    ) is true);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_review_decision_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_release_publication"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	planned_count integer;
	asset_count integer;
	artifact_count integer;
	active_attempt_status workshop_publication_attempt_status;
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
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.created_at IS DISTINCT FROM NEW.updated_at
			OR NEW.lease_generation IS DISTINCT FROM 0
			OR NEW.active_attempt_id IS NOT NULL
			OR NEW.object_plan_sealed_at IS NOT NULL THEN
			RAISE EXCEPTION 'A Workshop release publication must start as an unclaimed pending plan'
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
		OR NEW.execution_schema_version IS DISTINCT FROM OLD.execution_schema_version
		OR NEW.input_envelope IS DISTINCT FROM OLD.input_envelope
		OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop release publication identity and frozen build plan are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.execution_schema_version IS NULL THEN
		RAISE EXCEPTION 'Legacy unconfigured Workshop publications cannot execute'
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
		SELECT count(*)::integer,
			count(*) FILTER (WHERE kind = 'asset')::integer,
			count(*) FILTER (WHERE kind = 'artifact')::integer
		INTO planned_count, asset_count, artifact_count
		FROM workshop_release_publication_objects
		WHERE release_publication_id = NEW.release_publication_id;
		IF planned_count IS DISTINCT FROM NEW.object_plan_count
			OR asset_count > 100
			OR artifact_count IS DISTINCT FROM 1 THEN
			RAISE EXCEPTION 'Workshop publication object plan must seal its complete ledger'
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
		SELECT status INTO active_attempt_status
		FROM workshop_publication_attempts
		WHERE release_publication_id = NEW.release_publication_id
			AND attempt_id = NEW.active_attempt_id
			AND workflow_run_id = NEW.active_workflow_run_id
			AND generation = NEW.lease_generation;
		IF active_attempt_status IS DISTINCT FROM 'running' THEN
			RAISE EXCEPTION 'Workshop publication lease must bind its exact running attempt'
				USING ERRCODE = '23514';
		END IF;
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
			OR NEW.lease_expires_at <= OLD.lease_expires_at THEN
			RAISE EXCEPTION 'Workshop publication lease renewal cannot change its fence'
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
$$;
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_publication_attempt"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	publication_row record;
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
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.initiated_by_profile_id IS DISTINCT FROM OLD.initiated_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop publication attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		IF NEW.generation IS DISTINCT FROM publication_row.lease_generation + 1 THEN
			RAISE EXCEPTION 'Workshop attempt claim must freeze the next publication generation'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'pending' AND NEW.status = 'failed' THEN
		IF NEW.workflow_run_id IS NOT NULL OR NEW.generation IS NOT NULL THEN
			RAISE EXCEPTION 'A Workflow start failure cannot claim publication execution'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS DISTINCT FROM OLD.generation
			OR NEW.lease_acquired_at IS DISTINCT FROM OLD.lease_acquired_at
			OR NEW.lease_renewed_at < OLD.lease_renewed_at
			OR NEW.lease_expires_at <= OLD.lease_expires_at THEN
			RAISE EXCEPTION 'Workshop attempt lease renewal cannot change its fence'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS DISTINCT FROM OLD.generation
			OR NEW.lease_acquired_at IS DISTINCT FROM OLD.lease_acquired_at
			OR NEW.lease_renewed_at IS DISTINCT FROM OLD.lease_renewed_at
			OR NEW.lease_expires_at IS DISTINCT FROM OLD.lease_expires_at THEN
			RAISE EXCEPTION 'Workshop attempt completion cannot change its frozen fence'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		RAISE EXCEPTION 'Invalid Workshop publication attempt state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_publication_attempts_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_publication_attempts"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_publication_attempt"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_publication_attempt_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	publication_row record;
BEGIN
	SELECT status, active_attempt_id, active_workflow_run_id, lease_generation
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id;
	IF NEW.status = 'running' AND (
		publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM NEW.attempt_id
		OR publication_row.active_workflow_run_id IS DISTINCT FROM NEW.workflow_run_id
		OR publication_row.lease_generation IS DISTINCT FROM NEW.generation
	) THEN
		RAISE EXCEPTION 'Running Workshop attempt must own the publication generation at commit'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.status = 'succeeded' AND publication_row.status IS DISTINCT FROM 'succeeded' THEN
		RAISE EXCEPTION 'Succeeded Workshop attempt requires its finalized publication'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.status = 'failed'
		AND publication_row.active_attempt_id IS NOT DISTINCT FROM NEW.attempt_id THEN
		RAISE EXCEPTION 'Failed Workshop attempt cannot retain the active publication fence'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_publication_attempts_validate_commit"
AFTER INSERT OR UPDATE ON "workshop_publication_attempts"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_publication_attempt_commit"();
--> statement-breakpoint
CREATE TABLE "workshop_blob_cleanup_sources" (
	"cleanup_batch_id" uuid NOT NULL,
	"source_release_publication_id" uuid NOT NULL,
	CONSTRAINT "workshop_blob_cleanup_sources_pk" PRIMARY KEY("cleanup_batch_id","source_release_publication_id")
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
	CONSTRAINT "workshop_publication_builds_hashes" CHECK ("workshop_publication_builds"."generation" > 0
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
ALTER TABLE "workshop_blob_cleanup_items" RENAME COLUMN "delete_attempt_count" TO "attempt_count";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" RENAME COLUMN "created_at" TO "registered_at";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" RENAME COLUMN "confirmed_at" TO "terminal_at";--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" RENAME COLUMN "content_envelope" TO "snapshot_envelope";--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" RENAME COLUMN "content_hash" TO "snapshot_hash";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_counts";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_failure";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_state";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_state";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" DROP CONSTRAINT "workshop_blob_cleanup_runs_identity";--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" DROP CONSTRAINT "workshop_package_release_authoring_snapshots_hashes";--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" DROP CONSTRAINT "workshop_package_release_authoring_snapshots_envelope";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_execution_shape";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_lease_window";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_pathname";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_descriptor";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_execution_schema";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_lease_shape";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ALTER COLUMN "status" SET DEFAULT 'active'::text;--> statement-breakpoint
DROP TYPE "public"."workshop_blob_cleanup_run_status";--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_cleanup_run_status" AS ENUM('active', 'terminal');--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ALTER COLUMN "status" SET DEFAULT 'active'::"public"."workshop_blob_cleanup_run_status";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ALTER COLUMN "status" SET DATA TYPE "public"."workshop_blob_cleanup_run_status" USING "status"::"public"."workshop_blob_cleanup_run_status";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ALTER COLUMN "status" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ALTER COLUMN "status" SET DATA TYPE text USING "status"::text;--> statement-breakpoint
DROP TYPE "public"."workshop_blob_cleanup_status";--> statement-breakpoint
CREATE TYPE "public"."workshop_blob_cleanup_status" AS ENUM('waiting_for_workflows', 'pending', 'running', 'failed', 'succeeded');--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ALTER COLUMN "status" SET DATA TYPE "public"."workshop_blob_cleanup_status" USING "status"::"public"."workshop_blob_cleanup_status";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ALTER COLUMN "initiated_by_profile_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD COLUMN "source_publication_count" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD COLUMN "ordinal" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD COLUMN "build_plan_hash" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD COLUMN "object_inventory_hash" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD COLUMN "owner_package_record_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD COLUMN "owner_package_id" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD COLUMN "owner_version" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD COLUMN "public_origin" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD COLUMN "blob_id" text;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD COLUMN "build_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD COLUMN "ordinal" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD COLUMN "build_plan_hash" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD COLUMN "object_inventory_hash" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD COLUMN "planned_release_id" uuid;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_planned_release_unique" UNIQUE("planned_release_id");--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_planned_release_lineage_unique" UNIQUE("release_publication_id","planned_release_id");--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_sources" ADD CONSTRAINT "workshop_blob_cleanup_sources_cleanup_batch_id_workshop_blob_cleanup_batches_cleanup_batch_id_fk" FOREIGN KEY ("cleanup_batch_id") REFERENCES "public"."workshop_blob_cleanup_batches"("cleanup_batch_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_publication_fk" FOREIGN KEY ("release_publication_id","planned_release_id") REFERENCES "public"."workshop_release_publications"("release_publication_id","planned_release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_attempt_fence_fk" FOREIGN KEY ("release_publication_id","attempt_id","workflow_run_id","generation") REFERENCES "public"."workshop_publication_attempts"("release_publication_id","attempt_id","workflow_run_id","generation") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_artifact_object_fk" FOREIGN KEY ("release_publication_id","artifact_object_id") REFERENCES "public"."workshop_release_publication_objects"("release_publication_id","object_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_fk" FOREIGN KEY ("cleanup_batch_id","source_release_publication_id") REFERENCES "public"."workshop_blob_cleanup_sources"("cleanup_batch_id","source_release_publication_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ADD CONSTRAINT "workshop_blob_cleanup_runs_source_fk" FOREIGN KEY ("cleanup_batch_id","source_release_publication_id") REFERENCES "public"."workshop_blob_cleanup_sources"("cleanup_batch_id","source_release_publication_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_planned_identity_fk" FOREIGN KEY ("release_publication_id","release_id") REFERENCES "public"."workshop_release_publications"("release_publication_id","planned_release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_build_fk" FOREIGN KEY ("release_publication_id","build_id") REFERENCES "public"."workshop_publication_builds"("release_publication_id","build_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" DROP COLUMN "terminal_status";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_build_unique" UNIQUE("build_id");--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_ordinal_unique" UNIQUE("release_publication_id","ordinal");--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_counts" CHECK ("workshop_blob_cleanup_batches"."source_publication_count" > 0
      and "workshop_blob_cleanup_batches"."item_count" between 0 and 101
      and "workshop_blob_cleanup_batches"."deleted_item_count" between 0 and "workshop_blob_cleanup_batches"."item_count"
      and "workshop_blob_cleanup_batches"."run_count" >= 0
      and "workshop_blob_cleanup_batches"."terminated_run_count" between 0 and "workshop_blob_cleanup_batches"."run_count");--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_failure" CHECK (("workshop_blob_cleanup_batches"."failure_envelope" is null) = ("workshop_blob_cleanup_batches"."failure_hash" is null)
      and ("workshop_blob_cleanup_batches"."failure_hash" is null or "workshop_blob_cleanup_batches"."failure_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_batches"."failure_envelope" is null or (
    jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope" -> 'data') = 'object'
  ) is true)
      and (("workshop_blob_cleanup_batches"."status" = 'failed') = ("workshop_blob_cleanup_batches"."failure_envelope" is not null)));--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_state" CHECK (("workshop_blob_cleanup_batches"."status" = 'waiting_for_workflows'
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
        and "workshop_blob_cleanup_batches"."finished_at" is not null));--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."ordinal" between 0 and 100
      and "workshop_blob_cleanup_items"."build_plan_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_blob_cleanup_items"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_blob_cleanup_items"."owner_version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
      and ("workshop_blob_cleanup_items"."sha256" is null) = ("workshop_blob_cleanup_items"."byte_length" is null)
      and ("workshop_blob_cleanup_items"."sha256" is null or "workshop_blob_cleanup_items"."sha256" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_items"."kind" = 'asset'
        and "workshop_blob_cleanup_items"."asset_id" is not null
        and "workshop_blob_cleanup_items"."blob_id" = 'sha256:' || "workshop_blob_cleanup_items"."sha256"
        and "workshop_blob_cleanup_items"."sha256" is not null
        and "workshop_blob_cleanup_items"."width" > 0
        and "workshop_blob_cleanup_items"."height" > 0
        and "workshop_blob_cleanup_items"."mime_type" = 'image/webp'
        or "workshop_blob_cleanup_items"."kind" = 'artifact'
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null)
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned'
        or ("workshop_blob_cleanup_items"."url" is not null
          and "workshop_blob_cleanup_items"."download_url" is not null
          and "workshop_blob_cleanup_items"."etag" is not null
          and "workshop_blob_cleanup_items"."content_type" is not null))) is true);--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_state" CHECK ("workshop_blob_cleanup_items"."attempt_count" >= 0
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
      and (("workshop_blob_cleanup_items"."failure_envelope" is null) = ("workshop_blob_cleanup_items"."failure_hash" is null)));--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ADD CONSTRAINT "workshop_blob_cleanup_runs_identity" CHECK (char_length("workshop_blob_cleanup_runs"."workflow_run_id") between 1 and 512
      and (("workshop_blob_cleanup_runs"."status" = 'terminal') = ("workshop_blob_cleanup_runs"."terminal_at" is not null))
      and ("workshop_blob_cleanup_runs"."terminal_at" is null or "workshop_blob_cleanup_runs"."terminal_at" >= "workshop_blob_cleanup_runs"."registered_at"));--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" ADD CONSTRAINT "workshop_package_release_authoring_snapshots_hashes" CHECK ("workshop_package_release_authoring_snapshots"."source_content_hash" ~ '^[0-9a-f]{64}$' and "workshop_package_release_authoring_snapshots"."snapshot_hash" ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" ADD CONSTRAINT "workshop_package_release_authoring_snapshots_envelope" CHECK ((
    jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope") = 'object'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" ->> 'schemaVersion' = '1'
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,releaseId}' = "workshop_package_release_authoring_snapshots"."release_id"::text
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,packageRecordId}'
          = "workshop_package_release_authoring_snapshots"."package_record_id"::text
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,sourceSubmissionId}'
          = "workshop_package_release_authoring_snapshots"."source_submission_id"::text
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,sourceContentHash}'
          = "workshop_package_release_authoring_snapshots"."source_content_hash");--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_execution_shape" CHECK (((
      "workshop_publication_attempts"."status" = 'pending'
      and "workshop_publication_attempts"."workflow_run_id" is null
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
      and "workshop_publication_attempts"."generation" > 0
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
          and "workshop_publication_attempts"."generation" > 0
          and "workshop_publication_attempts"."lease_acquired_at" is not null
          and "workshop_publication_attempts"."lease_renewed_at" is not null
          and "workshop_publication_attempts"."lease_expires_at" is not null
          and "workshop_publication_attempts"."started_at" is not null)
      )
    ) or (
      "workshop_publication_attempts"."status" = 'succeeded'
      and "workshop_publication_attempts"."workflow_run_id" is not null
      and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
      and "workshop_publication_attempts"."generation" > 0
      and "workshop_publication_attempts"."lease_acquired_at" is not null
      and "workshop_publication_attempts"."lease_renewed_at" is not null
      and "workshop_publication_attempts"."lease_expires_at" is not null
      and "workshop_publication_attempts"."started_at" is not null
      and "workshop_publication_attempts"."finished_at" is not null
      and "workshop_publication_attempts"."failure_envelope" is null
    )) is true);--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_lease_window" CHECK (("workshop_publication_attempts"."lease_renewed_at" is null or (
      "workshop_publication_attempts"."lease_renewed_at" >= "workshop_publication_attempts"."lease_acquired_at"
      and "workshop_publication_attempts"."lease_expires_at" > "workshop_publication_attempts"."lease_renewed_at"
      and "workshop_publication_attempts"."lease_expires_at" <= "workshop_publication_attempts"."lease_renewed_at" + interval '15 minutes'
    )) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_inventory" CHECK ("workshop_release_publication_objects"."ordinal" between 0 and 100
        and "workshop_release_publication_objects"."build_plan_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_release_publication_objects"."object_inventory_hash" ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_pathname" CHECK ((octet_length("workshop_release_publication_objects"."pathname") between 1 and 512
        and "workshop_release_publication_objects"."pathname" = 'packages/' || "workshop_release_publication_objects"."package_record_id"::text
          || '/releases/' || "workshop_release_publication_objects"."version" || '/'
          || case when "workshop_release_publication_objects"."kind" = 'artifact'
            then 'artifact.dymod'
            else 'assets/' || "workshop_release_publication_objects"."sha256" || '.webp' end) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_descriptor" CHECK (((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."asset_id" is not null
        and "workshop_release_publication_objects"."blob_id" is not null
        and "workshop_release_publication_objects"."blob_id" = 'sha256:' || "workshop_release_publication_objects"."sha256"
        and "workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_release_publication_objects"."byte_length" > 0
        and "workshop_release_publication_objects"."mime_type" = 'image/webp'
        and "workshop_release_publication_objects"."width" > 0
        and "workshop_release_publication_objects"."height" > 0
      ) or (
        "workshop_release_publication_objects"."kind" = 'artifact'
        and "workshop_release_publication_objects"."asset_id" is null
        and "workshop_release_publication_objects"."blob_id" is null
        and "workshop_release_publication_objects"."width" is null
        and "workshop_release_publication_objects"."height" is null
        and (
          ("workshop_release_publication_objects"."sha256" is null and "workshop_release_publication_objects"."byte_length" is null)
          or ("workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$' and "workshop_release_publication_objects"."byte_length" > 0)
        )
      )) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_planned_release_id_v7" CHECK ("workshop_release_publications"."planned_release_id" is null or "workshop_release_publications"."planned_release_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_execution_schema" CHECK (((
      "workshop_release_publications"."execution_schema_version" is null
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '1'
      and "workshop_release_publications"."planned_release_id" is null
    ) or (
      "workshop_release_publications"."execution_schema_version" = 2
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '2'
      and "workshop_release_publications"."input_envelope" #>> '{data,configuration}' = 'configured'
      and "workshop_release_publications"."planned_release_id" is not null
      and "workshop_release_publications"."input_envelope" #>> '{data,plannedReleaseId}'
        = "workshop_release_publications"."planned_release_id"::text
    )) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_lease_shape" CHECK (("workshop_release_publications"."lease_generation" >= 0
      and (
        ("workshop_release_publications"."status" = 'running'
          and "workshop_release_publications"."execution_schema_version" = 2
          and "workshop_release_publications"."lease_generation" > 0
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
      )) is true);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_release_publication"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	planned_count integer;
	asset_count integer;
	artifact_count integer;
	plan_hash_count integer;
	active_attempt_status workshop_publication_attempt_status;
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
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.created_at IS DISTINCT FROM NEW.updated_at
			OR NEW.lease_generation IS DISTINCT FROM 0
			OR NEW.active_attempt_id IS NOT NULL
			OR NEW.object_plan_sealed_at IS NOT NULL THEN
			RAISE EXCEPTION 'A Workshop release publication must start as an unclaimed pending plan'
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
	IF OLD.execution_schema_version IS NULL THEN
		RAISE EXCEPTION 'Legacy unconfigured Workshop publications cannot execute'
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
		SELECT count(*)::integer,
			count(*) FILTER (WHERE kind = 'asset')::integer,
			count(*) FILTER (WHERE kind = 'artifact')::integer,
			count(*) FILTER (
				WHERE build_plan_hash = NEW.input_hash
					AND object_inventory_hash = NEW.object_plan_hash
			)::integer
		INTO planned_count, asset_count, artifact_count, plan_hash_count
		FROM workshop_release_publication_objects
		WHERE release_publication_id = NEW.release_publication_id;
		IF planned_count IS DISTINCT FROM NEW.object_plan_count
			OR plan_hash_count IS DISTINCT FROM planned_count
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
		SELECT status INTO active_attempt_status
		FROM workshop_publication_attempts
		WHERE release_publication_id = NEW.release_publication_id
			AND attempt_id = NEW.active_attempt_id
			AND workflow_run_id = NEW.active_workflow_run_id
			AND generation = NEW.lease_generation;
		IF active_attempt_status IS DISTINCT FROM 'running' THEN
			RAISE EXCEPTION 'Workshop publication lease must bind its exact running attempt'
				USING ERRCODE = '23514';
		END IF;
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
			OR NEW.lease_expires_at <= OLD.lease_expires_at THEN
			RAISE EXCEPTION 'Workshop publication lease renewal cannot change its fence'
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
$$;
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_blob_cleanup_batch"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_blob_cleanup_batches_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_blob_cleanup_batches"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_blob_cleanup_batch"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_blob_cleanup_source"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup source identities are immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_blob_cleanup_sources_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_blob_cleanup_sources"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_blob_cleanup_source"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_blob_cleanup_item"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	batch_status workshop_blob_cleanup_status;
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
		OR NEW.url IS DISTINCT FROM OLD.url
		OR NEW.download_url IS DISTINCT FROM OLD.download_url
		OR NEW.etag IS DISTINCT FROM OLD.etag
		OR NEW.blob_id IS DISTINCT FROM OLD.blob_id
		OR NEW.sha256 IS DISTINCT FROM OLD.sha256
		OR NEW.byte_length IS DISTINCT FROM OLD.byte_length
		OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
		OR NEW.content_type IS DISTINCT FROM OLD.content_type
		OR NEW.width IS DISTINCT FROM OLD.width
		OR NEW.height IS DISTINCT FROM OLD.height
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at
		OR NEW.attempt_count < OLD.attempt_count THEN
		RAISE EXCEPTION 'Workshop Blob cleanup item provider identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status IN ('deleting', 'deleted') THEN
		NULL;
	ELSIF OLD.status = 'deleting' AND NEW.status IN ('failed', 'deleted') THEN
		NULL;
	ELSIF OLD.status = 'failed' AND NEW.status IN ('deleting', 'deleted') THEN
		NULL;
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_blob_cleanup_items_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_blob_cleanup_items"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_blob_cleanup_item"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_blob_cleanup_run"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_blob_cleanup_runs_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_blob_cleanup_runs"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_blob_cleanup_run"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_blob_cleanup_batch_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_blob_cleanup_batches_validate_commit"
AFTER INSERT OR UPDATE ON "workshop_blob_cleanup_batches"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_blob_cleanup_batch_commit"();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_blob_cleanup_sources_validate_commit"
AFTER INSERT ON "workshop_blob_cleanup_sources"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_blob_cleanup_batch_commit"();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_blob_cleanup_items_validate_commit"
AFTER INSERT OR UPDATE ON "workshop_blob_cleanup_items"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_blob_cleanup_batch_commit"();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_blob_cleanup_runs_validate_commit"
AFTER INSERT OR UPDATE ON "workshop_blob_cleanup_runs"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_blob_cleanup_batch_commit"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_package_publication_delete"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	source_count integer;
	object_count integer;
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
	) AS source;
	IF source_count = 0 THEN RETURN OLD; END IF;
	SELECT * INTO batch_row
	FROM workshop_blob_cleanup_batches
	WHERE source_package_record_id = OLD.package_record_id;
	IF NOT FOUND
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
				OR item.kind IS DISTINCT FROM object.kind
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
	) THEN
		RAISE EXCEPTION 'Workshop cleanup handoff must preserve every object and Workflow run identity'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_packages_publication_cleanup_guard_delete"
BEFORE DELETE ON "workshop_packages"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_publication_delete"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_package_release"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_package_releases_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_package_releases"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_release"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_package_release_projection"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_package_release_authoring_snapshots_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_package_release_authoring_snapshots"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_release_projection"();
--> statement-breakpoint
CREATE TRIGGER "workshop_package_release_relations_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_package_release_relations"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_release_projection"();
--> statement-breakpoint
CREATE TRIGGER "workshop_package_release_entries_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_package_release_entries"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_release_projection"();
--> statement-breakpoint
CREATE TRIGGER "workshop_package_release_assets_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_package_release_assets"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_release_projection"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_package_release_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	publication_row record;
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
BEGIN
	SELECT * INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id;
	SELECT status INTO attempt_status
	FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND attempt_id = (
			SELECT attempt_id FROM workshop_publication_builds
			WHERE build_id = NEW.build_id
		);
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
			IS DISTINCT FROM NEW.environment::text THEN
		RAISE EXCEPTION 'Workshop PackageRelease finalization is not atomically complete'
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
	expected_relation_count := jsonb_object_length(
		snapshot_row.snapshot_envelope #> '{data,content,data,dependencies}'
	) + jsonb_object_length(
		snapshot_row.snapshot_envelope #> '{data,content,data,conflicts}'
	);
	expected_entry_count := jsonb_object_length(
		snapshot_row.snapshot_envelope #> '{data,content,data,entries}'
	);
	expected_asset_count := jsonb_object_length(
		snapshot_row.snapshot_envelope #> '{data,content,data,assets}'
	);
	IF relation_count IS DISTINCT FROM expected_relation_count
		OR entry_count IS DISTINCT FROM expected_entry_count
		OR asset_count IS DISTINCT FROM expected_asset_count
		OR EXISTS (
			SELECT 1 FROM workshop_package_release_assets AS asset
			LEFT JOIN workshop_release_publication_objects AS object
				ON object.object_id = asset.object_id
			WHERE asset.release_id = NEW.release_id
				AND (object.status IS DISTINCT FROM 'verified'
					OR object.kind IS DISTINCT FROM 'asset'
					OR object.asset_id IS DISTINCT FROM asset.asset_id
					OR object.blob_id IS DISTINCT FROM asset.blob_id
					OR object.sha256 IS DISTINCT FROM asset.sha256
					OR object.pathname IS DISTINCT FROM asset.pathname
					OR object.url IS DISTINCT FROM asset.url
					OR object.download_url IS DISTINCT FROM asset.download_url
					OR object.etag IS DISTINCT FROM asset.etag)
		) THEN
		RAISE EXCEPTION 'Workshop PackageRelease projections do not close over the authoring snapshot'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_package_releases_validate_commit"
AFTER INSERT ON "workshop_package_releases"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_package_release_commit"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_release_publication_object"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_release_publication_objects_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_release_publication_objects"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_release_publication_object"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_publication_build"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_publication_builds_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_publication_builds"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_publication_build"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_publication_attempt"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	publication_row record;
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
			OR NEW.started_at IS NOT NULL THEN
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
	ELSIF OLD.status = 'pending' AND NEW.status = 'failed' THEN
		IF OLD.workflow_run_id IS NOT NULL
			OR NEW.workflow_run_id IS NOT NULL
			OR NEW.generation IS NOT NULL THEN
			RAISE EXCEPTION 'Only a failed Workflow start without a registered run may fail before claim'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS DISTINCT FROM OLD.generation
			OR NEW.lease_acquired_at IS DISTINCT FROM OLD.lease_acquired_at
			OR NEW.lease_renewed_at < OLD.lease_renewed_at
			OR NEW.lease_expires_at <= OLD.lease_expires_at THEN
			RAISE EXCEPTION 'Workshop attempt lease renewal cannot change its fence'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS DISTINCT FROM OLD.generation
			OR NEW.lease_acquired_at IS DISTINCT FROM OLD.lease_acquired_at
			OR NEW.lease_renewed_at IS DISTINCT FROM OLD.lease_renewed_at
			OR NEW.lease_expires_at IS DISTINCT FROM OLD.lease_expires_at THEN
			RAISE EXCEPTION 'Workshop attempt completion cannot change its frozen fence'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		RAISE EXCEPTION 'Invalid Workshop publication attempt state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_failure";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_state";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_state";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" DROP CONSTRAINT "workshop_blob_cleanup_runs_identity";--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" DROP CONSTRAINT "workshop_package_release_authoring_snapshots_envelope";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" DROP CONSTRAINT "workshop_package_releases_envelopes";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_execution_shape";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_timestamps";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_provider_identity";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_timestamps";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_failure" CHECK (((("workshop_blob_cleanup_batches"."failure_envelope" is null) = ("workshop_blob_cleanup_batches"."failure_hash" is null))
      and ("workshop_blob_cleanup_batches"."failure_hash" is null or "workshop_blob_cleanup_batches"."failure_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_batches"."failure_envelope" is null or (
    jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_blob_cleanup_batches"."failure_envelope" -> 'data') = 'object'
  ) is true)
      and (("workshop_blob_cleanup_batches"."status" = 'failed') = ("workshop_blob_cleanup_batches"."failure_envelope" is not null))) is true);--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_state" CHECK ((("workshop_blob_cleanup_batches"."status" = 'waiting_for_workflows'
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
        and "workshop_blob_cleanup_batches"."finished_at" is not null)) is true);--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."ordinal" between 0 and 100
      and "workshop_blob_cleanup_items"."build_plan_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_blob_cleanup_items"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_blob_cleanup_items"."owner_version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
      and ("workshop_blob_cleanup_items"."sha256" is null) = ("workshop_blob_cleanup_items"."byte_length" is null)
      and ("workshop_blob_cleanup_items"."sha256" is null or "workshop_blob_cleanup_items"."sha256" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_items"."kind" = 'asset'
        and "workshop_blob_cleanup_items"."asset_id" is not null
        and "workshop_blob_cleanup_items"."blob_id" = 'sha256:' || "workshop_blob_cleanup_items"."sha256"
        and "workshop_blob_cleanup_items"."sha256" is not null
        and "workshop_blob_cleanup_items"."width" > 0
        and "workshop_blob_cleanup_items"."height" > 0
        and "workshop_blob_cleanup_items"."mime_type" = 'image/webp'
        or "workshop_blob_cleanup_items"."kind" = 'artifact'
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null)
      and (
        ("workshop_blob_cleanup_items"."url" is null
          and "workshop_blob_cleanup_items"."download_url" is null
          and "workshop_blob_cleanup_items"."etag" is null
          and "workshop_blob_cleanup_items"."content_type" is null)
        or ("workshop_blob_cleanup_items"."url" = "workshop_blob_cleanup_items"."public_origin" || '/' || "workshop_blob_cleanup_items"."pathname"
          and split_part("workshop_blob_cleanup_items"."download_url", '?', 1) = "workshop_blob_cleanup_items"."url"
          and position('?' in "workshop_blob_cleanup_items"."download_url") > 0
          and "workshop_blob_cleanup_items"."etag" is not null
          and "workshop_blob_cleanup_items"."content_type" = case
            when "workshop_blob_cleanup_items"."kind" = 'asset' then 'image/webp'
            else 'application/octet-stream'
          end)
      )
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned' or "workshop_blob_cleanup_items"."url" is not null)) is true);--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_state" CHECK (("workshop_blob_cleanup_items"."attempt_count" >= 0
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
      and (("workshop_blob_cleanup_items"."failure_envelope" is null) = ("workshop_blob_cleanup_items"."failure_hash" is null))) is true);--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" ADD CONSTRAINT "workshop_blob_cleanup_runs_identity" CHECK ((char_length("workshop_blob_cleanup_runs"."workflow_run_id") between 1 and 512
      and (("workshop_blob_cleanup_runs"."status" = 'terminal') = ("workshop_blob_cleanup_runs"."terminal_at" is not null))
      and ("workshop_blob_cleanup_runs"."terminal_at" is null
        or "workshop_blob_cleanup_runs"."terminal_at" >= "workshop_blob_cleanup_runs"."registered_at")) is true);--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" ADD CONSTRAINT "workshop_package_release_authoring_snapshots_envelope" CHECK (((
    jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope") = 'object'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" ->> 'schemaVersion' = '1'
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,releaseId}' = "workshop_package_release_authoring_snapshots"."release_id"::text
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,packageRecordId}'
          = "workshop_package_release_authoring_snapshots"."package_record_id"::text
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,sourceSubmissionId}'
          = "workshop_package_release_authoring_snapshots"."source_submission_id"::text
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" #>> '{data,sourceContentHash}'
          = "workshop_package_release_authoring_snapshots"."source_content_hash") is true);--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_envelopes" CHECK (((
    jsonb_typeof("workshop_package_releases"."build_plan_envelope") = 'object'
    and jsonb_typeof("workshop_package_releases"."build_plan_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_releases"."build_plan_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_package_releases"."build_plan_envelope" ->> 'schemaVersion' = '2'
      and "workshop_package_releases"."build_plan_envelope" #>> '{data,configuration}' = 'configured'
      and (
    jsonb_typeof("workshop_package_releases"."build_envelope") = 'object'
    and jsonb_typeof("workshop_package_releases"."build_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_releases"."build_envelope" -> 'data') = 'object'
  ) is true
      and jsonb_typeof("workshop_package_releases"."manifest_envelope") = 'object'
      and jsonb_typeof("workshop_package_releases"."manifest_envelope" -> 'schemaVersion') = 'number'
      and jsonb_typeof("workshop_package_releases"."manifest_envelope" -> 'payload') = 'object'
      and jsonb_typeof("workshop_package_releases"."manifest_envelope" -> 'signature') = 'object') is true);--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_execution_shape" CHECK (((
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
      and "workshop_publication_attempts"."generation" > 0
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
          and "workshop_publication_attempts"."generation" > 0
          and "workshop_publication_attempts"."lease_acquired_at" is not null
          and "workshop_publication_attempts"."lease_renewed_at" is not null
          and "workshop_publication_attempts"."lease_expires_at" is not null
          and "workshop_publication_attempts"."started_at" is not null)
      )
    ) or (
      "workshop_publication_attempts"."status" = 'succeeded'
      and "workshop_publication_attempts"."workflow_run_id" is not null
      and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
      and "workshop_publication_attempts"."generation" > 0
      and "workshop_publication_attempts"."lease_acquired_at" is not null
      and "workshop_publication_attempts"."lease_renewed_at" is not null
      and "workshop_publication_attempts"."lease_expires_at" is not null
      and "workshop_publication_attempts"."started_at" is not null
      and "workshop_publication_attempts"."finished_at" is not null
      and "workshop_publication_attempts"."failure_envelope" is null
    )) is true);--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_timestamps" CHECK (("workshop_publication_attempts"."updated_at" >= "workshop_publication_attempts"."created_at"
      and ("workshop_publication_attempts"."started_at" is null or "workshop_publication_attempts"."started_at" >= "workshop_publication_attempts"."created_at")
      and ("workshop_publication_attempts"."finished_at" is null
        or "workshop_publication_attempts"."finished_at" >= coalesce("workshop_publication_attempts"."started_at", "workshop_publication_attempts"."created_at"))) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_provider_identity" CHECK (((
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
        and "workshop_release_publication_objects"."download_url" is not null
        and "workshop_release_publication_objects"."etag" is not null
        and "workshop_release_publication_objects"."content_type" is not null
        and "workshop_release_publication_objects"."written_at" is not null
        and "workshop_release_publication_objects"."verified_at" is null
      ) or (
        "workshop_release_publication_objects"."status" = 'verified'
        and "workshop_release_publication_objects"."url" is not null
        and "workshop_release_publication_objects"."download_url" is not null
        and "workshop_release_publication_objects"."etag" is not null
        and "workshop_release_publication_objects"."content_type" is not null
        and "workshop_release_publication_objects"."written_at" is not null
        and "workshop_release_publication_objects"."verified_at" is not null
      )) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_timestamps" CHECK (("workshop_release_publication_objects"."updated_at" >= "workshop_release_publication_objects"."created_at"
        and ("workshop_release_publication_objects"."written_at" is null or "workshop_release_publication_objects"."written_at" >= "workshop_release_publication_objects"."created_at")
        and ("workshop_release_publication_objects"."verified_at" is null
          or "workshop_release_publication_objects"."verified_at" >= "workshop_release_publication_objects"."written_at")) is true);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_publication_attempt"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_release_publication"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_publication_attempt_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	publication_row record;
BEGIN
	SELECT status, active_attempt_id, active_workflow_run_id, lease_generation,
		lease_acquired_at, lease_renewed_at, lease_expires_at
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id;
	IF NEW.status = 'running' AND (
		publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM NEW.attempt_id
		OR publication_row.active_workflow_run_id IS DISTINCT FROM NEW.workflow_run_id
		OR publication_row.lease_generation IS DISTINCT FROM NEW.generation
		OR publication_row.lease_acquired_at IS DISTINCT FROM NEW.lease_acquired_at
		OR publication_row.lease_renewed_at IS DISTINCT FROM NEW.lease_renewed_at
		OR publication_row.lease_expires_at IS DISTINCT FROM NEW.lease_expires_at
	) THEN
		RAISE EXCEPTION 'Running Workshop attempt must own the exact publication lease at commit'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.status = 'succeeded' AND publication_row.status IS DISTINCT FROM 'succeeded' THEN
		RAISE EXCEPTION 'Succeeded Workshop attempt requires its finalized publication'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.status = 'failed'
		AND publication_row.active_attempt_id IS NOT DISTINCT FROM NEW.attempt_id THEN
		RAISE EXCEPTION 'Failed Workshop attempt cannot retain the active publication fence'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" DROP CONSTRAINT "workshop_package_release_assets_identity";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_execution_shape";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_descriptor";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD COLUMN "normalizer_version" text;--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD COLUMN "normalizer_version" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD COLUMN "normalizer_version" text;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."ordinal" between 0 and 100
      and "workshop_blob_cleanup_items"."build_plan_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_blob_cleanup_items"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_blob_cleanup_items"."owner_version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
      and ("workshop_blob_cleanup_items"."sha256" is null) = ("workshop_blob_cleanup_items"."byte_length" is null)
      and ("workshop_blob_cleanup_items"."sha256" is null or "workshop_blob_cleanup_items"."sha256" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_items"."kind" = 'asset'
        and "workshop_blob_cleanup_items"."asset_id" is not null
        and "workshop_blob_cleanup_items"."blob_id" = 'sha256:' || "workshop_blob_cleanup_items"."sha256"
        and "workshop_blob_cleanup_items"."sha256" is not null
        and "workshop_blob_cleanup_items"."normalizer_version" = 'sharp-static-webp-v1'
        and "workshop_blob_cleanup_items"."width" > 0
        and "workshop_blob_cleanup_items"."height" > 0
        and "workshop_blob_cleanup_items"."mime_type" = 'image/webp'
        or "workshop_blob_cleanup_items"."kind" = 'artifact'
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."normalizer_version" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null)
      and (
        ("workshop_blob_cleanup_items"."url" is null
          and "workshop_blob_cleanup_items"."download_url" is null
          and "workshop_blob_cleanup_items"."etag" is null
          and "workshop_blob_cleanup_items"."content_type" is null)
        or ("workshop_blob_cleanup_items"."url" ~ '^https://[^/?#]+/'
          and right("workshop_blob_cleanup_items"."url", octet_length("workshop_blob_cleanup_items"."pathname") + 1)
            = '/' || "workshop_blob_cleanup_items"."pathname"
          and split_part("workshop_blob_cleanup_items"."download_url", '?', 1) = "workshop_blob_cleanup_items"."url"
          and position('?' in "workshop_blob_cleanup_items"."download_url") > 0
          and "workshop_blob_cleanup_items"."etag" is not null
          and "workshop_blob_cleanup_items"."content_type" = case
            when "workshop_blob_cleanup_items"."kind" = 'asset' then 'image/webp'
            else 'application/octet-stream'
          end)
      )
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned' or "workshop_blob_cleanup_items"."url" is not null)) is true);--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_identity" CHECK ("workshop_package_release_assets"."blob_id" = 'sha256:' || "workshop_package_release_assets"."sha256"
        and "workshop_package_release_assets"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_package_release_assets"."normalizer_version" = 'sharp-static-webp-v1'
        and "workshop_package_release_assets"."mime_type" = 'image/webp'
        and "workshop_package_release_assets"."width" > 0
        and "workshop_package_release_assets"."height" > 0
        and "workshop_package_release_assets"."byte_length" > 0
        and octet_length("workshop_package_release_assets"."virtual_path") between 1 and 240);--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_execution_shape" CHECK (((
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
      and "workshop_publication_attempts"."generation" > 0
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
          and "workshop_publication_attempts"."generation" > 0
          and "workshop_publication_attempts"."lease_acquired_at" is not null
          and "workshop_publication_attempts"."lease_renewed_at" is not null
          and "workshop_publication_attempts"."lease_expires_at" is not null
          and "workshop_publication_attempts"."started_at" is not null)
      )
    ) or (
      "workshop_publication_attempts"."status" = 'succeeded'
      and "workshop_publication_attempts"."workflow_run_id" is not null
      and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
      and "workshop_publication_attempts"."generation" > 0
      and "workshop_publication_attempts"."lease_acquired_at" is not null
      and "workshop_publication_attempts"."lease_renewed_at" is not null
      and "workshop_publication_attempts"."lease_expires_at" is not null
      and "workshop_publication_attempts"."started_at" is not null
      and "workshop_publication_attempts"."finished_at" is not null
      and "workshop_publication_attempts"."failure_envelope" is null
    )) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_descriptor" CHECK (((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."asset_id" is not null
        and "workshop_release_publication_objects"."blob_id" is not null
        and "workshop_release_publication_objects"."blob_id" = 'sha256:' || "workshop_release_publication_objects"."sha256"
        and "workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_release_publication_objects"."byte_length" > 0
        and "workshop_release_publication_objects"."normalizer_version" = 'sharp-static-webp-v1'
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
          or ("workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$' and "workshop_release_publication_objects"."byte_length" > 0)
        )
      )) is true);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_blob_cleanup_item"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_package_release_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_artifact_build_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_release_publication_artifact_build_validate_commit"
AFTER UPDATE ON "workshop_release_publication_objects"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_artifact_build_commit"();
--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_state";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_state" CHECK (("workshop_blob_cleanup_items"."attempt_count" >= 0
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
      and (("workshop_blob_cleanup_items"."failure_envelope" is null) = ("workshop_blob_cleanup_items"."failure_hash" is null))) is true);
--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_execution_schema";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_asset_fk";
--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_asset_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_execution_schema" CHECK (((
      "workshop_release_publications"."execution_schema_version" is null
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '1'
      and "workshop_release_publications"."planned_release_id" is null
    ) or (
      "workshop_release_publications"."execution_schema_version" = 2
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '2'
      and "workshop_release_publications"."input_envelope" #>> '{data,configuration}' = 'configured'
      and (
    jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog}') = 'object'
    and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog}' -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog}' -> 'data') = 'object'
  ) is true
      and "workshop_release_publications"."input_envelope" #>> '{data,approvalCatalog,schemaVersion}' = '1'
      and "workshop_release_publications"."input_envelope" #>> '{data,approvalCatalogHash}' ~ '^[0-9a-f]{64}$'
      and "workshop_release_publications"."planned_release_id" is not null
      and "workshop_release_publications"."input_envelope" #>> '{data,plannedReleaseId}'
        = "workshop_release_publications"."planned_release_id"::text
    )) is true);
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_package_identity_delete"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF pg_trigger_depth() <= 1 THEN
		RAISE EXCEPTION 'Workshop package identities can only be deleted with their unpublished package root'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_package_asset_identities_guard_delete"
BEFORE DELETE ON "workshop_package_asset_identities"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_identity_delete"();
--> statement-breakpoint
CREATE TRIGGER "workshop_package_entry_identities_guard_delete"
BEFORE DELETE ON "workshop_package_entry_identities"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_identity_delete"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_work_item_transition"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_snapshot_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
		OR NEW.content_envelope #> '{data,draft}' IS DISTINCT FROM draft_row.content_envelope
		OR jsonb_typeof(draft_row.content_envelope #> '{data,assets}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.content_envelope #> '{data,assetSources}')
			IS DISTINCT FROM 'object'
		OR NEW.content_envelope #>> '{data,catalogHash}' !~ '^[0-9a-f]{64}$'
		OR jsonb_typeof(NEW.content_envelope #> '{data,trustedCatalog}')
			IS DISTINCT FROM 'object'
		OR NEW.content_envelope #>> '{data,trustedCatalog,schemaVersion}'
			IS DISTINCT FROM '1'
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_snapshot_sources_complete"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_package_release_time_closure"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_package_releases_validate_time_closure"
AFTER INSERT ON "workshop_package_releases"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_package_release_time_closure"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_publication_attempt_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_canonical_attempt_lease_expiry"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_publication_attempts_canonical_lease_expiry_guard"
BEFORE UPDATE ON "workshop_publication_attempts"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_canonical_attempt_lease_expiry"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_release_publication_state_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_release_publications_validate_state_commit"
AFTER UPDATE ON "workshop_release_publications"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_release_publication_state_commit"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_workflow_publication_state_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_package_version_workflows_validate_publication_commit"
AFTER UPDATE ON "workshop_package_version_workflows"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_workflow_publication_state_commit"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_submission_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_cleanup_handoff_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_blob_cleanup_batches_validate_handoff"
AFTER INSERT ON "workshop_blob_cleanup_batches"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_cleanup_handoff_commit"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_first_publication_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_packages_validate_first_publication"
AFTER UPDATE OF "first_published_at" ON "workshop_packages"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_first_publication_commit"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_legacy_publication_configuration_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_release_publications_validate_legacy_configuration"
AFTER UPDATE OF "execution_schema_version" ON "workshop_release_publications"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_legacy_publication_configuration_commit"();
