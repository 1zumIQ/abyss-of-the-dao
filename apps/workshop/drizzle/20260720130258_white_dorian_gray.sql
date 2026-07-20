CREATE TYPE "public"."workshop_registry_object_kind" AS ENUM('index', 'release_document');--> statement-breakpoint
CREATE TYPE "public"."workshop_registry_object_status" AS ENUM('planned', 'written', 'verified');--> statement-breakpoint
CREATE TYPE "public"."workshop_registry_request_kind" AS ENUM('release_published', 'package_withdrawn', 'package_restored', 'release_yanked', 'release_restored', 'publisher_profile_changed', 'card_manifests_changed', 'snapshot_renewal');--> statement-breakpoint
CREATE TYPE "public"."workshop_registry_request_status" AS ENUM('pending', 'running', 'failed', 'succeeded');--> statement-breakpoint
CREATE TYPE "public"."workshop_registry_snapshot_status" AS ENUM('building', 'ready', 'current', 'superseded', 'failed');--> statement-breakpoint
CREATE SEQUENCE "public"."workshop_registry_generation_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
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
	"environment" "workshop_blob_environment" NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"generation" bigint NOT NULL,
	"index_pathname" text NOT NULL,
	"index_sha256" text NOT NULL,
	"descriptor_hash" text NOT NULL,
	"current_etag" text NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_registry_heads_environment_unique" UNIQUE("environment"),
	CONSTRAINT "workshop_registry_heads_snapshot_unique" UNIQUE("snapshot_id"),
	CONSTRAINT "workshop_registry_heads_environment" CHECK ("workshop_registry_heads"."trust_domain" = "workshop_registry_heads"."environment"::text),
	CONSTRAINT "workshop_registry_heads_generation" CHECK ("workshop_registry_heads"."generation" > 0),
	CONSTRAINT "workshop_registry_heads_hashes" CHECK ("workshop_registry_heads"."index_sha256" ~ '^[0-9a-f]{64}$' and "workshop_registry_heads"."descriptor_hash" ~ '^[0-9a-f]{64}$'),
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
	CONSTRAINT "workshop_registry_requests_id_v7" CHECK ("workshop_registry_publication_requests"."request_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_registry_requests_environment" CHECK ("workshop_registry_publication_requests"."trust_domain" = "workshop_registry_publication_requests"."environment"::text),
	CONSTRAINT "workshop_registry_requests_idempotency_key" CHECK (char_length("workshop_registry_publication_requests"."idempotency_key") between 1 and 255
        and btrim("workshop_registry_publication_requests"."idempotency_key") = "workshop_registry_publication_requests"."idempotency_key"),
	CONSTRAINT "workshop_registry_requests_source" CHECK ((
    jsonb_typeof("workshop_registry_publication_requests"."source_envelope") = 'object'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' = '1'
        and "workshop_registry_publication_requests"."source_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_registry_requests_source_revision" CHECK ("workshop_registry_publication_requests"."source_availability_revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_registry_requests_source_shape" CHECK (case "workshop_registry_publication_requests"."kind"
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
        when 'package_withdrawn' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
        when 'package_restored' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
        when 'release_yanked' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is not null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is not null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
        when 'release_restored' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is not null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is not null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
        else
          "workshop_registry_publication_requests"."package_record_id" is null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
      end),
	CONSTRAINT "workshop_registry_requests_generation" CHECK ("workshop_registry_publication_requests"."allocated_generation" is null or "workshop_registry_publication_requests"."allocated_generation" > 0),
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
	"current_etag" text,
	"objects_verified_at" timestamp with time zone,
	"pointer_switched_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"failed_at" timestamp with time zone,
	"failure_envelope" jsonb,
	"failure_hash" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_registry_snapshots_request_unique" UNIQUE("request_id"),
	CONSTRAINT "workshop_registry_snapshots_generation_unique" UNIQUE("trust_domain","generation"),
	CONSTRAINT "workshop_registry_snapshots_id_generation_unique" UNIQUE("snapshot_id","generation"),
	CONSTRAINT "workshop_registry_snapshots_head_identity_unique" UNIQUE("snapshot_id","trust_domain","environment","generation","index_pathname","index_sha256","descriptor_hash","current_etag"),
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
          and "workshop_registry_snapshots"."current_etag" is null
          and "workshop_registry_snapshots"."pointer_switched_at" is null
          and "workshop_registry_snapshots"."published_at" is null
          and "workshop_registry_snapshots"."superseded_at" is null
          and "workshop_registry_snapshots"."failed_at" is null
        when 'ready' then
          "workshop_registry_snapshots"."descriptor_envelope" is not null
          and "workshop_registry_snapshots"."objects_verified_at" is not null
          and "workshop_registry_snapshots"."current_etag" is null
          and "workshop_registry_snapshots"."pointer_switched_at" is null
          and "workshop_registry_snapshots"."published_at" is null
          and "workshop_registry_snapshots"."superseded_at" is null
          and "workshop_registry_snapshots"."failed_at" is null
        when 'current' then
          "workshop_registry_snapshots"."descriptor_envelope" is not null
          and "workshop_registry_snapshots"."objects_verified_at" is not null
          and "workshop_registry_snapshots"."current_etag" is not null
          and "workshop_registry_snapshots"."pointer_switched_at" is not null
          and "workshop_registry_snapshots"."published_at" is not null
          and "workshop_registry_snapshots"."superseded_at" is null
          and "workshop_registry_snapshots"."failed_at" is null
        when 'superseded' then
          "workshop_registry_snapshots"."descriptor_envelope" is not null
          and "workshop_registry_snapshots"."objects_verified_at" is not null
          and "workshop_registry_snapshots"."current_etag" is not null
          and "workshop_registry_snapshots"."pointer_switched_at" is not null
          and "workshop_registry_snapshots"."published_at" is not null
          and "workshop_registry_snapshots"."superseded_at" is not null
          and "workshop_registry_snapshots"."failed_at" is null
        else
          "workshop_registry_snapshots"."failed_at" is not null
          and "workshop_registry_snapshots"."current_etag" is null
          and "workshop_registry_snapshots"."pointer_switched_at" is null
          and "workshop_registry_snapshots"."published_at" is null
          and "workshop_registry_snapshots"."superseded_at" is null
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
ALTER TABLE "workshop_package_releases" ADD COLUMN "yanked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD COLUMN "yanked_by_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD COLUMN "availability_revision" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD COLUMN "availability_updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_package_release_registry_states" ADD CONSTRAINT "workshop_package_release_registry_states_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_registry_states" ADD CONSTRAINT "workshop_package_release_registry_states_document_fk" FOREIGN KEY ("release_document_object_id","release_id") REFERENCES "public"."workshop_registry_objects"("object_id","planned_release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_release_registry_states" ADD CONSTRAINT "workshop_package_release_registry_states_snapshot_fk" FOREIGN KEY ("first_visible_snapshot_id","first_visible_generation") REFERENCES "public"."workshop_registry_snapshots"("snapshot_id","generation") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_heads" ADD CONSTRAINT "workshop_registry_heads_snapshot_fk" FOREIGN KEY ("snapshot_id","trust_domain","environment","generation","index_pathname","index_sha256","descriptor_hash","current_etag") REFERENCES "public"."workshop_registry_snapshots"("snapshot_id","trust_domain","environment","generation","index_pathname","index_sha256","descriptor_hash","current_etag") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" ADD CONSTRAINT "workshop_registry_objects_planned_release_fk" FOREIGN KEY ("release_publication_id","planned_release_id") REFERENCES "public"."workshop_release_publications"("release_publication_id","planned_release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_publication_requests_package_record_id_workshop_packages_package_record_id_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_planned_release_fk" FOREIGN KEY ("release_publication_id","planned_release_id") REFERENCES "public"."workshop_release_publications"("release_publication_id","planned_release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_request_id_workshop_registry_publication_requests_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."workshop_registry_publication_requests"("request_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_previous_fk" FOREIGN KEY ("previous_snapshot_id") REFERENCES "public"."workshop_registry_snapshots"("snapshot_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_index_object_fk" FOREIGN KEY ("index_object_id","environment","index_pathname","index_sha256","index_byte_length") REFERENCES "public"."workshop_registry_objects"("object_id","environment","pathname","canonical_sha256","canonical_byte_length") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_registry_objects_release_unique" ON "workshop_registry_objects" USING btree ("environment","planned_release_id") WHERE "workshop_registry_objects"."kind" = 'release_document';--> statement-breakpoint
CREATE INDEX "workshop_registry_objects_pending_idx" ON "workshop_registry_objects" USING btree ("environment","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_registry_requests_running_unique" ON "workshop_registry_publication_requests" USING btree ("trust_domain") WHERE "workshop_registry_publication_requests"."status" = 'running';--> statement-breakpoint
CREATE INDEX "workshop_registry_requests_claim_idx" ON "workshop_registry_publication_requests" USING btree ("environment","status","created_at");--> statement-breakpoint
CREATE INDEX "workshop_registry_requests_package_idx" ON "workshop_registry_publication_requests" USING btree ("package_record_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_registry_snapshots_current_unique" ON "workshop_registry_snapshots" USING btree ("trust_domain") WHERE "workshop_registry_snapshots"."status" = 'current';--> statement-breakpoint
CREATE INDEX "workshop_registry_snapshots_status_idx" ON "workshop_registry_snapshots" USING btree ("environment","status","generation");--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_yanked_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("yanked_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_package_releases_available_package_idx" ON "workshop_package_releases" USING btree ("package_record_id","published_at" DESC NULLS LAST,"release_id" DESC NULLS LAST) WHERE "workshop_package_releases"."yanked_at" is null;--> statement-breakpoint
CREATE INDEX "workshop_package_releases_yanked_idx" ON "workshop_package_releases" USING btree ("yanked_at" DESC NULLS LAST,"release_id") WHERE "workshop_package_releases"."yanked_at" is not null;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_yank_pair" CHECK (("workshop_package_releases"."yanked_at" is null) = ("workshop_package_releases"."yanked_by_profile_id" is null));--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_availability_revision_range" CHECK ("workshop_package_releases"."availability_revision" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_availability_time" CHECK ("workshop_package_releases"."yanked_at" is null or (
      "workshop_package_releases"."availability_updated_at" >= "workshop_package_releases"."published_at"
      and "workshop_package_releases"."yanked_at" = "workshop_package_releases"."availability_updated_at"
    ));
--> statement-breakpoint
DROP TRIGGER "workshop_package_releases_guard" ON "workshop_package_releases";
--> statement-breakpoint
ALTER FUNCTION "workshop_guard_package_release"() RENAME TO "workshop_guard_package_release_insert";
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_package_release_availability"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_package_releases_availability_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_package_releases"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_release_availability"();
--> statement-breakpoint
CREATE TRIGGER "workshop_package_releases_insert_guard"
BEFORE INSERT ON "workshop_package_releases"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_release_insert"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_registry_object"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_objects_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_registry_objects"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_object"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_registry_snapshot"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_snapshots_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_registry_snapshots"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_snapshot"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_registry_head"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_heads_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_registry_heads"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_head"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_package_release_registry_state"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_package_release_registry_states_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_package_release_registry_states"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_release_registry_state"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_registry_publication_request"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_publication_requests_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_registry_publication_requests"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_publication_request"();
