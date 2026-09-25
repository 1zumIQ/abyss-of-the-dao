DROP VIEW "public"."workshop_validation_run_lineage";
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts"
  ADD COLUMN "recovery_attempt_count" integer NOT NULL DEFAULT 0,
  ADD COLUMN "recovery_claimed_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts"
  ADD CONSTRAINT "workshop_publication_attempts_recovery_shape"
  CHECK (
    "recovery_attempt_count" BETWEEN 0 AND 3
    AND ("recovery_attempt_count" = 0) = ("recovery_claimed_at" IS NULL)
  );
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs"
  ADD COLUMN "recovery_attempt_count" integer NOT NULL DEFAULT 0,
  ADD COLUMN "recovery_observed_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "workshop_validation_runs"
  ADD CONSTRAINT "workshop_validation_runs_recovery_shape"
  CHECK (
    "recovery_attempt_count" BETWEEN 0 AND 3
    AND ("recovery_attempt_count" = 0 OR "recovery_observed_at" IS NOT NULL)
  );

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_publication_attempt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_release_publications
			WHERE release_publication_id = OLD.release_publication_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop publication attempts are immutable history'
			USING ERRCODE = '23514';
	END IF;
	SELECT status, lease_generation INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR SHARE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop publication attempt requires its publication'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.workflow_run_id IS NOT NULL
			OR NEW.generation IS NOT NULL
			OR (NEW.reason = 'initial' AND publication_row.status IS DISTINCT FROM 'pending')
			OR (NEW.reason = 'manual_retry' AND publication_row.status NOT IN ('pending', 'failed'))
			OR (NEW.reason = 'manual_retry' AND NOT EXISTS (
				SELECT 1 FROM workshop_publication_attempts
				WHERE release_publication_id = NEW.release_publication_id
					AND status = 'failed'
			)) THEN
			RAISE EXCEPTION 'Workshop publication attempt reason does not match its history'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	NEW.updated_at := database_now;
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.initiated_by_profile_id IS DISTINCT FROM OLD.initiated_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.dispatch_attempt_count < OLD.dispatch_attempt_count
		OR (OLD.dispatch_acknowledged_at IS NOT NULL
			AND NEW.dispatch_acknowledged_at IS DISTINCT FROM OLD.dispatch_acknowledged_at)
		OR NEW.dispatch_updated_at < OLD.dispatch_updated_at THEN
		RAISE EXCEPTION 'Workshop publication attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'pending' THEN
		IF (
			to_jsonb(NEW) - ARRAY[
				'workflow_run_id', 'dispatch_attempt_count', 'next_dispatch_at',
				'dispatch_lease_token', 'dispatch_lease_expires_at',
				'dispatch_failure_envelope', 'dispatch_failure_hash',
				'dispatch_acknowledged_at', 'dispatch_updated_at', 'updated_at'
			]::text[]
		) IS DISTINCT FROM (
			to_jsonb(OLD) - ARRAY[
				'workflow_run_id', 'dispatch_attempt_count', 'next_dispatch_at',
				'dispatch_lease_token', 'dispatch_lease_expires_at',
				'dispatch_failure_envelope', 'dispatch_failure_hash',
				'dispatch_acknowledged_at', 'dispatch_updated_at', 'updated_at'
			]::text[]
		) OR (
			OLD.workflow_run_id IS NOT NULL
			AND NEW.workflow_run_id IS NOT NULL
			AND NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
		) THEN
			RAISE EXCEPTION 'Pending Workshop publication execution facts are immutable'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.dispatch_lease_token IS NOT NULL AND (
			NEW.workflow_run_id IS NOT NULL
			OR NEW.dispatch_attempt_count <> OLD.dispatch_attempt_count + 1
			OR (OLD.dispatch_lease_expires_at IS NOT NULL
				AND OLD.dispatch_lease_expires_at > database_now)
		) THEN
			RAISE EXCEPTION 'Workshop publication dispatch lease is invalid'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		IF NEW.workflow_run_id IS NULL
			OR NEW.dispatch_acknowledged_at IS NULL
			OR NEW.generation IS DISTINCT FROM publication_row.lease_generation + 1
			OR (OLD.workflow_run_id IS NOT NULL
				AND NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id) THEN
			RAISE EXCEPTION 'Workshop attempt claim lost its Workflow fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.lease_acquired_at := database_now;
		NEW.lease_renewed_at := database_now;
		NEW.lease_expires_at := database_now + interval '10 minutes';
		NEW.started_at := database_now;
		NEW.finished_at := NULL;
		RETURN NEW;
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'failed' THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS NOT NULL
			OR NEW.failure_envelope IS NULL
			OR NEW.next_dispatch_at IS NOT NULL
			OR NEW.dispatch_lease_token IS NOT NULL THEN
			RAISE EXCEPTION 'Unclaimed Workshop attempt failure must preserve its fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.lease_acquired_at := NULL;
		NEW.lease_renewed_at := NULL;
		NEW.lease_expires_at := NULL;
		NEW.started_at := NULL;
		NEW.finished_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.status = 'running' AND NEW.status = 'running'
		AND OLD.lease_expires_at <= database_now
		AND NEW.recovery_attempt_count = OLD.recovery_attempt_count + 1
		AND NEW.recovery_attempt_count <= 3
		AND NEW.recovery_claimed_at = date_trunc('milliseconds', database_now)
		AND (OLD.recovery_claimed_at IS NULL
			OR OLD.recovery_claimed_at <= database_now - interval '5 minutes')
		AND (to_jsonb(NEW) - ARRAY[
			'recovery_attempt_count', 'recovery_claimed_at', 'updated_at'
		]::text[]) IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY[
			'recovery_attempt_count', 'recovery_claimed_at', 'updated_at'
		]::text[]) THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS DISTINCT FROM OLD.generation
			OR NEW.lease_acquired_at IS DISTINCT FROM OLD.lease_acquired_at
			OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
			RAISE EXCEPTION 'Workshop attempt lease renewal cannot change its fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.lease_acquired_at := OLD.lease_acquired_at;
		NEW.lease_renewed_at := database_now;
		NEW.lease_expires_at := database_now + interval '10 minutes';
		NEW.started_at := OLD.started_at;
		NEW.finished_at := NULL;
		RETURN NEW;
	END IF;
	IF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR NEW.generation IS DISTINCT FROM OLD.generation
			OR (NEW.status = 'succeeded' AND OLD.lease_expires_at <= database_now)
			OR (NEW.status = 'failed'
				AND NEW.failure_envelope #>> '{data,code}'
					IS DISTINCT FROM 'PUBLICATION_EXECUTION_LEASE_EXPIRED'
				AND OLD.lease_expires_at <= database_now) THEN
			RAISE EXCEPTION 'Workshop attempt completion cannot change its frozen fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.lease_acquired_at := OLD.lease_acquired_at;
		NEW.lease_renewed_at := OLD.lease_renewed_at;
		NEW.lease_expires_at := OLD.lease_expires_at;
		NEW.started_at := OLD.started_at;
		IF NEW.status = 'succeeded' THEN
			IF NOT EXISTS (
				SELECT 1 FROM workshop_package_releases
				WHERE release_publication_id = NEW.release_publication_id
			) THEN
				RAISE EXCEPTION 'Workshop successful attempt requires its PackageRelease'
					USING ERRCODE = '23514';
			END IF;
			NEW.finished_at := database_now;
		ELSE
			NEW.finished_at := database_now;
		END IF;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop publication attempt state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_run_execution()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	active_count integer;
	reclaims_stale_ack boolean;
	acknowledges_redrive boolean;
	terminalizes_dispatch boolean;
