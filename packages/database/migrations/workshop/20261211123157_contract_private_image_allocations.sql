-- Contract release: apply only after every Workshop Worker version serving the
-- target runs code without the rejected-revision shadow read (e60fb52fc and
-- later). Older Workers lock and compare these rows during recovery.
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
	RETURN OLD;
END;
$function$;
--> statement-breakpoint
DROP TABLE "workshop_unpublished_private_image_allocations";
