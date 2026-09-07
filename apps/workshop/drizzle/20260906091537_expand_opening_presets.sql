ALTER TYPE "public"."workshop_registry_object_kind" ADD VALUE 'opening_directory';
--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD COLUMN "opening_directory_object_id" uuid;
--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" ADD CONSTRAINT "workshop_registry_objects_id_environment_unique" UNIQUE("object_id","environment");
--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_opening_directory_fk" FOREIGN KEY ("opening_directory_object_id","environment") REFERENCES "public"."workshop_registry_objects"("object_id","environment") ON DELETE restrict ON UPDATE no action NOT VALID;
--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" ADD CONSTRAINT "workshop_authoring_draft_slices_address_v2" CHECK ((
      "workshop_authoring_draft_slices"."kind" in ('basic', 'relations', 'readme', 'ordering', 'assets', 'opening_presets')
      and "workshop_authoring_draft_slices"."item_key" = ''
    ) or (
      "workshop_authoring_draft_slices"."kind" = 'entry'
      and "workshop_authoring_draft_slices"."item_key" ~ '^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    ) or (
      "workshop_authoring_draft_slices"."kind" = 'style'
      and "workshop_authoring_draft_slices"."item_key" ~ '^assets/[a-z][a-z0-9_-]*\.css$'
    )) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" ADD CONSTRAINT "workshop_authoring_draft_slices_value_envelope_v2" CHECK ((
      (
    jsonb_typeof("workshop_authoring_draft_slices"."value_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_authoring_draft_slices"."value_envelope" ->> 'schemaVersion' in ('1', '2')
    ) is true) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_content_envelope_v2" CHECK ((
      (
    jsonb_typeof("workshop_authoring_drafts"."content_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_authoring_drafts"."content_envelope" ->> 'schemaVersion' in ('1', '2')
    ) is true) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" ADD CONSTRAINT "workshop_package_release_authoring_snapshots_envelope_v2" CHECK ((
        (
    jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope") = 'object'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" ->> 'schemaVersion' in ('1', '2')
      ) is true) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_hashes_v2" CHECK ("workshop_publication_builds"."generation" between 1 and 9007199254740991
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
      and "workshop_publication_builds"."build_envelope" ->> 'schemaVersion' in ('1', '2')
      and "workshop_publication_builds"."built_at" >= "workshop_publication_builds"."created_at") NOT VALID;
--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" ADD CONSTRAINT "workshop_registry_objects_kind_shape_v2" CHECK ((
        "workshop_registry_objects"."kind" = 'index'
        and "workshop_registry_objects"."release_publication_id" is null
        and "workshop_registry_objects"."planned_release_id" is null
        and "workshop_registry_objects"."pathname" = 'workshop-static/registry/v1/indexes/'
          || "workshop_registry_objects"."canonical_sha256" || '.json'
      ) or (
        "workshop_registry_objects"."kind"::text = 'opening_directory'
        and "workshop_registry_objects"."release_publication_id" is null
        and "workshop_registry_objects"."planned_release_id" is null
        and "workshop_registry_objects"."pathname" = 'workshop-static/registry/v1/opening-directories/'
          || "workshop_registry_objects"."canonical_sha256" || '.json'
        and "workshop_registry_objects"."content_encoding" is null
        and "workshop_registry_objects"."canonical_sha256" = "workshop_registry_objects"."representation_sha256"
        and "workshop_registry_objects"."canonical_byte_length" = "workshop_registry_objects"."representation_byte_length"
      ) or (
        "workshop_registry_objects"."kind" = 'release_document'
        and "workshop_registry_objects"."release_publication_id" is not null
        and "workshop_registry_objects"."planned_release_id" is not null
        and "workshop_registry_objects"."pathname" ~ '^packages/[0-9a-f-]+/releases/[^/]+/release-document\.json$'
      )) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_source_v2" CHECK ((
    jsonb_typeof("workshop_registry_publication_requests"."source_envelope") = 'object'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' in ('1', '2')
        and "workshop_registry_publication_requests"."source_hash" ~ '^[0-9a-f]{64}$') NOT VALID;
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_result_shape_v2" CHECK (("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."report_envelope" is not null)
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
        and "workshop_validation_runs"."report_envelope" ->> 'schemaVersion' = '1'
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
        and "workshop_validation_runs"."submission_candidate_envelope" ->> 'schemaVersion' in ('1', '2')
      ))) NOT VALID;
--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_content_envelope_v2" CHECK ((
      (
    jsonb_typeof("workshop_validation_snapshots"."content_envelope") = 'object'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_validation_snapshots"."content_envelope" ->> 'schemaVersion' in ('1', '2')
    ) is true) NOT VALID;
