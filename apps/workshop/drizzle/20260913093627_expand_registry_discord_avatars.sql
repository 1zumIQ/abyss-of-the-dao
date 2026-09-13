ALTER TABLE "workshop_publisher_profiles" ADD COLUMN "public_avatar_url" text;
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_source_v3" CHECK ((
    jsonb_typeof("workshop_registry_publication_requests"."source_envelope") = 'object'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' in ('1', '2', '3')
        and "workshop_registry_publication_requests"."source_hash" ~ '^[0-9a-f]{64}$') NOT VALID;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_profile_public_projection()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.public_display_name IS NULL THEN
			NEW.public_display_name := coalesce(
				workshop_try_public_display_name(NEW.last_known_display_name),
				workshop_try_public_display_name(NEW.last_known_username)
			);
		END IF;
		NEW.public_projection_changed_at := NEW.created_at;
		IF NEW.public_display_name IS NULL
			OR NEW.public_projection_revision <> 0 THEN
			RAISE EXCEPTION 'Workshop publisher public projection must start at revision zero'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	IF NEW.public_display_name IS NOT DISTINCT FROM OLD.public_display_name
      AND NEW.public_avatar_url IS NOT DISTINCT FROM OLD.public_avatar_url THEN
		IF NEW.public_projection_revision IS DISTINCT FROM OLD.public_projection_revision
			OR NEW.public_projection_changed_at
				IS DISTINCT FROM OLD.public_projection_changed_at THEN
			RAISE EXCEPTION 'Workshop publisher public projection is immutable without a name or avatar change'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	IF OLD.public_projection_revision = 9007199254740991
		OR NEW.public_projection_revision IS DISTINCT FROM OLD.public_projection_revision + 1
		OR NEW.public_projection_changed_at <= OLD.public_projection_changed_at
		OR NEW.updated_at < NEW.public_projection_changed_at THEN
		RAISE EXCEPTION 'Invalid Workshop publisher public projection transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
