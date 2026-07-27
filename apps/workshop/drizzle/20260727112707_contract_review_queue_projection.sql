ALTER TABLE "workshop_submissions" ALTER COLUMN "review_queue_summary_envelope" SET NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	snapshot_row record;
	run_row record;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF pg_trigger_depth() > 1
			AND NOT EXISTS (
				SELECT 1 FROM workshop_packages
				WHERE package_record_id = OLD.package_record_id
			) THEN
			RETURN OLD;
		END IF;
		RAISE EXCEPTION 'Workshop submissions are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RAISE EXCEPTION 'Workshop submissions are immutable'
			USING ERRCODE = '23514';
	END IF;

	SELECT snapshot.content_envelope, snapshot.source_draft_hash
	INTO snapshot_row
	FROM workshop_validation_snapshots AS snapshot
	WHERE snapshot.snapshot_id = NEW.snapshot_id
		AND snapshot.package_record_id = NEW.package_record_id
		AND snapshot.work_item_id = NEW.work_item_id
		AND snapshot.draft_id = NEW.draft_id
		AND snapshot.revision = NEW.revision
		AND snapshot.snapshot_hash = NEW.snapshot_hash
	FOR SHARE;
	SELECT run.status, run.error_count, run.report_hash,
		run.ruleset_manifest_hash, run.submission_candidate_envelope,
		run.submission_content_hash, run.submission_payload_bytes
	INTO run_row
	FROM workshop_validation_runs AS run
	WHERE run.validation_run_id = NEW.validation_run_id
		AND run.snapshot_id = NEW.snapshot_id
		AND run.package_record_id = NEW.package_record_id
		AND run.work_item_id = NEW.work_item_id
		AND run.draft_id = NEW.draft_id
		AND run.revision = NEW.revision
		AND run.snapshot_hash = NEW.snapshot_hash
		AND run.ruleset_version = NEW.ruleset_version
		AND run.ruleset_manifest_hash = NEW.ruleset_manifest_hash
		AND run.report_hash = NEW.report_hash
	FOR SHARE;
	IF snapshot_row IS NULL
		OR run_row IS NULL
		OR run_row.status IS DISTINCT FROM 'completed'
		OR run_row.error_count IS DISTINCT FROM 0
		OR NEW.package_id
			IS DISTINCT FROM snapshot_row.content_envelope #>> '{data,packageId}'
		OR NEW.version
			IS DISTINCT FROM snapshot_row.content_envelope #>> '{data,draft,data,version}'
		OR NEW.content_envelope
			IS DISTINCT FROM run_row.submission_candidate_envelope
		OR NEW.content_hash IS DISTINCT FROM run_row.submission_content_hash
		OR NEW.payload_bytes IS DISTINCT FROM run_row.submission_payload_bytes
		OR NEW.review_queue_summary_envelope #>> '{data,packageId}'
			IS DISTINCT FROM run_row.submission_candidate_envelope
				#>> '{data,package,id}'
		OR NEW.review_queue_summary_envelope #>> '{data,packageType}'
			IS DISTINCT FROM run_row.submission_candidate_envelope
				#>> '{data,package,type}'
		OR NEW.review_queue_summary_envelope #>> '{data,version}'
			IS DISTINCT FROM run_row.submission_candidate_envelope
				#>> '{data,package,version}'
		OR NEW.review_queue_summary_envelope #>> '{data,displayName}'
			IS DISTINCT FROM run_row.submission_candidate_envelope
				#>> '{data,package,displayName}' THEN
		RAISE EXCEPTION 'Workshop submission does not bind a passing validated snapshot'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
