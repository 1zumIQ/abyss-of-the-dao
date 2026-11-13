DROP TRIGGER "workshop_publication_attempts_canonical_lease_expiry_guard" ON "workshop_publication_attempts";
--> statement-breakpoint
DROP TRIGGER "workshop_validation_snapshots_quota_insert" ON "workshop_validation_snapshots";
--> statement-breakpoint
DROP TRIGGER "workshop_validation_snapshots_insert_guard" ON "workshop_validation_snapshots";
--> statement-breakpoint
DROP TRIGGER "workshop_authoring_drafts_validate_unpublished_quota_commit" ON "workshop_authoring_drafts";
--> statement-breakpoint
DROP TRIGGER "workshop_draft_private_images_validate_quota_commit" ON "workshop_draft_private_image_references";
--> statement-breakpoint
DROP TRIGGER "workshop_workflows_validate_unpublished_quota_commit" ON "workshop_package_version_workflows";
--> statement-breakpoint
DROP TRIGGER "workshop_packages_validate_unpublished_quota_commit" ON "workshop_packages";
--> statement-breakpoint
DROP TRIGGER "workshop_submission_private_images_validate_quota_commit" ON "workshop_submission_private_image_references";
--> statement-breakpoint
DROP TRIGGER "workshop_unpublished_private_image_allocations_validate_commit" ON "workshop_unpublished_private_image_allocations";
--> statement-breakpoint
DROP TRIGGER "workshop_unpublished_quota_allocations_validate_commit" ON "workshop_unpublished_quota_allocations";
--> statement-breakpoint
DROP TRIGGER "workshop_unpublished_private_image_allocations_sync_usage" ON "workshop_unpublished_private_image_allocations";
--> statement-breakpoint
DROP TRIGGER "workshop_image_upload_intents_validate_usage_commit" ON "workshop_image_upload_intents";
--> statement-breakpoint
DROP TRIGGER "workshop_private_images_validate_usage_commit" ON "workshop_private_image_objects";
--> statement-breakpoint
DROP TRIGGER "workshop_profile_usage_validate_unpublished_commit" ON "workshop_profile_usage";
--> statement-breakpoint
DROP TRIGGER "workshop_private_images_activation_commit" ON "workshop_private_image_objects";
--> statement-breakpoint
DROP TRIGGER "workshop_package_releases_insert_guard" ON "workshop_package_releases";
--> statement-breakpoint
DROP TRIGGER "workshop_package_releases_validate_commit" ON "workshop_package_releases";
--> statement-breakpoint
DROP TRIGGER "workshop_package_releases_validate_time_closure" ON "workshop_package_releases";
--> statement-breakpoint
DROP TRIGGER "workshop_release_publications_validate_state_commit" ON "workshop_release_publications";
--> statement-breakpoint
DROP TRIGGER "workshop_publication_attempts_validate_commit" ON "workshop_publication_attempts";
--> statement-breakpoint
DROP TRIGGER "workshop_package_audit_events_review_commit" ON "workshop_package_audit_events";
--> statement-breakpoint
DROP TRIGGER "workshop_review_decisions_validate_commit" ON "workshop_review_decisions";
--> statement-breakpoint
DROP TRIGGER "workshop_package_version_workflows_review_commit" ON "workshop_package_version_workflows";
--> statement-breakpoint
DROP TRIGGER "workshop_package_version_workflows_revision_commit" ON "workshop_package_version_workflows";
--> statement-breakpoint
DROP TRIGGER "workshop_package_version_workflows_submission_commit" ON "workshop_package_version_workflows";
--> statement-breakpoint
DROP TRIGGER "workshop_package_version_workflows_validate_publication_commit" ON "workshop_package_version_workflows";
--> statement-breakpoint
DROP TRIGGER "workshop_submissions_validate_commit" ON "workshop_submissions";
--> statement-breakpoint
DROP TRIGGER "workshop_validation_runs_validate_snapshot_sources_commit" ON "workshop_validation_runs";
--> statement-breakpoint
DROP FUNCTION public.workshop_guard_canonical_attempt_lease_expiry();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_snapshot_quota();
--> statement-breakpoint
DROP FUNCTION public.workshop_guard_validation_snapshot_insert();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_unpublished_quota_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_submission_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_unpublished_quota_package(uuid);
--> statement-breakpoint
DROP FUNCTION public.workshop_sync_unpublished_private_image_usage();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_profile_usage_ledger_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_private_image_activation_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_guard_package_release_insert();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_package_release_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_package_release_time_closure();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_release_publication_state_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_publication_attempt_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_review_audit_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_review_decision_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_review_workflow_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_rejected_revision_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_work_item_submission();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_workflow_publication_state_commit();
--> statement-breakpoint
DROP FUNCTION public.workshop_validate_snapshot_sources_complete();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_private_image_reference_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		UPDATE workshop_private_image_objects
		SET reference_count = reference_count + 1,
			mutable_reference_count = mutable_reference_count + 1,
			unreferenced_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id
			AND package_record_id = NEW.package_record_id
			AND resource_kind = 'image'
			AND state = 'active'
			AND quota_released_at IS NULL;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private image object is not active and referenceable'
				USING ERRCODE = '23514';
		END IF;
		INSERT INTO workshop_unpublished_private_image_allocations (
			package_record_id,
			private_object_id
		) VALUES (
			NEW.package_record_id,
			NEW.private_object_id
		)
		ON CONFLICT (package_record_id, private_object_id) DO NOTHING;
		RETURN NEW;
	END IF;

	UPDATE workshop_private_image_objects
	SET reference_count = reference_count - 1,
		mutable_reference_count = mutable_reference_count - 1,
		unreferenced_at = CASE
			WHEN reference_count = 1 THEN clock_timestamp()
			ELSE NULL
		END,
		updated_at = clock_timestamp()
	WHERE private_object_id = OLD.private_object_id
		AND state = 'active'
		AND reference_count > 0
		AND mutable_reference_count > 0;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private image mutable reference counts are inconsistent'
			USING ERRCODE = '23514';
	END IF;

	IF NOT EXISTS (
		SELECT 1
		FROM workshop_unpublished_quota_allocations AS allocation
		JOIN workshop_submissions AS submission
			ON submission.package_record_id = allocation.package_record_id
			AND submission.work_item_id = allocation.work_item_id
		JOIN workshop_submission_private_image_references AS reference
			ON reference.submission_id = submission.submission_id
			AND reference.private_object_id = OLD.private_object_id
		WHERE allocation.package_record_id = OLD.package_record_id
	) THEN
		DELETE FROM workshop_unpublished_private_image_allocations
		WHERE package_record_id = OLD.package_record_id
			AND private_object_id = OLD.private_object_id;
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_entry_content_reference_count()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	-- Only the editable Draft's bindings are mutable references; frozen
	-- snapshots, submissions and releases retain total references.
	mutable_delta integer := CASE
		WHEN TG_TABLE_NAME = 'workshop_draft_entry_content_references' THEN 1
		ELSE 0
	END;
