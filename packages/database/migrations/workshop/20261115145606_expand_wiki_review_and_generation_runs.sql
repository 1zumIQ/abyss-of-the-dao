CREATE TYPE "public"."workshop_wiki_generation_entry_outcome" AS ENUM('pending', 'skipped', 'selected', 'superseded', 'refused', 'failed');--> statement-breakpoint
CREATE TYPE "public"."workshop_wiki_generation_run_scope" AS ENUM('release', 'entries');--> statement-breakpoint
CREATE TYPE "public"."workshop_wiki_generation_run_status" AS ENUM('running', 'succeeded', 'partial', 'failed');--> statement-breakpoint
CREATE TYPE "public"."workshop_wiki_generation_run_trigger" AS ENUM('manual', 'source_event');--> statement-breakpoint
CREATE TABLE "workshop_wiki_generation_run_entries" (
	"run_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"lane" smallint,
	"outcome" "workshop_wiki_generation_entry_outcome" NOT NULL,
	"reason" text,
	"problems" text,
	"revision_id" uuid,
	"settled_at" timestamp with time zone,
	CONSTRAINT "workshop_wiki_generation_run_entries_pk" PRIMARY KEY("run_id","entry_id"),
	CONSTRAINT "workshop_wiki_generation_run_entries_outcome_shape" CHECK (("workshop_wiki_generation_run_entries"."lane" is null) = ("workshop_wiki_generation_run_entries"."outcome" = 'skipped')
        and ("workshop_wiki_generation_run_entries"."lane" is null or "workshop_wiki_generation_run_entries"."lane" between 0 and 3)
        and ("workshop_wiki_generation_run_entries"."settled_at" is null) = ("workshop_wiki_generation_run_entries"."outcome" = 'pending')
        and ("workshop_wiki_generation_run_entries"."revision_id" is not null) = ("workshop_wiki_generation_run_entries"."outcome" = 'selected')
        and ("workshop_wiki_generation_run_entries"."reason" is not null) = ("workshop_wiki_generation_run_entries"."outcome" in ('skipped', 'superseded', 'failed'))
        and ("workshop_wiki_generation_run_entries"."problems" is null or "workshop_wiki_generation_run_entries"."outcome" = 'refused')
        and ("workshop_wiki_generation_run_entries"."reason" is null or char_length("workshop_wiki_generation_run_entries"."reason") between 1 and 64)
        and ("workshop_wiki_generation_run_entries"."problems" is null or char_length("workshop_wiki_generation_run_entries"."problems") between 1 and 8000))
);
--> statement-breakpoint
CREATE TABLE "workshop_wiki_generation_runs" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"package_record_id" uuid NOT NULL,
	"release_id" uuid NOT NULL,
	"trigger" "workshop_wiki_generation_run_trigger" NOT NULL,
	"registry_request_id" uuid,
	"actor_profile_id" uuid,
	"retry_of_run_id" uuid,
	"scope" "workshop_wiki_generation_run_scope" NOT NULL,
	"rewrite" boolean NOT NULL,
	"fallback" boolean NOT NULL,
	"model" text NOT NULL,
	"sdk_revision" text NOT NULL,
	"lanes" smallint NOT NULL,
	"planned" integer NOT NULL,
	"written" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"status" "workshop_wiki_generation_run_status" DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "workshop_wiki_generation_runs_trigger_shape" CHECK (("workshop_wiki_generation_runs"."trigger" = 'manual'
          and "workshop_wiki_generation_runs"."actor_profile_id" is not null and "workshop_wiki_generation_runs"."registry_request_id" is null)
        or ("workshop_wiki_generation_runs"."trigger" = 'source_event'
          and "workshop_wiki_generation_runs"."actor_profile_id" is null and "workshop_wiki_generation_runs"."registry_request_id" is not null
          and "workshop_wiki_generation_runs"."retry_of_run_id" is null)),
	CONSTRAINT "workshop_wiki_generation_runs_counts" CHECK ("workshop_wiki_generation_runs"."lanes" between 1 and 4
        and "workshop_wiki_generation_runs"."planned" >= 1
        and "workshop_wiki_generation_runs"."written" >= 0 and "workshop_wiki_generation_runs"."skipped" >= 0 and "workshop_wiki_generation_runs"."failed" >= 0
        and "workshop_wiki_generation_runs"."written" + "workshop_wiki_generation_runs"."failed" <= "workshop_wiki_generation_runs"."planned" + "workshop_wiki_generation_runs"."skipped"),
	CONSTRAINT "workshop_wiki_generation_runs_status_shape" CHECK (("workshop_wiki_generation_runs"."status" = 'running') = ("workshop_wiki_generation_runs"."finished_at" is null)
        and ("workshop_wiki_generation_runs"."finished_at" is null or "workshop_wiki_generation_runs"."finished_at" >= "workshop_wiki_generation_runs"."started_at")
        and char_length("workshop_wiki_generation_runs"."model") between 1 and 200
        and char_length("workshop_wiki_generation_runs"."sdk_revision") between 1 and 64)
);
--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD COLUMN "visibility_reason" text;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD COLUMN "reviewed_by_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_run_entries" ADD CONSTRAINT "workshop_wiki_generation_run_entries_run_id_workshop_wiki_generation_runs_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."workshop_wiki_generation_runs"("run_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_run_entries" ADD CONSTRAINT "workshop_wiki_generation_run_entries_entry_id_workshop_package_entry_identities_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."workshop_package_entry_identities"("entry_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_run_entries" ADD CONSTRAINT "workshop_wiki_generation_run_entries_revision_fk" FOREIGN KEY ("revision_id","entry_id") REFERENCES "public"."workshop_wiki_entry_revisions"("revision_id","entry_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_runs" ADD CONSTRAINT "workshop_wiki_generation_runs_registry_request_id_workshop_registry_publication_requests_request_id_fk" FOREIGN KEY ("registry_request_id") REFERENCES "public"."workshop_registry_publication_requests"("request_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_runs" ADD CONSTRAINT "workshop_wiki_generation_runs_actor_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("actor_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_runs" ADD CONSTRAINT "workshop_wiki_generation_runs_release_fk" FOREIGN KEY ("package_record_id","release_id") REFERENCES "public"."workshop_package_releases"("package_record_id","release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_runs" ADD CONSTRAINT "workshop_wiki_generation_runs_retry_fk" FOREIGN KEY ("retry_of_run_id") REFERENCES "public"."workshop_wiki_generation_runs"("run_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_wiki_generation_run_entries_entry_idx" ON "workshop_wiki_generation_run_entries" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "workshop_wiki_generation_runs_started_idx" ON "workshop_wiki_generation_runs" USING btree ("started_at","run_id");--> statement-breakpoint
CREATE INDEX "workshop_wiki_generation_runs_package_idx" ON "workshop_wiki_generation_runs" USING btree ("package_record_id","started_at");--> statement-breakpoint
CREATE INDEX "workshop_wiki_generation_runs_retry_idx" ON "workshop_wiki_generation_runs" USING btree ("retry_of_run_id") WHERE "workshop_wiki_generation_runs"."retry_of_run_id" is not null;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD CONSTRAINT "workshop_wiki_entry_revisions_reviewed_by_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("reviewed_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD CONSTRAINT "workshop_wiki_entry_revisions_review_shape" CHECK (("workshop_wiki_entry_revisions"."reviewed_at" is null) = ("workshop_wiki_entry_revisions"."reviewed_by_profile_id" is null)
        and ("workshop_wiki_entry_revisions"."reviewed_at" is null or (
          "workshop_wiki_entry_revisions"."content_author" = 'agent' and "workshop_wiki_entry_revisions"."reviewed_at" >= "workshop_wiki_entry_revisions"."created_at"
        )));--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD CONSTRAINT "workshop_wiki_entry_revisions_visibility_reason_shape" CHECK ("workshop_wiki_entry_revisions"."visibility_reason" is null or (
        "workshop_wiki_entry_revisions"."visibility" = 'hidden' and char_length("workshop_wiki_entry_revisions"."visibility_reason") between 1 and 1000
      ));--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_wiki_entry_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	-- A revision is permanent history; marking an Agent revision reviewed is its one change.
	IF OLD.reviewed_at IS NOT NULL
		OR NEW.reviewed_at IS NULL
		OR (
			NEW.revision_id, NEW.entry_id, NEW.parent_revision_id, NEW.source_release_id, NEW.document,
			NEW.content_author, NEW.content_author_profile_id, NEW.content_model,
			NEW.content_writing_rule_revision, NEW.actor_profile_id, NEW.visibility,
			NEW.visibility_reason, NEW.created_at
		) IS DISTINCT FROM (
			OLD.revision_id, OLD.entry_id, OLD.parent_revision_id, OLD.source_release_id, OLD.document,
			OLD.content_author, OLD.content_author_profile_id, OLD.content_model,
			OLD.content_writing_rule_revision, OLD.actor_profile_id, OLD.visibility,
			OLD.visibility_reason, OLD.created_at
		) THEN
		RAISE EXCEPTION 'Workshop Wiki revisions are immutable except for one review marker'
			USING ERRCODE = '23514';
	END IF;
	NEW.reviewed_at := statement_timestamp();
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_wiki_entry_revision_guard BEFORE UPDATE ON workshop_wiki_entry_revisions FOR EACH ROW EXECUTE FUNCTION workshop_guard_wiki_entry_revision();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_wiki_generation_run()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Wiki generation runs are retained history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.status <> 'running' OR NEW.written <> 0 OR NEW.failed <> 0 OR NEW.finished_at IS NOT NULL THEN
			RAISE EXCEPTION 'A Workshop Wiki generation run starts running with nothing settled'
				USING ERRCODE = '23514';
		END IF;
		NEW.started_at := database_now;
		RETURN NEW;
	END IF;
	IF OLD.status <> 'running'
		OR (
			NEW.run_id, NEW.package_record_id, NEW.release_id, NEW.trigger, NEW.registry_request_id,
			NEW.actor_profile_id, NEW.retry_of_run_id, NEW.scope, NEW.rewrite, NEW.fallback, NEW.model,
			NEW.sdk_revision, NEW.lanes, NEW.planned, NEW.started_at
		) IS DISTINCT FROM (
			OLD.run_id, OLD.package_record_id, OLD.release_id, OLD.trigger, OLD.registry_request_id,
			OLD.actor_profile_id, OLD.retry_of_run_id, OLD.scope, OLD.rewrite, OLD.fallback, OLD.model,
			OLD.sdk_revision, OLD.lanes, OLD.planned, OLD.started_at
		)
		OR NEW.written < OLD.written
		OR NEW.skipped < OLD.skipped
		OR NEW.failed < OLD.failed THEN
		RAISE EXCEPTION 'Workshop Wiki generation run identity and finished runs are immutable'
			USING ERRCODE = '23514';
	END IF;
	NEW.finished_at := CASE WHEN NEW.status = 'running' THEN NULL ELSE database_now END;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_wiki_generation_run_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_wiki_generation_runs FOR EACH ROW EXECUTE FUNCTION workshop_guard_wiki_generation_run();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_wiki_generation_run_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop Wiki generation outcomes are retained history'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.outcome NOT IN ('pending', 'skipped') THEN
			RAISE EXCEPTION 'A Workshop Wiki generation outcome starts pending or skipped'
				USING ERRCODE = '23514';
		END IF;
		NEW.settled_at := CASE WHEN NEW.outcome = 'skipped' THEN database_now ELSE NULL END;
		RETURN NEW;
	END IF;
	-- A lane settles each of its entries once.
	IF OLD.outcome <> 'pending'
		OR NEW.outcome IN ('pending', 'skipped')
		OR (NEW.run_id, NEW.entry_id, NEW.lane) IS DISTINCT FROM (OLD.run_id, OLD.entry_id, OLD.lane) THEN
		RAISE EXCEPTION 'A Workshop Wiki generation outcome settles once'
			USING ERRCODE = '23514';
	END IF;
	NEW.settled_at := database_now;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_wiki_generation_run_entry_guard BEFORE INSERT OR DELETE OR UPDATE ON workshop_wiki_generation_run_entries FOR EACH ROW EXECUTE FUNCTION workshop_guard_wiki_generation_run_entry();
