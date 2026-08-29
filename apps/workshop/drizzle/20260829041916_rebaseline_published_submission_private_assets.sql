LOCK TABLE workshop_release_publications,
	workshop_submission_private_image_references
	IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_submission_private_reference()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF EXISTS (
			SELECT 1
			FROM workshop_release_publications
			WHERE submission_id = NEW.submission_id
				AND status = 'succeeded'
		) THEN
			RAISE EXCEPTION 'Succeeded Workshop Submission cannot regain private image references'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop submission private image references are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF pg_trigger_depth() > 1 AND NOT EXISTS (
		SELECT 1 FROM workshop_submissions
		WHERE submission_id = OLD.submission_id
	) THEN
		RETURN OLD;
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_release_publications AS publication
		JOIN workshop_package_releases AS release
			ON release.release_publication_id = publication.release_publication_id
			AND release.release_id = publication.planned_release_id
			AND release.package_record_id = publication.package_record_id
		JOIN workshop_package_release_authoring_snapshots AS snapshot
			ON snapshot.release_id = release.release_id
			AND snapshot.source_submission_id = publication.submission_id
		JOIN workshop_package_release_assets AS release_asset
			ON release_asset.release_id = release.release_id
			AND release_asset.package_record_id = release.package_record_id
			AND release_asset.asset_id = OLD.asset_id
		JOIN workshop_release_publication_objects AS public_object
			ON public_object.object_id = release_asset.object_id
			AND public_object.release_publication_id = publication.release_publication_id
			AND public_object.package_record_id = publication.package_record_id
			AND public_object.asset_id = release_asset.asset_id
		JOIN workshop_private_image_objects AS private_object
			ON private_object.private_object_id = OLD.private_object_id
			AND private_object.package_record_id = publication.package_record_id
			AND private_object.blob_id = OLD.blob_id
		JOIN workshop_registry_publication_requests AS registry_request
			ON registry_request.kind = 'release_published'
			AND registry_request.release_publication_id = publication.release_publication_id
			AND registry_request.planned_release_id = release.release_id
			AND registry_request.package_record_id = release.package_record_id
		JOIN workshop_registry_objects AS release_document
			ON release_document.kind = 'release_document'
			AND release_document.release_publication_id = publication.release_publication_id
			AND release_document.planned_release_id = release.release_id
		WHERE publication.submission_id = OLD.submission_id
			AND publication.status = 'succeeded'
			AND registry_request.status = 'succeeded'
			AND registry_request.environment = release.environment
			AND release_document.status = 'verified'
			AND release_document.environment = release.environment
			AND public_object.kind = 'asset'
			AND public_object.store = 'public'
			AND public_object.status = 'verified'
			AND public_object.environment = release.environment
			AND private_object.environment = release.environment
			AND private_object.state = 'active'
			AND private_object.quota_released_at IS NULL
			AND public_object.blob_id = OLD.blob_id
			AND public_object.blob_id = private_object.blob_id
			AND public_object.sha256 = private_object.sha256
			AND public_object.mime_type = private_object.mime_type
			AND public_object.normalizer_version = private_object.normalizer_version
			AND public_object.width = private_object.width
			AND public_object.height = private_object.height
			AND public_object.byte_length = private_object.byte_length
			AND public_object.blur_data_url = private_object.blur_data_url
	) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop submission private image references are immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
DROP TRIGGER workshop_submission_private_images_immutable
	ON workshop_submission_private_image_references;
--> statement-breakpoint
CREATE TRIGGER workshop_submission_private_images_immutable
	BEFORE INSERT OR DELETE OR UPDATE
	ON workshop_submission_private_image_references
	FOR EACH ROW EXECUTE FUNCTION workshop_guard_submission_private_reference();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_release_publication_state_commit()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	publication_row record;
	winner_status workshop_publication_attempt_status;
	workflow_status workshop_work_item_status;
	release_count integer;
	private_reference_count integer;
