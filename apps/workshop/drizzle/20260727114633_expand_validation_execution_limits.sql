CREATE TABLE "workshop_validation_admission_windows" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_validation_admission_windows_count" CHECK ("workshop_validation_admission_windows"."accepted_count" between 0 and 12),
	CONSTRAINT "workshop_validation_admission_windows_timestamps" CHECK ("workshop_validation_admission_windows"."updated_at" >= "workshop_validation_admission_windows"."window_started_at")
);
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD COLUMN "workflow_run_id" text;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD COLUMN "deadline_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ALTER COLUMN "deadline_at" SET DEFAULT now() + interval '180 seconds';--> statement-breakpoint
ALTER TABLE "workshop_validation_admission_windows" ADD CONSTRAINT "workshop_validation_admission_windows_profile_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_validation_runs_profile_status_created_idx" ON "workshop_validation_runs" USING btree ("created_by_profile_id","status","created_at");--> statement-breakpoint
CREATE INDEX "workshop_validation_snapshots_profile_created_idx" ON "workshop_validation_snapshots" USING btree ("created_by_profile_id","created_at");--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_workflow_run_id" CHECK ("workshop_validation_runs"."workflow_run_id" is null or (
      char_length("workshop_validation_runs"."workflow_run_id") between 1 and 512
      and "workshop_validation_runs"."workflow_run_id" = btrim("workshop_validation_runs"."workflow_run_id")
    )) NOT VALID;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validation_snapshot_is_prunable(
	target_snapshot_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO pg_catalog, public, pg_temp
AS $function$
	SELECT EXISTS (
		SELECT 1
		FROM workshop_validation_snapshots AS snapshot
		JOIN workshop_authoring_drafts AS draft
			ON draft.draft_id = snapshot.draft_id
			AND draft.work_item_id = snapshot.work_item_id
		JOIN workshop_package_version_workflows AS workflow
			ON workflow.work_item_id = snapshot.work_item_id
			AND workflow.package_record_id = snapshot.package_record_id
		WHERE snapshot.snapshot_id = target_snapshot_id
			AND draft.frozen_at IS NULL
			AND workflow.status = 'draft'
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_submissions AS submission
				WHERE submission.snapshot_id = snapshot.snapshot_id
			)
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_validation_runs AS run
				WHERE run.snapshot_id = snapshot.snapshot_id
					AND run.status IN ('queued', 'running')
			)
	);
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_admission_window()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.accepted_count <> 0
			OR NEW.updated_at IS DISTINCT FROM NEW.window_started_at THEN
			RAISE EXCEPTION 'Workshop validation admission windows must start empty'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_publisher_profiles AS profile
				WHERE profile.profile_id = OLD.profile_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop validation admission windows are account-owned'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.profile_id IS DISTINCT FROM OLD.profile_id
		OR NEW.updated_at IS DISTINCT FROM statement_timestamp() THEN
		RAISE EXCEPTION 'Workshop validation admission window identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.window_started_at
			<= statement_timestamp() - interval '300 seconds' THEN
		IF NEW.window_started_at IS DISTINCT FROM statement_timestamp()
			OR NEW.accepted_count <> 1 THEN
			RAISE EXCEPTION 'Workshop validation admission rollover is invalid'
				USING ERRCODE = '23514';
		END IF;
	ELSIF NEW.window_started_at IS DISTINCT FROM OLD.window_started_at
		OR NEW.accepted_count <> OLD.accepted_count + 1
		OR NEW.accepted_count > 12 THEN
		RAISE EXCEPTION 'Workshop validation admission increment is invalid'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_snapshot_quota()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	retained_count integer;
	retained_bytes bigint;
BEGIN
	PERFORM 1
	FROM workshop_publisher_profiles AS profile
	WHERE profile.profile_id = NEW.created_by_profile_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop validation snapshot owner is missing'
			USING ERRCODE = '23503';
	END IF;
	SELECT count(*)::integer, coalesce(sum(snapshot.payload_bytes), 0)::bigint
	INTO retained_count, retained_bytes
	FROM workshop_validation_snapshots AS snapshot
	WHERE snapshot.created_by_profile_id = NEW.created_by_profile_id;
	IF NEW.payload_bytes > 16777216
		OR retained_count >= 32
		OR retained_bytes + NEW.payload_bytes > 268435456 THEN
		RAISE EXCEPTION 'Workshop validation snapshot retention quota exceeded'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_run_execution()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	active_count integer;
