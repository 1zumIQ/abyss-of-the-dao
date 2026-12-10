-- Regex/script objects a formal release already references leave their
-- owner's private quota once (#986).
CREATE TEMPORARY TABLE workshop_release_retained_entry_content_backfill
ON COMMIT DROP AS
SELECT object.private_object_id, object.owner_profile_id, object.byte_length
FROM workshop_private_image_objects AS object
WHERE object.resource_kind <> 'image'
	AND object.state = 'active'
	AND object.quota_released_at IS NULL
	AND object.release_retained_at IS NULL
	AND EXISTS (
		SELECT 1
		FROM workshop_release_entry_content_references AS reference
		WHERE reference.private_object_id = object.private_object_id
	);
--> statement-breakpoint
UPDATE workshop_private_image_objects AS object
SET release_retained_at = greatest(object.created_at, statement_timestamp()),
	updated_at = greatest(object.updated_at, statement_timestamp())
FROM workshop_release_retained_entry_content_backfill AS credited
WHERE object.private_object_id = credited.private_object_id
	AND object.release_retained_at IS NULL;
--> statement-breakpoint
UPDATE workshop_profile_usage AS usage
SET unpublished_private_blob_bytes = usage.unpublished_private_blob_bytes - credited.byte_length,
	updated_at = greatest(usage.updated_at, statement_timestamp())
FROM (
	SELECT owner_profile_id, sum(byte_length)::bigint AS byte_length
	FROM workshop_release_retained_entry_content_backfill
	GROUP BY owner_profile_id
) AS credited
WHERE usage.profile_id = credited.owner_profile_id;
--> statement-breakpoint
-- A rejected Submission's private image leaves once a revision derived from it
-- published the same asset with the same bytes; the published copy serves the
-- rejected review history from then on (#987).
CREATE TEMPORARY TABLE workshop_revised_submission_private_image_backfill
ON COMMIT DROP AS
WITH RECURSIVE revision (source_submission_id, submission_id) AS (
	SELECT successor.revised_from_submission_id, successor_submission.submission_id
	FROM workshop_package_version_workflows AS successor
	JOIN workshop_submissions AS successor_submission
		ON successor_submission.package_record_id = successor.package_record_id
		AND successor_submission.work_item_id = successor.work_item_id
	WHERE successor.revised_from_submission_id IS NOT NULL
	UNION
	SELECT revision.source_submission_id, successor_submission.submission_id
	FROM revision
	JOIN workshop_package_version_workflows AS successor
		ON successor.revised_from_submission_id = revision.submission_id
	JOIN workshop_submissions AS successor_submission
		ON successor_submission.package_record_id = successor.package_record_id
		AND successor_submission.work_item_id = successor.work_item_id
)
SELECT DISTINCT reference.submission_id, reference.asset_id, reference.private_object_id
FROM workshop_submission_private_image_references AS reference
JOIN workshop_submissions AS source_submission
	ON source_submission.submission_id = reference.submission_id
JOIN workshop_package_version_workflows AS source_workflow
	ON source_workflow.package_record_id = source_submission.package_record_id
	AND source_workflow.work_item_id = source_submission.work_item_id
JOIN revision
	ON revision.source_submission_id = reference.submission_id
JOIN workshop_release_publications AS publication
	ON publication.submission_id = revision.submission_id
JOIN workshop_package_releases AS release
	ON release.release_id = publication.planned_release_id
	AND release.release_publication_id = publication.release_publication_id
	AND release.package_record_id = source_submission.package_record_id
JOIN workshop_package_release_assets AS release_asset
	ON release_asset.release_id = release.release_id
	AND release_asset.package_record_id = release.package_record_id
	AND release_asset.asset_id = reference.asset_id
JOIN workshop_release_publication_objects AS public_object
	ON public_object.object_id = release_asset.object_id
	AND public_object.package_record_id = release.package_record_id
JOIN workshop_private_image_objects AS private_object
	ON private_object.private_object_id = reference.private_object_id
	AND private_object.blob_id = reference.blob_id
	AND private_object.package_record_id = source_submission.package_record_id
WHERE source_workflow.status = 'rejected'
	AND publication.status = 'succeeded'
	AND public_object.kind = 'asset'
	AND public_object.store = 'public'
	AND public_object.status = 'verified'
	AND public_object.environment = release.environment
	AND private_object.environment = release.environment
	AND private_object.resource_kind = 'image'
	AND private_object.state = 'active'
	AND private_object.quota_released_at IS NULL
	AND public_object.blob_id = private_object.blob_id
	AND public_object.sha256 = private_object.sha256
	AND public_object.mime_type = private_object.mime_type
	AND public_object.normalizer_version = private_object.normalizer_version
	AND public_object.width = private_object.width
	AND public_object.height = private_object.height
	AND public_object.byte_length = private_object.byte_length
	AND public_object.blur_data_url = private_object.blur_data_url;
--> statement-breakpoint
DELETE FROM workshop_submission_private_image_references AS reference
USING workshop_revised_submission_private_image_backfill AS released
WHERE reference.submission_id = released.submission_id
	AND reference.asset_id = released.asset_id
	AND reference.private_object_id = released.private_object_id;
--> statement-breakpoint
UPDATE workshop_private_image_objects AS object
SET state = 'pending_delete',
	pending_delete_at = object.unreferenced_at,
	updated_at = greatest(object.updated_at, object.unreferenced_at)
WHERE object.state = 'active'
	AND object.reference_count = 0
	AND object.unreferenced_at IS NOT NULL
	AND object.quota_released_at IS NULL
	AND EXISTS (
		SELECT 1
		FROM workshop_revised_submission_private_image_backfill AS released
		WHERE released.private_object_id = object.private_object_id
	)
	AND EXISTS (
		SELECT 1
		FROM workshop_image_upload_intents AS intent
		WHERE intent.upload_intent_id = object.source_upload_intent_id
			AND (
				intent.state IN ('attached', 'failed', 'expired')
				OR intent.package_record_id IS NULL
				OR intent.draft_id IS NULL
			)
	);
--> statement-breakpoint
INSERT INTO workshop_cleanup_outbox (
	outbox_id, topic, aggregate_id, payload, available_at
)
SELECT object.private_object_id,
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
WHERE object.state = 'pending_delete'
	AND EXISTS (
		SELECT 1
		FROM workshop_revised_submission_private_image_backfill AS released
		WHERE released.private_object_id = object.private_object_id
	)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
DO $migration$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM workshop_revised_submission_private_image_backfill AS released
		JOIN workshop_private_image_objects AS object
			ON object.private_object_id = released.private_object_id
		WHERE (object.reference_count = 0) <> (object.state = 'pending_delete')
			OR object.state = 'pending_delete' AND NOT EXISTS (
				SELECT 1
				FROM workshop_cleanup_outbox AS outbox
				WHERE outbox.topic = 'asset_gc'
					AND outbox.aggregate_id = object.private_object_id
			)
	) THEN
		RAISE EXCEPTION 'Released revision images must be retained or handed to Asset GC'
			USING ERRCODE = '23514';
	END IF;
END;
$migration$;
