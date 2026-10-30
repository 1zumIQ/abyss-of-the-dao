CREATE TYPE "public"."workshop_script_review_evidence_kind" AS ENUM('not_shown', 'no_attempt', 'unavailable', 'attempt');--> statement-breakpoint
CREATE TYPE "public"."workshop_script_review_report_shown" AS ENUM('none', 'unavailable', 'present');--> statement-breakpoint
CREATE TABLE "workshop_script_review_decision_evidence" (
	"decision_id" uuid PRIMARY KEY NOT NULL,
	"submission_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"shown_kind" "workshop_script_review_evidence_kind" NOT NULL,
	"shown_attempt_id" uuid,
	"shown_status" "workshop_script_review_attempt_status",
	"shown_report" "workshop_script_review_report_shown",
	"at_decision_kind" "workshop_script_review_evidence_kind" NOT NULL,
	"at_decision_attempt_id" uuid,
	"at_decision_status" "workshop_script_review_attempt_status",
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_script_review_decision_evidence_id_v7" CHECK ("workshop_script_review_decision_evidence"."decision_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_script_review_decision_evidence_shown_shape" CHECK ((("workshop_script_review_decision_evidence"."shown_kind" = 'attempt') = ("workshop_script_review_decision_evidence"."shown_attempt_id" is not null)
      and ("workshop_script_review_decision_evidence"."shown_kind" = 'attempt') = ("workshop_script_review_decision_evidence"."shown_status" is not null)
      and ("workshop_script_review_decision_evidence"."shown_kind" = 'attempt') = ("workshop_script_review_decision_evidence"."shown_report" is not null)) is true),
	CONSTRAINT "workshop_script_review_decision_evidence_shown_report" CHECK (("workshop_script_review_decision_evidence"."shown_status" is null
      or ("workshop_script_review_decision_evidence"."shown_status" in ('pending', 'running') and "workshop_script_review_decision_evidence"."shown_report" = 'none')
      or ("workshop_script_review_decision_evidence"."shown_status" = 'completed' and "workshop_script_review_decision_evidence"."shown_report" in ('present', 'unavailable'))
      or "workshop_script_review_decision_evidence"."shown_status" = 'failed') is true),
	CONSTRAINT "workshop_script_review_decision_evidence_at_decision_shape" CHECK (("workshop_script_review_decision_evidence"."at_decision_kind" <> 'not_shown'
      and ("workshop_script_review_decision_evidence"."at_decision_kind" = 'attempt') = ("workshop_script_review_decision_evidence"."at_decision_attempt_id" is not null)
      and ("workshop_script_review_decision_evidence"."at_decision_kind" = 'attempt') = ("workshop_script_review_decision_evidence"."at_decision_status" is not null)) is true)
);
--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD COLUMN "initiated_by_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD COLUMN "bypassed_tool_stages" text[];--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD CONSTRAINT "workshop_script_review_attempts_attempt_submission_unique" UNIQUE("attempt_id","submission_id");--> statement-breakpoint
ALTER TABLE "workshop_script_review_decision_evidence" ADD CONSTRAINT "workshop_script_review_decision_evidence_decision_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."workshop_review_decisions"("decision_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_script_review_decision_evidence" ADD CONSTRAINT "workshop_script_review_decision_evidence_submission_fk" FOREIGN KEY ("submission_id","package_record_id") REFERENCES "public"."workshop_submissions"("submission_id","package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_script_review_decision_evidence" ADD CONSTRAINT "workshop_script_review_decision_evidence_shown_attempt_fk" FOREIGN KEY ("shown_attempt_id","submission_id") REFERENCES "public"."workshop_script_review_attempts"("attempt_id","submission_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_script_review_decision_evidence" ADD CONSTRAINT "workshop_script_review_decision_evidence_at_decision_fk" FOREIGN KEY ("at_decision_attempt_id","submission_id") REFERENCES "public"."workshop_script_review_attempts"("attempt_id","submission_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_script_review_decision_evidence_submission_unique" ON "workshop_script_review_decision_evidence" USING btree ("submission_id");--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD CONSTRAINT "workshop_script_review_attempts_initiator_fk" FOREIGN KEY ("initiated_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD CONSTRAINT "workshop_script_review_attempts_initiation_shape" CHECK ((("workshop_script_review_attempts"."reason" = 'initial'
        and "workshop_script_review_attempts"."initiated_by_profile_id" is null and "workshop_script_review_attempts"."bypassed_tool_stages" is null)
      or ("workshop_script_review_attempts"."reason" = 'retry'
        and ("workshop_script_review_attempts"."initiated_by_profile_id" is null) = ("workshop_script_review_attempts"."bypassed_tool_stages" is null))
    ) is true);--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD CONSTRAINT "workshop_script_review_attempts_bypassed_tool_stages" CHECK (("workshop_script_review_attempts"."bypassed_tool_stages" is null or (
      "workshop_script_review_attempts"."bypassed_tool_stages" <@ array['original_scan', 'deobfuscation', 'derived_scan']::text[]
      and cardinality("workshop_script_review_attempts"."bypassed_tool_stages") <= 3
    )) is true);--> statement-breakpoint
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
		IF cardinality(NEW.bypassed_tool_stages) <> (
			SELECT count(DISTINCT stage) FROM unnest(NEW.bypassed_tool_stages) AS stage
		) THEN
			RAISE EXCEPTION 'Workshop script review bypassed tool stages must be distinct'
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
		OR NEW.initiated_by_profile_id IS DISTINCT FROM OLD.initiated_by_profile_id
		OR NEW.bypassed_tool_stages IS DISTINCT FROM OLD.bypassed_tool_stages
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_script_review_decision_evidence()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	shown_attempt record;
	latest_attempt record;
	has_attempt boolean;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_submissions
			WHERE submission_id = OLD.submission_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop script review decision evidence is immutable history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop script review decision evidence is immutable history'
			USING ERRCODE = '23514';
	END IF;
	NEW.recorded_at := statement_timestamp();
	-- Retry admission locks the submission before inserting an attempt, so the
	-- latest attempt cannot change before this evidence commits.
	PERFORM 1 FROM workshop_submissions
	WHERE submission_id = NEW.submission_id
		AND package_record_id = NEW.package_record_id
	FOR SHARE;
	IF NOT EXISTS (
		SELECT 1 FROM workshop_review_decisions
		WHERE decision_id = NEW.decision_id
			AND submission_id = NEW.submission_id
			AND package_record_id = NEW.package_record_id
	) THEN
		RAISE EXCEPTION 'Workshop script review decision evidence must bind its review decision'
			USING ERRCODE = '23514';
	END IF;
	-- A shown status is reachable when the attempt held it at some time: every
	-- attempt starts pending, a started one ran, and settled statuses are final.
	-- Only a settled attempt with a saved report showed one.
	IF NEW.shown_kind = 'attempt' THEN
		SELECT status, started_at, report_pathname INTO shown_attempt
		FROM workshop_script_review_attempts
		WHERE attempt_id = NEW.shown_attempt_id
			AND submission_id = NEW.submission_id;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop script review shown analysis is unreachable'
				USING ERRCODE = '23514';
		END IF;
		IF NOT (NEW.shown_status = 'pending'
				OR (NEW.shown_status = 'running' AND shown_attempt.started_at IS NOT NULL)
				OR (NEW.shown_status IN ('completed', 'failed')
					AND NEW.shown_status = shown_attempt.status))
			OR (NEW.shown_report = 'none') IS DISTINCT FROM (
				NEW.shown_status IN ('pending', 'running')
				OR shown_attempt.report_pathname IS NULL) THEN
			RAISE EXCEPTION 'Workshop script review shown analysis is unreachable'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF NEW.at_decision_kind IN ('no_attempt', 'attempt') THEN
		SELECT attempt_id, status, started_at INTO latest_attempt
		FROM workshop_script_review_attempts
		WHERE submission_id = NEW.submission_id
		ORDER BY created_at DESC, attempt_id DESC
		LIMIT 1;
		has_attempt := FOUND;
		IF (NEW.at_decision_kind = 'no_attempt' AND has_attempt)
			OR (NEW.at_decision_kind = 'attempt' AND NOT has_attempt) THEN
			RAISE EXCEPTION 'Workshop script review decision evidence must record the latest attempt'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.at_decision_kind = 'attempt' AND (
			latest_attempt.attempt_id IS DISTINCT FROM NEW.at_decision_attempt_id
			OR NOT (NEW.at_decision_status = 'pending'
				OR (NEW.at_decision_status = 'running' AND latest_attempt.started_at IS NOT NULL)
				OR (NEW.at_decision_status IN ('completed', 'failed')
					AND NEW.at_decision_status = latest_attempt.status))
		) THEN
			RAISE EXCEPTION 'Workshop script review decision evidence must record the latest attempt'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_script_review_decision_evidence_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_script_review_decision_evidence FOR EACH ROW EXECUTE FUNCTION workshop_guard_script_review_decision_evidence();
