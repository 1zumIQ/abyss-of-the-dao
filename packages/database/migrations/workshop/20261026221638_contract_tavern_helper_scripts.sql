-- Admit Tavern Helper script entries: new enum values, then atomic superset version gates; historical rows stay valid.
ALTER TYPE "public"."workshop_package_release_entry_kind" ADD VALUE 'script';--> statement-breakpoint
ALTER TYPE "public"."workshop_package_release_entry_order_group" ADD VALUE 'script';--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" DROP CONSTRAINT "workshop_authoring_draft_slices_value_envelope";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_content_envelope";--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" DROP CONSTRAINT "workshop_package_release_authoring_snapshots_envelope";--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" DROP CONSTRAINT "workshop_package_release_entries_order_shape";--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" DROP CONSTRAINT "workshop_package_release_entries_path";--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_hashes";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_execution_input";--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_source";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_result_shape";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_content_envelope";--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" ADD CONSTRAINT "workshop_authoring_draft_slices_value_envelope" CHECK ((
      (
    jsonb_typeof("workshop_authoring_draft_slices"."value_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_authoring_draft_slices"."value_envelope" ->> 'schemaVersion' in ('1', '2', '3')
    ) is true);--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_content_envelope" CHECK ((
      (
    jsonb_typeof("workshop_authoring_drafts"."content_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_authoring_drafts"."content_envelope" ->> 'schemaVersion' in ('1', '2', '3')
    ) is true);--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" ADD CONSTRAINT "workshop_package_release_authoring_snapshots_envelope" CHECK ((
        (
    jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope") = 'object'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" ->> 'schemaVersion' in ('1', '2', '3')
      ) is true);--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD CONSTRAINT "workshop_package_release_entries_order_shape" CHECK ("workshop_package_release_entries"."ordinal" >= 0
        and "workshop_package_release_entries"."byte_length" between 1 and 9007199254740991
        and "workshop_package_release_entries"."content_hash" ~ '^[0-9a-f]{64}$'
        and (
          ("workshop_package_release_entries"."kind" in ('worldbook', 'character') and "workshop_package_release_entries"."order_group" = 'worldbook')
          or ("workshop_package_release_entries"."kind" = 'regex' and "workshop_package_release_entries"."order_group" = 'regex')
          or ("workshop_package_release_entries"."kind"::text = 'script' and "workshop_package_release_entries"."order_group"::text = 'script')
        ));--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD CONSTRAINT "workshop_package_release_entries_path" CHECK ("workshop_package_release_entries"."archive_path" ~ '^(worldbooks|characters|regex|scripts)/entry_[0-9a-f-]+\.json$'
        and octet_length("workshop_package_release_entries"."archive_path") <= 240);--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_hashes" CHECK ("workshop_publication_builds"."generation" between 1 and 9007199254740991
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
      and "workshop_publication_builds"."build_envelope" ->> 'schemaVersion' in ('1', '2', '3', '4')
      and "workshop_publication_builds"."built_at" >= "workshop_publication_builds"."created_at");--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_execution_input" CHECK ((
      (
    jsonb_typeof("workshop_release_publications"."input_envelope") = 'object'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' in ('1', '2', '3')
      and "workshop_release_publications"."planned_release_id" is not null
    ) is true);--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_source" CHECK ((
    jsonb_typeof("workshop_registry_publication_requests"."source_envelope") = 'object'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' in ('1', '2', '3', '4')
        and "workshop_registry_publication_requests"."source_hash" ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_result_shape" CHECK (("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."report_envelope" is not null)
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
        and "workshop_validation_runs"."submission_candidate_envelope" ->> 'schemaVersion' in ('1', '2', '3')
      )));--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_content_envelope" CHECK ((
      (
    jsonb_typeof("workshop_validation_snapshots"."content_envelope") = 'object'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_validation_snapshots"."content_envelope" ->> 'schemaVersion' in ('1', '2', '3')
    ) is true);