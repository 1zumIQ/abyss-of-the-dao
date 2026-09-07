ALTER TABLE "workshop_authoring_draft_slices" DROP CONSTRAINT "workshop_authoring_draft_slices_address";
--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" DROP CONSTRAINT "workshop_authoring_draft_slices_value_envelope";
--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_content_envelope";
--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" DROP CONSTRAINT "workshop_package_release_authoring_snapshots_envelope";
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_hashes";
--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" DROP CONSTRAINT "workshop_registry_objects_kind_shape";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_source";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_result_shape";
--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_content_envelope";
--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" RENAME CONSTRAINT "workshop_authoring_draft_slices_address_v2" TO "workshop_authoring_draft_slices_address";
--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" RENAME CONSTRAINT "workshop_authoring_draft_slices_value_envelope_v2" TO "workshop_authoring_draft_slices_value_envelope";
--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" RENAME CONSTRAINT "workshop_authoring_drafts_content_envelope_v2" TO "workshop_authoring_drafts_content_envelope";
--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" RENAME CONSTRAINT "workshop_package_release_authoring_snapshots_envelope_v2" TO "workshop_package_release_authoring_snapshots_envelope";
--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" RENAME CONSTRAINT "workshop_publication_builds_hashes_v2" TO "workshop_publication_builds_hashes";
--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" RENAME CONSTRAINT "workshop_registry_objects_kind_shape_v2" TO "workshop_registry_objects_kind_shape";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" RENAME CONSTRAINT "workshop_registry_requests_source_v2" TO "workshop_registry_requests_source";
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" RENAME CONSTRAINT "workshop_validation_runs_result_shape_v2" TO "workshop_validation_runs_result_shape";
--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" RENAME CONSTRAINT "workshop_validation_snapshots_content_envelope_v2" TO "workshop_validation_snapshots_content_envelope";
