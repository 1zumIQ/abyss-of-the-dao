CREATE TABLE "workshop_approval_card_manifests" (
	"manifest_hash" text PRIMARY KEY NOT NULL,
	"manifest_envelope" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_approval_card_manifest()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	-- Frozen approval plans name these rows by content hash for as long as they are kept.
	RAISE EXCEPTION 'Workshop approval CardManifests are immutable'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_approval_card_manifests_guard BEFORE DELETE OR UPDATE ON workshop_approval_card_manifests FOR EACH ROW EXECUTE FUNCTION workshop_guard_approval_card_manifest();
