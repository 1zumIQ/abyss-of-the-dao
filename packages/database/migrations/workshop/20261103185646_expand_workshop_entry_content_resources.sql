CREATE TYPE "public"."workshop_private_resource_kind" AS ENUM('image', 'regex_entry', 'script_entry');--> statement-breakpoint
CREATE TABLE "workshop_draft_entry_content_references" (
	"draft_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"private_object_id" uuid NOT NULL,
	"blob_id" text NOT NULL,
	"resource_kind" "workshop_private_resource_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_draft_entry_content_references_pk" PRIMARY KEY("draft_id","entry_id"),
	CONSTRAINT "workshop_draft_entry_content_references_kind" CHECK ("workshop_draft_entry_content_references"."resource_kind" in ('regex_entry', 'script_entry'))
);
--> statement-breakpoint
CREATE TABLE "workshop_release_entry_content_references" (
	"release_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"private_object_id" uuid NOT NULL,
	"blob_id" text NOT NULL,
	"resource_kind" "workshop_private_resource_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_release_entry_content_references_pk" PRIMARY KEY("release_id","entry_id"),
	CONSTRAINT "workshop_release_entry_content_kind" CHECK ("workshop_release_entry_content_references"."resource_kind" in ('regex_entry', 'script_entry'))
);
--> statement-breakpoint
CREATE TABLE "workshop_submission_entry_content_references" (
	"submission_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"private_object_id" uuid NOT NULL,
	"blob_id" text NOT NULL,
	"resource_kind" "workshop_private_resource_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_submission_entry_content_references_pk" PRIMARY KEY("submission_id","entry_id"),
	CONSTRAINT "workshop_submission_entry_content_kind" CHECK ("workshop_submission_entry_content_references"."resource_kind" in ('regex_entry', 'script_entry'))
);
--> statement-breakpoint
CREATE TABLE "workshop_validation_snapshot_entry_content_references" (
	"snapshot_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"private_object_id" uuid NOT NULL,
	"blob_id" text NOT NULL,
	"resource_kind" "workshop_private_resource_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_validation_snapshot_entry_content_references_pk" PRIMARY KEY("snapshot_id","entry_id"),
	CONSTRAINT "workshop_validation_snapshot_entry_content_kind" CHECK ("workshop_validation_snapshot_entry_content_references"."resource_kind" in ('regex_entry', 'script_entry'))
);
--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ALTER COLUMN "width" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ALTER COLUMN "height" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ALTER COLUMN "blur_data_url" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD COLUMN "resource_kind" "workshop_private_resource_kind" DEFAULT 'image' NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD COLUMN "resolved_private_object_id" uuid;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD COLUMN "attached_entry_id" uuid;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD COLUMN "resource_kind" "workshop_private_resource_kind" DEFAULT 'image' NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD COLUMN "entry_content_version" smallint;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_object_kind_unique" UNIQUE("private_object_id","blob_id","resource_kind");--> statement-breakpoint
ALTER TABLE "workshop_draft_entry_content_references" ADD CONSTRAINT "workshop_draft_entry_content_draft_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."workshop_authoring_drafts"("draft_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_entry_content_references" ADD CONSTRAINT "workshop_draft_entry_content_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_entry_content_references" ADD CONSTRAINT "workshop_draft_entry_content_entry_fk" FOREIGN KEY ("package_record_id","entry_id") REFERENCES "public"."workshop_package_entry_identities"("package_record_id","entry_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_draft_entry_content_references" ADD CONSTRAINT "workshop_draft_entry_content_object_fk" FOREIGN KEY ("private_object_id","blob_id","resource_kind") REFERENCES "public"."workshop_private_image_objects"("private_object_id","blob_id","resource_kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_entry_content_references" ADD CONSTRAINT "workshop_release_entry_content_snapshot_fk" FOREIGN KEY ("release_id") REFERENCES "public"."workshop_package_release_authoring_snapshots"("release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_entry_content_references" ADD CONSTRAINT "workshop_release_entry_content_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_entry_content_references" ADD CONSTRAINT "workshop_release_entry_content_entry_fk" FOREIGN KEY ("package_record_id","entry_id") REFERENCES "public"."workshop_package_entry_identities"("package_record_id","entry_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_entry_content_references" ADD CONSTRAINT "workshop_release_entry_content_object_fk" FOREIGN KEY ("private_object_id","blob_id","resource_kind") REFERENCES "public"."workshop_private_image_objects"("private_object_id","blob_id","resource_kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_entry_content_references" ADD CONSTRAINT "workshop_submission_entry_content_submission_fk" FOREIGN KEY ("submission_id","package_record_id") REFERENCES "public"."workshop_submissions"("submission_id","package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_entry_content_references" ADD CONSTRAINT "workshop_submission_entry_content_entry_fk" FOREIGN KEY ("package_record_id","entry_id") REFERENCES "public"."workshop_package_entry_identities"("package_record_id","entry_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_entry_content_references" ADD CONSTRAINT "workshop_submission_entry_content_object_fk" FOREIGN KEY ("private_object_id","blob_id","resource_kind") REFERENCES "public"."workshop_private_image_objects"("private_object_id","blob_id","resource_kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_entry_content_references" ADD CONSTRAINT "workshop_validation_snapshot_entry_content_snapshot_fk" FOREIGN KEY ("snapshot_id","package_record_id") REFERENCES "public"."workshop_validation_snapshots"("snapshot_id","package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_entry_content_references" ADD CONSTRAINT "workshop_validation_snapshot_entry_content_entry_fk" FOREIGN KEY ("package_record_id","entry_id") REFERENCES "public"."workshop_package_entry_identities"("package_record_id","entry_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_entry_content_references" ADD CONSTRAINT "workshop_validation_snapshot_entry_content_object_fk" FOREIGN KEY ("private_object_id","blob_id","resource_kind") REFERENCES "public"."workshop_private_image_objects"("private_object_id","blob_id","resource_kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_draft_entry_content_object_idx" ON "workshop_draft_entry_content_references" USING btree ("private_object_id");--> statement-breakpoint
CREATE INDEX "workshop_draft_entry_content_package_idx" ON "workshop_draft_entry_content_references" USING btree ("package_record_id");--> statement-breakpoint
CREATE INDEX "workshop_release_entry_content_object_idx" ON "workshop_release_entry_content_references" USING btree ("private_object_id");--> statement-breakpoint
CREATE INDEX "workshop_submission_entry_content_object_idx" ON "workshop_submission_entry_content_references" USING btree ("private_object_id");--> statement-breakpoint
CREATE INDEX "workshop_validation_snapshot_entry_content_object_idx" ON "workshop_validation_snapshot_entry_content_references" USING btree ("private_object_id");--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_resolved_object_fk" FOREIGN KEY ("resolved_private_object_id") REFERENCES "public"."workshop_private_image_objects"("private_object_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_private_images_live_path_unique" ON "workshop_private_image_objects" USING btree ("environment","pathname") WHERE "workshop_private_image_objects"."state" <> 'deleted';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_private_entry_content_live_unique" ON "workshop_private_image_objects" USING btree ("environment","package_record_id","resource_kind","sha256") WHERE "workshop_private_image_objects"."resource_kind" <> 'image'
      and "workshop_private_image_objects"."state" in ('planned', 'active', 'pending_delete');--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_kind_declared_shape" CHECK ((("workshop_image_upload_intents"."resource_kind" = 'image'
        and "workshop_image_upload_intents"."declared_byte_length" between 1
          and 10485760
        and "workshop_image_upload_intents"."declared_media_type" in ('image/jpeg', 'image/png', 'image/webp'))
      or ("workshop_image_upload_intents"."resource_kind" in ('regex_entry', 'script_entry')
        and "workshop_image_upload_intents"."declared_byte_length" between 1
          and 3145747
        and "workshop_image_upload_intents"."declared_media_type"
          = 'application/json')) is true);--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_kind_reserved_bytes" CHECK ((("workshop_image_upload_intents"."resource_kind" = 'image' and (
        ("workshop_image_upload_intents"."state" = 'reserved'
          and "workshop_image_upload_intents"."reserved_bytes"
            = "workshop_image_upload_intents"."declared_byte_length"
              + 8388608)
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
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_resolved_object_shape" CHECK ((("workshop_image_upload_intents"."resource_kind" = 'image'
        and "workshop_image_upload_intents"."resolved_private_object_id" is null)
      or ("workshop_image_upload_intents"."resource_kind" in ('regex_entry', 'script_entry')
        and ("workshop_image_upload_intents"."state" not in ('ready', 'attached')
          or "workshop_image_upload_intents"."resolved_private_object_id" is not null)
        and ("workshop_image_upload_intents"."state" not in ('reserved', 'processing')
          or "workshop_image_upload_intents"."resolved_private_object_id" is null))) is true);--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_kind_attachment_shape" CHECK (((("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attachment_fingerprint" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_draft_revision" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_at" is not null))
      and ("workshop_image_upload_intents"."attachment_fingerprint" is null
        or "workshop_image_upload_intents"."attachment_fingerprint" ~ '^[0-9a-f]{64}$')
      and ("workshop_image_upload_intents"."attached_asset_id" is null or "workshop_image_upload_intents"."attached_asset_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      and ("workshop_image_upload_intents"."attached_entry_id" is null or "workshop_image_upload_intents"."attached_entry_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      and ("workshop_image_upload_intents"."attached_draft_revision" is null
        or "workshop_image_upload_intents"."attached_draft_revision" between 0 and 9007199254740991)
      and (("workshop_image_upload_intents"."resource_kind" = 'image'
          and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_asset_id" is not null))
          and "workshop_image_upload_intents"."attached_entry_id" is null)
        or ("workshop_image_upload_intents"."resource_kind" in ('regex_entry', 'script_entry')
          and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_entry_id" is not null))
          and "workshop_image_upload_intents"."attached_asset_id" is null))) is true);--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_kind_pathname" CHECK (("workshop_private_image_objects"."package_record_id" is null
      or ("workshop_private_image_objects"."resource_kind" = 'image'
        and split_part("workshop_private_image_objects"."pathname", '/', 1) = 'packages'
        and split_part("workshop_private_image_objects"."pathname", '/', 2) = "workshop_private_image_objects"."package_record_id"::text
        and split_part("workshop_private_image_objects"."pathname", '/', 3) = 'drafts'
        and split_part("workshop_private_image_objects"."pathname", '/', 4)
          ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        and split_part("workshop_private_image_objects"."pathname", '/', 5) = 'assets'
        and split_part("workshop_private_image_objects"."pathname", '/', 6) = "workshop_private_image_objects"."private_object_id"::text
        and split_part("workshop_private_image_objects"."pathname", '/', 7) = "workshop_private_image_objects"."sha256" || '.webp'
        and split_part("workshop_private_image_objects"."pathname", '/', 8) = '')
      or ("workshop_private_image_objects"."resource_kind" in ('regex_entry', 'script_entry')
        and "workshop_private_image_objects"."pathname" = 'packages/' || "workshop_private_image_objects"."package_record_id"::text
          || '/entry-content/' || "workshop_private_image_objects"."sha256" || '.json')) is true);--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_kind_facets" CHECK ((("workshop_private_image_objects"."resource_kind" = 'image'
        and "workshop_private_image_objects"."mime_type" = 'image/webp'
        and "workshop_private_image_objects"."normalizer_version" = 'static-lossless-webp-v3'
        and "workshop_private_image_objects"."width" between 1 and 4096
        and "workshop_private_image_objects"."height" between 1
          and 4096
        and "workshop_private_image_objects"."byte_length" between 1
          and 8388608
        and char_length("workshop_private_image_objects"."blur_data_url") between 1 and 2048
        and "workshop_private_image_objects"."blur_data_url"
          ~ ('^data:image/webp' || chr(59)
            || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')
        and "workshop_private_image_objects"."entry_content_version" is null)
      or ("workshop_private_image_objects"."resource_kind" in ('regex_entry', 'script_entry')
        and "workshop_private_image_objects"."mime_type" = 'application/json'
        and "workshop_private_image_objects"."normalizer_version" = 'entry-content-canonical-json-v1'
        and "workshop_private_image_objects"."width" is null
        and "workshop_private_image_objects"."height" is null
        and "workshop_private_image_objects"."blur_data_url" is null
        and "workshop_private_image_objects"."byte_length" between 1
          and 3145747
        and "workshop_private_image_objects"."entry_content_version" >= 1)) is true);--> statement-breakpoint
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
	-- Entry content reserves only its declared bytes: it has no normalization
	-- headroom and settles the whole reservation at once.
	IF NEW.reserved_bytes IS DISTINCT FROM OLD.reserved_bytes
		AND NOT (
			OLD.resource_kind = 'image'
			AND (
				OLD.state = 'reserved'
				AND OLD.reserved_bytes = peak_reservation_bytes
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
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_snapshot_private_source()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	snapshot_draft_id uuid;
	object_state workshop_private_image_object_state;
BEGIN
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop validation snapshot sources are immutable'
			USING ERRCODE = '23514';
	END IF;
	SELECT snapshot.draft_id
	INTO snapshot_draft_id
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
	SELECT object.state
	INTO object_state
	FROM workshop_private_image_objects AS object
	WHERE object.package_record_id = NEW.package_record_id
		AND object.private_object_id = NEW.private_object_id
		AND object.blob_id = NEW.blob_id
		AND object.resource_kind = 'image'
	FOR SHARE;
	IF object_state IS DISTINCT FROM 'active'
		OR NOT EXISTS (
			SELECT 1
			FROM workshop_draft_private_image_references AS reference
			WHERE reference.draft_id = snapshot_draft_id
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
			AND object.resource_kind = 'image'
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
$function$;
--> statement-breakpoint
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
			AND object.resource_kind = 'image'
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
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_image_ready_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NEW.resource_kind <> 'image' THEN
		-- A fresh upload owns its unreferenced object; a deduplicated upload
		-- resolves to an equal live object already retained in the package.
		IF NEW.reserved_bytes <> 0
			OR NEW.quota_released_at IS NULL
			OR NEW.ready_at >= NEW.upload_deadline_at
			OR NOT EXISTS (
				SELECT 1
				FROM workshop_private_image_objects AS object
				WHERE object.private_object_id = NEW.resolved_private_object_id
					AND object.package_record_id IS NOT DISTINCT FROM NEW.package_record_id
					AND object.environment = NEW.environment
					AND object.resource_kind = NEW.resource_kind
					AND object.state = 'active'
					AND object.quota_released_at IS NULL
					AND (
						object.private_object_id <> NEW.private_object_id
						OR object.source_upload_intent_id = NEW.upload_intent_id
						AND object.owner_profile_id = NEW.owner_profile_id
						AND object.reference_count = 0
					)
			) THEN
			RAISE EXCEPTION 'Workshop entry-content ready state requires a live resolved object'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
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
$function$;
--> statement-breakpoint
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
		AND intent.resource_kind = NEW.resource_kind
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
	IF NEW.resource_kind <> 'image' THEN
		IF NEW.pathname <> 'packages/' || NEW.package_record_id::text
			|| '/entry-content/' || NEW.sha256 || '.json' THEN
			RAISE EXCEPTION 'Workshop private entry content pathname is not content-addressed'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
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
CREATE OR REPLACE FUNCTION public.workshop_entry_content_backfill_active()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
	-- Set with SET LOCAL only by the maintenance-window entry-content backfill,
	-- which moves inline Regex/script bodies of existing rows to resources.
	SELECT coalesce(current_setting('daoyuan.workshop_entry_content_backfill', true), '') = 'on';
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_entry_content_reference_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	-- Only the editable Draft's bindings are mutable references; frozen
	-- snapshots, submissions and releases retain total references.
	mutable_delta integer := CASE
		WHEN TG_TABLE_NAME = 'workshop_draft_entry_content_references' THEN 1
		ELSE 0
	END;
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF mutable_delta = 1 THEN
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
			-- The maintenance backfill binds every converted Draft, frozen or not.
			IF NOT FOUND AND NOT workshop_entry_content_backfill_active() THEN
				RAISE EXCEPTION 'Entry-content references require the current editable allocation'
					USING ERRCODE = '23514';
			END IF;
		END IF;

		PERFORM 1
		FROM workshop_private_image_objects AS object
		WHERE object.private_object_id = NEW.private_object_id
			AND object.blob_id = NEW.blob_id
			AND object.package_record_id = NEW.package_record_id
			AND object.resource_kind = NEW.resource_kind
			AND object.state = 'active'
			AND object.quota_released_at IS NULL
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private entry-content object is not active and referenceable'
				USING ERRCODE = '23514';
		END IF;

		UPDATE workshop_private_image_objects
		SET reference_count = reference_count + 1,
			mutable_reference_count = mutable_reference_count + mutable_delta,
			unreferenced_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id;
		RETURN NEW;
	END IF;

	-- Package deletion may already have detached the object from its package,
	-- so a released reference is matched by object identity alone.
	PERFORM 1
	FROM workshop_private_image_objects
	WHERE private_object_id = OLD.private_object_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private entry-content object is missing during reference deletion'
			USING ERRCODE = '23514';
	END IF;
	UPDATE workshop_private_image_objects
	SET reference_count = reference_count - 1,
		mutable_reference_count = mutable_reference_count - mutable_delta,
		unreferenced_at = CASE
			WHEN reference_count = 1 THEN clock_timestamp()
			ELSE NULL
		END,
		updated_at = clock_timestamp()
	WHERE private_object_id = OLD.private_object_id
		AND state = 'active'
		AND reference_count > 0
		AND (
			mutable_delta = 1 AND mutable_reference_count > 0
			OR mutable_delta = 0 AND reference_count > mutable_reference_count
		);
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private entry-content reference counts are inconsistent'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_frozen_entry_content_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop frozen entry-content references are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_TABLE_NAME = 'workshop_validation_snapshot_entry_content_references' THEN
		IF TG_OP = 'INSERT' THEN
			PERFORM 1
			FROM workshop_validation_snapshots AS snapshot
			WHERE snapshot.snapshot_id = NEW.snapshot_id
				AND snapshot.package_record_id = NEW.package_record_id
			FOR SHARE;
			-- The maintenance backfill binds snapshots that already have runs.
			IF NOT FOUND OR EXISTS (
				SELECT 1 FROM workshop_validation_runs AS run
				WHERE run.snapshot_id = NEW.snapshot_id
			) AND NOT workshop_entry_content_backfill_active() THEN
				RAISE EXCEPTION 'Workshop validation snapshot entry content is already sealed'
					USING ERRCODE = '23514';
			END IF;
			RETURN NEW;
		END IF;
		IF NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			)
			OR NOT EXISTS (
				SELECT 1 FROM workshop_validation_snapshots
				WHERE snapshot_id = OLD.snapshot_id
			)
			OR workshop_validation_snapshot_is_prunable(OLD.snapshot_id) THEN
			RETURN OLD;
		END IF;
	ELSIF TG_TABLE_NAME = 'workshop_submission_entry_content_references' THEN
		IF TG_OP = 'INSERT' THEN
			RETURN NEW;
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM workshop_submissions
			WHERE submission_id = OLD.submission_id
		) THEN
			RETURN OLD;
		END IF;
	ELSIF TG_TABLE_NAME = 'workshop_release_entry_content_references' THEN
		IF TG_OP = 'INSERT' THEN
			RETURN NEW;
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM workshop_package_release_authoring_snapshots
			WHERE release_id = OLD.release_id
		) THEN
			RETURN OLD;
		END IF;
	ELSE
		RAISE EXCEPTION 'Unsupported Workshop entry-content reference owner'
			USING ERRCODE = '23514';
	END IF;
	RAISE EXCEPTION 'Workshop frozen entry-content references are retained with their owner'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_draft_entry_content_immutable BEFORE UPDATE ON workshop_draft_entry_content_references FOR EACH ROW EXECUTE FUNCTION workshop_reject_row_update();
