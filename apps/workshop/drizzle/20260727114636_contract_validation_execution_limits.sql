ALTER TABLE "workshop_validation_runs" ALTER COLUMN "deadline_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_claim_shape";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_timestamp_shape";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" RENAME CONSTRAINT "workshop_validation_runs_claim_shape_v2" TO "workshop_validation_runs_claim_shape";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" RENAME CONSTRAINT "workshop_validation_runs_timestamp_shape_v2" TO "workshop_validation_runs_timestamp_shape";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_deadline_present_v2";--> statement-breakpoint
DROP TRIGGER "workshop_validation_runs_guard" ON "workshop_validation_runs";--> statement-breakpoint
CREATE TRIGGER "workshop_validation_runs_execution_guard"
BEFORE INSERT OR DELETE OR UPDATE ON "workshop_validation_runs"
FOR EACH ROW EXECUTE FUNCTION public.workshop_guard_validation_run_execution();--> statement-breakpoint
CREATE TRIGGER "workshop_validation_runs_evidence_insert_guard"
BEFORE INSERT ON "workshop_validation_runs"
FOR EACH ROW EXECUTE FUNCTION public.workshop_guard_validation_run();--> statement-breakpoint
CREATE TRIGGER "workshop_validation_runs_evidence_update_guard"
BEFORE UPDATE ON "workshop_validation_runs"
FOR EACH ROW
WHEN (NOT (OLD."status" = 'running' AND NEW."status" = 'running'))
EXECUTE FUNCTION public.workshop_guard_validation_run();--> statement-breakpoint
CREATE TRIGGER "workshop_validation_snapshots_quota_insert"
BEFORE INSERT ON "workshop_validation_snapshots"
FOR EACH ROW EXECUTE FUNCTION public.workshop_validate_snapshot_quota();--> statement-breakpoint
DROP TRIGGER "workshop_validation_snapshots_immutable" ON "workshop_validation_snapshots";--> statement-breakpoint
CREATE TRIGGER "workshop_validation_snapshots_delete_guard"
BEFORE DELETE ON "workshop_validation_snapshots"
FOR EACH ROW EXECUTE FUNCTION public.workshop_guard_validation_snapshot_delete();--> statement-breakpoint
CREATE TRIGGER "workshop_validation_snapshots_update_guard"
BEFORE UPDATE ON "workshop_validation_snapshots"
FOR EACH ROW EXECUTE FUNCTION public.workshop_guard_validation_snapshot();--> statement-breakpoint
DROP TRIGGER "workshop_validation_snapshot_private_images_guard"
ON "workshop_validation_snapshot_private_image_sources";--> statement-breakpoint
CREATE TRIGGER "workshop_validation_snapshot_private_images_insert_update_guard"
BEFORE INSERT OR UPDATE ON "workshop_validation_snapshot_private_image_sources"
FOR EACH ROW EXECUTE FUNCTION public.workshop_guard_snapshot_private_source();--> statement-breakpoint
CREATE TRIGGER "workshop_validation_snapshot_private_images_delete_guard"
BEFORE DELETE ON "workshop_validation_snapshot_private_image_sources"
FOR EACH ROW EXECUTE FUNCTION public.workshop_guard_snapshot_private_source_delete();
