DO $migration$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM "workshop_validation_runs"
		WHERE "attempt_count" > 3
	) THEN
		RAISE EXCEPTION
			'Workshop validation execution history exceeds the supported retry limit'
			USING ERRCODE = '23514';
	END IF;
END;
$migration$;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_deadline_present_v2" CHECK ("deadline_at" IS NOT NULL) NOT VALID;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_claim_shape_v2" CHECK ("workshop_validation_runs"."claim_generation" >= 0 and "workshop_validation_runs"."attempt_count" >= 0
      and "workshop_validation_runs"."attempt_count" = "workshop_validation_runs"."claim_generation"
      and "workshop_validation_runs"."attempt_count" <= 3
      and (("workshop_validation_runs"."status" = 'queued') = ("workshop_validation_runs"."claim_token" is null))
      and (("workshop_validation_runs"."status" = 'queued') = ("workshop_validation_runs"."claim_acquired_at" is null))
      and (("workshop_validation_runs"."status" = 'queued') = ("workshop_validation_runs"."workflow_run_id" is null))
      and (("workshop_validation_runs"."status" = 'running') = ("workshop_validation_runs"."claim_expires_at" is not null))
      and ("workshop_validation_runs"."claim_expires_at" is null
        or (
          "workshop_validation_runs"."claim_expires_at" > "workshop_validation_runs"."claim_acquired_at"
          and "workshop_validation_runs"."claim_expires_at"
            <= "workshop_validation_runs"."claim_acquired_at" + interval '45 seconds'
        ))
      and ("workshop_validation_runs"."status" = 'queued' or (
        "workshop_validation_runs"."claim_generation" > 0 and "workshop_validation_runs"."attempt_count" > 0
      ))) NOT VALID;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_timestamp_shape_v2" CHECK ("workshop_validation_runs"."updated_at" >= "workshop_validation_runs"."created_at"
      and "workshop_validation_runs"."deadline_at" > "workshop_validation_runs"."created_at"
      and "workshop_validation_runs"."deadline_at"
        <= "workshop_validation_runs"."created_at" + interval '180 seconds'
      and (("workshop_validation_runs"."status" = 'queued') = ("workshop_validation_runs"."started_at" is null))
      and (("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."completed_at" is not null))
      and ("workshop_validation_runs"."started_at" is null or "workshop_validation_runs"."started_at" >= "workshop_validation_runs"."created_at")
      and ("workshop_validation_runs"."completed_at" is null or "workshop_validation_runs"."completed_at" >= "workshop_validation_runs"."started_at")) NOT VALID;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" VALIDATE CONSTRAINT "workshop_validation_runs_workflow_run_id";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" VALIDATE CONSTRAINT "workshop_validation_runs_deadline_present_v2";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" VALIDATE CONSTRAINT "workshop_validation_runs_claim_shape_v2";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" VALIDATE CONSTRAINT "workshop_validation_runs_timestamp_shape_v2";
