-- Maintenance release: apply with the matching Workshop release, whose package
-- deletion removes Registry requests before their ReleaseDocument objects.
DROP TRIGGER "workshop_blob_cleanup_batches_validate_commit" ON "workshop_blob_cleanup_batches";
--> statement-breakpoint
DROP TRIGGER "workshop_blob_cleanup_items_validate_commit" ON "workshop_blob_cleanup_items";
--> statement-breakpoint
DROP TRIGGER "workshop_blob_cleanup_sources_validate_commit" ON "workshop_blob_cleanup_sources";
--> statement-breakpoint
DROP TRIGGER "workshop_blob_cleanup_batches_validate_handoff" ON "workshop_blob_cleanup_batches";
--> statement-breakpoint
DROP TRIGGER "workshop_packages_publication_cleanup_guard_delete" ON "workshop_packages";
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_blob_cleanup_batch_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_cleanup_handoff_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_guard_package_publication_delete();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_publication_build()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	-- A package with a release cannot be deleted: its releases restrict it.
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1
			FROM workshop_release_publications AS publication
			JOIN workshop_packages AS package
				ON package.package_record_id = publication.package_record_id
			WHERE publication.release_publication_id = OLD.release_publication_id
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
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_release_publication_object()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	-- A package with a release cannot be deleted: its releases restrict it.
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop publication objects are immutable outside root cleanup'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'planned' THEN
			RAISE EXCEPTION 'Workshop publication objects must start planned'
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
	IF OLD.status = 'written' AND NEW.status = 'verified' THEN
		IF NEW.url IS DISTINCT FROM OLD.url
			OR NEW.download_url IS DISTINCT FROM OLD.download_url
			OR NEW.etag IS DISTINCT FROM OLD.etag
			OR NEW.content_type IS DISTINCT FROM OLD.content_type
			OR NEW.written_at IS DISTINCT FROM OLD.written_at THEN
			RAISE EXCEPTION 'Workshop object verification must preserve written identity'
				USING ERRCODE = '23514';
		END IF;
	ELSIF NOT (OLD.status = 'planned' AND NEW.status = 'written') THEN
		RAISE EXCEPTION 'Invalid Workshop publication object state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_creation_intent()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.package_record_id IS NULL OR NEW.work_item_id IS NULL THEN
			RAISE EXCEPTION 'Workshop package creation intent must record its created workflow'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop package creation intent is permanent'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.created_by_profile_id IS DISTINCT FROM OLD.created_by_profile_id
		OR NEW.client_request_id IS DISTINCT FROM OLD.client_request_id
		OR NEW.command_hash IS DISTINCT FROM OLD.command_hash
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop package creation intent identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.package_record_id IS NOT DISTINCT FROM OLD.package_record_id
		AND NEW.work_item_id IS NOT DISTINCT FROM OLD.work_item_id THEN
		RETURN NEW;
	END IF;
	IF OLD.package_record_id IS NOT NULL
		AND OLD.work_item_id IS NOT NULL
		AND NEW.package_record_id IS NULL
		AND NEW.work_item_id IS NULL
		AND NOT EXISTS (
			SELECT 1 FROM workshop_package_version_workflows
			WHERE package_record_id = OLD.package_record_id
				AND work_item_id = OLD.work_item_id
		) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Workshop package creation intent result is immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_snapshot_private_source()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop validation snapshot sources are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1 FROM workshop_validation_runs
		WHERE snapshot_id = NEW.snapshot_id
	) THEN
		RAISE EXCEPTION 'Workshop validation snapshot sources are already sealed'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_blob_cleanup_batch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup batches are durable audit records'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.deleted_item_count IS DISTINCT FROM 0
			OR NEW.failure_envelope IS NOT NULL
			OR NEW.started_at IS NOT NULL
			OR NEW.finished_at IS NOT NULL
			OR (cardinality(NEW.pending_workflow_run_ids) = 0 AND NEW.status IS DISTINCT FROM 'pending')
			OR (cardinality(NEW.pending_workflow_run_ids) > 0 AND NEW.status IS DISTINCT FROM 'waiting_for_workflows') THEN
			RAISE EXCEPTION 'Workshop Blob cleanup batch must start from its complete handoff inventory'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.cleanup_batch_id IS DISTINCT FROM OLD.cleanup_batch_id
		OR NEW.source_package_record_id IS DISTINCT FROM OLD.source_package_record_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.store IS DISTINCT FROM OLD.store
		OR NEW.store_identity IS DISTINCT FROM OLD.store_identity
		OR NEW.source_publication_count < OLD.source_publication_count
		OR NEW.item_count < OLD.item_count
		OR NEW.requested_at IS DISTINCT FROM OLD.requested_at
		OR NEW.updated_at < OLD.updated_at
		OR NEW.deleted_item_count < OLD.deleted_item_count
		OR NOT NEW.pending_workflow_run_ids <@ OLD.pending_workflow_run_ids
		OR cardinality(NEW.pending_workflow_run_ids) > cardinality(OLD.pending_workflow_run_ids) THEN
		RAISE EXCEPTION 'Workshop Blob cleanup batch identity and counters are monotonic'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'waiting_for_workflows'
		AND NEW.status IN ('waiting_for_workflows', 'pending') THEN
		NULL;
	ELSIF OLD.status = 'pending' AND NEW.status IN ('pending', 'failed', 'succeeded') THEN
		NULL;
	ELSIF OLD.status = 'failed'
		AND OLD.failure_envelope #>> '{data,retryable}' = 'true'
		AND NEW.status IN ('failed', 'succeeded') THEN
		NULL;
	ELSE
		RAISE EXCEPTION 'Invalid Workshop Blob cleanup batch state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_blob_cleanup_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	destination_frozen boolean;
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Blob cleanup items are durable audit records'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.deleted_at IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop Blob cleanup item must begin as an immutable pending handoff'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	destination_frozen := NEW.url IS DISTINCT FROM OLD.url
		OR NEW.download_url IS DISTINCT FROM OLD.download_url
		OR NEW.etag IS DISTINCT FROM OLD.etag
		OR NEW.content_type IS DISTINCT FROM OLD.content_type;
	IF NEW.cleanup_item_id IS DISTINCT FROM OLD.cleanup_item_id
		OR NEW.cleanup_batch_id IS DISTINCT FROM OLD.cleanup_batch_id
		OR NEW.source_release_publication_id IS DISTINCT FROM OLD.source_release_publication_id
		OR NEW.source_object_id IS DISTINCT FROM OLD.source_object_id
		OR NEW.source_object_status IS DISTINCT FROM OLD.source_object_status
		OR NEW.ordinal IS DISTINCT FROM OLD.ordinal
		OR NEW.build_plan_hash IS DISTINCT FROM OLD.build_plan_hash
		OR NEW.object_inventory_hash IS DISTINCT FROM OLD.object_inventory_hash
		OR NEW.owner_package_record_id IS DISTINCT FROM OLD.owner_package_record_id
		OR NEW.owner_package_id IS DISTINCT FROM OLD.owner_package_id
		OR NEW.owner_version IS DISTINCT FROM OLD.owner_version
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
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop Blob cleanup item source identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF destination_frozen THEN
		IF OLD.source_object_status IS DISTINCT FROM 'planned'
			OR OLD.status IS DISTINCT FROM 'pending'
			OR NEW.status IS DISTINCT FROM OLD.status
			OR OLD.url IS NOT NULL
			OR OLD.download_url IS NOT NULL
			OR OLD.etag IS NOT NULL
			OR OLD.content_type IS NOT NULL
			OR NEW.url IS NULL
			OR (NEW.store = 'public' AND NEW.download_url IS NULL)
			OR NEW.etag IS NULL
			OR NEW.content_type IS NULL
			OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
			RAISE EXCEPTION 'Workshop Blob cleanup provider destination may be frozen exactly once'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF OLD.status IS DISTINCT FROM 'pending' OR NEW.status IS DISTINCT FROM 'deleted' THEN
		RAISE EXCEPTION 'Invalid Workshop Blob cleanup item state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_publication_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.allocated_generation IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop Registry publication requests must start pending'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.kind = 'release_published' AND (
			NEW.source_envelope #>> '{data,kind}' IS DISTINCT FROM 'release_published'
			OR NEW.source_envelope #>> '{data,releasePublicationId}'
				IS DISTINCT FROM NEW.release_publication_id::text
			OR NEW.source_envelope #>> '{data,plannedReleaseId}'
				IS DISTINCT FROM NEW.planned_release_id::text
			OR NEW.source_envelope #>> '{data,package,packageRecordId}'
				IS DISTINCT FROM NEW.package_record_id::text
		) THEN
			RAISE EXCEPTION 'Workshop Registry release request source does not match its relational lineage'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF (
		to_jsonb(NEW) - ARRAY[
			'status', 'allocated_generation', 'failure_envelope', 'failure_hash',
			'completed_at', 'updated_at'
		]::text[]
	) IS DISTINCT FROM (
		to_jsonb(OLD) - ARRAY[
			'status', 'allocated_generation', 'failure_envelope', 'failure_hash',
			'completed_at', 'updated_at'
		]::text[]
	) THEN
		RAISE EXCEPTION 'Workshop Registry publication request source is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.updated_at <= OLD.updated_at
		OR OLD.status IN ('failed', 'succeeded') THEN
		RAISE EXCEPTION 'Invalid Workshop Registry publication request transition'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending'
		AND NEW.status = 'running'
		AND NEW.allocated_generation IS NOT NULL THEN
		RETURN NEW;
	END IF;
	-- Start rebases a running request that holds no snapshot plan.
	IF OLD.status = 'running'
		AND NEW.status = 'running'
		AND NEW.allocated_generation > OLD.allocated_generation THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'running'
		AND NEW.status IN ('failed', 'succeeded')
		AND NEW.allocated_generation IS NOT DISTINCT FROM OLD.allocated_generation THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop Registry publication request transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_request_cleanup_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	-- A release reservation that never published leaves with its package.
	IF OLD.kind <> 'release_published'
		OR OLD.status NOT IN ('pending', 'failed') THEN
		RAISE EXCEPTION 'Workshop Registry publication request history is immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_object()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'planned' THEN
			RAISE EXCEPTION 'Workshop Registry objects must start planned'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF (
		to_jsonb(NEW) - ARRAY[
			'status', 'url', 'etag', 'written_at', 'verified_at', 'updated_at'
		]::text[]
	) IS DISTINCT FROM (
		to_jsonb(OLD) - ARRAY[
			'status', 'url', 'etag', 'written_at', 'verified_at', 'updated_at'
		]::text[]
	) THEN
		RAISE EXCEPTION 'Workshop Registry object identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.updated_at <= OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop Registry object transition requires a newer timestamp'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'planned' AND NEW.status = 'written' THEN
		RETURN NEW;
	END IF;
	IF OLD.status = 'written'
		AND NEW.status = 'verified'
		AND NEW.url IS NOT DISTINCT FROM OLD.url
		AND NEW.etag IS NOT DISTINCT FROM OLD.etag
		AND NEW.written_at IS NOT DISTINCT FROM OLD.written_at THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop Registry object transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_object_cleanup_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	-- A ReleaseDocument leaves only after every request of its planned release;
	-- a published request never leaves.
	IF OLD.kind <> 'release_document' OR EXISTS (
		SELECT 1 FROM workshop_registry_publication_requests
		WHERE release_publication_id = OLD.release_publication_id
			AND planned_release_id = OLD.planned_release_id
	) THEN
		RAISE EXCEPTION 'Workshop Registry object history is immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.status IS DISTINCT FROM 'building' THEN
			RAISE EXCEPTION 'Workshop Registry snapshots must start building'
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
	IF NEW.descriptor_envelope IS NOT NULL AND (
		NEW.descriptor_envelope ->> 'trustDomain' IS DISTINCT FROM NEW.trust_domain
		OR NEW.descriptor_envelope ->> 'generation' IS DISTINCT FROM NEW.generation::text
	) THEN
		RAISE EXCEPTION 'Workshop Registry descriptor does not match its snapshot'
			USING ERRCODE = '23514';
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
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_snapshot_cleanup_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	-- Unsigned plans may leave: Start drops an obsolete building plan, and
	-- package deletion drops an unpublished reservation's plans.
	IF OLD.status NOT IN ('building', 'failed') THEN
		RAISE EXCEPTION 'Workshop Registry published or in-progress snapshot history is immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_registry_head()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Registry head cannot be deleted'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.revision <> 0 THEN
			RAISE EXCEPTION 'Workshop Registry head must start at revision zero'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.trust_domain IS DISTINCT FROM OLD.trust_domain
		OR NEW.snapshot_id IS NOT DISTINCT FROM OLD.snapshot_id
		OR NEW.revision <> OLD.revision + 1
		OR NEW.updated_at <= OLD.updated_at THEN
		RAISE EXCEPTION 'Invalid Workshop Registry head CAS transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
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
		IF cardinality(NEW.bypassed_tool_stages) <> (
			SELECT count(DISTINCT stage) FROM unnest(NEW.bypassed_tool_stages) AS stage
		) THEN
			RAISE EXCEPTION 'Workshop script review bypassed tool stages must be distinct'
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
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		NEW.started_at := database_now;
		RETURN NEW;
	END IF;
	IF (OLD.status = 'running' AND NEW.status IN ('completed', 'failed'))
		OR (OLD.status = 'pending' AND NEW.status = 'failed') THEN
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
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_script_review_report_cleanup()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop script review report cleanup is retained history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.state <> 'pending'
			OR NEW.failure_code IS NOT NULL
			OR NEW.settled_at IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop script review report cleanup must start pending'
				USING ERRCODE = '23514';
		END IF;
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.state <> 'pending'
		OR NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.report_pathname IS DISTINCT FROM OLD.report_pathname
		OR NEW.report_sha256 IS DISTINCT FROM OLD.report_sha256
		OR NEW.report_byte_length IS DISTINCT FROM OLD.report_byte_length
		OR NEW.report_etag IS DISTINCT FROM OLD.report_etag
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop script review report cleanup identity and settled rows are immutable'
			USING ERRCODE = '23514';
	END IF;
	NEW.updated_at := database_now;
	-- A failed delivery leaves the row pending for Queue retry.
	IF NEW.state = 'pending'
		AND NEW.failure_code IS NOT NULL THEN
		RETURN NEW;
	END IF;
	IF NEW.state = 'deleted' THEN
		NEW.failure_code := NULL;
		NEW.settled_at := database_now;
		RETURN NEW;
	END IF;
	-- An object whose identity differs from its descriptor is kept and the row settles blocked.
	IF NEW.state = 'blocked'
		AND NEW.failure_code IS NOT NULL THEN
		NEW.settled_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop script review report cleanup state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_private_image_object_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NEW.private_object_id IS DISTINCT FROM OLD.private_object_id
		OR NEW.source_upload_intent_id IS DISTINCT FROM OLD.source_upload_intent_id
		OR NEW.owner_profile_id IS DISTINCT FROM OLD.owner_profile_id
		OR NEW.environment IS DISTINCT FROM OLD.environment
		OR NEW.resource_kind IS DISTINCT FROM OLD.resource_kind
		OR NEW.entry_content_version IS DISTINCT FROM OLD.entry_content_version
		OR NEW.pathname IS DISTINCT FROM OLD.pathname
		OR NEW.blob_id IS DISTINCT FROM OLD.blob_id
		OR NEW.sha256 IS DISTINCT FROM OLD.sha256
		OR NEW.mime_type IS DISTINCT FROM OLD.mime_type
		OR NEW.normalizer_version IS DISTINCT FROM OLD.normalizer_version
		OR NEW.width IS DISTINCT FROM OLD.width
		OR NEW.height IS DISTINCT FROM OLD.height
		OR NEW.byte_length IS DISTINCT FROM OLD.byte_length
		OR NEW.blur_data_url IS DISTINCT FROM OLD.blur_data_url
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop private image identity and normalized metadata are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		AND NOT (
			OLD.package_record_id IS NOT NULL
			AND NEW.package_record_id IS NULL
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			)
		) THEN
		RAISE EXCEPTION 'Workshop private image package lineage is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF (
		NEW.blob_url IS DISTINCT FROM OLD.blob_url
		OR NEW.etag IS DISTINCT FROM OLD.etag
	) AND NOT (
		OLD.state = 'planned'
		AND NEW.state = 'active'
		AND OLD.blob_url IS NULL
		AND OLD.etag IS NULL
		AND NEW.blob_url IS NOT NULL
		AND NEW.etag IS NOT NULL
	) THEN
		RAISE EXCEPTION 'Workshop private image storage identity is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF pg_trigger_depth() <= 1 AND (
		NEW.reference_count IS DISTINCT FROM OLD.reference_count
		OR NEW.mutable_reference_count IS DISTINCT FROM OLD.mutable_reference_count
	) THEN
		RAISE EXCEPTION 'Workshop private image references own the reference counts'
			USING ERRCODE = '23514';
	END IF;
	IF pg_trigger_depth() <= 1
		AND NEW.unreferenced_at IS DISTINCT FROM OLD.unreferenced_at
		AND NOT (
			OLD.state = 'planned'
			AND NEW.state = 'active'
			AND OLD.unreferenced_at IS NULL
			AND NEW.unreferenced_at IS NOT NULL
		) THEN
		RAISE EXCEPTION 'Workshop total references own unreferenced time'
			USING ERRCODE = '23514';
	END IF;

	IF OLD.quota_released_at IS NOT NULL
		AND NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at THEN
		RAISE EXCEPTION 'Workshop private image quota settlement fact is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.quota_released_at IS DISTINCT FROM OLD.quota_released_at
		AND NOT (
			OLD.quota_released_at IS NULL
			AND NEW.quota_released_at IS NOT NULL
			AND OLD.state = 'pending_delete'
			AND NEW.state = 'deleted'
		) THEN
		RAISE EXCEPTION 'Workshop private image quota releases only after physical settlement'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.pending_delete_at IS NOT NULL
		AND NEW.pending_delete_at IS DISTINCT FROM OLD.pending_delete_at THEN
		RAISE EXCEPTION 'Workshop private image deletion tombstone is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
		RAISE EXCEPTION 'Workshop private image deletion fact is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.state = 'planned' AND NEW.state = 'active' THEN
		PERFORM 1
		FROM workshop_image_upload_intents AS intent
		WHERE intent.upload_intent_id = NEW.source_upload_intent_id
			AND intent.private_object_id = NEW.private_object_id
			AND intent.owner_profile_id = NEW.owner_profile_id
			AND intent.package_record_id = NEW.package_record_id
			AND intent.environment = NEW.environment
			AND intent.package_record_id IS NOT NULL
			AND intent.draft_id IS NOT NULL
			AND intent.state = 'processing'
			AND intent.upload_deadline_at > clock_timestamp()
		FOR UPDATE OF intent;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop private image activation requires its processing upload'
				USING ERRCODE = '23514';
		END IF;
	END IF;

	IF NOT (
		OLD.state = 'planned' AND NEW.state IN ('planned', 'active', 'pending_delete')
		OR OLD.state = 'active' AND NEW.state IN ('active', 'pending_delete')
		OR OLD.state = 'pending_delete' AND NEW.state IN ('pending_delete', 'deleted')
		OR OLD.state = 'deleted' AND NEW.state = 'deleted'
	) THEN
		RAISE EXCEPTION 'Invalid Workshop private image object state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_private_image_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NEW.state <> 'planned' THEN
		RAISE EXCEPTION 'Workshop private image objects must begin as a plan'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.resource_kind <> 'image'
		AND NEW.pathname <> 'packages/' || NEW.package_record_id::text
			|| '/entry-content/' || NEW.sha256 || '.json' THEN
		RAISE EXCEPTION 'Workshop private entry content pathname is not content-addressed'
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
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending' THEN
			RAISE EXCEPTION 'A Workshop publication attempt must start pending'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	-- Attempt writers lock the publication first and move both rows together.
	NEW.updated_at := database_now;
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.initiated_by_profile_id IS DISTINCT FROM OLD.initiated_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop publication attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		NEW.started_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'failed' THEN
		NEW.started_at := NULL;
		NEW.finished_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		NEW.started_at := OLD.started_at;
		NEW.finished_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop publication attempt state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
