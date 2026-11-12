-- Maintenance release: drain Publication and Registry writers and stop the old Workshop runtime before applying.
DO $contract$
BEGIN
	IF EXISTS (
		SELECT 1 FROM workshop_registry_snapshots snapshot
		JOIN workshop_registry_objects object
			ON (object.object_id, object.environment) = (snapshot.index_object_id, snapshot.environment)
		WHERE object.kind <> 'index'
	) THEN
		RAISE EXCEPTION 'Workshop Registry snapshot history references a non-Index object';
	END IF;
END;
$contract$;
--> statement-breakpoint
CREATE OR REPLACE VIEW "public"."workshop_registry_head_projection" AS (select "workshop_registry_heads"."trust_domain", "workshop_registry_heads"."snapshot_id", "workshop_registry_heads"."revision", "workshop_registry_heads"."updated_at", "workshop_registry_snapshots"."environment", "workshop_registry_snapshots"."generation", "workshop_registry_objects"."pathname" as "index_pathname", "workshop_registry_objects"."canonical_sha256" as "index_sha256", "workshop_registry_snapshots"."descriptor_hash", "workshop_registry_snapshots"."published_pointer_etag" from "workshop_registry_heads" inner join "workshop_registry_snapshots" on "workshop_registry_snapshots"."snapshot_id" = "workshop_registry_heads"."snapshot_id" inner join "workshop_registry_objects" on "workshop_registry_objects"."object_id" = "workshop_registry_snapshots"."index_object_id"
    and "workshop_registry_objects"."environment" = "workshop_registry_snapshots"."environment");
