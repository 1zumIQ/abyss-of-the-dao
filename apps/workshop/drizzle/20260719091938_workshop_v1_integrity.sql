ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_revision_nonnegative";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_payload_bytes_nonnegative";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_attachment_shape";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" DROP CONSTRAINT "workshop_package_release_assets_identity";--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" DROP CONSTRAINT "workshop_package_release_entries_order_shape";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" DROP CONSTRAINT "workshop_package_releases_artifact";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_execution_shape";--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_hashes";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_descriptor";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_lease_shape";--> statement-breakpoint
ALTER TABLE "workshop_submissions" DROP CONSTRAINT "workshop_submissions_revision";--> statement-breakpoint
ALTER TABLE "workshop_submissions" DROP CONSTRAINT "workshop_submissions_payload_bytes";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_revision";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_result_shape";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_revision";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_payload_bytes";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD COLUMN "summary" text;--> statement-breakpoint
DO $workshop_public_summary_backfill$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM "workshop_package_releases" AS release
		LEFT JOIN "workshop_package_release_authoring_snapshots" AS snapshot
			ON snapshot."release_id" = release."release_id"
			AND snapshot."package_record_id" = release."package_record_id"
		WHERE snapshot."release_id" IS NULL
			OR jsonb_typeof(
				snapshot."snapshot_envelope" #> '{data,content,data,package,displayName}'
			) IS DISTINCT FROM 'string'
			OR jsonb_typeof(
				snapshot."snapshot_envelope" #> '{data,content,data,summary}'
			) IS DISTINCT FROM 'string'
			OR char_length(
				snapshot."snapshot_envelope" #>> '{data,content,data,package,displayName}'
			) NOT BETWEEN 1 AND 120
			OR char_length(
				snapshot."snapshot_envelope" #>> '{data,content,data,summary}'
			) NOT BETWEEN 1 AND 120
			OR btrim(
				snapshot."snapshot_envelope" #>> '{data,content,data,package,displayName}'
			) <> snapshot."snapshot_envelope" #>> '{data,content,data,package,displayName}'
			OR btrim(
				snapshot."snapshot_envelope" #>> '{data,content,data,summary}'
			) <> snapshot."snapshot_envelope" #>> '{data,content,data,summary}'
			OR position(
				chr(13) IN snapshot."snapshot_envelope"
					#>> '{data,content,data,package,displayName}'
			) <> 0
			OR position(
				chr(13) IN snapshot."snapshot_envelope" #>> '{data,content,data,summary}'
			) <> 0
	) THEN
		RAISE EXCEPTION
			'Workshop package release public summary cannot be backfilled exactly'
			USING ERRCODE = '23514';
	END IF;
END
$workshop_public_summary_backfill$;--> statement-breakpoint
ALTER TABLE "workshop_package_releases"
	DISABLE TRIGGER "workshop_package_releases_guard";--> statement-breakpoint
UPDATE "workshop_package_releases" AS release
SET "display_name" = snapshot."snapshot_envelope"
		#>> '{data,content,data,package,displayName}',
	"summary" = snapshot."snapshot_envelope" #>> '{data,content,data,summary}'
FROM "workshop_package_release_authoring_snapshots" AS snapshot
WHERE snapshot."release_id" = release."release_id"
	AND snapshot."package_record_id" = release."package_record_id";--> statement-breakpoint
ALTER TABLE "workshop_package_releases"
	ENABLE TRIGGER "workshop_package_releases_guard";--> statement-breakpoint
