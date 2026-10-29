ALTER TABLE "workshop_script_review_attempts" ADD COLUMN "workflow_run_id" text;--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD COLUMN "dispatch_attempt_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD COLUMN "dispatch_lease_token" uuid;--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD COLUMN "dispatch_lease_expires_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_script_review_attempts_workflow_run_unique" ON "workshop_script_review_attempts" USING btree ("workflow_run_id") WHERE "workshop_script_review_attempts"."workflow_run_id" is not null;--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD CONSTRAINT "workshop_script_review_attempts_dispatch_shape" CHECK (("workshop_script_review_attempts"."dispatch_attempt_count" >= 0
      and ("workshop_script_review_attempts"."dispatch_lease_token" is null) = ("workshop_script_review_attempts"."dispatch_lease_expires_at" is null)
      and ("workshop_script_review_attempts"."dispatch_lease_token" is null or "workshop_script_review_attempts"."dispatch_lease_token"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      and ("workshop_script_review_attempts"."workflow_run_id" is null or (
        char_length("workshop_script_review_attempts"."workflow_run_id") between 1 and 512
        and "workshop_script_review_attempts"."workflow_run_id" = btrim("workshop_script_review_attempts"."workflow_run_id")
      ))
      and ("workshop_script_review_attempts"."dispatch_lease_token" is null
        or ("workshop_script_review_attempts"."status" = 'pending' and "workshop_script_review_attempts"."workflow_run_id" is null))) is true);--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_script_review_attempt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_submissions
			WHERE submission_id = OLD.submission_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop script review attempts are immutable history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending' THEN
			RAISE EXCEPTION 'Workshop script review attempts start pending'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.workflow_run_id IS NOT NULL
			OR NEW.dispatch_attempt_count <> 0
			OR NEW.dispatch_lease_token IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop script review attempts start undispatched'
				USING ERRCODE = '23514';
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM workshop_submission_lineage
			WHERE submission_id = NEW.submission_id
				AND snapshot_hash = NEW.snapshot_hash
		) THEN
			RAISE EXCEPTION 'Workshop script review attempt must bind its submitted snapshot'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.reason = 'retry' AND (
			NOT EXISTS (
				SELECT 1 FROM workshop_script_review_attempts
				WHERE submission_id = NEW.submission_id AND status = 'failed'
			)
			OR EXISTS (
				SELECT 1 FROM workshop_script_review_attempts
				WHERE submission_id = NEW.submission_id AND status = 'completed'
			)
		) THEN
			RAISE EXCEPTION 'Workshop script review attempt reason does not match its history'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	NEW.updated_at := database_now;
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.review_configuration_id IS DISTINCT FROM OLD.review_configuration_id
		OR NEW.agent_bypass_threshold IS DISTINCT FROM OLD.agent_bypass_threshold
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop script review attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	-- A registered Workflow run is permanent, it is registered only before the
	-- attempt settles, and only dispatch claims count dispatches.
	IF (OLD.workflow_run_id IS NOT NULL
			AND NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id)
		OR (NEW.status IN ('completed', 'failed')
			AND NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id)
		OR (NEW.dispatch_attempt_count <> OLD.dispatch_attempt_count
			AND NOT (OLD.status = 'pending' AND NEW.status = 'pending')) THEN
		RAISE EXCEPTION 'Workshop script review dispatch history is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'pending' THEN
		IF NEW.dispatch_lease_token IS NOT NULL THEN
			-- A claim takes one fresh 30-second lease after any earlier lease expired.
			IF NEW.dispatch_lease_token IS NOT DISTINCT FROM OLD.dispatch_lease_token
				OR NEW.workflow_run_id IS NOT NULL
				OR NEW.dispatch_attempt_count <> OLD.dispatch_attempt_count + 1
				OR OLD.dispatch_lease_expires_at > database_now
				OR NEW.dispatch_lease_expires_at IS DISTINCT FROM database_now + interval '30 seconds' THEN
				RAISE EXCEPTION 'Workshop script review dispatch lease is invalid'
					USING ERRCODE = '23514';
			END IF;
		ELSIF NEW.dispatch_attempt_count <> OLD.dispatch_attempt_count
			OR (NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id AND (
				OLD.dispatch_lease_token IS NULL
				OR OLD.dispatch_lease_expires_at <= database_now
			)) THEN
			-- Only the live lease holder acknowledges the run it started.
			RAISE EXCEPTION 'Workshop script review dispatch acknowledgement is invalid'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		NEW.dispatch_lease_token := NULL;
		NEW.dispatch_lease_expires_at := NULL;
		NEW.started_at := database_now;
		RETURN NEW;
	END IF;
	IF (OLD.status = 'running' AND NEW.status IN ('completed', 'failed'))
		OR (OLD.status = 'pending' AND NEW.status = 'failed') THEN
		NEW.dispatch_lease_token := NULL;
		NEW.dispatch_lease_expires_at := NULL;
		NEW.started_at := OLD.started_at;
		NEW.settled_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop script review attempt state transition'
		USING ERRCODE = '23514';
END;
$function$;
