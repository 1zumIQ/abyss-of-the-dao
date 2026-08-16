-- Phase 0: this pre-launch final-state change is only valid on an empty Workshop database.
DO $rebaseline$
DECLARE
	table_name text;
	has_rows boolean;
BEGIN
	FOR table_name IN
		SELECT tablename
		FROM pg_catalog.pg_tables
		WHERE schemaname = 'public'
			AND tablename LIKE 'workshop\_%' ESCAPE '\'
		ORDER BY tablename
	LOOP
		EXECUTE format(
			'SELECT EXISTS (SELECT 1 FROM public.%I LIMIT 1)',
			table_name
		) INTO has_rows;
		IF has_rows THEN
			RAISE EXCEPTION
				'Workshop cleanup Queues require an empty rebaseline database; found rows in %',
				table_name
				USING ERRCODE = '55000';
		END IF;
	END LOOP;
END;
$rebaseline$;
--> statement-breakpoint
-- Phase 1: add the current-only cleanup handoff contract.
CREATE TYPE "public"."workshop_cleanup_outbox_topic" AS ENUM('asset_expiry', 'asset_gc', 'publication_cleanup');--> statement-breakpoint
CREATE TABLE "workshop_cleanup_outbox" (
	"outbox_id" uuid PRIMARY KEY NOT NULL,
	"topic" "workshop_cleanup_outbox_topic" NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"available_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_cleanup_outbox_aggregate_unique" UNIQUE("topic","aggregate_id"),
	CONSTRAINT "workshop_cleanup_outbox_id_v7" CHECK ("workshop_cleanup_outbox"."outbox_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_cleanup_outbox_aggregate_id_v7" CHECK ("workshop_cleanup_outbox"."aggregate_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_cleanup_outbox_payload_envelope" CHECK ((
    jsonb_typeof("workshop_cleanup_outbox"."payload") = 'object'
    and jsonb_typeof("workshop_cleanup_outbox"."payload" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_cleanup_outbox"."payload" -> 'data') = 'object'
  ) is true)
);
--> statement-breakpoint
CREATE INDEX "workshop_cleanup_outbox_pending_idx" ON "workshop_cleanup_outbox" USING btree ("topic","created_at","outbox_id");