--> statement-breakpoint
CREATE OR REPLACE VIEW "public"."workshop_release_publication_lineage" AS (select "workshop_release_publications"."release_publication_id", "workshop_release_publications"."approval_decision_id", "workshop_release_publications"."decision_outcome", "workshop_release_publications"."submission_id", "workshop_release_publications"."package_record_id", "workshop_release_publications"."version", "workshop_release_publications"."planned_release_id", "workshop_release_publications"."status", "workshop_release_publications"."input_envelope", "workshop_release_publications"."input_hash", "workshop_release_publications"."lease_generation", "workshop_release_publications"."active_attempt_id", "workshop_publication_attempts"."workflow_run_id" as "active_workflow_run_id", "workshop_publication_attempts"."lease_acquired_at", "workshop_publication_attempts"."lease_renewed_at", "workshop_publication_attempts"."lease_expires_at", "workshop_release_publications"."object_plan_count", "workshop_release_publications"."object_plan_hash", "workshop_release_publications"."object_plan_sealed_at", "workshop_release_publications"."created_at", "workshop_release_publications"."updated_at", "workshop_submissions"."work_item_id", "workshop_validation_runs"."snapshot_id", "workshop_validation_snapshots"."snapshot_hash", "workshop_submissions"."validation_run_id", "workshop_validation_runs"."ruleset_version", "workshop_validation_runs"."report_hash", "workshop_submissions"."content_hash", "workshop_submissions"."package_id", "workshop_package_version_workflows"."base_release_id" from "workshop_release_publications" inner join "workshop_submissions" on "workshop_submissions"."submission_id"
    = "workshop_release_publications"."submission_id" inner join "workshop_validation_runs" on "workshop_validation_runs"."validation_run_id"
    = "workshop_submissions"."validation_run_id" inner join "workshop_validation_snapshots" on "workshop_validation_snapshots"."snapshot_id" = "workshop_validation_runs"."snapshot_id" inner join "workshop_package_version_workflows" on "workshop_package_version_workflows"."work_item_id" = "workshop_submissions"."work_item_id" left join "workshop_publication_attempts" on "workshop_publication_attempts"."release_publication_id" = "workshop_release_publications"."release_publication_id"
    and "workshop_publication_attempts"."attempt_id" = "workshop_release_publications"."active_attempt_id"
    and "workshop_publication_attempts"."generation" = "workshop_release_publications"."lease_generation"
    and "workshop_publication_attempts"."status" = 'running');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_release_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	planned_count integer;
	planned_status_count integer;
	asset_count integer;
	artifact_count integer;
	matching_build_count integer;
	plan_hash_count integer;
	minimum_ordinal integer;
	maximum_ordinal integer;
	attempt_status workshop_publication_attempt_status;
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop release publications are immutable history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.lease_generation <> 0
			OR NEW.active_attempt_id IS NOT NULL
			OR NEW.object_plan_sealed_at IS NOT NULL THEN
			RAISE EXCEPTION 'A Workshop release publication must start pending'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	NEW.updated_at := database_now;
	IF NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.approval_decision_id IS DISTINCT FROM OLD.approval_decision_id
		OR NEW.decision_outcome IS DISTINCT FROM OLD.decision_outcome
		OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.version IS DISTINCT FROM OLD.version
		OR NEW.planned_release_id IS DISTINCT FROM OLD.planned_release_id
		OR NEW.input_envelope IS DISTINCT FROM OLD.input_envelope
		OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop release publication identity and build plan are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.object_plan_sealed_at IS NOT NULL AND (
		NEW.object_plan_count IS DISTINCT FROM OLD.object_plan_count
		OR NEW.object_plan_hash IS DISTINCT FROM OLD.object_plan_hash
		OR NEW.object_plan_sealed_at IS DISTINCT FROM OLD.object_plan_sealed_at
	) THEN
		RAISE EXCEPTION 'Workshop publication object plans are immutable once sealed'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.object_plan_sealed_at IS NULL AND NEW.object_plan_sealed_at IS NOT NULL THEN
		NEW.object_plan_sealed_at := database_now;
		SELECT count(*)::integer,
			count(*) FILTER (WHERE status = 'planned')::integer,
			count(*) FILTER (WHERE kind = 'asset')::integer,
			count(*) FILTER (WHERE kind = 'artifact')::integer,
			count(*) FILTER (
				WHERE build_plan_hash = NEW.input_hash
					AND object_inventory_hash = NEW.object_plan_hash
			)::integer,
			min(ordinal)::integer,
			max(ordinal)::integer
		INTO planned_count, planned_status_count, asset_count, artifact_count,
			plan_hash_count, minimum_ordinal, maximum_ordinal
		FROM workshop_release_publication_objects
		WHERE release_publication_id = NEW.release_publication_id;
		IF planned_count IS DISTINCT FROM NEW.object_plan_count
			OR planned_status_count IS DISTINCT FROM planned_count
			OR plan_hash_count IS DISTINCT FROM planned_count
			OR minimum_ordinal IS DISTINCT FROM 0
			OR maximum_ordinal IS DISTINCT FROM planned_count - 1
			OR asset_count > 100
			OR artifact_count IS DISTINCT FROM 1 THEN
			RAISE EXCEPTION 'Workshop publication object plan must seal its complete ledger'
				USING ERRCODE = '23514';
		END IF;
		SELECT count(*)::integer
		INTO matching_build_count
		FROM workshop_publication_builds AS build
		JOIN workshop_release_publication_objects AS artifact
			ON artifact.release_publication_id = build.release_publication_id
			AND artifact.object_id = build.artifact_object_id
		WHERE build.release_publication_id = NEW.release_publication_id
			AND build.build_plan_hash = NEW.input_hash
			AND build.object_inventory_hash = NEW.object_plan_hash
			AND artifact.kind = 'artifact'
			AND artifact.status = 'planned';
		IF matching_build_count IS DISTINCT FROM 1 THEN
			RAISE EXCEPTION 'Workshop publication must seal one complete build with its ledger'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.object_plan_sealed_at IS NULL AND NEW.object_plan_sealed_at IS NULL AND (
		NEW.object_plan_count IS DISTINCT FROM OLD.object_plan_count
		OR NEW.object_plan_hash IS DISTINCT FROM OLD.object_plan_hash
	) THEN
		RAISE EXCEPTION 'Workshop publication object plan fields must be sealed together'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.status = 'running' THEN
		SELECT status INTO attempt_status
		FROM workshop_publication_attempts
		WHERE release_publication_id = NEW.release_publication_id
			AND attempt_id = NEW.active_attempt_id
			AND generation = NEW.lease_generation
			AND lease_expires_at > database_now
		FOR SHARE;
		IF NOT FOUND OR attempt_status IS DISTINCT FROM 'running' THEN
			RAISE EXCEPTION 'Workshop publication lease requires its running attempt'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		NEW.active_attempt_id := NULL;
	END IF;
	IF OLD.status IN ('pending', 'failed') AND NEW.status = 'running' THEN
		IF NEW.lease_generation <> OLD.lease_generation + 1 THEN
			RAISE EXCEPTION 'Workshop publication generation must advance exactly once'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.lease_generation IS DISTINCT FROM OLD.lease_generation
			OR NEW.active_attempt_id IS DISTINCT FROM OLD.active_attempt_id THEN
			RAISE EXCEPTION 'Workshop publication lease update cannot change its fence'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		IF NEW.lease_generation IS DISTINCT FROM OLD.lease_generation THEN
			RAISE EXCEPTION 'Workshop publication completion cannot change generation'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		RAISE EXCEPTION 'Invalid Workshop release publication state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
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
			OR NEW.started_at IS DISTINCT FROM OLD.started_at
			OR database_now < OLD.lease_renewed_at
			OR database_now + interval '10 minutes' < OLD.lease_expires_at THEN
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
CREATE OR REPLACE FUNCTION public.workshop_validate_publication_attempt_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	attempt_row record;
	publication_row record;
