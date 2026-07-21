ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_execution_schema";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_frozen_evidence";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_execution_schema" CHECK (((
      "workshop_release_publications"."execution_schema_version" is null
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '1'
      and "workshop_release_publications"."planned_release_id" is null
    ) or (
      "workshop_release_publications"."execution_schema_version" = 2
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' = '2'
      and "workshop_release_publications"."input_envelope" #>> '{data,configuration}' = 'configured'
      and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog}') = 'object'
      and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog,schemaVersion}')
        = 'number'
      and jsonb_typeof("workshop_release_publications"."input_envelope" #> '{data,approvalCatalog,data}') = 'object'
      and "workshop_release_publications"."input_envelope" #>> '{data,approvalCatalog,schemaVersion}' in ('1', '2')
      and "workshop_release_publications"."input_envelope" #>> '{data,approvalCatalogHash}' ~ '^[0-9a-f]{64}$'
      and "workshop_release_publications"."planned_release_id" is not null
      and "workshop_release_publications"."input_envelope" #>> '{data,plannedReleaseId}'
        = "workshop_release_publications"."planned_release_id"::text
    )) is true);--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" ADD CONSTRAINT "workshop_validation_snapshots_frozen_evidence" CHECK ((
      "workshop_validation_snapshots"."content_envelope" ->> 'schemaVersion' = '1'
      and ("workshop_validation_snapshots"."content_envelope" #>> '{data,catalogHash}') ~ '^[0-9a-f]{64}$'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,trustedCatalog}') = 'object'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,trustedCatalog,schemaVersion}')
        = 'number'
      and "workshop_validation_snapshots"."content_envelope" #>> '{data,trustedCatalog,schemaVersion}' in ('1', '2')
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,trustedCatalog,data}') = 'object'
      and jsonb_typeof("workshop_validation_snapshots"."content_envelope" #> '{data,assetSources}') = 'object'
    ) is true);--> statement-breakpoint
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
		OR jsonb_typeof(NEW.content_envelope #> '{data,trustedCatalog,schemaVersion}')
			IS DISTINCT FROM 'number'
		OR (
			NEW.content_envelope #>> '{data,trustedCatalog,schemaVersion}' IS NULL
			OR NEW.content_envelope #>> '{data,trustedCatalog,schemaVersion}'
				NOT IN ('1', '2')
		)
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
