ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_environment_path_unique";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_declared_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_declared_mime";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_reserved_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_attachment_shape";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_deadline";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_pathname";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_mime";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_normalizer_version";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_dimensions";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_byte_length";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_blur_data_url";--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" DROP CONSTRAINT "workshop_authoring_draft_slices_value_envelope";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_content_envelope";--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" DROP CONSTRAINT "workshop_package_release_authoring_snapshots_envelope";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_result_shape";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_content_envelope";--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" ADD CONSTRAINT "workshop_authoring_draft_slices_value_envelope" CHECK ((
      (
    jsonb_typeof("workshop_authoring_draft_slices"."value_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_authoring_draft_slices"."value_envelope" ->> 'schemaVersion' in ('1', '2', '3', '4')
    ) is true);--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_content_envelope" CHECK ((
      (
    jsonb_typeof("workshop_authoring_drafts"."content_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_drafts"."content_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_authoring_drafts"."content_envelope" ->> 'schemaVersion' in ('1', '2', '3', '4')
    ) is true);--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" ADD CONSTRAINT "workshop_package_release_authoring_snapshots_envelope" CHECK ((
        (
    jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope") = 'object'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_package_release_authoring_snapshots"."snapshot_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_package_release_authoring_snapshots"."snapshot_envelope" ->> 'schemaVersion' in ('1', '2', '3', '4')
      ) is true);--> statement-breakpoint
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
        and "workshop_validation_runs"."submission_candidate_envelope" ->> 'schemaVersion' in ('1', '2', '3', '4')
      )));--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_content_envelope" CHECK ((
      (
    jsonb_typeof("workshop_validation_snapshots"."content_envelope") = 'object'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_snapshots"."content_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_validation_snapshots"."content_envelope" ->> 'schemaVersion' in ('1', '2', '3', '4')
    ) is true);--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_deadline" CHECK (("workshop_image_upload_intents"."upload_deadline_at" = "workshop_image_upload_intents"."created_at" + interval '3 minutes'
        or ("workshop_image_upload_intents"."resource_kind" in ('regex_entry', 'script_entry')
          and ("workshop_image_upload_intents"."upload_deadline_at" = "workshop_image_upload_intents"."created_at" + interval '1 hour'
            or "workshop_image_upload_intents"."upload_deadline_at" = "workshop_image_upload_intents"."created_at" + interval '24 hours')))
      and ("workshop_image_upload_intents"."ready_at" is null
        or "workshop_image_upload_intents"."ready_at" < "workshop_image_upload_intents"."upload_deadline_at")
      and ("workshop_image_upload_intents"."attached_at" is null
        or "workshop_image_upload_intents"."attached_at" < "workshop_image_upload_intents"."upload_deadline_at"));