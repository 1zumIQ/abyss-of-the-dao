CREATE TYPE "public"."workshop_validation_run_status" AS ENUM('queued', 'running', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."workshop_validation_severity" AS ENUM('error', 'warning', 'info');--> statement-breakpoint
CREATE TABLE "workshop_submission_private_image_references" (
	"submission_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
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
	"draft_id" uuid NOT NULL,
	"revision" bigint NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"snapshot_hash" text NOT NULL,
	"validation_run_id" uuid NOT NULL,
	"ruleset_version" text NOT NULL,
	"ruleset_manifest_hash" text NOT NULL,
	"report_hash" text NOT NULL,
	"content_envelope" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"payload_bytes" bigint NOT NULL,
	"version" text NOT NULL,
	"submitted_by_profile_id" uuid NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_submissions_work_item_unique" UNIQUE("work_item_id"),
	CONSTRAINT "workshop_submissions_run_unique" UNIQUE("validation_run_id"),
	CONSTRAINT "workshop_submissions_package_submission_unique" UNIQUE("package_record_id","submission_id"),
	CONSTRAINT "workshop_submissions_package_submission_snapshot_unique" UNIQUE("package_record_id","submission_id","snapshot_id"),
	CONSTRAINT "workshop_submissions_review_identity_unique" UNIQUE("submission_id","package_record_id","snapshot_hash","package_id","version"),
	CONSTRAINT "workshop_submissions_review_lineage_unique" UNIQUE("submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","validation_run_id","ruleset_version","ruleset_manifest_hash","report_hash","package_id","version"),
	CONSTRAINT "workshop_submissions_lineage_unique" UNIQUE("submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","content_hash","package_id","version","report_hash"),
	CONSTRAINT "workshop_submissions_id_v7" CHECK ("workshop_submissions"."submission_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_submissions_revision" CHECK ("workshop_submissions"."revision" >= 0),
	CONSTRAINT "workshop_submissions_snapshot_hash_format" CHECK ("workshop_submissions"."snapshot_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_submissions_binding_hashes_format" CHECK ("workshop_submissions"."ruleset_manifest_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_submissions"."report_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_submissions"."content_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_submissions_content_envelope" CHECK (
    (
    jsonb_typeof("workshop_submissions"."content_envelope") = 'object'
    and jsonb_typeof("workshop_submissions"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_submissions"."content_envelope" -> 'data') = 'object'
    ) is true
  ),
	CONSTRAINT "workshop_submissions_payload_bytes" CHECK ("workshop_submissions"."payload_bytes" > 0),
	CONSTRAINT "workshop_submissions_version_format" CHECK ("workshop_submissions"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$')
);
--> statement-breakpoint
CREATE TABLE "workshop_validation_rules" (
	"rule_id" text NOT NULL,
	"rule_version" text NOT NULL,
	"definition_hash" text NOT NULL,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_validation_rules_pk" PRIMARY KEY("rule_id","rule_version"),
	CONSTRAINT "workshop_validation_rules_identity" CHECK (char_length("workshop_validation_rules"."rule_id") between 1 and 128
      and "workshop_validation_rules"."rule_id" ~ '^[a-z][a-z0-9]*([._-][a-z0-9]+)*$'
      and char_length("workshop_validation_rules"."rule_version") between 1 and 64
      and "workshop_validation_rules"."rule_version" ~ '^[a-z0-9][a-z0-9._-]*$'),
	CONSTRAINT "workshop_validation_rules_definition_hash_format" CHECK ("workshop_validation_rules"."definition_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "workshop_validation_ruleset_rules" (
	"ruleset_version" text NOT NULL,
	"ordinal" integer NOT NULL,
	"rule_id" text NOT NULL,
	"rule_version" text NOT NULL,
	"severity" "workshop_validation_severity" NOT NULL,
	"target" text NOT NULL,
	CONSTRAINT "workshop_validation_ruleset_rules_pk" PRIMARY KEY("ruleset_version","ordinal"),
	CONSTRAINT "workshop_validation_ruleset_rules_identity_unique" UNIQUE("ruleset_version","rule_id"),
	CONSTRAINT "workshop_validation_ruleset_rules_ordinal" CHECK ("workshop_validation_ruleset_rules"."ordinal" >= 0),
	CONSTRAINT "workshop_validation_ruleset_rules_identity" CHECK (char_length("workshop_validation_ruleset_rules"."rule_id") between 1 and 128
        and "workshop_validation_ruleset_rules"."rule_id" ~ '^[a-z][a-z0-9]*([._-][a-z0-9]+)*$'
        and char_length("workshop_validation_ruleset_rules"."rule_version") between 1 and 64
        and "workshop_validation_ruleset_rules"."rule_version" ~ '^[a-z0-9][a-z0-9._-]*$'
        and char_length("workshop_validation_ruleset_rules"."target") between 1 and 128
        and "workshop_validation_ruleset_rules"."target" = btrim("workshop_validation_ruleset_rules"."target")),
	CONSTRAINT "workshop_validation_ruleset_rules_target" CHECK ("workshop_validation_ruleset_rules"."target" in (
        'snapshot', 'package', 'version', 'entries',
        'relations', 'resources', 'archive'
      ))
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
	"package_record_id" uuid NOT NULL,
	"work_item_id" uuid NOT NULL,
	"draft_id" uuid NOT NULL,
	"revision" bigint NOT NULL,
	"snapshot_hash" text NOT NULL,
	"ruleset_version" text NOT NULL,
	"ruleset_manifest_hash" text NOT NULL,
	"status" "workshop_validation_run_status" DEFAULT 'queued' NOT NULL,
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
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_validation_runs_lineage_unique" UNIQUE("validation_run_id","snapshot_id","package_record_id","work_item_id","draft_id","revision","snapshot_hash","ruleset_version","ruleset_manifest_hash","report_hash"),
	CONSTRAINT "workshop_validation_runs_submission_candidate_unique" UNIQUE("validation_run_id","snapshot_id","package_record_id","work_item_id","draft_id","revision","snapshot_hash","ruleset_version","ruleset_manifest_hash","report_hash","submission_content_hash"),
	CONSTRAINT "workshop_validation_runs_id_v7" CHECK ("workshop_validation_runs"."validation_run_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_validation_runs_claim_token_v7" CHECK ("workshop_validation_runs"."claim_token" is null or "workshop_validation_runs"."claim_token"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_validation_runs_revision" CHECK ("workshop_validation_runs"."revision" >= 0),
	CONSTRAINT "workshop_validation_runs_snapshot_hash_format" CHECK ("workshop_validation_runs"."snapshot_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_validation_runs_ruleset_hash_format" CHECK ("workshop_validation_runs"."ruleset_manifest_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_validation_runs_claim_shape" CHECK ("workshop_validation_runs"."claim_generation" >= 0 and "workshop_validation_runs"."attempt_count" >= 0
      and "workshop_validation_runs"."attempt_count" = "workshop_validation_runs"."claim_generation"
      and (("workshop_validation_runs"."status" = 'queued') = ("workshop_validation_runs"."claim_token" is null))
      and (("workshop_validation_runs"."status" = 'queued') = ("workshop_validation_runs"."claim_acquired_at" is null))
      and (("workshop_validation_runs"."status" = 'running') = ("workshop_validation_runs"."claim_expires_at" is not null))
      and ("workshop_validation_runs"."claim_expires_at" is null
        or (
          "workshop_validation_runs"."claim_expires_at" > "workshop_validation_runs"."claim_acquired_at"
          and "workshop_validation_runs"."claim_expires_at"
            <= "workshop_validation_runs"."claim_acquired_at" + interval '45 seconds'
        ))
      and ("workshop_validation_runs"."status" = 'queued' or (
        "workshop_validation_runs"."claim_generation" > 0 and "workshop_validation_runs"."attempt_count" > 0
      ))),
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

    (jsonb_typeof("workshop_validation_runs"."report_envelope") = 'object'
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
        or "workshop_validation_runs"."submission_payload_bytes" > 0)
      and ("workshop_validation_runs"."submission_candidate_envelope" is null or (

    (jsonb_typeof("workshop_validation_runs"."submission_candidate_envelope") = 'object'
    and jsonb_typeof("workshop_validation_runs"."submission_candidate_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_runs"."submission_candidate_envelope" -> 'data') = 'object'
    ) is true
      ))),
	CONSTRAINT "workshop_validation_runs_timestamp_shape" CHECK ("workshop_validation_runs"."updated_at" >= "workshop_validation_runs"."created_at"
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
	CONSTRAINT "workshop_validation_snapshots_revision" CHECK ("workshop_validation_snapshots"."revision" >= 0),
	CONSTRAINT "workshop_validation_snapshots_source_hash_format" CHECK ("workshop_validation_snapshots"."source_draft_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_validation_snapshots_hash_format" CHECK ("workshop_validation_snapshots"."snapshot_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_validation_snapshots_content_envelope" CHECK (
    (
    jsonb_typeof("workshop_validation_snapshots"."content_envelope") = 'object'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'data') = 'object'
    ) is true
  ),
	CONSTRAINT "workshop_validation_snapshots_frozen_evidence" CHECK ((
      "workshop_validation_snapshots"."content_envelope" ->> 'schemaVersion' = '1'
      and ("workshop_validation_snapshots"."content_envelope" #>> '{data,catalogHash}') ~ '^[0-9a-f]{64}$'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,trustedCatalog}') = 'object'
      and "workshop_validation_snapshots"."content_envelope" #>> '{data,trustedCatalog,schemaVersion}' = '1'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,trustedCatalog,data}') = 'object'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,assetSources}') = 'object'
    ) is true),
	CONSTRAINT "workshop_validation_snapshots_payload_bytes" CHECK ("workshop_validation_snapshots"."payload_bytes" > 0)
);
--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" ADD CONSTRAINT "workshop_package_audit_events_details_envelope_fail_closed" CHECK ((
    jsonb_typeof("workshop_package_audit_events"."details_envelope") = 'object'
    and jsonb_typeof("workshop_package_audit_events"."details_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_audit_events"."details_envelope" -> 'data') = 'object'
  ) is true) NOT VALID;--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" VALIDATE CONSTRAINT "workshop_package_audit_events_details_envelope_fail_closed";--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" DROP CONSTRAINT "workshop_package_audit_events_details_envelope";--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" RENAME CONSTRAINT "workshop_package_audit_events_details_envelope_fail_closed" TO "workshop_package_audit_events_details_envelope";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_content_envelope_fail_closed" CHECK ((
    jsonb_typeof("workshop_authoring_drafts"."content_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'data') = 'object'
  ) is true) NOT VALID;--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" VALIDATE CONSTRAINT "workshop_authoring_drafts_content_envelope_fail_closed";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_content_envelope";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" RENAME CONSTRAINT "workshop_authoring_drafts_content_envelope_fail_closed" TO "workshop_authoring_drafts_content_envelope";--> statement-breakpoint
ALTER TABLE "workshop_security_audit_events" ADD CONSTRAINT "workshop_security_audit_events_details_envelope_fail_closed" CHECK ((
    jsonb_typeof("workshop_security_audit_events"."details_envelope") = 'object'
    and jsonb_typeof("workshop_security_audit_events"."details_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_security_audit_events"."details_envelope" -> 'data') = 'object'
  ) is true) NOT VALID;--> statement-breakpoint
ALTER TABLE "workshop_security_audit_events" VALIDATE CONSTRAINT "workshop_security_audit_events_details_envelope_fail_closed";--> statement-breakpoint
ALTER TABLE "workshop_security_audit_events" DROP CONSTRAINT "workshop_security_audit_events_details_envelope";--> statement-breakpoint
ALTER TABLE "workshop_security_audit_events" RENAME CONSTRAINT "workshop_security_audit_events_details_envelope_fail_closed" TO "workshop_security_audit_events_details_envelope";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_reference_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD COLUMN "mutable_reference_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
UPDATE "workshop_private_image_objects"
SET "mutable_reference_count" = "reference_count";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_draft_work_item_unique" UNIQUE("draft_id","work_item_id");--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_package_work_item_unique" UNIQUE("package_record_id","work_item_id");--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_package_object_blob_unique" UNIQUE("package_record_id","private_object_id","blob_id");--> statement-breakpoint
ALTER TABLE "workshop_packages" ADD CONSTRAINT "workshop_packages_record_package_id_unique" UNIQUE("package_record_id","package_id");--> statement-breakpoint
ALTER TABLE "workshop_submission_private_image_references" ADD CONSTRAINT "workshop_submission_private_images_submission_fk" FOREIGN KEY ("package_record_id","submission_id","snapshot_id") REFERENCES "public"."workshop_submissions"("package_record_id","submission_id","snapshot_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_private_image_references" ADD CONSTRAINT "workshop_submission_private_images_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_private_image_references" ADD CONSTRAINT "workshop_submission_private_images_asset_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_private_image_references" ADD CONSTRAINT "workshop_submission_private_images_snapshot_source_fk" FOREIGN KEY ("snapshot_id","package_record_id","asset_id","private_object_id","blob_id") REFERENCES "public"."workshop_validation_snapshot_private_image_sources"("snapshot_id","package_record_id","asset_id","private_object_id","blob_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_private_image_references" ADD CONSTRAINT "workshop_submission_private_images_object_fk" FOREIGN KEY ("package_record_id","private_object_id","blob_id") REFERENCES "public"."workshop_private_image_objects"("package_record_id","private_object_id","blob_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_package_fk" FOREIGN KEY ("package_record_id","package_id") REFERENCES "public"."workshop_packages"("package_record_id","package_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_workflow_fk" FOREIGN KEY ("package_record_id","work_item_id") REFERENCES "public"."workshop_package_version_workflows"("package_record_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_snapshot_fk" FOREIGN KEY ("snapshot_id","package_record_id","work_item_id","draft_id","revision","snapshot_hash") REFERENCES "public"."workshop_validation_snapshots"("snapshot_id","package_record_id","work_item_id","draft_id","revision","snapshot_hash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_run_fk" FOREIGN KEY ("validation_run_id","snapshot_id","package_record_id","work_item_id","draft_id","revision","snapshot_hash","ruleset_version","ruleset_manifest_hash","report_hash","content_hash") REFERENCES "public"."workshop_validation_runs"("validation_run_id","snapshot_id","package_record_id","work_item_id","draft_id","revision","snapshot_hash","ruleset_version","ruleset_manifest_hash","report_hash","submission_content_hash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_actor_fk" FOREIGN KEY ("submitted_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_ruleset_rules" ADD CONSTRAINT "workshop_validation_ruleset_rules_ruleset_fk" FOREIGN KEY ("ruleset_version") REFERENCES "public"."workshop_validation_rulesets"("ruleset_version") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_ruleset_rules" ADD CONSTRAINT "workshop_validation_ruleset_rules_rule_fk" FOREIGN KEY ("rule_id","rule_version") REFERENCES "public"."workshop_validation_rules"("rule_id","rule_version") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_snapshot_fk" FOREIGN KEY ("snapshot_id","package_record_id","work_item_id","draft_id","revision","snapshot_hash") REFERENCES "public"."workshop_validation_snapshots"("snapshot_id","package_record_id","work_item_id","draft_id","revision","snapshot_hash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_ruleset_fk" FOREIGN KEY ("ruleset_version","ruleset_manifest_hash") REFERENCES "public"."workshop_validation_rulesets"("ruleset_version","manifest_hash") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_actor_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_private_image_sources" ADD CONSTRAINT "workshop_validation_snapshot_private_images_snapshot_fk" FOREIGN KEY ("snapshot_id","package_record_id") REFERENCES "public"."workshop_validation_snapshots"("snapshot_id","package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_private_image_sources" ADD CONSTRAINT "workshop_validation_snapshot_private_images_asset_fk" FOREIGN KEY ("package_record_id","asset_id") REFERENCES "public"."workshop_package_asset_identities"("package_record_id","asset_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_private_image_sources" ADD CONSTRAINT "workshop_validation_snapshot_private_images_object_fk" FOREIGN KEY ("package_record_id","private_object_id","blob_id") REFERENCES "public"."workshop_private_image_objects"("package_record_id","private_object_id","blob_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_workflow_fk" FOREIGN KEY ("package_record_id","work_item_id") REFERENCES "public"."workshop_package_version_workflows"("package_record_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_draft_fk" FOREIGN KEY ("draft_id","work_item_id") REFERENCES "public"."workshop_authoring_drafts"("draft_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_actor_fk" FOREIGN KEY ("created_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_submission_private_images_object_idx" ON "workshop_submission_private_image_references" USING btree ("private_object_id");--> statement-breakpoint
CREATE INDEX "workshop_submission_private_images_package_idx" ON "workshop_submission_private_image_references" USING btree ("package_record_id");--> statement-breakpoint
CREATE INDEX "workshop_submissions_package_submitted_idx" ON "workshop_submissions" USING btree ("package_record_id","submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_validation_runs_reusable_unique" ON "workshop_validation_runs" USING btree ("draft_id","revision","snapshot_hash","ruleset_version") WHERE "workshop_validation_runs"."status" in ('queued', 'running', 'completed');--> statement-breakpoint
CREATE INDEX "workshop_validation_runs_draft_created_idx" ON "workshop_validation_runs" USING btree ("draft_id","created_at");--> statement-breakpoint
CREATE INDEX "workshop_validation_runs_claim_expiry_idx" ON "workshop_validation_runs" USING btree ("claim_expires_at") WHERE "workshop_validation_runs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "workshop_validation_snapshot_private_images_object_idx" ON "workshop_validation_snapshot_private_image_sources" USING btree ("private_object_id");--> statement-breakpoint
CREATE INDEX "workshop_validation_snapshots_package_created_idx" ON "workshop_validation_snapshots" USING btree ("package_record_id","created_at");--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_release_lineage_closed" CHECK ("workshop_package_version_workflows"."base_release_id" is null);--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_revision_lineage_closed" CHECK ("workshop_package_version_workflows"."revised_from_submission_id" is null);--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_reference_shape" CHECK ("workshop_private_image_objects"."reference_count" >= 0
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
      and ("workshop_private_image_objects"."mutable_reference_count" = 0 or "workshop_private_image_objects"."quota_released_at" is null)
      and ("workshop_private_image_objects"."reference_count" = 0
        or "workshop_private_image_objects"."mutable_reference_count" > 0
        or "workshop_private_image_objects"."quota_released_at" is not null));
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_validation_rule"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'Workshop validation rule identities are immutable'
		USING ERRCODE = '23514';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_validation_rules_immutable"
BEFORE UPDATE OR DELETE ON "workshop_validation_rules"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_validation_rule"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_ruleset_member"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_validation_ruleset_rules_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_validation_ruleset_rules"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_ruleset_member"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_validation_ruleset"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
			AND NEW.descriptor_envelope - ARRAY['schemaVersion', 'data'] = '{}'::jsonb
			AND NEW.descriptor_envelope -> 'schemaVersion' = '1'::jsonb
			AND jsonb_typeof(NEW.descriptor_envelope -> 'data') = 'object'
			AND (NEW.descriptor_envelope -> 'data')
				?& ARRAY['rulesetVersion', 'manifestHash', 'rules']
			AND (NEW.descriptor_envelope -> 'data')
				- ARRAY['rulesetVersion', 'manifestHash', 'rules'] = '{}'::jsonb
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_validation_rulesets_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_validation_rulesets"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_validation_ruleset"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_snapshot_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	draft_row record;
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
	IF draft_row.base_release_id IS NOT NULL
		OR NEW.content_envelope #> '{data,baseRelease}' IS DISTINCT FROM 'null'::jsonb
		OR EXISTS (
			SELECT 1
			FROM jsonb_each(NEW.content_envelope #> '{data,assetSources}') AS source(asset_id, value)
			WHERE source.value ->> 'kind' IS DISTINCT FROM 'draft_private'
		) THEN
		RAISE EXCEPTION 'Inherited release validation is unavailable until release facts exist'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM jsonb_each(draft_row.content_envelope #> '{data,assets}')
			AS draft_asset(asset_id, value)
		FULL JOIN jsonb_each(NEW.content_envelope #> '{data,assetSources}')
			AS source(asset_id, value)
			USING (asset_id)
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
			OR source.value ->> 'privateObjectId'
				IS DISTINCT FROM draft_asset.value #>> '{source,privateObjectId}'
	) THEN
		RAISE EXCEPTION 'Workshop validation snapshot asset sources do not exactly cover its Draft'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_validation_snapshots_validate_insert"
BEFORE INSERT ON "workshop_validation_snapshots"
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_snapshot_insert"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_validation_snapshot"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_validation_snapshots_immutable"
BEFORE UPDATE OR DELETE ON "workshop_validation_snapshots"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_validation_snapshot"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_snapshot_private_source"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_validation_snapshot_private_images_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_validation_snapshot_private_image_sources"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_snapshot_private_source"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_snapshot_sources_complete"() RETURNS trigger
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
		WHERE source.value ->> 'kind' IS DISTINCT FROM 'draft_private'
			OR projected.snapshot_id IS NULL
	) OR EXISTS (
		SELECT 1
		FROM workshop_validation_snapshot_private_image_sources AS projected
		WHERE projected.snapshot_id = target_snapshot_id
			AND target_content #> ARRAY[
				'data', 'assetSources', 'asset_' || projected.asset_id::text
			] IS NULL
	) THEN
		RAISE EXCEPTION 'Workshop validation snapshot source projection is incomplete'
			USING ERRCODE = '23514';
	END IF;
	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_validation_snapshots_sources_complete"
AFTER INSERT ON "workshop_validation_snapshots"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_snapshot_sources_complete"();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_validation_snapshot_private_images_complete"
AFTER INSERT OR DELETE ON "workshop_validation_snapshot_private_image_sources"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_snapshot_sources_complete"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_validation_run"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_validation_runs_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_validation_runs"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_validation_run"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_work_item_transition"() RETURNS trigger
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
	IF NEW.status = 'published' THEN
		RAISE EXCEPTION 'Workshop publication is unavailable until release facts exist'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_package_version_workflows_guard_update"
BEFORE UPDATE ON "workshop_package_version_workflows"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_work_item_transition"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_work_item_submission"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_package_version_workflows_submission_commit"
AFTER INSERT OR UPDATE OF status ON "workshop_package_version_workflows"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_work_item_submission"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_private_image_object_update"() RETURNS trigger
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_sync_private_image_reference_count"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE FUNCTION "workshop_sync_submission_private_image_reference"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_submission_private_images_sync_count"
AFTER INSERT OR DELETE ON "workshop_submission_private_image_references"
FOR EACH ROW EXECUTE FUNCTION "workshop_sync_submission_private_image_reference"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_submission_private_reference"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_submission_private_images_immutable"
BEFORE UPDATE OR DELETE ON "workshop_submission_private_image_references"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_submission_private_reference"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_submission"() RETURNS trigger
LANGUAGE plpgsql AS $$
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
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_submissions_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_submissions"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_submission"();
--> statement-breakpoint
CREATE FUNCTION "workshop_validate_submission_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	draft_row record;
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
	IF NOT FOUND
		OR draft_row.revision <> NEW.revision
		OR draft_row.content_hash <> (
			SELECT source_draft_hash
			FROM workshop_validation_snapshots
			WHERE snapshot_id = NEW.snapshot_id
		)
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
		WHERE asset.value #>> '{source,kind}' IS DISTINCT FROM 'draft_private'
			OR reference.submission_id IS NULL
	) OR EXISTS (
		SELECT 1
		FROM workshop_submission_private_image_references AS reference
		WHERE reference.submission_id = NEW.submission_id
			AND NEW.content_envelope #> ARRAY[
				'data', 'assets', 'asset_' || reference.asset_id::text
			] IS NULL
	) THEN
		RAISE EXCEPTION 'Workshop submission private image retention is incomplete'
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
CREATE CONSTRAINT TRIGGER "workshop_submissions_validate_commit"
AFTER INSERT ON "workshop_submissions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_submission_commit"();