DROP TRIGGER "workshop_validation_snapshots_delete_guard" ON "workshop_validation_snapshots";
--> statement-breakpoint
DROP TRIGGER "workshop_image_upload_intents_validate_insert" ON "workshop_image_upload_intents";
--> statement-breakpoint
DROP FUNCTION public.workshop_guard_validation_snapshot_delete();
--> statement-breakpoint
DROP FUNCTION public.workshop_validation_snapshot_is_prunable(uuid);
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_image_upload_intent_insert();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_validation_run_execution()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM workshop_validation_snapshots
		WHERE snapshot_id = OLD.snapshot_id
	) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop validation run history is immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_snapshot_private_source_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM workshop_validation_snapshots
		WHERE snapshot_id = OLD.snapshot_id
	) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop validation snapshot sources are immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_frozen_entry_content_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop frozen entry-content references are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_TABLE_NAME = 'workshop_validation_snapshot_entry_content_references' THEN
		IF TG_OP = 'INSERT' THEN
			PERFORM 1
			FROM workshop_validation_snapshots AS snapshot
			WHERE snapshot.snapshot_id = NEW.snapshot_id
				AND snapshot.package_record_id = NEW.package_record_id
			FOR SHARE;
			-- The maintenance backfill binds snapshots that already have runs.
			IF NOT FOUND OR EXISTS (
				SELECT 1 FROM workshop_validation_runs AS run
				WHERE run.snapshot_id = NEW.snapshot_id
			) AND NOT workshop_entry_content_backfill_active() THEN
				RAISE EXCEPTION 'Workshop validation snapshot entry content is already sealed'
					USING ERRCODE = '23514';
			END IF;
			RETURN NEW;
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM workshop_validation_snapshots
			WHERE snapshot_id = OLD.snapshot_id
		) THEN
			RETURN OLD;
		END IF;
	ELSIF TG_TABLE_NAME = 'workshop_submission_entry_content_references' THEN
		IF TG_OP = 'INSERT' THEN
			RETURN NEW;
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM workshop_submissions
			WHERE submission_id = OLD.submission_id
		) THEN
			RETURN OLD;
		END IF;
	ELSIF TG_TABLE_NAME = 'workshop_release_entry_content_references' THEN
		IF TG_OP = 'INSERT' THEN
			RETURN NEW;
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM workshop_package_release_authoring_snapshots
			WHERE release_id = OLD.release_id
		) THEN
			RETURN OLD;
		END IF;
	ELSE
		RAISE EXCEPTION 'Unsupported Workshop entry-content reference owner'
			USING ERRCODE = '23514';
	END IF;
	RAISE EXCEPTION 'Workshop frozen entry-content references are retained with their owner'
		USING ERRCODE = '23514';
END;
$function$;
