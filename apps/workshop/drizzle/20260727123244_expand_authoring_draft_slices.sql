CREATE TABLE "workshop_authoring_draft_slices" (
	"draft_id" uuid NOT NULL,
	"draft_revision" bigint NOT NULL,
	"kind" text NOT NULL,
	"item_key" text DEFAULT '' NOT NULL,
	"value_envelope" jsonb NOT NULL,
	"value_hash" text NOT NULL,
	"value_bytes" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_authoring_draft_slices_pk" PRIMARY KEY("draft_id","kind","item_key"),
	CONSTRAINT "workshop_authoring_draft_slices_revision_positive" CHECK ("workshop_authoring_draft_slices"."draft_revision" > 0 and "workshop_authoring_draft_slices"."draft_revision" between 0 and 9007199254740991),
	CONSTRAINT "workshop_authoring_draft_slices_address" CHECK ((
      "workshop_authoring_draft_slices"."kind" in ('basic', 'relations', 'readme', 'ordering', 'assets')
      and "workshop_authoring_draft_slices"."item_key" = ''
    ) or (
      "workshop_authoring_draft_slices"."kind" = 'entry'
      and "workshop_authoring_draft_slices"."item_key" ~ '^entry_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    ) or (
      "workshop_authoring_draft_slices"."kind" = 'style'
      and "workshop_authoring_draft_slices"."item_key" ~ '^assets/[a-z][a-z0-9_-]*\.css$'
    )),
	CONSTRAINT "workshop_authoring_draft_slices_value_envelope" CHECK ((
    jsonb_typeof("workshop_authoring_draft_slices"."value_envelope") = 'object'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_authoring_draft_slices"."value_envelope" -> 'data') = 'object'
  ) is true),
	CONSTRAINT "workshop_authoring_draft_slices_value_hash_format" CHECK ("workshop_authoring_draft_slices"."value_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_authoring_draft_slices_value_bytes_nonnegative" CHECK ("workshop_authoring_draft_slices"."value_bytes" between 0 and 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD COLUMN "base_content_hash" text;--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD COLUMN "base_payload_bytes" bigint;--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" ADD CONSTRAINT "workshop_authoring_draft_slices_draft_id_workshop_authoring_drafts_draft_id_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."workshop_authoring_drafts"("draft_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_initialize_draft_base_storage()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF NEW.base_content_hash IS NULL THEN
		NEW.base_content_hash := NEW.content_hash;
	END IF;
	IF NEW.base_payload_bytes IS NULL THEN
		NEW.base_payload_bytes := NEW.payload_bytes;
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_authoring_drafts_initialize_base_storage
BEFORE INSERT ON public.workshop_authoring_drafts
FOR EACH ROW EXECUTE FUNCTION public.workshop_initialize_draft_base_storage();