BEGIN
	IF TG_OP = 'INSERT' THEN
		PERFORM 1 FROM workshop_publisher_profiles
		WHERE profile_id = NEW.created_by_profile_id
		FOR UPDATE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop validation run owner is missing'
				USING ERRCODE = '23503';
		END IF;
		SELECT count(*)::integer INTO active_count
		FROM workshop_validation_runs
		WHERE created_by_profile_id = NEW.created_by_profile_id
			AND status IN ('queued', 'running');
		IF active_count >= 2 THEN
			RAISE EXCEPTION 'Workshop validation active-run quota exceeded'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF TG_OP = 'DELETE' THEN
		IF (
			NOT EXISTS (
				SELECT 1 FROM workshop_validation_snapshots
				WHERE snapshot_id = OLD.snapshot_id
			)
			OR workshop_validation_snapshot_is_prunable(OLD.snapshot_id)
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop validation run history is immutable'
			USING ERRCODE = '23514';
	END IF;
	reclaims_stale_ack :=
		OLD.status = 'queued'
		AND NEW.status = 'queued'
		AND OLD.workflow_run_id IS NOT NULL
		AND NEW.workflow_run_id IS NOT DISTINCT FROM OLD.workflow_run_id
		AND OLD.dispatch_acknowledged_at IS NOT NULL
		AND NEW.dispatch_acknowledged_at IS NOT DISTINCT FROM OLD.dispatch_acknowledged_at
		AND (OLD.dispatch_acknowledged_at
				<= statement_timestamp() - interval '30 seconds'
			OR OLD.deadline_at <= statement_timestamp())
		AND NEW.dispatch_attempt_count = OLD.dispatch_attempt_count + 1
		AND NEW.dispatch_lease_token IS NOT NULL
		AND NEW.dispatch_lease_expires_at
			= statement_timestamp() + interval '30 seconds'
		AND (OLD.dispatch_lease_expires_at IS NULL
			OR OLD.dispatch_lease_expires_at <= statement_timestamp())
		AND NEW.dispatch_updated_at = statement_timestamp()
		AND NEW.updated_at = statement_timestamp();
	acknowledges_redrive :=
		OLD.status = 'queued'
		AND NEW.status = 'queued'
		AND OLD.workflow_run_id IS NOT NULL
		AND NEW.workflow_run_id IS NOT NULL
		AND OLD.dispatch_acknowledged_at IS NOT NULL
		AND OLD.dispatch_lease_token IS NOT NULL
		AND OLD.dispatch_lease_expires_at > statement_timestamp()
		AND NEW.dispatch_attempt_count = OLD.dispatch_attempt_count
		AND NEW.dispatch_lease_token IS NULL
		AND NEW.dispatch_lease_expires_at IS NULL
		AND NEW.dispatch_acknowledged_at = statement_timestamp()
		AND NEW.dispatch_updated_at = statement_timestamp()
		AND NEW.updated_at = statement_timestamp();
	terminalizes_dispatch :=
		OLD.status = 'queued'
		AND NEW.status = 'failed'
		AND OLD.dispatch_lease_token IS NOT NULL
		AND OLD.dispatch_lease_expires_at > statement_timestamp()
		AND OLD.deadline_at <= statement_timestamp()
		AND NEW.workflow_run_id IS NULL
		AND NEW.dispatch_acknowledged_at IS NULL;
	IF NEW.dispatch_attempt_count < OLD.dispatch_attempt_count
		OR (OLD.dispatch_acknowledged_at IS NOT NULL
			AND NEW.dispatch_acknowledged_at IS DISTINCT FROM OLD.dispatch_acknowledged_at
			AND NOT acknowledges_redrive
			AND NOT terminalizes_dispatch)
		OR NEW.dispatch_updated_at < OLD.dispatch_updated_at THEN
		RAISE EXCEPTION 'Workshop validation dispatch history is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'queued' AND NEW.status = 'queued' THEN
		IF OLD.workflow_run_id IS NOT NULL
			AND NEW.workflow_run_id IS NOT NULL
			AND NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			AND NOT acknowledges_redrive THEN
			RAISE EXCEPTION 'Workshop validation dispatch acknowledgement is fenced'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.dispatch_lease_token IS NOT NULL AND (
			(NEW.workflow_run_id IS NOT NULL AND NOT reclaims_stale_ack)
			OR NEW.dispatch_lease_token IS NOT DISTINCT FROM OLD.dispatch_lease_token
			OR NEW.dispatch_attempt_count <> OLD.dispatch_attempt_count + 1
			OR (OLD.dispatch_lease_expires_at IS NOT NULL
				AND OLD.dispatch_lease_expires_at > statement_timestamp())
		) THEN
			RAISE EXCEPTION 'Workshop validation dispatch lease is invalid'
				USING ERRCODE = '23514';
		END IF;
		IF OLD.workflow_run_id IS NOT NULL AND NEW.workflow_run_id IS NULL
			AND NEW.dispatch_acknowledged_at IS DISTINCT FROM OLD.dispatch_acknowledged_at THEN
			RAISE EXCEPTION 'Workshop validation reconciliation must preserve first acknowledgement'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status = 'running' AND NEW.status = 'running'
		AND OLD.deadline_at <= statement_timestamp()
		AND OLD.claim_expires_at <= statement_timestamp()
		AND OLD.recovery_observed_at IS DISTINCT FROM NEW.recovery_observed_at
		AND NEW.recovery_observed_at = date_trunc('milliseconds', statement_timestamp())
		AND (OLD.recovery_observed_at IS NULL
			OR OLD.recovery_observed_at <= statement_timestamp() - interval '5 minutes')
		AND (
			(NEW.recovery_attempt_count = OLD.recovery_attempt_count + 1
				AND NEW.recovery_attempt_count <= 3)
			OR NEW.recovery_attempt_count = OLD.recovery_attempt_count
		)
		AND NEW.updated_at = statement_timestamp()
		AND (to_jsonb(NEW) - ARRAY[
			'recovery_attempt_count', 'recovery_observed_at', 'updated_at'
		]::text[]) IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY[
			'recovery_attempt_count', 'recovery_observed_at', 'updated_at'
		]::text[]) THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF (
			to_jsonb(NEW) - ARRAY[
				'claim_token', 'claim_generation', 'attempt_count',
				'claim_acquired_at', 'claim_expires_at', 'updated_at'
			]::text[]
		) IS DISTINCT FROM (
			to_jsonb(OLD) - ARRAY[
				'claim_token', 'claim_generation', 'attempt_count',
				'claim_acquired_at', 'claim_expires_at', 'updated_at'
			]::text[]
		) THEN
			RAISE EXCEPTION 'Running Workshop validation evidence is immutable'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.claim_token IS NOT DISTINCT FROM OLD.claim_token
			AND NEW.workflow_run_id IS NOT DISTINCT FROM OLD.workflow_run_id
			AND NEW.claim_generation = OLD.claim_generation
			AND NEW.attempt_count = OLD.attempt_count
			AND (
				(NEW.claim_acquired_at = statement_timestamp()
					AND NEW.claim_expires_at = statement_timestamp() + interval '45 seconds'
					AND NEW.claim_expires_at > OLD.claim_expires_at)
				OR (NEW.claim_acquired_at IS NOT DISTINCT FROM OLD.claim_acquired_at
					AND NEW.claim_expires_at = statement_timestamp())
			) THEN
			RETURN NEW;
		END IF;
		IF OLD.claim_expires_at <= statement_timestamp()
			AND NEW.claim_token IS DISTINCT FROM OLD.claim_token
			AND NEW.workflow_run_id IS NOT DISTINCT FROM OLD.workflow_run_id
			AND (
				(NEW.claim_generation = OLD.claim_generation + 1
					AND NEW.attempt_count = OLD.attempt_count + 1)
				OR (OLD.attempt_count >= 3
					AND NEW.claim_generation = OLD.claim_generation
					AND NEW.attempt_count = OLD.attempt_count)
			)
			AND NEW.claim_acquired_at = statement_timestamp()
			AND NEW.claim_expires_at = statement_timestamp() + interval '45 seconds'
			AND NEW.started_at IS NOT DISTINCT FROM OLD.started_at THEN
			RETURN NEW;
		END IF;
		RAISE EXCEPTION 'Workshop validation run claim fence is invalid'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;