--> statement-breakpoint
CREATE TRIGGER workshop_draft_entry_content_sync_count AFTER INSERT OR DELETE ON workshop_draft_entry_content_references FOR EACH ROW EXECUTE FUNCTION workshop_sync_entry_content_reference_count();
--> statement-breakpoint
CREATE TRIGGER workshop_validation_snapshot_entry_content_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_validation_snapshot_entry_content_references FOR EACH ROW EXECUTE FUNCTION workshop_guard_frozen_entry_content_reference();
--> statement-breakpoint
CREATE TRIGGER workshop_validation_snapshot_entry_content_sync_count AFTER INSERT OR DELETE ON workshop_validation_snapshot_entry_content_references FOR EACH ROW EXECUTE FUNCTION workshop_sync_entry_content_reference_count();
--> statement-breakpoint
CREATE TRIGGER workshop_submission_entry_content_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_submission_entry_content_references FOR EACH ROW EXECUTE FUNCTION workshop_guard_frozen_entry_content_reference();
--> statement-breakpoint
CREATE TRIGGER workshop_submission_entry_content_sync_count AFTER INSERT OR DELETE ON workshop_submission_entry_content_references FOR EACH ROW EXECUTE FUNCTION workshop_sync_entry_content_reference_count();
--> statement-breakpoint
CREATE TRIGGER workshop_release_entry_content_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_release_entry_content_references FOR EACH ROW EXECUTE FUNCTION workshop_guard_frozen_entry_content_reference();
--> statement-breakpoint
CREATE TRIGGER workshop_release_entry_content_sync_count AFTER INSERT OR DELETE ON workshop_release_entry_content_references FOR EACH ROW EXECUTE FUNCTION workshop_sync_entry_content_reference_count();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER workshop_authoring_drafts_guard_update BEFORE UPDATE ON workshop_authoring_drafts FOR EACH ROW WHEN (NOT workshop_entry_content_backfill_active()) EXECUTE FUNCTION workshop_guard_draft_update();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER workshop_authoring_draft_slices_guard_write BEFORE INSERT OR DELETE OR UPDATE ON workshop_authoring_draft_slices FOR EACH ROW WHEN (NOT workshop_entry_content_backfill_active()) EXECUTE FUNCTION workshop_guard_authoring_draft_slice();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER workshop_validation_snapshots_update_guard BEFORE UPDATE ON workshop_validation_snapshots FOR EACH ROW WHEN (NOT workshop_entry_content_backfill_active()) EXECUTE FUNCTION workshop_guard_validation_snapshot();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER workshop_validation_runs_evidence_update_guard BEFORE UPDATE ON workshop_validation_runs FOR EACH ROW WHEN (NOT (old.status = 'running'::workshop_validation_run_status AND new.status = 'running'::workshop_validation_run_status) AND NOT workshop_entry_content_backfill_active()) EXECUTE FUNCTION workshop_guard_validation_run();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER workshop_validation_runs_execution_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_validation_runs FOR EACH ROW WHEN (NOT workshop_entry_content_backfill_active()) EXECUTE FUNCTION workshop_guard_validation_run_execution();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER workshop_package_release_authoring_snapshots_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_package_release_authoring_snapshots FOR EACH ROW WHEN (NOT workshop_entry_content_backfill_active()) EXECUTE FUNCTION workshop_guard_package_release_authoring_snapshot();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER workshop_image_upload_intents_validate_insert BEFORE INSERT ON workshop_image_upload_intents FOR EACH ROW WHEN (NOT workshop_entry_content_backfill_active()) EXECUTE FUNCTION workshop_validate_image_upload_intent_insert();
