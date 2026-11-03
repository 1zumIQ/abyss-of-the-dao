CREATE TYPE "public"."workshop_script_review_attempt_reason" AS ENUM('initial', 'retry');--> statement-breakpoint
CREATE TYPE "public"."workshop_script_review_attempt_status" AS ENUM('pending', 'running', 'completed', 'failed');--> statement-breakpoint
CREATE TABLE "workshop_script_review_attempts" (
	"attempt_id" uuid PRIMARY KEY NOT NULL,
	"submission_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"snapshot_hash" text NOT NULL,
	"reason" "workshop_script_review_attempt_reason" NOT NULL,
	"status" "workshop_script_review_attempt_status" DEFAULT 'pending' NOT NULL,
	"review_configuration_id" text NOT NULL,
	"agent_bypass_threshold" double precision NOT NULL,
	"report_pathname" text,
	"report_sha256" text,
	"report_byte_length" bigint,
	"report_etag" text,
	"failure_envelope" jsonb,
	"failure_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_script_review_attempts_id_v7" CHECK ("workshop_script_review_attempts"."attempt_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_script_review_attempts_snapshot_hash" CHECK ("workshop_script_review_attempts"."snapshot_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_script_review_attempts_review_configuration_id" CHECK (char_length("workshop_script_review_attempts"."review_configuration_id") between 1 and 128
      and "workshop_script_review_attempts"."review_configuration_id" ~ '^[a-z0-9][a-z0-9._-]*$'),
	CONSTRAINT "workshop_script_review_attempts_agent_bypass_threshold" CHECK ("workshop_script_review_attempts"."agent_bypass_threshold" between 0 and 1),
	CONSTRAINT "workshop_script_review_attempts_report_shape" CHECK ((("workshop_script_review_attempts"."report_pathname" is null) = ("workshop_script_review_attempts"."report_sha256" is null)
      and ("workshop_script_review_attempts"."report_pathname" is null) = ("workshop_script_review_attempts"."report_byte_length" is null)
      and ("workshop_script_review_attempts"."report_pathname" is null) = ("workshop_script_review_attempts"."report_etag" is null)
      and ("workshop_script_review_attempts"."report_pathname" is null or (
        "workshop_script_review_attempts"."report_pathname" = 'packages/' || "workshop_script_review_attempts"."package_record_id"::text
          || '/submissions/' || "workshop_script_review_attempts"."submission_id"::text
          || '/script-review/' || "workshop_script_review_attempts"."attempt_id"::text || '/report.json'
        and "workshop_script_review_attempts"."report_sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_script_review_attempts"."report_byte_length" between 1 and 9007199254740991
        and char_length("workshop_script_review_attempts"."report_etag") between 1 and 1024
      ))) is true),
	CONSTRAINT "workshop_script_review_attempts_failure_shape" CHECK ((("workshop_script_review_attempts"."failure_envelope" is null) = ("workshop_script_review_attempts"."failure_hash" is null)
      and ("workshop_script_review_attempts"."failure_hash" is null or "workshop_script_review_attempts"."failure_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_script_review_attempts"."failure_envelope" is null or (
        (
    jsonb_typeof("workshop_script_review_attempts"."failure_envelope") = 'object'
    and jsonb_typeof("workshop_script_review_attempts"."failure_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_script_review_attempts"."failure_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_script_review_attempts"."failure_envelope" ->> 'schemaVersion' = '1'
      ))) is true),
	CONSTRAINT "workshop_script_review_attempts_status_shape" CHECK ((("workshop_script_review_attempts"."status" = 'pending'
        and "workshop_script_review_attempts"."started_at" is null and "workshop_script_review_attempts"."settled_at" is null
        and "workshop_script_review_attempts"."report_pathname" is null and "workshop_script_review_attempts"."failure_envelope" is null)
      or ("workshop_script_review_attempts"."status" = 'running'
        and "workshop_script_review_attempts"."started_at" is not null and "workshop_script_review_attempts"."settled_at" is null
        and "workshop_script_review_attempts"."report_pathname" is null and "workshop_script_review_attempts"."failure_envelope" is null)
      or ("workshop_script_review_attempts"."status" = 'completed'
        and "workshop_script_review_attempts"."started_at" is not null and "workshop_script_review_attempts"."settled_at" is not null
        and "workshop_script_review_attempts"."report_pathname" is not null and "workshop_script_review_attempts"."failure_envelope" is null)
      or ("workshop_script_review_attempts"."status" = 'failed'
        and "workshop_script_review_attempts"."settled_at" is not null and "workshop_script_review_attempts"."failure_envelope" is not null)
    ) is true),
	CONSTRAINT "workshop_script_review_attempts_timestamps" CHECK (("workshop_script_review_attempts"."updated_at" >= "workshop_script_review_attempts"."created_at"
      and ("workshop_script_review_attempts"."started_at" is null or "workshop_script_review_attempts"."started_at" >= "workshop_script_review_attempts"."created_at")
      and ("workshop_script_review_attempts"."settled_at" is null
        or "workshop_script_review_attempts"."settled_at" >= coalesce("workshop_script_review_attempts"."started_at", "workshop_script_review_attempts"."created_at"))) is true)
);
--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD CONSTRAINT "workshop_script_review_attempts_submission_fk" FOREIGN KEY ("submission_id","package_record_id") REFERENCES "public"."workshop_submissions"("submission_id","package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_script_review_attempts_initial_unique" ON "workshop_script_review_attempts" USING btree ("submission_id") WHERE "workshop_script_review_attempts"."reason" = 'initial';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_script_review_attempts_active_unique" ON "workshop_script_review_attempts" USING btree ("submission_id") WHERE "workshop_script_review_attempts"."status" in ('pending', 'running');--> statement-breakpoint
CREATE INDEX "workshop_script_review_attempts_submission_created_idx" ON "workshop_script_review_attempts" USING btree ("submission_id","created_at","attempt_id");--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_script_review_attempt()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF NOT EXISTS (
			SELECT 1 FROM workshop_submissions
			WHERE submission_id = OLD.submission_id
		) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop script review attempts are immutable history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		NEW.created_at := database_now;
		NEW.updated_at := database_now;
		IF NEW.status IS DISTINCT FROM 'pending' THEN
			RAISE EXCEPTION 'Workshop script review attempts start pending'
				USING ERRCODE = '23514';
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM workshop_submission_lineage
			WHERE submission_id = NEW.submission_id
				AND snapshot_hash = NEW.snapshot_hash
		) THEN
			RAISE EXCEPTION 'Workshop script review attempt must bind its submitted snapshot'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.reason = 'retry' AND (
			NOT EXISTS (
				SELECT 1 FROM workshop_script_review_attempts
				WHERE submission_id = NEW.submission_id AND status = 'failed'
			)
			OR EXISTS (
				SELECT 1 FROM workshop_script_review_attempts
				WHERE submission_id = NEW.submission_id AND status = 'completed'
			)
		) THEN
			RAISE EXCEPTION 'Workshop script review attempt reason does not match its history'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	NEW.updated_at := database_now;
	IF NEW.attempt_id IS DISTINCT FROM OLD.attempt_id
		OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
		OR NEW.reason IS DISTINCT FROM OLD.reason
		OR NEW.review_configuration_id IS DISTINCT FROM OLD.review_configuration_id
		OR NEW.agent_bypass_threshold IS DISTINCT FROM OLD.agent_bypass_threshold
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop script review attempt identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.status = 'pending' AND NEW.status = 'running' THEN
		NEW.started_at := database_now;
		RETURN NEW;
	END IF;
	IF (OLD.status = 'running' AND NEW.status IN ('completed', 'failed'))
		OR (OLD.status = 'pending' AND NEW.status = 'failed') THEN
		NEW.started_at := OLD.started_at;
		NEW.settled_at := database_now;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'Invalid Workshop script review attempt state transition'
		USING ERRCODE = '23514';
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_script_review_attempts_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_script_review_attempts FOR EACH ROW EXECUTE FUNCTION workshop_guard_script_review_attempt();
