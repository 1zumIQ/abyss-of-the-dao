ALTER TABLE workshop_private_image_objects
	DISABLE TRIGGER workshop_private_image_objects_guard_update;
--> statement-breakpoint
UPDATE workshop_private_image_objects AS object
SET quota_released_at = NULL,
	updated_at = greatest(object.updated_at, statement_timestamp())
WHERE object.state = 'active'
	AND object.quota_released_at IS NOT NULL
	AND EXISTS (
		SELECT 1
		FROM workshop_unpublished_private_image_allocations AS allocation
		WHERE allocation.private_object_id = object.private_object_id
			AND allocation.package_record_id = object.package_record_id
	);
--> statement-breakpoint
UPDATE workshop_profile_usage AS usage
SET unpublished_content_bytes = totals.content_bytes,
	unpublished_private_blob_bytes = totals.private_blob_bytes,
	updated_at = greatest(usage.updated_at, statement_timestamp())
FROM (
	SELECT profile.profile_id,
		coalesce(content.content_bytes, 0)::bigint AS content_bytes,
		coalesce(images.private_blob_bytes, 0)::bigint AS private_blob_bytes
	FROM workshop_publisher_profiles AS profile
	LEFT JOIN (
		SELECT content_owner_profile_id AS profile_id, sum(content_bytes)::bigint AS content_bytes
		FROM workshop_unpublished_quota_allocations
		WHERE content_owner_profile_id IS NOT NULL
		GROUP BY content_owner_profile_id
	) AS content ON content.profile_id = profile.profile_id
	LEFT JOIN (
		SELECT owner_profile_id AS profile_id, sum(byte_length)::bigint AS private_blob_bytes
		FROM workshop_private_image_objects
		WHERE state = 'active' AND quota_released_at IS NULL
		GROUP BY owner_profile_id
	) AS images ON images.profile_id = profile.profile_id
) AS totals
WHERE totals.profile_id = usage.profile_id;
--> statement-breakpoint
ALTER TABLE workshop_private_image_objects
	ENABLE TRIGGER workshop_private_image_objects_guard_update;