BEGIN
	SELECT status, attempt_id, generation
	INTO attempt_row
	FROM workshop_publication_attempts
	WHERE attempt_id = NEW.attempt_id
		AND release_publication_id = NEW.release_publication_id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	SELECT status, active_attempt_id, lease_generation
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id;
	IF NOT FOUND THEN
		RETURN NULL;
	END IF;
	IF attempt_row.status = 'running' AND (
		publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM attempt_row.attempt_id
		OR publication_row.lease_generation IS DISTINCT FROM attempt_row.generation
	) THEN
		RAISE EXCEPTION 'Running Workshop attempt must own the exact publication lease at commit'
			USING ERRCODE = '23514';
	END IF;
	IF attempt_row.status = 'succeeded'
		AND publication_row.status IS DISTINCT FROM 'succeeded' THEN
		RAISE EXCEPTION 'Succeeded Workshop attempt requires its finalized publication'
			USING ERRCODE = '23514';
	END IF;
	IF attempt_row.status = 'failed'
		AND publication_row.active_attempt_id IS NOT DISTINCT FROM attempt_row.attempt_id THEN
		RAISE EXCEPTION 'Failed Workshop attempt cannot retain the active publication fence'
			USING ERRCODE = '23514';
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_publication_build()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
	artifact_row record;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
				SELECT 1
				FROM workshop_release_publications AS publication
				JOIN workshop_packages AS package
					ON package.package_record_id = publication.package_record_id
				WHERE publication.release_publication_id = OLD.release_publication_id
			)
			AND NOT EXISTS (
				SELECT 1 FROM workshop_package_releases
				WHERE release_publication_id = OLD.release_publication_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop publication builds can only be deleted with an unpublished package root'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP <> 'INSERT' THEN
		RAISE EXCEPTION 'Workshop publication builds are immutable'
			USING ERRCODE = '23514';
	END IF;
	SELECT status, active_attempt_id, lease_generation,
		planned_release_id, input_hash, object_plan_sealed_at
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR SHARE;
	SELECT kind, status, sha256, byte_length, build_plan_hash, object_inventory_hash
	INTO artifact_row
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id
		AND object_id = NEW.artifact_object_id
	FOR SHARE;
	IF publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM NEW.attempt_id
		OR publication_row.lease_generation IS DISTINCT FROM NEW.generation
		OR NOT EXISTS (
			SELECT 1 FROM workshop_publication_attempts
			WHERE release_publication_id = NEW.release_publication_id
				AND attempt_id = publication_row.active_attempt_id
				AND workflow_run_id = NEW.workflow_run_id
				AND generation = publication_row.lease_generation
				AND status = 'running'
				AND lease_expires_at > statement_timestamp()
			FOR SHARE
		)
		OR publication_row.planned_release_id IS DISTINCT FROM NEW.planned_release_id
		OR publication_row.input_hash IS DISTINCT FROM NEW.build_plan_hash
		OR publication_row.object_plan_sealed_at IS NOT NULL
		OR artifact_row.kind IS DISTINCT FROM 'artifact'
		OR artifact_row.status IS DISTINCT FROM 'planned'
		OR artifact_row.sha256 IS NULL
		OR artifact_row.byte_length IS NULL
		OR artifact_row.build_plan_hash IS DISTINCT FROM NEW.build_plan_hash
		OR artifact_row.object_inventory_hash IS DISTINCT FROM NEW.object_inventory_hash THEN
		RAISE EXCEPTION 'Workshop publication build must freeze under its active artifact fence'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_release_publication_object()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			)
			AND NOT EXISTS (
				SELECT 1 FROM workshop_package_releases
				WHERE release_publication_id = OLD.release_publication_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop publication objects are immutable outside root cleanup'
			USING ERRCODE = '23514';
	END IF;
	SELECT status, active_attempt_id, lease_generation,
		input_hash, object_plan_hash, object_plan_sealed_at
	INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
		AND package_record_id = NEW.package_record_id
		AND version = NEW.version
	FOR SHARE;
	IF NOT FOUND
		OR publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.active_attempt_id IS DISTINCT FROM NEW.updated_by_attempt_id
		OR publication_row.lease_generation IS DISTINCT FROM NEW.updated_by_generation
		OR NOT EXISTS (
			SELECT 1 FROM workshop_publication_attempts
			WHERE release_publication_id = NEW.release_publication_id
				AND attempt_id = publication_row.active_attempt_id
				AND workflow_run_id = NEW.updated_by_workflow_run_id
				AND generation = publication_row.lease_generation
				AND status = 'running'
				AND lease_expires_at > statement_timestamp()
			FOR SHARE
		)
		OR publication_row.input_hash IS DISTINCT FROM NEW.build_plan_hash
		OR (publication_row.object_plan_hash IS NOT NULL
			AND publication_row.object_plan_hash IS DISTINCT FROM NEW.object_inventory_hash) THEN
		RAISE EXCEPTION 'Workshop publication object mutation lost its generation fence'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF publication_row.object_plan_sealed_at IS NOT NULL
			OR NEW.status IS DISTINCT FROM 'planned' THEN
			RAISE EXCEPTION 'Workshop publication objects must be planned before sealing'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.object_id IS DISTINCT FROM OLD.object_id
		OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.ordinal IS DISTINCT FROM OLD.ordinal
		OR NEW.build_plan_hash IS DISTINCT FROM OLD.build_plan_hash
		OR NEW.object_inventory_hash IS DISTINCT FROM OLD.object_inventory_hash
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.version IS DISTINCT FROM OLD.version
		OR NEW.kind IS DISTINCT FROM OLD.kind
		OR NEW.asset_id IS DISTINCT FROM OLD.asset_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.store IS DISTINCT FROM OLD.store
		OR NEW.store_identity IS DISTINCT FROM OLD.store_identity
		OR NEW.public_origin IS DISTINCT FROM OLD.public_origin
		OR NEW.pathname IS DISTINCT FROM OLD.pathname
		OR NEW.blob_id IS DISTINCT FROM OLD.blob_id
		OR NEW.sha256 IS DISTINCT FROM OLD.sha256
		OR NEW.byte_length IS DISTINCT FROM OLD.byte_length
		OR NEW.normalizer_version IS DISTINCT FROM OLD.normalizer_version
		OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
		OR NEW.width IS DISTINCT FROM OLD.width
		OR NEW.height IS DISTINCT FROM OLD.height
		OR NEW.blur_data_url IS DISTINCT FROM OLD.blur_data_url
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop publication object plan identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'planned' AND NEW.status = 'written' THEN
		IF publication_row.object_plan_sealed_at IS NULL
			OR NEW.sha256 IS DISTINCT FROM OLD.sha256
			OR NEW.byte_length IS DISTINCT FROM OLD.byte_length THEN
			RAISE EXCEPTION 'Workshop object content identity must be frozen before write'
				USING ERRCODE = '23514';
		END IF;
	ELSIF OLD.status = 'written' AND NEW.status = 'verified' THEN
		IF NEW.sha256 IS DISTINCT FROM OLD.sha256
			OR NEW.byte_length IS DISTINCT FROM OLD.byte_length
			OR NEW.url IS DISTINCT FROM OLD.url
			OR NEW.download_url IS DISTINCT FROM OLD.download_url
			OR NEW.etag IS DISTINCT FROM OLD.etag
			OR NEW.content_type IS DISTINCT FROM OLD.content_type
			OR NEW.written_at IS DISTINCT FROM OLD.written_at THEN
			RAISE EXCEPTION 'Workshop object verification must preserve written identity'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		RAISE EXCEPTION 'Invalid Workshop publication object state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_release_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
	build_row record;
	artifact_row record;
	submission_content_hash text;
	object_count integer;
	verified_count integer;
BEGIN
	PERFORM 1 FROM workshop_packages
	WHERE package_record_id = NEW.package_record_id
		AND deleted_at IS NULL
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop PackageRelease requires an active package root'
			USING ERRCODE = '23514';
	END IF;
	SELECT * INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR UPDATE;
	IF NOT FOUND
		OR publication_row.status IS DISTINCT FROM 'running'
		OR publication_row.planned_release_id IS DISTINCT FROM NEW.release_id
		OR publication_row.package_record_id IS DISTINCT FROM NEW.package_record_id
		OR publication_row.version IS DISTINCT FROM NEW.version THEN
		RAISE EXCEPTION 'Workshop PackageRelease does not match its publication'
			USING ERRCODE = '23514';
	END IF;
	PERFORM 1 FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND attempt_id = publication_row.active_attempt_id
		AND generation = publication_row.lease_generation
		AND status = 'running'
		AND lease_expires_at > statement_timestamp()
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop PackageRelease lost its active attempt fence'
			USING ERRCODE = '23514';
	END IF;
	PERFORM object_id
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id
	ORDER BY object_id
	FOR UPDATE;
	SELECT count(*)::integer,
		count(*) FILTER (WHERE status = 'verified')::integer
	INTO object_count, verified_count
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id;
	IF publication_row.object_plan_sealed_at IS NULL
		OR publication_row.object_plan_count IS DISTINCT FROM object_count
		OR verified_count IS DISTINCT FROM object_count THEN
		RAISE EXCEPTION 'Workshop PackageRelease requires every sealed object to be verified'
			USING ERRCODE = '23514';
	END IF;
	SELECT * INTO build_row
	FROM workshop_publication_builds
	WHERE release_publication_id = NEW.release_publication_id
		AND build_id = NEW.build_id
	FOR UPDATE;
	IF NOT FOUND
		OR build_row.planned_release_id IS DISTINCT FROM NEW.release_id
		OR build_row.build_plan_hash IS DISTINCT FROM publication_row.input_hash
		OR build_row.object_inventory_hash IS DISTINCT FROM publication_row.object_plan_hash
		OR build_row.artifact_object_id IS DISTINCT FROM NEW.artifact_object_id
		OR build_row.build_envelope #>> '{data,signedManifest,sha256}'
			IS DISTINCT FROM NEW.manifest_hash
		OR build_row.build_envelope #>> '{data,signedManifest,byteLength}'
			IS DISTINCT FROM NEW.manifest_byte_length::text
		OR build_row.build_envelope #>> '{data,signedManifest,signature,algorithm}'
			IS DISTINCT FROM NEW.signature_algorithm
		OR build_row.build_envelope #>> '{data,signedManifest,signature,keyId}'
			IS DISTINCT FROM NEW.signing_key_id
		OR build_row.build_envelope #>> '{data,signedManifest,signature,trustDomain}'
			IS DISTINCT FROM NEW.trust_domain THEN
		RAISE EXCEPTION 'Workshop PackageRelease must preserve its durable build identity'
			USING ERRCODE = '23514';
	END IF;
	SELECT * INTO artifact_row
	FROM workshop_release_publication_objects
	WHERE release_publication_id = NEW.release_publication_id
		AND object_id = NEW.artifact_object_id;
	IF artifact_row.kind IS DISTINCT FROM 'artifact'
		OR artifact_row.status IS DISTINCT FROM 'verified'
		OR artifact_row.environment IS DISTINCT FROM NEW.environment
		OR artifact_row.sha256 IS DISTINCT FROM
			build_row.build_envelope #>> '{data,artifact,sha256}'
		OR artifact_row.byte_length::text IS DISTINCT FROM
			build_row.build_envelope #>> '{data,artifact,byteLength}' THEN
		RAISE EXCEPTION 'Workshop PackageRelease artifact identity is not verified'
			USING ERRCODE = '23514';
	END IF;
	SELECT content_hash INTO submission_content_hash
	FROM workshop_submissions
	WHERE submission_id = publication_row.submission_id;
	IF submission_content_hash IS DISTINCT FROM NEW.content_hash THEN
		RAISE EXCEPTION 'Workshop PackageRelease output does not match its submission'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	index_row record;
	request_row record;
	head_snapshot_id uuid;
	head_current_etag text;
	head_revision bigint;
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'building' THEN
			RAISE EXCEPTION 'Workshop Registry snapshots must start building'
				USING ERRCODE = '23514';
		END IF;
		SELECT environment, trust_domain, allocated_generation, source_hash, status
		INTO request_row
		FROM workshop_registry_publication_requests
		WHERE request_id = NEW.request_id
		FOR UPDATE;
		IF request_row.status IS DISTINCT FROM 'running'
			OR request_row.environment IS DISTINCT FROM NEW.environment
			OR request_row.trust_domain IS DISTINCT FROM NEW.trust_domain
			OR request_row.allocated_generation IS DISTINCT FROM NEW.generation
			OR request_row.source_hash IS DISTINCT FROM NEW.source_hash THEN
			RAISE EXCEPTION 'Workshop Registry snapshot does not match its request'
				USING ERRCODE = '23514';
		END IF;
		SELECT head.snapshot_id, snapshot.published_pointer_etag, head.revision
		INTO head_snapshot_id, head_current_etag, head_revision
		FROM workshop_registry_heads AS head
		JOIN workshop_registry_snapshots AS snapshot
			ON snapshot.snapshot_id = head.snapshot_id
		WHERE head.trust_domain = NEW.trust_domain
		FOR SHARE OF head, snapshot;
		IF NOT FOUND THEN
			IF NEW.previous_snapshot_id IS NOT NULL
				OR NEW.expected_current_etag IS NOT NULL
				OR NEW.expected_head_revision IS NOT NULL THEN
				RAISE EXCEPTION 'Workshop Registry bootstrap cannot claim prior head lineage'
					USING ERRCODE = '23514';
			END IF;
		ELSIF NEW.previous_snapshot_id IS DISTINCT FROM head_snapshot_id
			OR NEW.expected_current_etag IS DISTINCT FROM head_current_etag
			OR NEW.expected_head_revision IS DISTINCT FROM head_revision THEN
			RAISE EXCEPTION 'Workshop Registry snapshot does not match current head'
				USING ERRCODE = '23514';
		END IF;
		PERFORM 1 FROM workshop_registry_objects
		WHERE object_id = NEW.index_object_id
			AND environment = NEW.environment
			AND kind = 'index'
		FOR KEY SHARE;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop Registry snapshot requires an Index in its environment'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF (
		to_jsonb(NEW) - ARRAY[
			'status', 'descriptor_envelope', 'descriptor_hash',
			'published_pointer_etag',
			'objects_verified_at', 'published_at', 'failed_at',
			'failure_envelope', 'failure_hash', 'updated_at'
		]::text[]
	) IS DISTINCT FROM (
		to_jsonb(OLD) - ARRAY[
			'status', 'descriptor_envelope', 'descriptor_hash',
			'published_pointer_etag',
			'objects_verified_at', 'published_at', 'failed_at',
			'failure_envelope', 'failure_hash', 'updated_at'
		]::text[]
	) OR NEW.updated_at <= OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop Registry snapshot identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.descriptor_envelope IS NOT NULL THEN
		SELECT status, pathname, canonical_sha256, canonical_byte_length INTO index_row
		FROM workshop_registry_objects
		WHERE object_id = NEW.index_object_id
			AND environment = NEW.environment
			AND kind = 'index'
		FOR SHARE;
		IF NOT FOUND OR (
			NEW.status = 'ready' AND index_row.status IS DISTINCT FROM 'verified'
		) THEN
			RAISE EXCEPTION 'Workshop Registry snapshot requires a verified Index'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.descriptor_envelope ->> 'trustDomain' IS DISTINCT FROM NEW.trust_domain
			OR NEW.descriptor_envelope ->> 'generation' IS DISTINCT FROM NEW.generation::text
			OR NEW.descriptor_envelope ->> 'indexPath' IS DISTINCT FROM index_row.pathname
			OR NEW.descriptor_envelope ->> 'indexSha256' IS DISTINCT FROM index_row.canonical_sha256
			OR NEW.descriptor_envelope -> 'indexByteLength'
				IS DISTINCT FROM to_jsonb(index_row.canonical_byte_length) THEN
			RAISE EXCEPTION 'Workshop Registry descriptor does not match its Index object'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF OLD.status = 'building' AND NEW.status = 'ready' THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'ready' AND NEW.status = 'published' THEN
		IF (
			to_jsonb(NEW) - ARRAY[
				'status', 'published_pointer_etag', 'published_at', 'updated_at'
			]::text[]
		) IS DISTINCT FROM (
			to_jsonb(OLD) - ARRAY[
				'status', 'published_pointer_etag', 'published_at', 'updated_at'
			]::text[]
		) THEN
			RAISE EXCEPTION 'Workshop Registry publication cannot rewrite descriptor facts'
				USING ERRCODE = '23514';
		END IF;
		SELECT head.snapshot_id, snapshot.published_pointer_etag, head.revision
		INTO head_snapshot_id, head_current_etag, head_revision
		FROM workshop_registry_heads AS head
		JOIN workshop_registry_snapshots AS snapshot
			ON snapshot.snapshot_id = head.snapshot_id
		WHERE head.trust_domain = NEW.trust_domain
		FOR SHARE OF head, snapshot;
		IF NOT FOUND THEN
			IF NEW.previous_snapshot_id IS NOT NULL
				OR NEW.expected_current_etag IS NOT NULL
				OR NEW.expected_head_revision IS NOT NULL THEN
				RAISE EXCEPTION 'Workshop Registry publication lost bootstrap lineage'
					USING ERRCODE = '23514';
			END IF;
		ELSIF NEW.previous_snapshot_id IS DISTINCT FROM head_snapshot_id
			OR NEW.expected_current_etag IS DISTINCT FROM head_current_etag
			OR NEW.expected_head_revision IS DISTINCT FROM head_revision THEN
			RAISE EXCEPTION 'Workshop Registry publication lost head CAS lineage'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status IN ('building', 'ready') AND NEW.status = 'failed' THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop Registry snapshot transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_lease_shape";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP CONSTRAINT "workshop_registry_snapshots_hashes";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP CONSTRAINT "workshop_registry_snapshots_descriptor_shape";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP CONSTRAINT "workshop_registry_snapshots_index_object_fk";--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" DROP CONSTRAINT "workshop_registry_objects_snapshot_identity_unique";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_index_object_fk" FOREIGN KEY ("index_object_id","environment") REFERENCES "public"."workshop_registry_objects"("object_id","environment") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts"
  ADD CONSTRAINT "workshop_publication_attempts_owner_generation_unique"
  UNIQUE ("release_publication_id", "attempt_id", "generation");
