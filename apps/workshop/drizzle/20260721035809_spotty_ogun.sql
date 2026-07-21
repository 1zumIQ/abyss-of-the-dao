CREATE FUNCTION "workshop_utf16_length"("value" text) RETURNS integer
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
	character_index integer;
	code_point integer;
	result integer := char_length("value");
BEGIN
	FOR character_index IN 1..char_length("value") LOOP
		code_point := ascii(substr("value", character_index, 1));
		IF code_point > 65535 THEN
			result := result + 1;
		END IF;
	END LOOP;
	RETURN result;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "workshop_try_public_display_name"("value" text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
	character_index integer;
	code_point integer;
	projected text;
	trim_characters constant text := chr(9) || chr(10) || chr(11) || chr(12)
		|| chr(13) || chr(32) || chr(160) || chr(5760) || chr(8192) || chr(8193)
		|| chr(8194) || chr(8195) || chr(8196) || chr(8197) || chr(8198)
		|| chr(8199) || chr(8200) || chr(8201) || chr(8202) || chr(8232)
		|| chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279);
BEGIN
	FOR character_index IN 1..char_length("value") LOOP
		code_point := ascii(substr("value", character_index, 1));
		IF code_point BETWEEN 0 AND 31
			OR code_point BETWEEN 127 AND 159
			OR code_point IN (1564, 8206, 8207, 8232, 8233)
			OR code_point BETWEEN 8234 AND 8238
			OR code_point BETWEEN 8294 AND 8297 THEN
			RETURN NULL;
		END IF;
	END LOOP;

	projected := normalize(btrim("value", trim_characters), NFC);
	IF workshop_utf16_length(projected) NOT BETWEEN 1 AND 100 THEN
		RETURN NULL;
	END IF;
	RETURN projected;
END;
$$;--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD COLUMN "public_display_name" text;--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD COLUMN "public_projection_revision" bigint;--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD COLUMN "public_projection_changed_at" timestamp with time zone;--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM workshop_publisher_profiles
		WHERE workshop_utf16_length(last_known_username) NOT BETWEEN 1 AND 80
			OR workshop_utf16_length(last_known_display_name) NOT BETWEEN 1 AND 100
			OR coalesce(
				workshop_try_public_display_name(last_known_display_name),
				workshop_try_public_display_name(last_known_username)
			) IS NULL
	) THEN
		RAISE EXCEPTION 'Workshop publisher identity has no safe public display name'
			USING ERRCODE = '23514';
	END IF;

	UPDATE workshop_publisher_profiles
	SET public_display_name = coalesce(
			workshop_try_public_display_name(last_known_display_name),
			workshop_try_public_display_name(last_known_username)
		),
		public_projection_revision = 0,
		public_projection_changed_at = updated_at;
END;
$$;--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles"
	ALTER COLUMN "public_display_name" SET NOT NULL,
	ALTER COLUMN "public_projection_revision" SET DEFAULT 0,
	ALTER COLUMN "public_projection_revision" SET NOT NULL,
	ALTER COLUMN "public_projection_changed_at" SET DEFAULT now(),
	ALTER COLUMN "public_projection_changed_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD CONSTRAINT "workshop_publisher_profiles_public_display_name" CHECK ("workshop_publisher_profiles"."public_display_name" is not distinct from
      workshop_try_public_display_name("workshop_publisher_profiles"."public_display_name"));--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD CONSTRAINT "workshop_publisher_profiles_public_projection_source" CHECK ("workshop_publisher_profiles"."public_display_name" is not distinct from coalesce(
      workshop_try_public_display_name("workshop_publisher_profiles"."last_known_display_name"),
      workshop_try_public_display_name("workshop_publisher_profiles"."last_known_username")
    ));--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD CONSTRAINT "workshop_publisher_profiles_public_projection_revision_range" CHECK ("workshop_publisher_profiles"."public_projection_revision" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD CONSTRAINT "workshop_publisher_profiles_public_projection_time" CHECK ("workshop_publisher_profiles"."public_projection_changed_at" >= "workshop_publisher_profiles"."created_at"
      and "workshop_publisher_profiles"."updated_at" >= "workshop_publisher_profiles"."public_projection_changed_at");--> statement-breakpoint
CREATE FUNCTION "workshop_guard_profile_public_projection"() RETURNS trigger
LANGUAGE plpgsql AS $$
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

	IF NEW.public_display_name IS NOT DISTINCT FROM OLD.public_display_name THEN
		IF NEW.public_projection_revision IS DISTINCT FROM OLD.public_projection_revision
			OR NEW.public_projection_changed_at
				IS DISTINCT FROM OLD.public_projection_changed_at THEN
			RAISE EXCEPTION 'Workshop publisher public projection is immutable without a name change'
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
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_publisher_profiles_public_projection_guard"
BEFORE INSERT OR UPDATE ON "workshop_publisher_profiles"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_profile_public_projection"();--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles"
ENABLE ALWAYS TRIGGER "workshop_publisher_profiles_public_projection_guard";