BEGIN
	IF TG_OP = 'INSERT' THEN
		UPDATE workshop_private_image_objects
		SET reference_count = reference_count + 1,
			mutable_reference_count = mutable_reference_count + mutable_delta,
			unreferenced_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id
			AND blob_id = NEW.blob_id
			AND package_record_id = NEW.package_record_id
			AND resource_kind = NEW.resource_kind
			AND state = 'active'
			AND quota_released_at IS NULL;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Private entry-content object is not active and referenceable'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	-- Package deletion may already have detached the object from its package,
	-- so a released reference is matched by object identity alone.
	UPDATE workshop_private_image_objects
	SET reference_count = reference_count - 1,
		mutable_reference_count = mutable_reference_count - mutable_delta,
		unreferenced_at = CASE
			WHEN reference_count = 1 THEN clock_timestamp()
			ELSE NULL
		END,
		updated_at = clock_timestamp()
	WHERE private_object_id = OLD.private_object_id
		AND state = 'active'
		AND reference_count > 0
		AND (
			mutable_delta = 1 AND mutable_reference_count > 0
			OR mutable_delta = 0 AND reference_count > mutable_reference_count
		);
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Private entry-content reference counts are inconsistent'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_unpublished_content_usage()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	delta_bytes bigint;
	target_profile_id uuid;
