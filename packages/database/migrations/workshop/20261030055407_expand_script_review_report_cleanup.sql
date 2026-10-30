CREATE TYPE "public"."workshop_script_review_report_cleanup_state" AS ENUM('pending', 'deleted', 'blocked');--> statement-breakpoint
ALTER TYPE "public"."workshop_cleanup_outbox_topic" ADD VALUE 'script_review_report_cleanup';--> statement-breakpoint
CREATE TABLE "workshop_script_review_report_cleanups" (
	"attempt_id" uuid PRIMARY KEY NOT NULL,
	"submission_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"report_pathname" text NOT NULL,
	"report_sha256" text NOT NULL,
	"report_byte_length" bigint NOT NULL,
	"report_etag" text NOT NULL,
	"state" "workshop_script_review_report_cleanup_state" DEFAULT 'pending' NOT NULL,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"failure_code" text,
	"next_attempt_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_script_review_report_cleanups_attempt_id_v7" CHECK ("workshop_script_review_report_cleanups"."attempt_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_script_review_report_cleanups_submission_id_v7" CHECK ("workshop_script_review_report_cleanups"."submission_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_script_review_report_cleanups_package_record_id_v7" CHECK ("workshop_script_review_report_cleanups"."package_record_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_script_review_report_cleanups_report_shape" CHECK (("workshop_script_review_report_cleanups"."report_pathname" = 'packages/' || "workshop_script_review_report_cleanups"."package_record_id"::text
        || '/submissions/' || "workshop_script_review_report_cleanups"."submission_id"::text
        || '/script-review/' || "workshop_script_review_report_cleanups"."attempt_id"::text || '/report.json'
      and "workshop_script_review_report_cleanups"."report_sha256" ~ '^[0-9a-f]{64}$'
      and "workshop_script_review_report_cleanups"."report_byte_length" between 1 and 9007199254740991
      and char_length("workshop_script_review_report_cleanups"."report_etag") between 1 and 1024) is true),
	CONSTRAINT "workshop_script_review_report_cleanups_failure_shape" CHECK (("workshop_script_review_report_cleanups"."failure_count" >= 0
      and ("workshop_script_review_report_cleanups"."failure_code" is null or "workshop_script_review_report_cleanups"."failure_code" ~ '^[A-Z][A-Z0-9_]{0,63}$')) is true),
	CONSTRAINT "workshop_script_review_report_cleanups_state_shape" CHECK ((("workshop_script_review_report_cleanups"."state" = 'pending'
        and "workshop_script_review_report_cleanups"."next_attempt_at" is not null and "workshop_script_review_report_cleanups"."settled_at" is null
        and ("workshop_script_review_report_cleanups"."failure_code" is null) = ("workshop_script_review_report_cleanups"."failure_count" = 0))
      or ("workshop_script_review_report_cleanups"."state" = 'deleted'
        and "workshop_script_review_report_cleanups"."next_attempt_at" is null and "workshop_script_review_report_cleanups"."settled_at" is not null
        and "workshop_script_review_report_cleanups"."failure_code" is null)
      or ("workshop_script_review_report_cleanups"."state" = 'blocked'
        and "workshop_script_review_report_cleanups"."next_attempt_at" is null and "workshop_script_review_report_cleanups"."settled_at" is not null
        and "workshop_script_review_report_cleanups"."failure_code" is not null)) is true),
	CONSTRAINT "workshop_script_review_report_cleanups_timestamps" CHECK (("workshop_script_review_report_cleanups"."updated_at" >= "workshop_script_review_report_cleanups"."created_at"
      and ("workshop_script_review_report_cleanups"."settled_at" is null or "workshop_script_review_report_cleanups"."settled_at" >= "workshop_script_review_report_cleanups"."created_at")) is true)
);
--> statement-breakpoint
CREATE INDEX "workshop_script_review_report_cleanups_package_idx" ON "workshop_script_review_report_cleanups" USING btree ("package_record_id","attempt_id");--> statement-breakpoint
CREATE INDEX "workshop_script_review_report_cleanups_pending_idx" ON "workshop_script_review_report_cleanups" USING btree ("next_attempt_at","attempt_id") WHERE "workshop_script_review_report_cleanups"."state" = 'pending';--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_script_review_report_cleanup()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop script review report cleanup is retained history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		-- Only a report descriptor its attempt recorded may be scheduled for
		-- deletion, and only while that attempt still exists to prove it.
		IF NEW.state <> 'pending'
			OR NEW.failure_count <> 0
			OR NEW.failure_code IS NOT NULL
			OR NEW.settled_at IS NOT NULL
			OR NOT EXISTS (
				SELECT 1 FROM workshop_script_review_attempts
				WHERE attempt_id = NEW.attempt_id
					AND submission_id = NEW.submission_id
					AND package_record_id = NEW.package_record_id
					AND report_pathname = NEW.report_pathname
					AND report_sha256 = NEW.report_sha256
					AND report_byte_length = NEW.report_byte_length
					AND report_etag = NEW.report_etag
			) THEN
			RAISE EXCEPTION 'Workshop script review report cleanup must copy a recorded report'
				USING ERRCODE = '23514';
		END IF;
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		NEW.next_attempt_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.state <> 'pending'
		OR NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.report_pathname IS DISTINCT FROM OLD.report_pathname
		OR NEW.report_sha256 IS DISTINCT FROM OLD.report_sha256
		OR NEW.report_byte_length IS DISTINCT FROM OLD.report_byte_length
		OR NEW.report_etag IS DISTINCT FROM OLD.report_etag
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop script review report cleanup identity and settled rows are immutable'
			USING ERRCODE = '23514';
	END IF;
	NEW.updated_at := database_now;
	-- A failed execution counts once and keeps the row pending until its retry time.
	IF NEW.state = 'pending'
		AND NEW.failure_count = OLD.failure_count + 1
		AND NEW.failure_code IS NOT NULL THEN
		RETURN NEW;
	END IF;
	IF NEW.state = 'deleted' AND NEW.failure_count = OLD.failure_count THEN
		NEW.failure_code := NULL;
		NEW.next_attempt_at := NULL;
		NEW.settled_at := database_now;
		RETURN NEW;
	END IF;
	-- An object whose identity differs from its descriptor is kept and the row settles blocked.
	IF NEW.state = 'blocked'
		AND NEW.failure_count = OLD.failure_count + 1
		AND NEW.failure_code IS NOT NULL THEN
		NEW.next_attempt_at := NULL;
		NEW.settled_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop script review report cleanup state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_script_review_report_cleanup_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_script_review_report_cleanups FOR EACH ROW EXECUTE FUNCTION workshop_guard_script_review_report_cleanup();