ALTER TABLE "workshop_package_releases"
	ALTER COLUMN "display_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_package_releases"
	ALTER COLUMN "summary" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_revision_nonnegative" CHECK ("workshop_authoring_drafts"."revision" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" ADD CONSTRAINT "workshop_authoring_drafts_payload_bytes_nonnegative" CHECK ("workshop_authoring_drafts"."payload_bytes" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_attachment_shape" CHECK ((("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attachment_fingerprint" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_asset_id" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_draft_revision" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_at" is not null))
      and ("workshop_image_upload_intents"."attachment_fingerprint" is null
        or "workshop_image_upload_intents"."attachment_fingerprint" ~ '^[0-9a-f]{64}$')
      and ("workshop_image_upload_intents"."attached_asset_id" is null or "workshop_image_upload_intents"."attached_asset_id"::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      and ("workshop_image_upload_intents"."attached_draft_revision" is null
        or "workshop_image_upload_intents"."attached_draft_revision" between 1 and 9007199254740991));--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."ordinal" between 0 and 100
      and "workshop_blob_cleanup_items"."build_plan_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_blob_cleanup_items"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_blob_cleanup_items"."owner_version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
      and ("workshop_blob_cleanup_items"."sha256" is null) = ("workshop_blob_cleanup_items"."byte_length" is null)
      and ("workshop_blob_cleanup_items"."byte_length" is null
        or "workshop_blob_cleanup_items"."byte_length" between 1 and 9007199254740991)
      and ("workshop_blob_cleanup_items"."sha256" is null or "workshop_blob_cleanup_items"."sha256" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_items"."kind" = 'asset'
        and "workshop_blob_cleanup_items"."asset_id" is not null
        and "workshop_blob_cleanup_items"."blob_id" = 'sha256:' || "workshop_blob_cleanup_items"."sha256"
        and "workshop_blob_cleanup_items"."sha256" is not null
        and "workshop_blob_cleanup_items"."normalizer_version" = 'sharp-static-webp-v1'
        and "workshop_blob_cleanup_items"."width" > 0
        and "workshop_blob_cleanup_items"."height" > 0
        and "workshop_blob_cleanup_items"."mime_type" = 'image/webp'
        or "workshop_blob_cleanup_items"."kind" = 'artifact'
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."normalizer_version" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null)
      and (
        ("workshop_blob_cleanup_items"."url" is null
          and "workshop_blob_cleanup_items"."download_url" is null
          and "workshop_blob_cleanup_items"."etag" is null
          and "workshop_blob_cleanup_items"."content_type" is null)
        or ("workshop_blob_cleanup_items"."url" ~ '^https://[^/?#]+/'
          and right("workshop_blob_cleanup_items"."url", octet_length("workshop_blob_cleanup_items"."pathname") + 1)
            = '/' || "workshop_blob_cleanup_items"."pathname"
          and split_part("workshop_blob_cleanup_items"."download_url", '?', 1) = "workshop_blob_cleanup_items"."url"
          and position('?' in "workshop_blob_cleanup_items"."download_url") > 0
          and "workshop_blob_cleanup_items"."etag" is not null
          and "workshop_blob_cleanup_items"."content_type" = case
            when "workshop_blob_cleanup_items"."kind" = 'asset' then 'image/webp'
            else 'application/octet-stream'
          end)
      )
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned' or "workshop_blob_cleanup_items"."url" is not null)) is true);--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_identity" CHECK ("workshop_package_release_assets"."blob_id" = 'sha256:' || "workshop_package_release_assets"."sha256"
        and "workshop_package_release_assets"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_package_release_assets"."normalizer_version" = 'sharp-static-webp-v1'
        and "workshop_package_release_assets"."mime_type" = 'image/webp'
        and "workshop_package_release_assets"."width" > 0
        and "workshop_package_release_assets"."height" > 0
        and "workshop_package_release_assets"."byte_length" between 1 and 9007199254740991
        and octet_length("workshop_package_release_assets"."virtual_path") between 1 and 240);--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD CONSTRAINT "workshop_package_release_entries_order_shape" CHECK ("workshop_package_release_entries"."ordinal" >= 0
        and "workshop_package_release_entries"."byte_length" between 1 and 9007199254740991
        and "workshop_package_release_entries"."content_hash" ~ '^[0-9a-f]{64}$'
        and (
          ("workshop_package_release_entries"."kind" in ('worldbook', 'character') and "workshop_package_release_entries"."order_group" = 'worldbook')
          or ("workshop_package_release_entries"."kind" = 'regex' and "workshop_package_release_entries"."order_group" = 'regex')
        ));--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_public_summary" CHECK (char_length("workshop_package_releases"."display_name") between 1 and 120
      and char_length("workshop_package_releases"."summary") between 1 and 120
      and btrim("workshop_package_releases"."display_name") = "workshop_package_releases"."display_name"
      and btrim("workshop_package_releases"."summary") = "workshop_package_releases"."summary"
      and position(chr(13) in "workshop_package_releases"."display_name") = 0
      and position(chr(13) in "workshop_package_releases"."summary") = 0);--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_artifact" CHECK ("workshop_package_releases"."manifest_byte_length" between 1 and 9007199254740991
      and "workshop_package_releases"."artifact_byte_length" between 1 and 9007199254740991
      and "workshop_package_releases"."signature_algorithm" = 'Ed25519'
      and char_length("workshop_package_releases"."signing_key_id") between 1 and 64
      and "workshop_package_releases"."trust_domain" = "workshop_package_releases"."environment"::text
      and (
  ("workshop_package_releases"."environment" = 'production' and "workshop_package_releases"."artifact_store_identity" = 'workshop-blob-public')
  or ("workshop_package_releases"."environment" = 'preview' and "workshop_package_releases"."artifact_store_identity" = 'workshop-preview-blob-public')
)
      and "workshop_package_releases"."artifact_pathname" = 'packages/' || "workshop_package_releases"."package_record_id"::text
        || '/releases/' || "workshop_package_releases"."version" || '/artifact.dymod');--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_execution_shape" CHECK (((
      "workshop_publication_attempts"."status" = 'pending'
      and ("workshop_publication_attempts"."workflow_run_id" is null
        or char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512)
      and "workshop_publication_attempts"."generation" is null
      and "workshop_publication_attempts"."lease_acquired_at" is null
      and "workshop_publication_attempts"."lease_renewed_at" is null
      and "workshop_publication_attempts"."lease_expires_at" is null
      and "workshop_publication_attempts"."started_at" is null
      and "workshop_publication_attempts"."finished_at" is null
      and "workshop_publication_attempts"."failure_envelope" is null
    ) or (
      "workshop_publication_attempts"."status" = 'running'
      and "workshop_publication_attempts"."workflow_run_id" is not null
      and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
      and "workshop_publication_attempts"."generation" between 1 and 9007199254740991
      and "workshop_publication_attempts"."lease_acquired_at" is not null
      and "workshop_publication_attempts"."lease_renewed_at" is not null
      and "workshop_publication_attempts"."lease_expires_at" is not null
      and "workshop_publication_attempts"."started_at" is not null
      and "workshop_publication_attempts"."finished_at" is null
      and "workshop_publication_attempts"."failure_envelope" is null
    ) or (
      "workshop_publication_attempts"."status" = 'failed'
      and "workshop_publication_attempts"."finished_at" is not null
      and "workshop_publication_attempts"."failure_envelope" is not null
      and (
        ("workshop_publication_attempts"."workflow_run_id" is null
          and "workshop_publication_attempts"."generation" is null
          and "workshop_publication_attempts"."lease_acquired_at" is null
          and "workshop_publication_attempts"."lease_renewed_at" is null
          and "workshop_publication_attempts"."lease_expires_at" is null
          and "workshop_publication_attempts"."started_at" is null)
        or ("workshop_publication_attempts"."workflow_run_id" is not null
          and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
          and "workshop_publication_attempts"."generation" is null
          and "workshop_publication_attempts"."lease_acquired_at" is null
          and "workshop_publication_attempts"."lease_renewed_at" is null
          and "workshop_publication_attempts"."lease_expires_at" is null
          and "workshop_publication_attempts"."started_at" is null)
        or ("workshop_publication_attempts"."workflow_run_id" is not null
          and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
          and "workshop_publication_attempts"."generation" between 1 and 9007199254740991
          and "workshop_publication_attempts"."lease_acquired_at" is not null
          and "workshop_publication_attempts"."lease_renewed_at" is not null
          and "workshop_publication_attempts"."lease_expires_at" is not null
          and "workshop_publication_attempts"."started_at" is not null)
      )
    ) or (
      "workshop_publication_attempts"."status" = 'succeeded'
      and "workshop_publication_attempts"."workflow_run_id" is not null
      and char_length("workshop_publication_attempts"."workflow_run_id") between 1 and 512
      and "workshop_publication_attempts"."generation" between 1 and 9007199254740991
      and "workshop_publication_attempts"."lease_acquired_at" is not null
      and "workshop_publication_attempts"."lease_renewed_at" is not null
      and "workshop_publication_attempts"."lease_expires_at" is not null
      and "workshop_publication_attempts"."started_at" is not null
      and "workshop_publication_attempts"."finished_at" is not null
      and "workshop_publication_attempts"."failure_envelope" is null
    )) is true);--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_hashes" CHECK ("workshop_publication_builds"."generation" between 1 and 9007199254740991
      and char_length("workshop_publication_builds"."workflow_run_id") between 1 and 512
      and "workshop_publication_builds"."build_plan_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_publication_builds"."build_profile_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_publication_builds"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_publication_builds"."build_hash" ~ '^[0-9a-f]{64}$'
      and (
    jsonb_typeof("workshop_publication_builds"."build_envelope") = 'object'
    and jsonb_typeof("workshop_publication_builds"."build_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_publication_builds"."build_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_publication_builds"."build_envelope" ->> 'schemaVersion' = '1'
      and "workshop_publication_builds"."built_at" >= "workshop_publication_builds"."created_at");--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_generation_range" CHECK ("workshop_release_publication_objects"."updated_by_generation" between 1 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_descriptor" CHECK (((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."asset_id" is not null
        and "workshop_release_publication_objects"."blob_id" is not null
        and "workshop_release_publication_objects"."blob_id" = 'sha256:' || "workshop_release_publication_objects"."sha256"
        and "workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991
        and "workshop_release_publication_objects"."normalizer_version" = 'sharp-static-webp-v1'
        and "workshop_release_publication_objects"."mime_type" = 'image/webp'
        and "workshop_release_publication_objects"."width" > 0
        and "workshop_release_publication_objects"."height" > 0
      ) or (
        "workshop_release_publication_objects"."kind" = 'artifact'
        and "workshop_release_publication_objects"."asset_id" is null
        and "workshop_release_publication_objects"."blob_id" is null
        and "workshop_release_publication_objects"."normalizer_version" is null
        and "workshop_release_publication_objects"."width" is null
        and "workshop_release_publication_objects"."height" is null
        and (
          ("workshop_release_publication_objects"."sha256" is null and "workshop_release_publication_objects"."byte_length" is null)
          or ("workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
            and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991)
        )
      )) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_lease_shape" CHECK (("workshop_release_publications"."lease_generation" between 0 and 9007199254740991
      and (
        ("workshop_release_publications"."status" = 'running'
          and "workshop_release_publications"."execution_schema_version" = 2
          and "workshop_release_publications"."lease_generation" between 1 and 9007199254740991
          and "workshop_release_publications"."active_attempt_id" is not null
          and "workshop_release_publications"."active_workflow_run_id" is not null
          and char_length("workshop_release_publications"."active_workflow_run_id") between 1 and 512
          and "workshop_release_publications"."lease_acquired_at" is not null
          and "workshop_release_publications"."lease_renewed_at" is not null
          and "workshop_release_publications"."lease_expires_at" is not null
          and "workshop_release_publications"."lease_renewed_at" >= "workshop_release_publications"."lease_acquired_at"
          and "workshop_release_publications"."lease_expires_at" > "workshop_release_publications"."lease_renewed_at"
          and "workshop_release_publications"."lease_expires_at" <= "workshop_release_publications"."lease_renewed_at" + interval '15 minutes')
        or ("workshop_release_publications"."status" <> 'running'
          and "workshop_release_publications"."active_attempt_id" is null
          and "workshop_release_publications"."active_workflow_run_id" is null
          and "workshop_release_publications"."lease_acquired_at" is null
          and "workshop_release_publications"."lease_renewed_at" is null
          and "workshop_release_publications"."lease_expires_at" is null)
      )) is true);--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_revision" CHECK ("workshop_submissions"."revision" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_payload_bytes" CHECK ("workshop_submissions"."payload_bytes" between 1 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_revision" CHECK ("workshop_validation_runs"."revision" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_result_shape" CHECK (("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."report_envelope" is not null)
      and ("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."report_hash" is not null)
      and ("workshop_validation_runs"."status" = 'completed') = ("workshop_validation_runs"."error_count" is not null)
      and ("workshop_validation_runs"."status" = 'completed') = ("workshop_validation_runs"."warning_count" is not null)
      and ("workshop_validation_runs"."status" = 'completed') = ("workshop_validation_runs"."info_count" is not null)
      and ("workshop_validation_runs"."error_count" is null or "workshop_validation_runs"."error_count" >= 0)
      and ("workshop_validation_runs"."warning_count" is null or "workshop_validation_runs"."warning_count" >= 0)
      and ("workshop_validation_runs"."info_count" is null or "workshop_validation_runs"."info_count" >= 0)
      and ("workshop_validation_runs"."report_hash" is null or "workshop_validation_runs"."report_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_validation_runs"."report_envelope" is null or (
        (
    jsonb_typeof("workshop_validation_runs"."report_envelope") = 'object'
    and jsonb_typeof("workshop_validation_runs"."report_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_runs"."report_envelope" -> 'data') = 'object'
  ) is true
      ))
      and ((
        "workshop_validation_runs"."status" = 'completed' and "workshop_validation_runs"."error_count" = 0
      ) = ("workshop_validation_runs"."submission_candidate_envelope" is not null))
      and (("workshop_validation_runs"."submission_candidate_envelope" is not null)
        = ("workshop_validation_runs"."submission_content_hash" is not null))
      and (("workshop_validation_runs"."submission_candidate_envelope" is not null)
        = ("workshop_validation_runs"."submission_payload_bytes" is not null))
      and ("workshop_validation_runs"."submission_content_hash" is null
        or "workshop_validation_runs"."submission_content_hash" ~ '^[0-9a-f]{64}$')
      and ("workshop_validation_runs"."submission_payload_bytes" is null
        or "workshop_validation_runs"."submission_payload_bytes" between 1 and 9007199254740991)
      and ("workshop_validation_runs"."submission_candidate_envelope" is null or (
        (
    jsonb_typeof("workshop_validation_runs"."submission_candidate_envelope") = 'object'
    and jsonb_typeof("workshop_validation_runs"."submission_candidate_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_validation_runs"."submission_candidate_envelope" -> 'data') = 'object'
  ) is true
      )));--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_revision" CHECK ("workshop_validation_snapshots"."revision" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_payload_bytes" CHECK ("workshop_validation_snapshots"."payload_bytes" between 1 and 9007199254740991);--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_validate_snapshot_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	draft_row record;
	base_release_version text;
	base_release_environment text;
BEGIN
	SELECT draft.revision, draft.content_hash, draft.content_envelope,
		draft.frozen_at, workflow.status, workflow.base_release_id,
		package.package_id, package.type
	INTO draft_row
	FROM workshop_authoring_drafts AS draft
	JOIN workshop_package_version_workflows AS workflow
		ON workflow.work_item_id = draft.work_item_id
	JOIN workshop_packages AS package
		ON package.package_record_id = workflow.package_record_id
	WHERE draft.draft_id = NEW.draft_id
		AND draft.work_item_id = NEW.work_item_id
		AND workflow.package_record_id = NEW.package_record_id
	FOR SHARE OF draft, workflow, package;
	IF NOT FOUND THEN
		RAISE EXCEPTION 'Workshop validation snapshot lineage is missing'
			USING ERRCODE = '23514';
	END IF;
	IF draft_row.status <> 'draft' OR draft_row.frozen_at IS NOT NULL THEN
		RAISE EXCEPTION 'Workshop validation snapshots require an editable draft'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.revision IS DISTINCT FROM draft_row.revision
		OR NEW.source_draft_hash IS DISTINCT FROM draft_row.content_hash
		OR NEW.content_envelope ->> 'schemaVersion' IS DISTINCT FROM '1'
		OR NEW.content_envelope #>> '{data,packageRecordId}'
			IS DISTINCT FROM NEW.package_record_id::text
		OR NEW.content_envelope #>> '{data,packageId}'
			IS DISTINCT FROM draft_row.package_id
		OR NEW.content_envelope #>> '{data,packageType}'
			IS DISTINCT FROM draft_row.type::text
		OR NEW.content_envelope #>> '{data,workItemId}'
			IS DISTINCT FROM NEW.work_item_id::text
		OR NEW.content_envelope #>> '{data,draftId}'
			IS DISTINCT FROM NEW.draft_id::text
		OR NEW.content_envelope #>> '{data,revision}'
			IS DISTINCT FROM NEW.revision::text
		OR NEW.content_envelope #>> '{data,sourceDraftHash}'
			IS DISTINCT FROM NEW.source_draft_hash
		OR NOT (draft_row.content_envelope @> (NEW.content_envelope #> '{data,draft}'))
		OR jsonb_typeof(draft_row.content_envelope #> '{data,assets}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.content_envelope #> '{data,assetSources}')
			IS DISTINCT FROM 'object'
		OR NEW.content_envelope #>> '{data,catalogHash}' !~ '^[0-9a-f]{64}$'
		OR jsonb_typeof(NEW.content_envelope #> '{data,trustedCatalog}')
			IS DISTINCT FROM 'object'
		OR NEW.content_envelope #>> '{data,trustedCatalog,schemaVersion}'
			IS DISTINCT FROM '1'
		OR jsonb_typeof(NEW.content_envelope #> '{data,trustedCatalog,data}')
			IS DISTINCT FROM 'object' THEN
		RAISE EXCEPTION 'Workshop validation snapshot is not an exact Draft projection'
			USING ERRCODE = '23514';
	END IF;
	IF draft_row.base_release_id IS NULL THEN
		IF NEW.content_envelope #> '{data,baseRelease}' IS DISTINCT FROM 'null'::jsonb
			OR EXISTS (
				SELECT 1
				FROM jsonb_each(NEW.content_envelope #> '{data,assetSources}') AS source(asset_id, value)
				WHERE source.value ->> 'kind' IS DISTINCT FROM 'draft_private'
			) THEN
			RAISE EXCEPTION 'First-release validation cannot inherit release assets'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		SELECT version, environment::text
		INTO base_release_version, base_release_environment
		FROM workshop_package_releases
		WHERE release_id = draft_row.base_release_id
			AND package_record_id = NEW.package_record_id
		FOR SHARE;
		IF NOT FOUND
			OR NEW.content_envelope #>> '{data,baseRelease,releaseId}'
				IS DISTINCT FROM draft_row.base_release_id::text
			OR NEW.content_envelope #>> '{data,baseRelease,version}'
				IS DISTINCT FROM base_release_version THEN
			RAISE EXCEPTION 'Inherited validation must bind the exact latest PackageRelease'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	IF EXISTS (
		SELECT 1
		FROM jsonb_each(draft_row.content_envelope #> '{data,assets}')
			AS draft_asset(asset_id, value)
		FULL JOIN jsonb_each(NEW.content_envelope #> '{data,assetSources}')
			AS source(asset_id, value)
			USING (asset_id)
		LEFT JOIN workshop_package_release_assets AS inherited_asset
			ON draft_row.base_release_id IS NOT NULL
			AND inherited_asset.release_id = draft_row.base_release_id
			AND inherited_asset.package_record_id = NEW.package_record_id
			AND inherited_asset.asset_id::text = substring(source.asset_id from 7)
		WHERE draft_asset.asset_id IS NULL
			OR source.asset_id IS NULL
			OR draft_asset.asset_id
				!~ '^asset_[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
			OR jsonb_typeof(draft_asset.value) IS DISTINCT FROM 'object'
			OR jsonb_typeof(source.value) IS DISTINCT FROM 'object'
			OR source.value ->> 'kind'
				IS DISTINCT FROM draft_asset.value #>> '{source,kind}'
			OR source.value ->> 'blobId'
				IS DISTINCT FROM draft_asset.value ->> 'blobId'
			OR (
				source.value ->> 'kind' = 'draft_private'
				AND source.value ->> 'privateObjectId'
					IS DISTINCT FROM draft_asset.value #>> '{source,privateObjectId}'
			) OR (
				source.value ->> 'kind' = 'inherited_release'
				AND (
					draft_row.base_release_id IS NULL
					OR inherited_asset.release_id IS NULL
					OR source.value ->> 'releaseId'
						IS DISTINCT FROM draft_row.base_release_id::text
					OR source.value ->> 'assetId' IS DISTINCT FROM source.asset_id
					OR draft_asset.value #>> '{source,releaseId}'
						IS DISTINCT FROM draft_row.base_release_id::text
					OR draft_asset.value #>> '{source,assetId}' IS DISTINCT FROM source.asset_id
					OR source.value ->> 'blobId' IS DISTINCT FROM inherited_asset.blob_id
					OR source.value ->> 'normalizerVersion'
						IS DISTINCT FROM inherited_asset.normalizer_version
					OR source.value ->> 'sha256' IS DISTINCT FROM inherited_asset.sha256
					OR source.value ->> 'mimeType' IS DISTINCT FROM inherited_asset.mime_type
					OR (source.value ->> 'width')::integer IS DISTINCT FROM inherited_asset.width
					OR (source.value ->> 'height')::integer IS DISTINCT FROM inherited_asset.height
					OR (source.value ->> 'byteLength')::bigint
						IS DISTINCT FROM inherited_asset.byte_length
					OR source.value ->> 'environment'
						IS DISTINCT FROM base_release_environment
				)
			) OR source.value ->> 'kind' NOT IN ('draft_private', 'inherited_release')
	) THEN
		RAISE EXCEPTION 'Workshop validation snapshot asset sources do not exactly cover its Draft'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
