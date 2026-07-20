CREATE TYPE "public"."workshop_release_publication_status" AS ENUM('pending', 'running', 'failed', 'succeeded');--> statement-breakpoint
CREATE TYPE "public"."workshop_review_decision_outcome" AS ENUM('approved', 'rejected');--> statement-breakpoint
CREATE TABLE "workshop_release_publications" (
	"release_publication_id" uuid PRIMARY KEY NOT NULL,
	"approval_decision_id" uuid NOT NULL,
	"decision_outcome" "workshop_review_decision_outcome" DEFAULT 'approved' NOT NULL,
	"submission_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"work_item_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"snapshot_hash" text NOT NULL,
	"validation_run_id" uuid NOT NULL,
	"ruleset_version" text NOT NULL,
	"ruleset_manifest_hash" text NOT NULL,
	"report_hash" text NOT NULL,
	"content_hash" text NOT NULL,
	"package_id" text NOT NULL,
	"version" text NOT NULL,
	"status" "workshop_release_publication_status" DEFAULT 'pending' NOT NULL,
	"input_envelope" jsonb NOT NULL,
	"input_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_release_publications_decision_unique" UNIQUE("approval_decision_id"),
	CONSTRAINT "workshop_release_publications_submission_unique" UNIQUE("submission_id"),
	CONSTRAINT "workshop_release_publications_work_item_unique" UNIQUE("work_item_id"),
	CONSTRAINT "workshop_release_publications_package_version_unique" UNIQUE("package_record_id","version"),
	CONSTRAINT "workshop_release_publications_id_v7" CHECK ("workshop_release_publications"."release_publication_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_release_publications_approved_only" CHECK ("workshop_release_publications"."decision_outcome" = 'approved'),
	CONSTRAINT "workshop_release_publications_hashes_format" CHECK ("workshop_release_publications"."snapshot_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_release_publications"."ruleset_manifest_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_release_publications"."report_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_release_publications"."content_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_release_publications"."input_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_release_publications_input_envelope" CHECK ((
      (
    jsonb_typeof("workshop_release_publications"."input_envelope") = 'object'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '1'
      and "workshop_release_publications"."input_envelope" #>> '{data,releasePublicationId}'
        = "workshop_release_publications"."release_publication_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,approvalDecisionId}'
        = "workshop_release_publications"."approval_decision_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,submissionId}' = "workshop_release_publications"."submission_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,packageRecordId}'
        = "workshop_release_publications"."package_record_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,workItemId}' = "workshop_release_publications"."work_item_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,snapshotId}' = "workshop_release_publications"."snapshot_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,snapshotHash}' = "workshop_release_publications"."snapshot_hash"
      and "workshop_release_publications"."input_envelope" #>> '{data,validationRunId}'
        = "workshop_release_publications"."validation_run_id"::text
      and "workshop_release_publications"."input_envelope" #>> '{data,rulesetVersion}' = "workshop_release_publications"."ruleset_version"
      and "workshop_release_publications"."input_envelope" #>> '{data,rulesetManifestHash}'
        = "workshop_release_publications"."ruleset_manifest_hash"
      and "workshop_release_publications"."input_envelope" #>> '{data,reportHash}' = "workshop_release_publications"."report_hash"
      and "workshop_release_publications"."input_envelope" #>> '{data,contentHash}' = "workshop_release_publications"."content_hash"
      and "workshop_release_publications"."input_envelope" #>> '{data,packageId}' = "workshop_release_publications"."package_id"
      and "workshop_release_publications"."input_envelope" #>> '{data,version}' = "workshop_release_publications"."version"
    ) is true),
	CONSTRAINT "workshop_release_publications_version_format" CHECK ("workshop_release_publications"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$')
);
--> statement-breakpoint
CREATE TABLE "workshop_review_decisions" (
	"decision_id" uuid PRIMARY KEY NOT NULL,
	"submission_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"work_item_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"snapshot_hash" text NOT NULL,
	"validation_run_id" uuid NOT NULL,
	"ruleset_version" text NOT NULL,
	"ruleset_manifest_hash" text NOT NULL,
	"report_hash" text NOT NULL,
	"content_hash" text NOT NULL,
	"package_id" text NOT NULL,
	"version" text NOT NULL,
	"outcome" "workshop_review_decision_outcome" NOT NULL,
	"reviewer_profile_id" uuid NOT NULL,
	"reviewer_effective_role" "workshop_role" NOT NULL,
	"details_envelope" jsonb NOT NULL,
	"details_hash" text NOT NULL,
	"audit_event_id" uuid NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_review_decisions_submission_unique" UNIQUE("submission_id"),
	CONSTRAINT "workshop_review_decisions_audit_unique" UNIQUE("audit_event_id"),
	CONSTRAINT "workshop_review_decisions_outcome_unique" UNIQUE("decision_id","outcome"),
	CONSTRAINT "workshop_review_decisions_approved_lineage_unique" UNIQUE("decision_id","outcome","submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","validation_run_id","ruleset_version","ruleset_manifest_hash","report_hash","content_hash","package_id","version"),
	CONSTRAINT "workshop_review_decisions_id_v7" CHECK ("workshop_review_decisions"."decision_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_review_decisions_audit_id_v7" CHECK ("workshop_review_decisions"."audit_event_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_review_decisions_hashes_format" CHECK ("workshop_review_decisions"."snapshot_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_review_decisions"."ruleset_manifest_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_review_decisions"."report_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_review_decisions"."content_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_review_decisions"."details_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_review_decisions_details_envelope" CHECK ((
      (
    jsonb_typeof("workshop_review_decisions"."details_envelope") = 'object'
    and jsonb_typeof("workshop_review_decisions"."details_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_review_decisions"."details_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_review_decisions"."details_envelope" ->> 'schemaVersion' = '1'
      and "workshop_review_decisions"."details_envelope" #>> '{data,outcome}' = "workshop_review_decisions"."outcome"::text
      and (
        ("workshop_review_decisions"."outcome" = 'approved'
          and jsonb_typeof("workshop_review_decisions"."details_envelope" #> '{data,note}')
            in ('null', 'string')
          and (jsonb_typeof("workshop_review_decisions"."details_envelope" #> '{data,note}') = 'null'
            or char_length("workshop_review_decisions"."details_envelope" #>> '{data,note}') <= 2000))
        or ("workshop_review_decisions"."outcome" = 'rejected'
          and jsonb_typeof("workshop_review_decisions"."details_envelope" #> '{data,reason}') = 'string'
          and char_length(btrim("workshop_review_decisions"."details_envelope" #>> '{data,reason}')) > 0
          and char_length("workshop_review_decisions"."details_envelope" #>> '{data,reason}') <= 4000
          and jsonb_typeof("workshop_review_decisions"."details_envelope" #> '{data,feedback}') = 'array'
          and jsonb_array_length("workshop_review_decisions"."details_envelope" #> '{data,feedback}') <= 256)
      )
    ) is true),
	CONSTRAINT "workshop_review_decisions_version_format" CHECK ("workshop_review_decisions"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$')
);
--> statement-breakpoint
CREATE TABLE "workshop_review_feedback" (
	"feedback_id" uuid PRIMARY KEY NOT NULL,
	"review_decision_id" uuid NOT NULL,
	"decision_outcome" "workshop_review_decision_outcome" DEFAULT 'rejected' NOT NULL,
	"ordinal" integer NOT NULL,
	"feedback_envelope" jsonb NOT NULL,
	"feedback_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_review_feedback_decision_ordinal_unique" UNIQUE("review_decision_id","ordinal"),
	CONSTRAINT "workshop_review_feedback_id_v7" CHECK ("workshop_review_feedback"."feedback_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_review_feedback_ordinal" CHECK ("workshop_review_feedback"."ordinal" >= 0),
	CONSTRAINT "workshop_review_feedback_rejected_only" CHECK ("workshop_review_feedback"."decision_outcome" = 'rejected'),
	CONSTRAINT "workshop_review_feedback_hash_format" CHECK ("workshop_review_feedback"."feedback_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_review_feedback_envelope" CHECK ((
      (
    jsonb_typeof("workshop_review_feedback"."feedback_envelope") = 'object'
    and jsonb_typeof("workshop_review_feedback"."feedback_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_review_feedback"."feedback_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_review_feedback"."feedback_envelope" ->> 'schemaVersion' = '1'
      and "workshop_review_feedback"."feedback_envelope" #>> '{data,feedbackId}' = "workshop_review_feedback"."feedback_id"::text
      and "workshop_review_feedback"."feedback_envelope" #>> '{data,source}' = 'review'
      and jsonb_typeof("workshop_review_feedback"."feedback_envelope" #> '{data,message}') = 'string'
      and char_length(btrim("workshop_review_feedback"."feedback_envelope" #>> '{data,message}')) > 0
      and char_length("workshop_review_feedback"."feedback_envelope" #>> '{data,message}') <= 1000
      and jsonb_typeof("workshop_review_feedback"."feedback_envelope" #> '{data,locator}') = 'object'
      and jsonb_typeof("workshop_review_feedback"."feedback_envelope" #> '{data,relatedLocators}') = 'array'
      and jsonb_array_length(
        "workshop_review_feedback"."feedback_envelope" #> '{data,relatedLocators}'
      ) <= 32
    ) is true)
);
--> statement-breakpoint
CREATE TABLE "workshop_submission_review_claims" (
	"submission_id" uuid PRIMARY KEY NOT NULL,
	"claim_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"work_item_id" uuid NOT NULL,
	"snapshot_id" uuid NOT NULL,
	"snapshot_hash" text NOT NULL,
	"package_id" text NOT NULL,
	"version" text NOT NULL,
	"claimed_by_profile_id" uuid NOT NULL,
	"claim_generation" integer DEFAULT 1 NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_submission_review_claims_claim_id_unique" UNIQUE("claim_id"),
	CONSTRAINT "workshop_submission_review_claims_shape" CHECK ("workshop_submission_review_claims"."claim_generation" > 0
      and "workshop_submission_review_claims"."expires_at" > "workshop_submission_review_claims"."claimed_at"
      and "workshop_submission_review_claims"."expires_at" <= "workshop_submission_review_claims"."claimed_at" + interval '10 minutes'
      and "workshop_submission_review_claims"."updated_at" >= "workshop_submission_review_claims"."claimed_at"),
	CONSTRAINT "workshop_submission_review_claims_claim_id_v7" CHECK ("workshop_submission_review_claims"."claim_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
	CONSTRAINT "workshop_submission_review_claims_snapshot_hash_format" CHECK ("workshop_submission_review_claims"."snapshot_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "workshop_submission_review_claims_version_format" CHECK ("workshop_submission_review_claims"."version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$')
);
--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" DROP CONSTRAINT "workshop_package_version_workflows_revision_lineage_closed";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_approved_decision_fk" FOREIGN KEY ("approval_decision_id","decision_outcome","submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","validation_run_id","ruleset_version","ruleset_manifest_hash","report_hash","content_hash","package_id","version") REFERENCES "public"."workshop_review_decisions"("decision_id","outcome","submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","validation_run_id","ruleset_version","ruleset_manifest_hash","report_hash","content_hash","package_id","version") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_package_fk" FOREIGN KEY ("package_record_id","package_id") REFERENCES "public"."workshop_packages"("package_record_id","package_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_workflow_fk" FOREIGN KEY ("package_record_id","work_item_id") REFERENCES "public"."workshop_package_version_workflows"("package_record_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" ADD CONSTRAINT "workshop_review_decisions_submission_fk" FOREIGN KEY ("submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","content_hash","package_id","version","report_hash") REFERENCES "public"."workshop_submissions"("submission_id","package_record_id","work_item_id","snapshot_id","snapshot_hash","content_hash","package_id","version","report_hash") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" ADD CONSTRAINT "workshop_review_decisions_reviewer_fk" FOREIGN KEY ("reviewer_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" ADD CONSTRAINT "workshop_package_audit_events_review_actor_unique" UNIQUE("event_id","package_record_id","actor_profile_id");--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" ADD CONSTRAINT "workshop_review_decisions_audit_fk" FOREIGN KEY ("audit_event_id","package_record_id","reviewer_profile_id") REFERENCES "public"."workshop_package_audit_events"("event_id","package_record_id","actor_profile_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_review_feedback" ADD CONSTRAINT "workshop_review_feedback_rejected_decision_fk" FOREIGN KEY ("review_decision_id","decision_outcome") REFERENCES "public"."workshop_review_decisions"("decision_id","outcome") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_review_claims" ADD CONSTRAINT "workshop_submission_review_claims_submission_fk" FOREIGN KEY ("submission_id","package_record_id","snapshot_hash","package_id","version") REFERENCES "public"."workshop_submissions"("submission_id","package_record_id","snapshot_hash","package_id","version") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_submission_review_claims" ADD CONSTRAINT "workshop_submission_review_claims_reviewer_fk" FOREIGN KEY ("claimed_by_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_release_publications_status_created_idx" ON "workshop_release_publications" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "workshop_review_decisions_package_decided_idx" ON "workshop_review_decisions" USING btree ("package_record_id","decided_at");--> statement-breakpoint
CREATE INDEX "workshop_submission_review_claims_expiry_idx" ON "workshop_submission_review_claims" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "workshop_submission_review_claims_reviewer_idx" ON "workshop_submission_review_claims" USING btree ("claimed_by_profile_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_package_version_workflows_revised_submission_unique" ON "workshop_package_version_workflows" USING btree ("revised_from_submission_id") WHERE "workshop_package_version_workflows"."revised_from_submission_id" is not null;--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" ADD CONSTRAINT "workshop_package_version_workflows_revised_submission_fk" FOREIGN KEY ("package_record_id","revised_from_submission_id") REFERENCES "public"."workshop_submissions"("package_record_id","submission_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE FUNCTION "workshop_guard_work_item_delete"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF pg_trigger_depth() > 1
		AND NOT EXISTS (
			SELECT 1 FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop version workflows can only be deleted with their package root'
		USING ERRCODE = '23514';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_package_version_workflows_guard_delete"
BEFORE DELETE ON "workshop_package_version_workflows"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_work_item_delete"();--> statement-breakpoint
CREATE FUNCTION "workshop_guard_submission_review_claim"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	current_work_item_id uuid;
	current_snapshot_id uuid;
	current_status workshop_work_item_status;
BEGIN
	SELECT submission.work_item_id, submission.snapshot_id, workflow.status
	INTO current_work_item_id, current_snapshot_id, current_status
	FROM workshop_submissions AS submission
	JOIN workshop_package_version_workflows AS workflow
		ON workflow.work_item_id = submission.work_item_id
		AND workflow.package_record_id = submission.package_record_id
	WHERE submission.submission_id = NEW.submission_id
		AND submission.package_record_id = NEW.package_record_id
		AND submission.snapshot_hash = NEW.snapshot_hash
		AND submission.package_id = NEW.package_id
		AND submission.version = NEW.version
	FOR SHARE OF submission, workflow;
	IF NOT FOUND
		OR current_work_item_id IS DISTINCT FROM NEW.work_item_id
		OR current_snapshot_id IS DISTINCT FROM NEW.snapshot_id
		OR current_status IS DISTINCT FROM 'awaiting_review' THEN
		RAISE EXCEPTION 'Workshop review claim does not bind an awaiting submission'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.claimed_at < statement_timestamp() - interval '1 second'
		OR NEW.claimed_at > statement_timestamp() + interval '1 second'
		OR NEW.updated_at IS DISTINCT FROM NEW.claimed_at THEN
		RAISE EXCEPTION 'Workshop review claim must use the database clock'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'INSERT' THEN
		IF NEW.claim_generation IS DISTINCT FROM 1 THEN
			RAISE EXCEPTION 'Workshop review claim generation must start at one'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.submission_id IS DISTINCT FROM OLD.submission_id
		OR NEW.claim_id IS NOT DISTINCT FROM OLD.claim_id
		OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
		OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
		OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
		OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
		OR NEW.package_id IS DISTINCT FROM OLD.package_id
		OR NEW.version IS DISTINCT FROM OLD.version
		OR NEW.claim_generation IS DISTINCT FROM OLD.claim_generation + 1 THEN
		RAISE EXCEPTION 'Workshop review claim identity, token, or generation is invalid'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.claimed_by_profile_id IS DISTINCT FROM NEW.claimed_by_profile_id
		AND OLD.expires_at > statement_timestamp() THEN
		RAISE EXCEPTION 'Active Workshop review claims can only be renewed by their reviewer'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_submission_review_claims_guard"
BEFORE INSERT OR UPDATE ON "workshop_submission_review_claims"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_submission_review_claim"();--> statement-breakpoint
CREATE FUNCTION "workshop_guard_review_decision"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	submission_row record;
	package_type workshop_package_type;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop review decisions are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop review decisions are immutable'
			USING ERRCODE = '23514';
	END IF;
	SELECT submission.validation_run_id, submission.ruleset_version,
		submission.ruleset_manifest_hash, package.type
	INTO submission_row
	FROM workshop_submissions AS submission
	JOIN workshop_packages AS package
		ON package.package_record_id = submission.package_record_id
	WHERE submission.submission_id = NEW.submission_id
		AND submission.package_record_id = NEW.package_record_id
		AND submission.work_item_id = NEW.work_item_id
		AND submission.snapshot_id = NEW.snapshot_id
		AND submission.snapshot_hash = NEW.snapshot_hash
		AND submission.content_hash = NEW.content_hash
		AND submission.package_id = NEW.package_id
		AND submission.version = NEW.version
		AND submission.report_hash = NEW.report_hash
	FOR SHARE OF submission, package;
	IF NOT FOUND
		OR submission_row.validation_run_id IS DISTINCT FROM NEW.validation_run_id
		OR submission_row.ruleset_version IS DISTINCT FROM NEW.ruleset_version
		OR submission_row.ruleset_manifest_hash IS DISTINCT FROM NEW.ruleset_manifest_hash THEN
		RAISE EXCEPTION 'Workshop review decision does not bind its immutable submission'
			USING ERRCODE = '23514';
	END IF;
	package_type := submission_row.type;
	IF package_type = 'dlc' AND NEW.reviewer_effective_role IS DISTINCT FROM 'admin'
		OR package_type = 'mod'
			AND NEW.reviewer_effective_role NOT IN ('moderator', 'admin') THEN
		RAISE EXCEPTION 'Workshop reviewer role is invalid for the package type'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_review_decisions_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_review_decisions"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_review_decision"();--> statement-breakpoint
CREATE FUNCTION "workshop_guard_review_feedback"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop review feedback is immutable'
		USING ERRCODE = '23514';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_review_feedback_immutable"
BEFORE UPDATE OR DELETE ON "workshop_review_feedback"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_review_feedback"();--> statement-breakpoint
CREATE FUNCTION "workshop_guard_release_publication"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop release publications are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'UPDATE' THEN
		IF NEW.release_publication_id IS DISTINCT FROM OLD.release_publication_id
			OR NEW.approval_decision_id IS DISTINCT FROM OLD.approval_decision_id
			OR NEW.decision_outcome IS DISTINCT FROM OLD.decision_outcome
			OR NEW.submission_id IS DISTINCT FROM OLD.submission_id
			OR NEW.package_record_id IS DISTINCT FROM OLD.package_record_id
			OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
			OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id
			OR NEW.snapshot_hash IS DISTINCT FROM OLD.snapshot_hash
			OR NEW.validation_run_id IS DISTINCT FROM OLD.validation_run_id
			OR NEW.ruleset_version IS DISTINCT FROM OLD.ruleset_version
			OR NEW.ruleset_manifest_hash IS DISTINCT FROM OLD.ruleset_manifest_hash
			OR NEW.report_hash IS DISTINCT FROM OLD.report_hash
			OR NEW.content_hash IS DISTINCT FROM OLD.content_hash
			OR NEW.package_id IS DISTINCT FROM OLD.package_id
			OR NEW.version IS DISTINCT FROM OLD.version
			OR NEW.input_envelope IS DISTINCT FROM OLD.input_envelope
			OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
			OR NEW.created_at IS DISTINCT FROM OLD.created_at
			OR NEW.updated_at <= OLD.updated_at THEN
			RAISE EXCEPTION 'Workshop release publication identity and frozen input are immutable'
				USING ERRCODE = '23514';
		END IF;
		IF NOT (
			(OLD.status = 'pending' AND NEW.status = 'running')
			OR (OLD.status = 'running' AND NEW.status IN ('failed', 'succeeded'))
			OR (OLD.status = 'failed' AND NEW.status = 'running')
		) THEN
			RAISE EXCEPTION 'Invalid Workshop release publication state transition'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF NEW.status IS DISTINCT FROM 'pending'
		OR NEW.created_at IS DISTINCT FROM NEW.updated_at THEN
		RAISE EXCEPTION 'Pending Workshop release publication timestamps must match'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_release_publications_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "workshop_release_publications"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_release_publication"();--> statement-breakpoint
CREATE FUNCTION "workshop_validate_review_decision_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	workflow_status workshop_work_item_status;
	workflow_completed_at timestamp with time zone;
	audit_event_type text;
	audit_actor_profile_id uuid;
	audit_details_envelope jsonb;
	expected_event_type text;
	publication_count integer;
	feedback_count integer;
	matching_feedback_count integer;
BEGIN
	SELECT status, completed_at INTO workflow_status, workflow_completed_at
	FROM workshop_package_version_workflows
	WHERE work_item_id = NEW.work_item_id
		AND package_record_id = NEW.package_record_id;
	expected_event_type := CASE
		WHEN NEW.outcome = 'approved' THEN 'submission_review_approved'
		ELSE 'submission_review_rejected'
	END;
	SELECT event_type, actor_profile_id, details_envelope
	INTO audit_event_type, audit_actor_profile_id, audit_details_envelope
	FROM workshop_package_audit_events
	WHERE event_id = NEW.audit_event_id
		AND package_record_id = NEW.package_record_id;
	IF audit_event_type IS DISTINCT FROM expected_event_type
		OR audit_actor_profile_id IS DISTINCT FROM NEW.reviewer_profile_id
		OR audit_details_envelope IS DISTINCT FROM NEW.details_envelope THEN
		RAISE EXCEPTION 'Workshop review decision requires its exact audit event'
			USING ERRCODE = '23514';
	END IF;
	SELECT count(*)::integer INTO publication_count
	FROM workshop_release_publications
	WHERE approval_decision_id = NEW.decision_id
		AND submission_id = NEW.submission_id
		AND package_record_id = NEW.package_record_id
		AND work_item_id = NEW.work_item_id
		AND snapshot_id = NEW.snapshot_id
		AND snapshot_hash = NEW.snapshot_hash
		AND validation_run_id = NEW.validation_run_id
		AND ruleset_version = NEW.ruleset_version
		AND ruleset_manifest_hash = NEW.ruleset_manifest_hash
		AND report_hash = NEW.report_hash
		AND content_hash = NEW.content_hash
		AND package_id = NEW.package_id
		AND version = NEW.version
		AND status = 'pending';
	IF NEW.outcome = 'approved' THEN
		IF workflow_status IS DISTINCT FROM 'approved'
			OR workflow_completed_at IS NOT NULL
			OR publication_count IS DISTINCT FROM 1
			OR jsonb_array_length(coalesce(
				NEW.details_envelope #> '{data,feedback}', '[]'::jsonb
			)) <> 0
			OR EXISTS (
				SELECT 1 FROM workshop_review_feedback
				WHERE review_decision_id = NEW.decision_id
			) THEN
			RAISE EXCEPTION 'Approved Workshop review must atomically create one pending publication'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	SELECT count(*)::integer INTO feedback_count
	FROM workshop_review_feedback
	WHERE review_decision_id = NEW.decision_id;
	SELECT count(*)::integer INTO matching_feedback_count
	FROM workshop_review_feedback AS feedback
	WHERE feedback.review_decision_id = NEW.decision_id
		AND feedback.feedback_envelope -> 'data'
			= (NEW.details_envelope #> '{data,feedback}') -> feedback.ordinal;
	IF workflow_status IS DISTINCT FROM 'rejected'
		OR workflow_completed_at IS NULL
		OR publication_count IS DISTINCT FROM 0
		OR jsonb_array_length(NEW.details_envelope #> '{data,feedback}') <> feedback_count
		OR matching_feedback_count IS DISTINCT FROM feedback_count THEN
		RAISE EXCEPTION 'Rejected Workshop review must atomically persist its ordered feedback'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_review_decisions_validate_commit"
AFTER INSERT ON "workshop_review_decisions"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_review_decision_commit"();--> statement-breakpoint
CREATE FUNCTION "workshop_validate_review_feedback_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	decision_outcome workshop_review_decision_outcome;
	decision_details jsonb;
	expected_feedback_count integer;
	actual_feedback_count integer;
BEGIN
	SELECT outcome, details_envelope
	INTO decision_outcome, decision_details
	FROM workshop_review_decisions
	WHERE decision_id = NEW.review_decision_id;
	IF decision_outcome IS DISTINCT FROM 'rejected'
		OR jsonb_typeof(decision_details #> '{data,feedback}') IS DISTINCT FROM 'array' THEN
		RAISE EXCEPTION 'Workshop review feedback requires its frozen rejected decision'
			USING ERRCODE = '23514';
	END IF;
	expected_feedback_count := jsonb_array_length(
		decision_details #> '{data,feedback}'
	);
	SELECT count(*)::integer INTO actual_feedback_count
	FROM workshop_review_feedback
	WHERE review_decision_id = NEW.review_decision_id;
	IF NEW.ordinal >= expected_feedback_count
		OR NEW.feedback_envelope -> 'data' IS DISTINCT FROM
			(decision_details #> '{data,feedback}') -> NEW.ordinal
		OR actual_feedback_count IS DISTINCT FROM expected_feedback_count THEN
		RAISE EXCEPTION 'Workshop review feedback cannot be appended after its decision'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_review_feedback_validate_commit"
AFTER INSERT ON "workshop_review_feedback"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_review_feedback_commit"();--> statement-breakpoint
CREATE FUNCTION "workshop_validate_review_workflow_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	decision_row record;
BEGIN
	IF NEW.status NOT IN ('approved', 'rejected') THEN
		RETURN NEW;
	END IF;
	SELECT outcome, decision_id INTO decision_row
	FROM workshop_review_decisions
	WHERE work_item_id = NEW.work_item_id
		AND package_record_id = NEW.package_record_id;
	IF decision_row IS NULL OR decision_row.outcome::text IS DISTINCT FROM NEW.status::text THEN
		RAISE EXCEPTION 'Workshop review workflow requires its matching immutable decision'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_package_version_workflows_review_commit"
AFTER INSERT OR UPDATE OF status ON "workshop_package_version_workflows"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_review_workflow_commit"();--> statement-breakpoint
CREATE FUNCTION "workshop_validate_review_audit_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.event_type NOT IN ('submission_review_approved', 'submission_review_rejected') THEN
		RETURN NEW;
	END IF;
	IF NOT EXISTS (
		SELECT 1 FROM workshop_review_decisions AS decision
		WHERE decision.audit_event_id = NEW.event_id
			AND decision.package_record_id = NEW.package_record_id
			AND decision.reviewer_profile_id = NEW.actor_profile_id
			AND decision.details_envelope = NEW.details_envelope
			AND NEW.event_type = CASE decision.outcome
				WHEN 'approved' THEN 'submission_review_approved'
				ELSE 'submission_review_rejected'
			END
	) THEN
		RAISE EXCEPTION 'Workshop review audit event requires its immutable decision'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_package_audit_events_review_commit"
AFTER INSERT ON "workshop_package_audit_events"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_review_audit_commit"();--> statement-breakpoint
CREATE FUNCTION "workshop_validate_rejected_revision_commit"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	source_row record;
BEGIN
	IF NEW.revised_from_submission_id IS NULL THEN
		RETURN NEW;
	END IF;
	SELECT source_workflow.status, source_workflow.base_release_id,
		decision.outcome
	INTO source_row
	FROM workshop_submissions AS submission
	JOIN workshop_package_version_workflows AS source_workflow
		ON source_workflow.work_item_id = submission.work_item_id
		AND source_workflow.package_record_id = submission.package_record_id
	JOIN workshop_review_decisions AS decision
		ON decision.submission_id = submission.submission_id
	WHERE submission.submission_id = NEW.revised_from_submission_id
		AND submission.package_record_id = NEW.package_record_id;
	IF source_row IS NULL
		OR source_row.status IS DISTINCT FROM 'rejected'
		OR source_row.outcome IS DISTINCT FROM 'rejected'
		OR NEW.base_release_id IS DISTINCT FROM source_row.base_release_id THEN
		RAISE EXCEPTION 'Workshop revision must derive from one rejected submission and preserve its base'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "workshop_package_version_workflows_revision_commit"
AFTER INSERT OR UPDATE OF revised_from_submission_id ON "workshop_package_version_workflows"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "workshop_validate_rejected_revision_commit"();