BEGIN
	IF TG_OP = 'UPDATE' AND (
		NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.content_owner_profile_id IS DISTINCT FROM OLD.content_owner_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
	) THEN
		RAISE EXCEPTION 'Workshop unpublished quota allocation identity is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF TG_OP = 'INSERT' THEN
		target_profile_id := NEW.content_owner_profile_id;
		delta_bytes := NEW.content_bytes;
	ELSIF TG_OP = 'DELETE' THEN
		target_profile_id := OLD.content_owner_profile_id;
		delta_bytes := -OLD.content_bytes;
	ELSE
		target_profile_id := NEW.content_owner_profile_id;
		delta_bytes := NEW.content_bytes - OLD.content_bytes;
	END IF;

	IF target_profile_id IS NOT NULL AND delta_bytes <> 0 THEN
		UPDATE workshop_profile_usage
		SET unpublished_content_bytes = unpublished_content_bytes + delta_bytes,
			updated_at = clock_timestamp()
		WHERE profile_id = target_profile_id
			AND unpublished_content_bytes + delta_bytes >= 0;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Workshop unpublished content quota ledger is inconsistent'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_sync_submission_private_image_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		UPDATE workshop_private_image_objects
		SET reference_count = reference_count + 1,
			unreferenced_at = NULL,
			updated_at = clock_timestamp()
		WHERE private_object_id = NEW.private_object_id
			AND blob_id = NEW.blob_id
			AND resource_kind = 'image'
			AND state = 'active'
			AND quota_released_at IS NULL
			AND mutable_reference_count > 0;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'Submission private references require an allocated mutable source first'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	UPDATE workshop_private_image_objects
	SET reference_count = reference_count - 1,
		unreferenced_at = CASE WHEN reference_count = 1 THEN clock_timestamp() ELSE NULL END,
		updated_at = clock_timestamp()
	WHERE private_object_id = OLD.private_object_id
		AND state = 'active'
		AND reference_count > mutable_reference_count;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Submission private image retention count is inconsistent'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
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
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending'
			OR NEW.workflow_run_id IS NOT NULL THEN
			RAISE EXCEPTION 'A Workshop publication attempt must start pending'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	SELECT status, active_attempt_id INTO publication_row
	FROM workshop_release_publications
	WHERE release_publication_id = NEW.release_publication_id
	FOR SHARE;
	NEW.updated_at := database_now;
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.initiated_by_profile_id IS DISTINCT FROM OLD.initiated_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop publication attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.workflow_run_id IS NOT NULL
		AND NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id THEN
		RAISE EXCEPTION 'Workshop publication Workflow identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		IF NEW.workflow_run_id IS NULL
			OR OLD.workflow_run_id IS NOT NULL
			OR publication_row.status NOT IN ('pending', 'failed')
			OR publication_row.active_attempt_id IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop attempt claim lost its Workflow fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.started_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'failed' THEN
		IF NEW.workflow_run_id IS DISTINCT FROM OLD.workflow_run_id
			OR publication_row.status NOT IN ('pending', 'failed')
			OR publication_row.active_attempt_id IS NOT NULL THEN
			RAISE EXCEPTION 'Unclaimed Workshop attempt failure must preserve its fence'
				USING ERRCODE = '23514';
		END IF;
		NEW.started_at := NULL;
		NEW.finished_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded') THEN
		IF publication_row.status::text IS DISTINCT FROM NEW.status::text
			OR publication_row.active_attempt_id IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop attempt completion requires its publication transition'
				USING ERRCODE = '23514';
		END IF;
		NEW.started_at := OLD.started_at;
		NEW.finished_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop publication attempt state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_publication_build()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_release_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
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
	ELSIF OLD.object_plan_sealed_at IS NULL AND NEW.object_plan_sealed_at IS NULL AND (
		NEW.object_plan_count IS DISTINCT FROM OLD.object_plan_count
		OR NEW.object_plan_hash IS DISTINCT FROM OLD.object_plan_hash
	) THEN
		RAISE EXCEPTION 'Workshop publication object plan fields must be sealed together'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.status <> 'running' THEN
		NEW.active_attempt_id := NULL;
	END IF;
	IF OLD.status = 'running' AND NEW.status = 'running' THEN
		IF NEW.active_attempt_id IS DISTINCT FROM OLD.active_attempt_id THEN
			RAISE EXCEPTION 'Running Workshop publication cannot replace its active attempt'
				USING ERRCODE = '23514';
		END IF;
	ELSIF NOT (
		(OLD.status IN ('pending', 'failed') AND NEW.status = 'running')
		OR (OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded'))
	) THEN
		RAISE EXCEPTION 'Invalid Workshop release publication state transition'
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
CREATE OR REPLACE FUNCTION public.workshop_guard_package_release_authoring_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		RAISE EXCEPTION 'Workshop PackageRelease authoring snapshots are immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_package_release_projection()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP <> 'INSERT' THEN
		RAISE EXCEPTION 'Workshop PackageRelease projections are immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_work_item_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.base_release_id IS DISTINCT FROM OLD.base_release_id
		OR NEW.revised_from_submission_id IS DISTINCT FROM OLD.revised_from_submission_id
		OR NEW.created_by_profile_id IS DISTINCT FROM OLD.created_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at
		OR NEW.updated_at < OLD.updated_at THEN
		RAISE EXCEPTION 'Workshop version workflow identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = NEW.status THEN
		IF NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
			RAISE EXCEPTION 'Workshop terminal workflow completion time is immutable'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NOT (
		(OLD.status = 'draft' AND NEW.status = 'awaiting_review')
		OR (OLD.status = 'awaiting_review' AND NEW.status IN ('rejected', 'approved'))
		OR (OLD.status = 'approved' AND NEW.status = 'published')
	) THEN
		RAISE EXCEPTION 'Invalid Workshop version workflow state transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_first_publication_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NEW.first_published_at IS DISTINCT FROM OLD.first_published_at
		AND (OLD.first_published_at IS NOT NULL OR NEW.first_published_at IS NULL) THEN
		RAISE EXCEPTION 'Workshop first publication time is immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_review_decision()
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
		RAISE EXCEPTION 'Workshop review decisions are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop review decisions are immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop submissions are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop submissions are immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_submission_private_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		RETURN NEW;
	END IF;
	-- Deleting the Submission cascades; a succeeded publication releases them.
	IF TG_OP = 'DELETE' AND (
		NOT EXISTS (
			SELECT 1 FROM workshop_submissions
			WHERE submission_id = OLD.submission_id
		)
		OR EXISTS (
			SELECT 1 FROM workshop_release_publications
			WHERE submission_id = OLD.submission_id
				AND status = 'succeeded'
		)
	) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop submission private image references are immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_image_ready_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF NEW.reserved_bytes <> 0
		OR NEW.quota_released_at IS NULL
		OR NEW.ready_at >= NEW.upload_deadline_at THEN
		RAISE EXCEPTION 'Workshop upload ready state requires its settled reservation before the deadline'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
