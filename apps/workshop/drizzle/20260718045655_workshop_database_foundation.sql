CREATE TYPE "public"."workshop_package_type" AS ENUM('dlc', 'mod');--> statement-breakpoint
CREATE TYPE "public"."workshop_profile_status" AS ENUM('active', 'banned');--> statement-breakpoint
CREATE TYPE "public"."workshop_role" AS ENUM('moderator', 'admin');--> statement-breakpoint
CREATE TYPE "public"."workshop_role_grant_source" AS ENUM('bootstrap', 'admin');--> statement-breakpoint
CREATE TYPE "public"."workshop_work_item_status" AS ENUM('draft', 'submitted', 'awaiting_review', 'rejected', 'approved', 'publishing', 'publish_failed', 'published');--> statement-breakpoint
CREATE TABLE "workshop_package_audit_events" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"actor_profile_id" uuid,
	"details_envelope" jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_audit_events_event_id_v7" CHECK ("workshop_package_audit_events"."event_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_package_audit_events_details_envelope" CHECK (
    jsonb_typeof("workshop_package_audit_events"."details_envelope") = 'object'
    and jsonb_typeof("workshop_package_audit_events"."details_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_audit_events"."details_envelope" -> 'data') = 'object'
  )
);
--> statement-breakpoint
CREATE TABLE "workshop_authoring_drafts" (
	"draft_id" uuid PRIMARY KEY NOT NULL,
	"work_item_id" uuid NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"content_envelope" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"payload_bytes" bigint NOT NULL,
	"created_by_profile_id" uuid NOT NULL,
	"updated_by_profile_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"frozen_at" timestamp with time zone,
	CONSTRAINT "workshop_authoring_drafts_draft_id_v7" CHECK ("workshop_authoring_drafts"."draft_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_authoring_drafts_revision_nonnegative" CHECK ("workshop_authoring_drafts"."revision" >= 0),
	CONSTRAINT "workshop_authoring_drafts_content_envelope" CHECK (
    jsonb_typeof("workshop_authoring_drafts"."content_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'data') = 'object'
  ),
	CONSTRAINT "workshop_authoring_drafts_content_hash_format" CHECK ("workshop_authoring_drafts"."content_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_authoring_drafts_payload_bytes_nonnegative" CHECK ("workshop_authoring_drafts"."payload_bytes" >= 0)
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
CREATE TABLE "workshop_package_asset_identities" (
	"asset_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_package_asset_identities_asset_id_v7" CHECK ("workshop_package_asset_identities"."asset_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
);
--> statement-breakpoint
CREATE TABLE "workshop_package_entry_identities" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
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
  ) STORED,
	"created_by_profile_id" uuid NOT NULL,
	"first_published_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"deleted_by_profile_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_packages_package_record_id_v7" CHECK ("workshop_packages"."package_record_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_packages_slug_format" CHECK ("workshop_packages"."slug" ~ '^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$'),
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
	CONSTRAINT "workshop_packages_delete_requires_release" CHECK ("workshop_packages"."deleted_at" is null or "workshop_packages"."first_published_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "workshop_profile_usage" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"mutable_draft_bytes" bigint DEFAULT 0 NOT NULL,
	"private_blob_bytes" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_profile_usage_mutable_draft_bytes_range" CHECK ("workshop_profile_usage"."mutable_draft_bytes" between 0 and 8388608),
	CONSTRAINT "workshop_profile_usage_private_blob_bytes_range" CHECK ("workshop_profile_usage"."private_blob_bytes" between 0 and 134217728)
);
--> statement-breakpoint
CREATE TABLE "workshop_publisher_profiles" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"discord_subject_key" text NOT NULL,
	"publisher_id" text NOT NULL,
	"last_known_username" text NOT NULL,
	"last_known_display_name" text NOT NULL,
	"last_known_avatar_hash" text,
	"status" "workshop_profile_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_publisher_profiles_discord_subject_key_unique" UNIQUE("discord_subject_key"),
	CONSTRAINT "workshop_publisher_profiles_publisher_id_unique" UNIQUE("publisher_id"),
	CONSTRAINT "workshop_publisher_profiles_profile_publisher_unique" UNIQUE("profile_id","publisher_id"),
	CONSTRAINT "workshop_publisher_profiles_profile_id_v7" CHECK ("workshop_publisher_profiles"."profile_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_publisher_profiles_discord_subject_key_format" CHECK ("workshop_publisher_profiles"."discord_subject_key" ~ '^dsk_v[1-9][0-9]*_[0-9a-f]{64}$'),
	CONSTRAINT "workshop_publisher_profiles_publisher_id_format" CHECK ("workshop_publisher_profiles"."publisher_id" ~ '^pub_v[1-9][0-9]*_[0-9a-f]{32}$')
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
      "workshop_role_grants"."grant_source" = 'bootstrap'
      and "workshop_role_grants"."role" = 'admin'
      and "workshop_role_grants"."granted_by_profile_id" is null
    ) or (
      "workshop_role_grants"."grant_source" = 'admin'
      and "workshop_role_grants"."granted_by_profile_id" is not null
    )),
	CONSTRAINT "workshop_role_grants_revocation_pair" CHECK (("workshop_role_grants"."revoked_at" is null) = ("workshop_role_grants"."revoked_by_profile_id" is null))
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
	CONSTRAINT "workshop_security_audit_events_details_envelope" CHECK (
    jsonb_typeof("workshop_security_audit_events"."details_envelope") = 'object'
    and jsonb_typeof("workshop_security_audit_events"."details_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_security_audit_events"."details_envelope" -> 'data') = 'object'
  )
);
--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" ADD CONSTRAINT "workshop_package_audit_events_package_record_id_workshop_packages_package_record_id_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" ADD CONSTRAINT "workshop_package_audit_events_actor_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("actor_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_work_item_id_workshop_package_version_workflows_work_item_id_fk" FOREIGN KEY ("work_item_id") REFERENCES "public"."workshop_package_version_workflows"("work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_created_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_updated_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("updated_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_package_record_id_workshop_packages_package_record_id_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_created_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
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
CREATE INDEX "workshop_package_audit_events_package_time_idx" ON "workshop_package_audit_events" USING btree ("package_record_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_authoring_drafts_work_item_unique" ON "workshop_authoring_drafts" USING btree ("work_item_id");--> statement-breakpoint
CREATE INDEX "workshop_authoring_drafts_updated_idx" ON "workshop_authoring_drafts" USING btree ("updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_package_version_workflows_active_package_unique" ON "workshop_package_version_workflows" USING btree ("package_record_id") WHERE "workshop_package_version_workflows"."completed_at" is null;--> statement-breakpoint
CREATE INDEX "workshop_package_version_workflows_status_created_idx" ON "workshop_package_version_workflows" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_package_asset_identities_package_asset_unique" ON "workshop_package_asset_identities" USING btree ("package_record_id","asset_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_package_entry_identities_package_entry_unique" ON "workshop_package_entry_identities" USING btree ("package_record_id","entry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_packages_package_id_unique" ON "workshop_packages" USING btree ("package_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_packages_mod_owner_slug_unique" ON "workshop_packages" USING btree ("owner_profile_id","slug") WHERE "workshop_packages"."type" = 'mod';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_packages_dlc_slug_unique" ON "workshop_packages" USING btree ("slug") WHERE "workshop_packages"."type" = 'dlc';--> statement-breakpoint
CREATE INDEX "workshop_packages_public_catalog_idx" ON "workshop_packages" USING btree ("type","first_published_at") WHERE "workshop_packages"."deleted_at" is null and "workshop_packages"."first_published_at" is not null;--> statement-breakpoint
CREATE INDEX "workshop_publisher_profiles_status_idx" ON "workshop_publisher_profiles" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_role_grants_active_profile_role_unique" ON "workshop_role_grants" USING btree ("profile_id","role") WHERE "workshop_role_grants"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "workshop_role_grants_active_role_idx" ON "workshop_role_grants" USING btree ("role","profile_id") WHERE "workshop_role_grants"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "workshop_security_audit_events_subject_time_idx" ON "workshop_security_audit_events" USING btree ("subject_profile_id","occurred_at");
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_profile_identity"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.profile_id IS DISTINCT FROM OLD.profile_id
		OR NEW.publisher_id IS DISTINCT FROM OLD.publisher_id THEN
		RAISE EXCEPTION 'Workshop publisher identity is immutable' USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_publisher_profiles_identity_immutable"
BEFORE UPDATE ON "workshop_publisher_profiles"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_profile_identity"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_package_identity"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_packages_identity_immutable"
BEFORE UPDATE ON "workshop_packages"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_identity"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_draft_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_authoring_drafts_guard_update"
BEFORE UPDATE ON "workshop_authoring_drafts"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_draft_update"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_role_grant_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_role_grants_guard_update"
BEFORE UPDATE ON "workshop_role_grants"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_role_grant_update"();
--> statement-breakpoint
CREATE FUNCTION "workshop_reject_row_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'Workshop immutable row cannot be updated' USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_package_entry_identities_immutable"
BEFORE UPDATE ON "workshop_package_entry_identities"
FOR EACH ROW EXECUTE FUNCTION "workshop_reject_row_update"();
--> statement-breakpoint
CREATE TRIGGER "workshop_package_asset_identities_immutable"
BEFORE UPDATE ON "workshop_package_asset_identities"
FOR EACH ROW EXECUTE FUNCTION "workshop_reject_row_update"();
--> statement-breakpoint
CREATE TRIGGER "workshop_package_audit_events_immutable"
BEFORE UPDATE ON "workshop_package_audit_events"
FOR EACH ROW EXECUTE FUNCTION "workshop_reject_row_update"();
--> statement-breakpoint
CREATE TRIGGER "workshop_security_audit_events_immutable"
BEFORE UPDATE OR DELETE ON "workshop_security_audit_events"
FOR EACH ROW EXECUTE FUNCTION "workshop_reject_row_update"();
