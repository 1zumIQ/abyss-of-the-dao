CREATE OR REPLACE FUNCTION public.workshop_try_public_display_name(value text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE STRICT
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	character_index integer;
	code_point integer;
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

	RETURN nullif(normalize(btrim("value", trim_characters), NFC), '');
END;
$function$;
--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" DROP CONSTRAINT "workshop_publisher_profiles_public_display_name";--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" DROP CONSTRAINT "workshop_publisher_profiles_public_projection_source";--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD CONSTRAINT "workshop_publisher_profiles_public_projection_source" CHECK (("workshop_publisher_profiles"."public_display_name" in (
      workshop_try_public_display_name("workshop_publisher_profiles"."last_known_display_name"),
      workshop_try_public_display_name("workshop_publisher_profiles"."last_known_username")
    )) is true);
--> statement-breakpoint
DROP FUNCTION public.workshop_utf16_length(text);
