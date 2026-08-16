INSERT INTO workshop_unpublished_quota_allocations (
	package_record_id,
	work_item_id,
	content_owner_profile_id,
	content_bytes,
	created_at,
	updated_at
)
SELECT package.package_record_id,
	workflow.work_item_id,
	CASE WHEN package.type = 'mod' THEN package.owner_profile_id ELSE NULL END,
	CASE WHEN package.type = 'mod' THEN
		CASE WHEN workflow.status = 'draft'
			THEN draft.payload_bytes
			ELSE run.submission_payload_bytes
		END
	ELSE 0 END,
	workflow.created_at,
	greatest(workflow.updated_at, draft.updated_at)
FROM workshop_package_version_workflows AS workflow
JOIN workshop_packages AS package
	ON package.package_record_id = workflow.package_record_id
JOIN workshop_authoring_drafts AS draft
	ON draft.work_item_id = workflow.work_item_id
LEFT JOIN workshop_submissions AS submission
	ON submission.work_item_id = workflow.work_item_id
	AND submission.package_record_id = workflow.package_record_id
LEFT JOIN workshop_validation_runs AS run
	ON run.validation_run_id = submission.validation_run_id
WHERE (
		workflow.status = 'draft'
		OR run.submission_payload_bytes IS NOT NULL
	)
	AND (
		workflow.completed_at IS NULL
		OR (
			workflow.status = 'rejected'
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_submissions AS source_submission
				JOIN workshop_package_version_workflows AS successor
					ON successor.revised_from_submission_id = source_submission.submission_id
				WHERE source_submission.work_item_id = workflow.work_item_id
					AND successor.package_record_id = workflow.package_record_id
			)
			AND NOT EXISTS (
				SELECT 1
				FROM workshop_package_version_workflows AS active
				WHERE active.package_record_id = workflow.package_record_id
					AND active.completed_at IS NULL
			)
		)
	);
--> statement-breakpoint
INSERT INTO workshop_unpublished_private_image_allocations (
	package_record_id,
	private_object_id,
	created_at
)
SELECT allocation.package_record_id,
	current_image.private_object_id,
	current_image.created_at
FROM workshop_unpublished_quota_allocations AS allocation
JOIN workshop_package_version_workflows AS workflow
	ON workflow.package_record_id = allocation.package_record_id
	AND workflow.work_item_id = allocation.work_item_id
JOIN LATERAL (
	SELECT reference.private_object_id, reference.created_at
	FROM workshop_authoring_drafts AS draft
	JOIN workshop_draft_private_image_references AS reference
		ON reference.draft_id = draft.draft_id
	WHERE workflow.status = 'draft'
		AND draft.work_item_id = workflow.work_item_id
	UNION ALL
	SELECT reference.private_object_id, reference.created_at
	FROM workshop_submissions AS submission
	JOIN workshop_submission_private_image_references AS reference
		ON reference.submission_id = submission.submission_id
	WHERE workflow.status <> 'draft'
		AND submission.work_item_id = workflow.work_item_id
) AS current_image ON true;
