ALTER TABLE "workshop_registry_snapshots" VALIDATE CONSTRAINT "workshop_registry_snapshots_opening_directory_fk";
--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" VALIDATE CONSTRAINT "workshop_authoring_draft_slices_address_v2";
--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" VALIDATE CONSTRAINT "workshop_authoring_draft_slices_value_envelope_v2";
--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" VALIDATE CONSTRAINT "workshop_authoring_drafts_content_envelope_v2";
--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" VALIDATE CONSTRAINT "workshop_package_release_authoring_snapshots_envelope_v2";
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" VALIDATE CONSTRAINT "workshop_publication_builds_hashes_v2";
--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" VALIDATE CONSTRAINT "workshop_registry_objects_kind_shape_v2";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" VALIDATE CONSTRAINT "workshop_registry_requests_source_v2";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" VALIDATE CONSTRAINT "workshop_validation_runs_result_shape_v2";
--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" VALIDATE CONSTRAINT "workshop_validation_snapshots_content_envelope_v2";
