DO $validation$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM workshop_unpublished_private_image_allocations AS allocation
		JOIN workshop_private_image_objects AS object
			ON object.package_record_id = allocation.package_record_id
			AND object.private_object_id = allocation.private_object_id
		WHERE object.state <> 'active' OR object.quota_released_at IS NOT NULL
	) THEN
		RAISE EXCEPTION 'Workshop allocated private image quota was not retained'
			USING ERRCODE = '23514';
	END IF;

	IF EXISTS (
		SELECT 1
		FROM workshop_unpublished_quota_allocations AS allocation
		LEFT JOIN workshop_profile_usage AS usage
			ON usage.profile_id = allocation.content_owner_profile_id
		WHERE allocation.content_owner_profile_id IS NOT NULL
			AND usage.profile_id IS NULL
	) OR EXISTS (
		SELECT 1
		FROM workshop_private_image_objects AS object
		LEFT JOIN workshop_profile_usage AS usage
			ON usage.profile_id = object.owner_profile_id
		WHERE object.state = 'active'
			AND object.quota_released_at IS NULL
			AND usage.profile_id IS NULL
	) OR EXISTS (
		SELECT 1
		FROM workshop_image_upload_intents AS intent
		LEFT JOIN workshop_profile_usage AS usage
			ON usage.profile_id = intent.owner_profile_id
		WHERE intent.reserved_bytes > 0
			AND intent.quota_released_at IS NULL
			AND usage.profile_id IS NULL
	) THEN
		RAISE EXCEPTION 'Workshop billed publisher is missing its usage ledger'
			USING ERRCODE = '23514';
	END IF;

	IF EXISTS (
		SELECT usage.profile_id
		FROM workshop_profile_usage AS usage
		LEFT JOIN (
			SELECT content_owner_profile_id AS profile_id,
				sum(content_bytes)::bigint AS content_bytes
			FROM workshop_unpublished_quota_allocations
			WHERE content_owner_profile_id IS NOT NULL
			GROUP BY content_owner_profile_id
		) AS content ON content.profile_id = usage.profile_id
		LEFT JOIN (
			SELECT owner_profile_id AS profile_id,
				sum(byte_length)::bigint AS private_blob_bytes
			FROM workshop_private_image_objects
			WHERE state = 'active' AND quota_released_at IS NULL
			GROUP BY owner_profile_id
		) AS images ON images.profile_id = usage.profile_id
		WHERE usage.unpublished_content_bytes
			IS DISTINCT FROM coalesce(content.content_bytes, 0)
			OR usage.unpublished_private_blob_bytes
			IS DISTINCT FROM coalesce(images.private_blob_bytes, 0)
	) THEN
		RAISE EXCEPTION 'Workshop unpublished quota ledger backfill is inconsistent'
			USING ERRCODE = '23514';
	END IF;
END;
$validation$;
