ALTER TABLE "workshop_validation_runs" DISABLE TRIGGER "workshop_validation_runs_guard";--> statement-breakpoint
UPDATE "workshop_validation_runs"
SET
	"workflow_run_id" = CASE
		WHEN "status" <> 'queued' AND "workflow_run_id" IS NULL
			THEN 'legacy:' || "validation_run_id"::text
		ELSE "workflow_run_id"
	END,
	"deadline_at" = coalesce(
		"deadline_at",
		"created_at" + interval '180 seconds'
	)
WHERE "deadline_at" IS NULL
	OR ("status" <> 'queued' AND "workflow_run_id" IS NULL);--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ENABLE TRIGGER "workshop_validation_runs_guard";--> statement-breakpoint
DO $migration$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM "workshop_validation_runs"
		WHERE "deadline_at" IS NULL
			OR ("status" <> 'queued' AND "workflow_run_id" IS NULL)
			OR ("status" = 'queued' AND "workflow_run_id" IS NOT NULL)
	) THEN
		RAISE EXCEPTION
			'Workshop validation execution backfill could not establish owner and deadline compatibility'
			USING ERRCODE = '23514';
	END IF;
END;
$migration$;
