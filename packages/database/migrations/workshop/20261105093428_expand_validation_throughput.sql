-- Remove the per-profile active-run cap while preserving execution fences and history guards.
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_run_execution()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	reclaims_stale_ack boolean;
	acknowledges_redrive boolean;
	terminalizes_dispatch boolean;
BEGIN
	IF TG_OP = 'INSERT' THEN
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