--> statement-breakpoint
CREATE VIEW "public"."workshop_validation_run_lineage" AS (select "workshop_validation_runs"."validation_run_id", "workshop_validation_runs"."snapshot_id", "workshop_validation_runs"."ruleset_version", "workshop_validation_runs"."status", "workshop_validation_runs"."workflow_run_id", "workshop_validation_runs"."dispatch_attempt_count", "workshop_validation_runs"."dispatch_lease_token", "workshop_validation_runs"."dispatch_lease_expires_at", "workshop_validation_runs"."dispatch_acknowledged_at", "workshop_validation_runs"."dispatch_updated_at", "workshop_validation_runs"."claim_token", "workshop_validation_runs"."claim_generation", "workshop_validation_runs"."attempt_count", "workshop_validation_runs"."claim_acquired_at", "workshop_validation_runs"."claim_expires_at", "workshop_validation_runs"."recovery_attempt_count", "workshop_validation_runs"."recovery_observed_at", "workshop_validation_runs"."report_envelope", "workshop_validation_runs"."report_hash", "workshop_validation_runs"."error_count", "workshop_validation_runs"."warning_count", "workshop_validation_runs"."info_count", "workshop_validation_runs"."submission_candidate_envelope", "workshop_validation_runs"."submission_content_hash", "workshop_validation_runs"."submission_payload_bytes", "workshop_validation_runs"."created_by_profile_id", "workshop_validation_runs"."created_at", "workshop_validation_runs"."deadline_at", "workshop_validation_runs"."started_at", "workshop_validation_runs"."completed_at", "workshop_validation_runs"."updated_at", "workshop_validation_snapshots"."package_record_id", "workshop_validation_snapshots"."work_item_id", "workshop_validation_snapshots"."draft_id", "workshop_validation_snapshots"."revision", "workshop_validation_snapshots"."snapshot_hash" as "validation_snapshot_hash" from "workshop_validation_runs" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id");
