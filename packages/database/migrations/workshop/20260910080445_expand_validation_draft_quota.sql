-- Frozen submission and publication evidence is retained outside the temporary Draft budget.
CREATE OR REPLACE FUNCTION public.workshop_validate_snapshot_quota()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	retained_count integer;
	retained_bytes bigint;
BEGIN
	PERFORM 1
	FROM workshop_publisher_profiles AS profile
	WHERE profile.profile_id = NEW.created_by_profile_id
	FOR UPDATE;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop validation snapshot owner is missing'
			USING ERRCODE = '23503';
	END IF;
	SELECT count(*)::integer, coalesce(sum(snapshot.payload_bytes), 0)::bigint
	INTO retained_count, retained_bytes
	FROM workshop_validation_snapshots AS snapshot
	JOIN workshop_authoring_drafts AS draft ON draft.draft_id = snapshot.draft_id
	JOIN workshop_package_version_workflows AS workflow
		ON workflow.work_item_id = snapshot.work_item_id
	WHERE snapshot.created_by_profile_id = NEW.created_by_profile_id
		AND draft.frozen_at IS NULL
		AND workflow.status = 'draft';
	IF NEW.payload_bytes > 16777216
		OR retained_count >= 32
		OR retained_bytes + NEW.payload_bytes > 268435456 THEN
		RAISE EXCEPTION 'Workshop validation snapshot retention quota exceeded'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