BEGIN
	SELECT publication.status, publication.lease_generation,
		publication.planned_release_id, publication.package_record_id,
		publication.submission_id, submission.work_item_id
	INTO publication_row
	FROM workshop_release_publications AS publication
	JOIN workshop_submissions AS submission
		ON submission.submission_id = publication.submission_id
	WHERE publication.release_publication_id = NEW.release_publication_id;
	IF NOT FOUND THEN RETURN NULL; END IF;
	SELECT status INTO winner_status
	FROM workshop_publication_attempts
	WHERE release_publication_id = NEW.release_publication_id
		AND generation = publication_row.lease_generation;
	SELECT status INTO workflow_status
	FROM workshop_package_version_workflows
	WHERE package_record_id = publication_row.package_record_id
		AND work_item_id = publication_row.work_item_id;
	IF publication_row.status = 'running'
		AND winner_status IS DISTINCT FROM 'running' THEN
		RAISE EXCEPTION 'Running Workshop publication requires its winner'
			USING ERRCODE = '23514';
	END IF;
	IF publication_row.status = 'failed'
		AND winner_status IS DISTINCT FROM 'failed' THEN
		RAISE EXCEPTION 'Failed Workshop publication requires its winner'
			USING ERRCODE = '23514';
	END IF;
	IF publication_row.status = 'succeeded' THEN
		SELECT count(*)::integer INTO release_count
		FROM workshop_package_releases
		WHERE release_publication_id = NEW.release_publication_id
			AND release_id = publication_row.planned_release_id
			AND package_record_id = publication_row.package_record_id;
		SELECT count(*)::integer INTO private_reference_count
		FROM workshop_submission_private_image_references
		WHERE submission_id = publication_row.submission_id;
		IF winner_status IS DISTINCT FROM 'succeeded'
			OR workflow_status IS DISTINCT FROM 'published'
			OR release_count <> 1
			OR private_reference_count <> 0 THEN
			RAISE EXCEPTION 'Succeeded Workshop publication requires settled Submission private assets'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
DO $migration$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM workshop_submission_private_image_references AS reference
		JOIN workshop_release_publications AS publication
			ON publication.submission_id = reference.submission_id
		WHERE publication.status = 'succeeded'
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_package_releases AS release
				JOIN workshop_package_release_authoring_snapshots AS snapshot
					ON snapshot.release_id = release.release_id
					AND snapshot.source_submission_id = publication.submission_id
				JOIN workshop_package_release_assets AS release_asset
					ON release_asset.release_id = release.release_id
					AND release_asset.package_record_id = release.package_record_id
					AND release_asset.asset_id = reference.asset_id
				JOIN workshop_release_publication_objects AS public_object
					ON public_object.object_id = release_asset.object_id
					AND public_object.release_publication_id = publication.release_publication_id
					AND public_object.package_record_id = publication.package_record_id
					AND public_object.asset_id = release_asset.asset_id
				JOIN workshop_private_image_objects AS private_object
					ON private_object.private_object_id = reference.private_object_id
					AND private_object.package_record_id = publication.package_record_id
					AND private_object.blob_id = reference.blob_id
				JOIN workshop_registry_publication_requests AS registry_request
					ON registry_request.kind = 'release_published'
					AND registry_request.release_publication_id = publication.release_publication_id
					AND registry_request.planned_release_id = release.release_id
					AND registry_request.package_record_id = release.package_record_id
				JOIN workshop_registry_objects AS release_document
					ON release_document.kind = 'release_document'
					AND release_document.release_publication_id = publication.release_publication_id
					AND release_document.planned_release_id = release.release_id
				WHERE release.release_publication_id = publication.release_publication_id
					AND release.release_id = publication.planned_release_id
					AND release.package_record_id = publication.package_record_id
					AND registry_request.status = 'succeeded'
					AND registry_request.environment = release.environment
					AND release_document.status = 'verified'
					AND release_document.environment = release.environment
					AND public_object.kind = 'asset'
					AND public_object.store = 'public'
					AND public_object.status = 'verified'
					AND public_object.environment = release.environment
					AND private_object.environment = release.environment
					AND private_object.state = 'active'
					AND private_object.quota_released_at IS NULL
					AND public_object.blob_id = reference.blob_id
					AND public_object.blob_id = private_object.blob_id
					AND public_object.sha256 = private_object.sha256
					AND public_object.mime_type = private_object.mime_type
					AND public_object.normalizer_version = private_object.normalizer_version
					AND public_object.width = private_object.width
					AND public_object.height = private_object.height
					AND public_object.byte_length = private_object.byte_length
					AND public_object.blur_data_url = private_object.blur_data_url
			)
	) THEN
		RAISE EXCEPTION 'Published Submission private assets lack exact release evidence'
			USING ERRCODE = '23514';
	END IF;
