CREATE SEQUENCE "public"."workshop_trusted_catalog_revision_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "workshop_trusted_catalog_identity" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"database_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"revision" bigint DEFAULT nextval('workshop_trusted_catalog_revision_seq') NOT NULL,
	CONSTRAINT "workshop_trusted_catalog_identity_singleton" CHECK ("workshop_trusted_catalog_identity"."singleton"),
	CONSTRAINT "workshop_trusted_catalog_identity_revision" CHECK ("workshop_trusted_catalog_identity"."revision" > 0)
);

--> statement-breakpoint
CREATE FUNCTION public.workshop_advance_trusted_catalog_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $$
BEGIN
  UPDATE public.workshop_trusted_catalog_identity
    SET revision = nextval('public.workshop_trusted_catalog_revision_seq');
  RETURN NULL;
END;
$$;
