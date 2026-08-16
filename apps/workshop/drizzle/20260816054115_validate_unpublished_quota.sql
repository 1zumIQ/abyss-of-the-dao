DO $validation$
BEGIN
	IF EXISTS (
		WITH expected AS (
			SELECT package.package_record_id,
				workflow.work_item_id,
				CASE WHEN package.type = 'mod' THEN package.owner_profile_id ELSE NULL END
					AS content_owner_profile_id,
				CASE WHEN package.type = 'mod' THEN
					CASE WHEN workflow.status = 'draft'
						THEN draft.payload_bytes
						ELSE run.submission_payload_bytes
					END
				ELSE 0 END AS content_bytes
			FROM workshop_package_version_workflows AS workflow
			JOIN workshop_packages AS package
				ON package.package_record_id = workflow.package_record_id
			JOIN workshop_authoring_drafts AS draft
				ON draft.work_item_id = workflow.work_item_id
			LEFT JOIN workshop_submissions AS submission
				ON submission.package_record_id = workflow.package_record_id
				AND submission.work_item_id = workflow.work_item_id
			LEFT JOIN workshop_validation_runs AS run
				ON run.validation_run_id = submission.validation_run_id
			WHERE workflow.completed_at IS NULL
				OR workflow.status = 'rejected'
					AND NOT EXISTS (
						SELECT 1
						FROM workshop_submissions AS source_submission
						JOIN workshop_package_version_workflows AS successor
							ON successor.package_record_id = source_submission.package_record_id
							AND successor.revised_from_submission_id
								= source_submission.submission_id
						WHERE source_submission.package_record_id
							= workflow.package_record_id
							AND source_submission.work_item_id = workflow.work_item_id
					)
					AND NOT EXISTS (
						SELECT 1
						FROM workshop_package_version_workflows AS active
						WHERE active.package_record_id = workflow.package_record_id
							AND active.completed_at IS NULL
					)
		)
		SELECT 1
		FROM expected
		FULL JOIN workshop_unpublished_quota_allocations AS actual
			ON actual.package_record_id = expected.package_record_id
		WHERE expected.package_record_id IS NULL
			OR actual.package_record_id IS NULL
			OR actual.work_item_id IS DISTINCT FROM expected.work_item_id
			OR actual.content_owner_profile_id
				IS DISTINCT FROM expected.content_owner_profile_id
			OR actual.content_bytes IS DISTINCT FROM expected.content_bytes
	) THEN
		RAISE EXCEPTION 'Workshop unpublished quota allocation backfill is inconsistent'
			USING ERRCODE = '23514';
	END IF;

	IF EXISTS (
		SELECT expected.package_record_id, expected.private_object_id
		FROM (
			SELECT allocation.package_record_id, reference.private_object_id
			FROM workshop_unpublished_quota_allocations AS allocation
			JOIN workshop_package_version_workflows AS workflow
				ON workflow.work_item_id = allocation.work_item_id
			JOIN workshop_authoring_drafts AS draft
				ON draft.work_item_id = workflow.work_item_id
			JOIN workshop_draft_private_image_references AS reference
				ON reference.draft_id = draft.draft_id
			WHERE workflow.status = 'draft'
			UNION ALL
			SELECT allocation.package_record_id, reference.private_object_id
			FROM workshop_unpublished_quota_allocations AS allocation
			JOIN workshop_package_version_workflows AS workflow
				ON workflow.work_item_id = allocation.work_item_id
			JOIN workshop_submissions AS submission
				ON submission.work_item_id = workflow.work_item_id
			JOIN workshop_submission_private_image_references AS reference
				ON reference.submission_id = submission.submission_id
			WHERE workflow.status <> 'draft'
		) AS expected
		FULL JOIN workshop_unpublished_private_image_allocations AS actual
			ON actual.package_record_id = expected.package_record_id
			AND actual.private_object_id = expected.private_object_id
		WHERE expected.private_object_id IS NULL OR actual.private_object_id IS NULL
	) THEN
		RAISE EXCEPTION 'Workshop unpublished private image allocation backfill is incomplete'
			USING ERRCODE = '23514';
	END IF;
END;
$validation$;