END;
$migration$;
--> statement-breakpoint
CREATE TEMPORARY TABLE workshop_published_submission_private_asset_release
ON COMMIT DROP AS
SELECT reference.submission_id, reference.asset_id, reference.private_object_id
FROM workshop_submission_private_image_references AS reference
JOIN workshop_release_publications AS publication
	ON publication.submission_id = reference.submission_id
WHERE publication.status = 'succeeded';
--> statement-breakpoint
DO $migration$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM workshop_published_submission_private_asset_release AS staged
		JOIN workshop_private_image_objects AS object
			ON object.private_object_id = staged.private_object_id
		WHERE object.reference_count = (
			SELECT count(*)
			FROM workshop_published_submission_private_asset_release AS released
			WHERE released.private_object_id = staged.private_object_id
		)
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_image_upload_intents AS intent
				WHERE intent.upload_intent_id = object.source_upload_intent_id
					AND (
						intent.state IN ('attached', 'failed', 'expired')
						OR intent.package_record_id IS NULL
						OR intent.draft_id IS NULL
					)
			)
	) THEN
		RAISE EXCEPTION 'Published Submission private asset is not eligible for Asset GC'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_published_submission_private_asset_release AS staged
		JOIN workshop_private_image_objects AS object
			ON object.private_object_id = staged.private_object_id
		JOIN workshop_cleanup_outbox AS outbox
			ON (
				outbox.outbox_id = staged.private_object_id
				OR (outbox.topic = 'asset_gc' AND outbox.aggregate_id = staged.private_object_id)
			)
		WHERE object.reference_count = (
			SELECT count(*)
			FROM workshop_published_submission_private_asset_release AS released
			WHERE released.private_object_id = staged.private_object_id
		)
	) THEN
		RAISE EXCEPTION 'Published Submission private asset has conflicting cleanup authority'
			USING ERRCODE = '23514';
	END IF;
END;
$migration$;
--> statement-breakpoint
DELETE FROM workshop_submission_private_image_references AS reference
USING workshop_published_submission_private_asset_release AS staged
WHERE reference.submission_id = staged.submission_id
	AND reference.asset_id = staged.asset_id;
--> statement-breakpoint
UPDATE workshop_private_image_objects AS object
SET state = 'pending_delete',
	pending_delete_at = object.unreferenced_at,
	delete_next_attempt_at = object.unreferenced_at,
	updated_at = greatest(object.updated_at, object.unreferenced_at)
WHERE object.state = 'active'
	AND object.reference_count = 0
	AND object.unreferenced_at IS NOT NULL
	AND object.quota_released_at IS NULL
	AND EXISTS (
		SELECT 1
		FROM workshop_published_submission_private_asset_release AS staged
		WHERE staged.private_object_id = object.private_object_id
	);
--> statement-breakpoint
INSERT INTO workshop_cleanup_outbox (
	outbox_id, topic, aggregate_id, payload, available_at
)
SELECT DISTINCT
	object.private_object_id,
	'asset_gc'::workshop_cleanup_outbox_topic,
	object.private_object_id,
	jsonb_build_object(
		'schemaVersion', 1,
		'data', jsonb_build_object(
			'outboxId', object.private_object_id::text,
			'privateObjectId', object.private_object_id::text
		)
	),
	object.pending_delete_at
FROM workshop_private_image_objects AS object
JOIN workshop_published_submission_private_asset_release AS staged
	ON staged.private_object_id = object.private_object_id
WHERE object.state = 'pending_delete'
	AND object.reference_count = 0
	AND object.pending_delete_at IS NOT NULL;
--> statement-breakpoint
DO $migration$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM workshop_submission_private_image_references AS reference
		JOIN workshop_release_publications AS publication
			ON publication.submission_id = reference.submission_id
		WHERE publication.status = 'succeeded'
	) THEN
		RAISE EXCEPTION 'Published Submission private asset rebaseline did not settle'
			USING ERRCODE = '23514';
	END IF;
END;
$migration$;