BEGIN
	IF TG_OP = 'INSERT' THEN
		PERFORM 1
		FROM workshop_publisher_profiles AS profile
		WHERE profile.profile_id = NEW.created_by_profile_id
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop validation run owner is missing'
				USING ERRCODE = '23503';
		END IF;
		SELECT count(*)::integer
		INTO active_count
		FROM workshop_validation_runs AS run
		WHERE run.created_by_profile_id = NEW.created_by_profile_id
			AND run.status IN ('queued', 'running');
		IF active_count >= 2 THEN
			RAISE EXCEPTION 'Workshop validation active-run quota exceeded'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND (
				NOT EXISTS (
					SELECT 1
					FROM workshop_packages AS package
					WHERE package.package_record_id = OLD.package_record_id
				)
				OR NOT EXISTS (
					SELECT 1
					FROM workshop_validation_snapshots AS snapshot
					WHERE snapshot.snapshot_id = OLD.snapshot_id
				)
				OR workshop_validation_snapshot_is_prunable(OLD.snapshot_id)
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop validation run history is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.validation_run_id IS DISTINCT FROM OLD.validation_run_id
		OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
		OR NEW.draft_id IS DISTINCT FROM OLD.draft_id
		OR NEW.revision IS DISTINCT FROM OLD.revision
		OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
		OR NEW.ruleset_version IS DISTINCT FROM OLD.ruleset_version
		OR NEW.ruleset_manifest_hash IS DISTINCT FROM OLD.ruleset_manifest_hash
		OR NEW.created_by_profile_id IS DISTINCT FROM OLD.created_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.deadline_at IS DISTINCT FROM OLD.deadline_at
		OR NEW.started_at IS DISTINCT FROM coalesce(OLD.started_at, NEW.started_at)
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop validation run identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status IN ('completed', 'failed') THEN
		RAISE EXCEPTION 'Terminal Workshop validation runs are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'queued' AND NEW.status = 'running' THEN
		IF NEW.workflow_run_id IS NULL THEN
			RAISE EXCEPTION 'Workshop validation run requires its Workflow owner'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.report_envelope IS NOT NULL
			OR NEW.completed_at IS NOT NULL
			OR NEW.submission_candidate_envelope IS NOT NULL
			OR NEW.submission_content_hash IS NOT NULL
			OR NEW.submission_payload_bytes IS NOT NULL
			OR NEW.updated_at IS DISTINCT FROM statement_timestamp() THEN
			RAISE EXCEPTION 'Running Workshop validation runs cannot have a result'
				USING ERRCODE = '23514';
		END IF;
		IF OLD.claim_expires_at <= statement_timestamp()
			AND NEW.claim_token IS DISTINCT FROM OLD.claim_token
			AND NEW.workflow_run_id IS NOT NULL
			AND NEW.claim_acquired_at IS NOT DISTINCT FROM statement_timestamp()
			AND NEW.claim_expires_at
				IS NOT DISTINCT FROM statement_timestamp() + interval '45 seconds'
			AND (
				(
					OLD.attempt_count < 3
					AND NEW.claim_generation = OLD.claim_generation + 1
					AND NEW.attempt_count = OLD.attempt_count + 1
				)
				OR (
					OLD.attempt_count = 3
					AND NEW.claim_generation = OLD.claim_generation
					AND NEW.attempt_count = OLD.attempt_count
				)
			) THEN
			RETURN NEW;
		END IF;
		IF NEW.workflow_run_id IS NOT DISTINCT FROM OLD.workflow_run_id
			AND NEW.claim_token IS NOT DISTINCT FROM OLD.claim_token
			AND NEW.claim_generation = OLD.claim_generation
			AND NEW.attempt_count = OLD.attempt_count
			AND OLD.claim_expires_at > statement_timestamp()
			AND NEW.claim_acquired_at IS NOT DISTINCT FROM OLD.claim_acquired_at
			AND NEW.claim_expires_at IS NOT DISTINCT FROM statement_timestamp() THEN
			RETURN NEW;
		END IF;
		IF NEW.workflow_run_id IS NOT DISTINCT FROM OLD.workflow_run_id
			AND NEW.claim_token IS NOT DISTINCT FROM OLD.claim_token
			AND NEW.claim_generation = OLD.claim_generation
			AND NEW.attempt_count = OLD.attempt_count
			AND OLD.claim_expires_at > statement_timestamp()
			AND NEW.claim_acquired_at IS NOT DISTINCT FROM statement_timestamp()
			AND NEW.claim_expires_at
				IS NOT DISTINCT FROM statement_timestamp() + interval '45 seconds'
			AND NEW.claim_expires_at > OLD.claim_expires_at THEN
			RETURN NEW;
		END IF;
		RAISE EXCEPTION 'Workshop validation run claim fence is invalid'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'running' AND NEW.status IN ('completed', 'failed') THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id THEN
			RAISE EXCEPTION 'Workshop validation finalization lost its Workflow fence'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop validation run state transition'
		USING ERRCODE = '23514';
END;
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_snapshot_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF (
		pg_trigger_depth() > 1
		AND NOT EXISTS (
			SELECT 1
			FROM workshop_packages AS package
			WHERE package.package_record_id = OLD.package_record_id
		)
	) OR workshop_validation_snapshot_is_prunable(OLD.snapshot_id) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop validation snapshots are immutable'
		USING ERRCODE = '23514';
END;
$function$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_snapshot_private_source_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF pg_trigger_depth() > 1
		AND (
			NOT EXISTS (
				SELECT 1
				FROM workshop_packages AS package
				WHERE package.package_record_id = OLD.package_record_id
			)
			OR NOT EXISTS (
				SELECT 1
				FROM workshop_validation_snapshots AS snapshot
				WHERE snapshot.snapshot_id = OLD.snapshot_id
			)
			OR workshop_validation_snapshot_is_prunable(OLD.snapshot_id)
		) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop validation snapshot sources are immutable'
		USING ERRCODE = '23514';
END;
$function$;--> statement-breakpoint
CREATE TRIGGER "workshop_validation_admission_windows_guard"
BEFORE INSERT OR DELETE OR UPDATE ON "workshop_validation_admission_windows"
FOR EACH ROW EXECUTE FUNCTION public.workshop_guard_validation_admission_window();