--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts"
  DROP CONSTRAINT "workshop_publication_attempts_publication_attempt_unique";
--> statement-breakpoint
ALTER TABLE "workshop_release_publications"
  ADD CONSTRAINT "workshop_release_publications_active_attempt_fk"
  FOREIGN KEY ("release_publication_id", "active_attempt_id", "lease_generation")
  REFERENCES "public"."workshop_publication_attempts" ("release_publication_id", "attempt_id", "generation");
--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP COLUMN "active_workflow_run_id";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP COLUMN "lease_acquired_at";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP COLUMN "lease_renewed_at";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP COLUMN "lease_expires_at";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP COLUMN "index_pathname";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP COLUMN "index_sha256";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP COLUMN "index_byte_length";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_lease_shape" CHECK (("workshop_release_publications"."lease_generation" between 0 and 9007199254740991
      and (
        ("workshop_release_publications"."status" = 'running'
          and "workshop_release_publications"."lease_generation" between 1 and 9007199254740991
          and "workshop_release_publications"."active_attempt_id" is not null)
        or ("workshop_release_publications"."status" <> 'running'
          and "workshop_release_publications"."active_attempt_id" is null)
      )) is true);--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_descriptor_shape" CHECK ((
        "workshop_registry_snapshots"."descriptor_envelope" is null
        and "workshop_registry_snapshots"."descriptor_hash" is null
      ) or (
        "workshop_registry_snapshots"."descriptor_envelope" ->> 'trustDomain' = "workshop_registry_snapshots"."trust_domain"
        and "workshop_registry_snapshots"."descriptor_envelope" ->> 'generation' = "workshop_registry_snapshots"."generation"::text
        and "workshop_registry_snapshots"."descriptor_hash" is not null
      ) is true);
