ALTER TABLE "workshop_wiki_generation_run_entries" DROP CONSTRAINT "workshop_wiki_generation_run_entries_outcome_shape";--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_run_entries" DROP CONSTRAINT "workshop_wiki_generation_run_entries_proposal_shape";--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_run_entries" ADD COLUMN "accepted_revision_pruned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_run_entries" ADD CONSTRAINT "workshop_wiki_generation_run_entries_outcome_shape" CHECK (("workshop_wiki_generation_run_entries"."lane" is null) = ("workshop_wiki_generation_run_entries"."outcome" = 'skipped')
        and ("workshop_wiki_generation_run_entries"."lane" is null or "workshop_wiki_generation_run_entries"."lane" between 0 and 3)
        and ("workshop_wiki_generation_run_entries"."settled_at" is null) = ("workshop_wiki_generation_run_entries"."outcome" = 'pending')
        and ("workshop_wiki_generation_run_entries"."revision_id" is null or "workshop_wiki_generation_run_entries"."outcome" = 'selected')
        and ("workshop_wiki_generation_run_entries"."reason" is not null) = ("workshop_wiki_generation_run_entries"."outcome" in ('skipped', 'superseded', 'failed'))
        and ("workshop_wiki_generation_run_entries"."problems" is null or "workshop_wiki_generation_run_entries"."outcome" = 'refused')
        and ("workshop_wiki_generation_run_entries"."reason" is null or char_length("workshop_wiki_generation_run_entries"."reason") between 1 and 64)
        and ("workshop_wiki_generation_run_entries"."problems" is null or char_length("workshop_wiki_generation_run_entries"."problems") between 1 and 8000));--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_run_entries" ADD CONSTRAINT "workshop_wiki_generation_run_entries_proposal_shape" CHECK (("workshop_wiki_generation_run_entries"."proposal" is not null) = ("workshop_wiki_generation_run_entries"."outcome"::text = 'proposed')
        and (not "workshop_wiki_generation_run_entries"."accepted_revision_pruned" or "workshop_wiki_generation_run_entries"."outcome"::text = 'proposed'));
--> statement-breakpoint
-- Runtime roles retain the ordinary immutability rules, even if they set the maintenance flag.
CREATE FUNCTION public.workshop_wiki_history_maintenance_allowed(relation_id oid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
 SELECT current_setting('daoyuan.wiki_history_prune', true) IS NOT DISTINCT FROM 'on'
   AND current_user = pg_get_userbyid(relowner)
 FROM pg_class
 WHERE oid = relation_id;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_wiki_entry_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF workshop_wiki_history_maintenance_allowed(TG_RELID) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop Wiki revisions are retained history' USING ERRCODE = '23514';
	END IF;
	IF OLD.parent_revision_id IS NOT NULL AND NEW.parent_revision_id IS NULL
		AND workshop_wiki_history_maintenance_allowed(TG_RELID)
		AND (to_jsonb(NEW) - 'parent_revision_id') = (to_jsonb(OLD) - 'parent_revision_id')
	THEN
		RETURN NEW;
	END IF;
	-- Marking an Agent revision reviewed is the only ordinary update.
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
CREATE TRIGGER workshop_wiki_entry_revision_delete_guard
 BEFORE DELETE ON public.workshop_wiki_entry_revisions
 FOR EACH ROW EXECUTE FUNCTION public.workshop_guard_wiki_entry_revision();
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
		IF OLD.status <> 'running' AND workshop_wiki_history_maintenance_allowed(TG_RELID) THEN
			RETURN OLD;
		END IF;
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
	IF OLD.status <> 'running' AND OLD.retry_of_run_id IS NOT NULL AND NEW.retry_of_run_id IS NULL
		AND workshop_wiki_history_maintenance_allowed(TG_RELID)
		AND (to_jsonb(NEW) - 'retry_of_run_id') = (to_jsonb(OLD) - 'retry_of_run_id')
	THEN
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
CREATE OR REPLACE FUNCTION public.workshop_guard_wiki_generation_run_entry()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
	database_now timestamp with time zone := statement_timestamp();
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF OLD.outcome <> 'pending' AND workshop_wiki_history_maintenance_allowed(TG_RELID) THEN
			RETURN OLD;
		END IF;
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
	IF OLD.outcome = 'selected' AND OLD.revision_id IS NOT NULL AND NEW.revision_id IS NULL
		AND workshop_wiki_history_maintenance_allowed(TG_RELID)
		AND (to_jsonb(NEW) - 'revision_id') = (to_jsonb(OLD) - 'revision_id')
	THEN
		RETURN NEW;
	END IF;
	IF OLD.outcome::text = 'proposed' AND NOT OLD.accepted_revision_pruned AND NEW.accepted_revision_pruned
		AND workshop_wiki_history_maintenance_allowed(TG_RELID)
		AND (to_jsonb(NEW) - 'accepted_revision_pruned') = (to_jsonb(OLD) - 'accepted_revision_pruned')
	THEN
		RETURN NEW;
	END IF;
	IF OLD.outcome <> 'pending'
		OR NEW.outcome IN ('pending', 'skipped')
		OR (NEW.outcome = 'selected' AND NEW.revision_id IS NULL)
		OR NEW.accepted_revision_pruned
		OR (NEW.run_id, NEW.entry_id, NEW.lane) IS DISTINCT FROM (OLD.run_id, OLD.entry_id, OLD.lane) THEN
		RAISE EXCEPTION 'A Workshop Wiki generation outcome settles once'
			USING ERRCODE = '23514';
	END IF;
	NEW.settled_at := database_now;
	RETURN NEW;
END;
$function$;
