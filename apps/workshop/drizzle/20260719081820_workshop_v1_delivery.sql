CREATE TABLE "workshop_configurations" (
	"configuration_id" uuid PRIMARY KEY NOT NULL,
	"owner_profile_id" uuid NOT NULL,
	"revision" bigint DEFAULT 0 NOT NULL,
	"core_version" text NOT NULL,
	"card_manifest_hash" text NOT NULL,
	"root_intent_envelope" jsonb NOT NULL,
	"root_intent_hash" text NOT NULL,
	"root_intent_bytes" bigint NOT NULL,
	"last_valid_closure_envelope" jsonb NOT NULL,
	"closure_hash" text NOT NULL,
	"closure_bytes" bigint NOT NULL,
	"catalog_hash" text NOT NULL,
	"enabled_component_count" integer NOT NULL,
	"active_package_count" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_configurations_id_v7" CHECK ("workshop_configurations"."configuration_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_configurations_revision_range" CHECK ("workshop_configurations"."revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_configurations_core_version_format" CHECK ("workshop_configurations"."core_version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'),
	CONSTRAINT "workshop_configurations_card_manifest_hash_format" CHECK ("workshop_configurations"."card_manifest_hash" ~ '^sha256:[0-9a-f]{64}$'),
	CONSTRAINT "workshop_configurations_root_intent_envelope" CHECK ((
      (
    jsonb_typeof("workshop_configurations"."root_intent_envelope") = 'object'
    and jsonb_typeof("workshop_configurations"."root_intent_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_configurations"."root_intent_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_configurations"."root_intent_envelope" ->> 'schemaVersion' = '1'
    ) is true),
	CONSTRAINT "workshop_configurations_last_valid_closure_envelope" CHECK ((
      (
    jsonb_typeof("workshop_configurations"."last_valid_closure_envelope") = 'object'
    and jsonb_typeof("workshop_configurations"."last_valid_closure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_configurations"."last_valid_closure_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_configurations"."last_valid_closure_envelope" ->> 'schemaVersion' = '1'
      and "workshop_configurations"."last_valid_closure_envelope" #>> '{data,status}' = 'resolved'
    ) is true),
	CONSTRAINT "workshop_configurations_root_hash_format" CHECK ("workshop_configurations"."root_intent_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_configurations_closure_hash_format" CHECK ("workshop_configurations"."closure_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_configurations_catalog_hash_format" CHECK ("workshop_configurations"."catalog_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_configurations_enabled_component_count_range" CHECK ("workshop_configurations"."enabled_component_count" between 0 and 10000),
	CONSTRAINT "workshop_configurations_active_package_count_range" CHECK ("workshop_configurations"."active_package_count" between 0 and 10000),
	CONSTRAINT "workshop_configurations_root_bytes_range" CHECK ("workshop_configurations"."root_intent_bytes" between 1 and 1048576),
	CONSTRAINT "workshop_configurations_closure_bytes_range" CHECK ("workshop_configurations"."closure_bytes" between 1 and 1048576),
	CONSTRAINT "workshop_configurations_updated_after_created" CHECK ("workshop_configurations"."updated_at" >= "workshop_configurations"."created_at")
);
--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_execution_schema";--> statement-breakpoint
DROP INDEX "workshop_package_releases_package_published_idx";--> statement-breakpoint
DROP INDEX "workshop_package_releases_catalog_idx";--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD COLUMN "security_revision" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_configurations" ADD CONSTRAINT "workshop_configurations_owner_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("owner_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_configurations_owner_updated_idx" ON "workshop_configurations" USING btree ("owner_profile_id","updated_at" DESC NULLS LAST,"configuration_id");--> statement-breakpoint
CREATE INDEX "workshop_packages_public_mod_publisher_idx" ON "workshop_packages" USING btree ("publisher_id","package_id") WHERE "workshop_packages"."type" = 'mod'
      and "workshop_packages"."deleted_at" is null
      and "workshop_packages"."first_published_at" is not null;--> statement-breakpoint
CREATE INDEX "workshop_package_releases_package_published_idx" ON "workshop_package_releases" USING btree ("package_record_id","published_at" DESC NULLS LAST,"release_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "workshop_package_releases_catalog_idx" ON "workshop_package_releases" USING btree ("published_at" DESC NULLS LAST,"package_id");--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD CONSTRAINT "workshop_publisher_profiles_security_revision_range" CHECK ("workshop_publisher_profiles"."security_revision" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_execution_schema" CHECK (((
      "workshop_release_publications"."execution_schema_version" is null
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '1'
      and "workshop_release_publications"."planned_release_id" is null
    ) or (
      "workshop_release_publications"."execution_schema_version" = 2
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '2'
      and "workshop_release_publications"."input_envelope" #>> '{data,configuration}' = 'configured'
      and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog}') = 'object'
      and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog,schemaVersion}')
        = 'number'
      and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog,data}') = 'object'
      and "workshop_release_publications"."input_envelope" #>> '{data,approvalCatalog,schemaVersion}' = '1'
      and "workshop_release_publications"."input_envelope" #>> '{data,approvalCatalogHash}' ~ '^[0-9a-f]{64}$'
      and "workshop_release_publications"."planned_release_id" is not null
      and "workshop_release_publications"."input_envelope" #>> '{data,plannedReleaseId}'
        = "workshop_release_publications"."planned_release_id"::text
    )) is true);
