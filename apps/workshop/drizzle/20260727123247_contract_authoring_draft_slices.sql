ALTER TABLE public.workshop_authoring_drafts
	ALTER COLUMN base_content_hash SET NOT NULL;
--> statement-breakpoint
ALTER TABLE public.workshop_authoring_drafts
	ALTER COLUMN base_payload_bytes SET NOT NULL;
--> statement-breakpoint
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
	IF NEW.base_content_hash IS DISTINCT FROM NEW.content_hash
		OR NEW.base_payload_bytes IS DISTINCT FROM NEW.payload_bytes THEN
		RAISE EXCEPTION
			'Workshop Draft base identity must equal its initial content identity'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
DO $block$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM public.workshop_authoring_draft_slices AS slice
		JOIN public.workshop_authoring_drafts AS draft
			ON draft.draft_id = slice.draft_id
		WHERE slice.draft_revision > draft.revision
			OR slice.updated_at > draft.updated_at
	) THEN
		RAISE EXCEPTION
			'Workshop Draft slice history is ahead of its parent'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM public.workshop_authoring_drafts AS draft
		WHERE EXISTS (
			SELECT 1
			FROM public.workshop_authoring_draft_slices AS any_slice
			WHERE any_slice.draft_id = draft.draft_id
		)
			AND NOT EXISTS (
				SELECT 1
				FROM public.workshop_authoring_draft_slices AS current_slice
				WHERE current_slice.draft_id = draft.draft_id
					AND current_slice.draft_revision = draft.revision
					AND current_slice.updated_at = draft.updated_at
			)
	) THEN
		RAISE EXCEPTION
			'Workshop Draft slice history has no current-revision write'
			USING ERRCODE = '23514';
	END IF;
END;
$block$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_draft_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	content_changed boolean :=
		NEW.content_hash IS DISTINCT FROM OLD.content_hash
		OR NEW.payload_bytes IS DISTINCT FROM OLD.payload_bytes;
BEGIN
	IF OLD.frozen_at IS NOT NULL THEN
		RAISE EXCEPTION 'Frozen Workshop drafts are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.draft_id IS DISTINCT FROM OLD.draft_id
		OR NEW.work_item_id IS DISTINCT FROM OLD.work_item_id
		OR NEW.created_by_profile_id IS DISTINCT FROM OLD.created_by_profile_id
		OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
		RAISE EXCEPTION 'Workshop draft identity is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.content_envelope IS DISTINCT FROM OLD.content_envelope
		OR NEW.base_content_hash IS DISTINCT FROM OLD.base_content_hash
		OR NEW.base_payload_bytes IS DISTINCT FROM OLD.base_payload_bytes THEN
		RAISE EXCEPTION 'Workshop draft base storage is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF content_changed AND NEW.revision <> OLD.revision + 1 THEN
		RAISE EXCEPTION 'Draft content updates must increment revision exactly once'
			USING ERRCODE = '23514';
	END IF;
	IF NOT content_changed AND NEW.revision IS DISTINCT FROM OLD.revision THEN
		RAISE EXCEPTION 'Draft revision cannot change without content'
			USING ERRCODE = '23514';
	END IF;
	IF content_changed AND NEW.updated_at <= OLD.updated_at THEN
		RAISE EXCEPTION 'Draft content updates must advance updatedAt'
			USING ERRCODE = '23514';
	END IF;
	IF NOT content_changed AND (
		NEW.updated_by_profile_id IS DISTINCT FROM OLD.updated_by_profile_id
		OR NEW.updated_at IS DISTINCT FROM OLD.updated_at
	) THEN
		RAISE EXCEPTION 'Draft update metadata cannot change without content'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.frozen_at IS NULL AND NEW.frozen_at IS NOT NULL AND content_changed THEN
		RAISE EXCEPTION 'Draft freezing and content mutation must be separate operations'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_authoring_draft_slice()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	parent_revision bigint;
	parent_updated_at timestamp with time zone;
	parent_frozen_at timestamp with time zone;
	parent_written_in_current_transaction boolean;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF EXISTS (
			SELECT 1
			FROM public.workshop_authoring_drafts AS draft
			WHERE draft.draft_id = OLD.draft_id
		) THEN
			RAISE EXCEPTION
				'Workshop Authoring Draft slices use tombstones and cannot be deleted directly'
				USING ERRCODE = '23514';
		END IF;
		RETURN OLD;
	END IF;

	IF TG_OP = 'UPDATE' AND (
		NEW.draft_id IS DISTINCT FROM OLD.draft_id
		OR NEW.kind IS DISTINCT FROM OLD.kind
		OR NEW.item_key IS DISTINCT FROM OLD.item_key
	) THEN
		RAISE EXCEPTION 'Workshop Authoring Draft slice identity is immutable'
			USING ERRCODE = '23514';
	END IF;

	SELECT
		draft.revision,
		draft.updated_at,
		draft.frozen_at,
		draft.xmin = pg_current_xact_id()::xid
	INTO STRICT
		parent_revision,
		parent_updated_at,
		parent_frozen_at,
		parent_written_in_current_transaction
	FROM public.workshop_authoring_drafts AS draft
	WHERE draft.draft_id = NEW.draft_id;

	IF parent_frozen_at IS NOT NULL THEN
		RAISE EXCEPTION 'Frozen Workshop Draft slices are immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NOT parent_written_in_current_transaction THEN
		RAISE EXCEPTION
			'Workshop Draft slices require a parent CAS in the current transaction'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.draft_revision <> parent_revision THEN
		RAISE EXCEPTION 'Workshop Draft slice revision must match its parent'
			USING ERRCODE = '23514';
	END IF;
	IF NEW.updated_at IS DISTINCT FROM parent_updated_at THEN
		RAISE EXCEPTION 'Workshop Draft slice updatedAt must match its parent'
			USING ERRCODE = '23514';
	END IF;

	IF TG_OP = 'UPDATE' THEN
		IF NEW.draft_revision <= OLD.draft_revision THEN
			RAISE EXCEPTION 'Workshop Draft slice revision must increase'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.updated_at <= OLD.updated_at THEN
			RAISE EXCEPTION 'Workshop Draft slice updatedAt must increase'
				USING ERRCODE = '23514';
		END IF;
		IF NEW.value_envelope IS NOT DISTINCT FROM OLD.value_envelope
			AND NEW.value_hash IS NOT DISTINCT FROM OLD.value_hash
			AND NEW.value_bytes IS NOT DISTINCT FROM OLD.value_bytes THEN
			RAISE EXCEPTION 'Workshop Draft slice revision cannot increase without content'
				USING ERRCODE = '23514';
		END IF;
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_authoring_draft_slices_guard_write
BEFORE INSERT OR UPDATE OR DELETE
ON public.workshop_authoring_draft_slices
FOR EACH ROW EXECUTE FUNCTION public.workshop_guard_authoring_draft_slice();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_validate_snapshot_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
DECLARE
	draft_row record;
	slice_row record;
	slice_value jsonb;
	slice_present boolean;
	materialized_draft jsonb;
	base_release_version text;
	base_release_environment text;
BEGIN
	SELECT
		draft.revision,
		draft.content_hash,
		draft.content_envelope,
		draft.updated_at,
		draft.frozen_at,
		workflow.status,
		workflow.base_release_id,
		package.package_id,
		package.type
	INTO draft_row
	FROM public.workshop_authoring_drafts AS draft
	JOIN public.workshop_package_version_workflows AS workflow
		ON workflow.work_item_id = draft.work_item_id
	JOIN public.workshop_packages AS package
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

	materialized_draft := draft_row.content_envelope;
	FOR slice_row IN
		SELECT
			slice.draft_revision,
			slice.kind,
			slice.item_key,
			slice.value_envelope,
			slice.updated_at
		FROM public.workshop_authoring_draft_slices AS slice
		WHERE slice.draft_id = NEW.draft_id
		ORDER BY
			CASE slice.kind
				WHEN 'basic' THEN 1
				WHEN 'relations' THEN 2
				WHEN 'readme' THEN 3
				WHEN 'ordering' THEN 4
				WHEN 'assets' THEN 5
				WHEN 'entry' THEN 6
				WHEN 'style' THEN 7
				ELSE 8
			END,
			slice.item_key
	LOOP
		IF slice_row.draft_revision > draft_row.revision
			OR slice_row.updated_at > draft_row.updated_at
			OR slice_row.value_envelope ->> 'schemaVersion' IS DISTINCT FROM '1'
			OR jsonb_typeof(slice_row.value_envelope -> 'data')
				IS DISTINCT FROM 'object'
			OR jsonb_typeof(slice_row.value_envelope #> '{data,present}')
				IS DISTINCT FROM 'boolean'
			OR slice_row.value_envelope
				- ARRAY['schemaVersion', 'data'] <> '{}'::jsonb THEN
			RAISE EXCEPTION 'Workshop Draft slice cannot be materialized'
				USING ERRCODE = '23514';
		END IF;

		slice_present :=
			(slice_row.value_envelope #>> '{data,present}')::boolean;
		IF NOT slice_present THEN
			IF (slice_row.value_envelope -> 'data') ? 'value' THEN
				RAISE EXCEPTION 'Workshop Draft tombstones cannot carry content'
					USING ERRCODE = '23514';
			END IF;
			CASE slice_row.kind
				WHEN 'entry' THEN
					materialized_draft := materialized_draft
						#- ARRAY['data', 'entries', slice_row.item_key];
				WHEN 'style' THEN
					materialized_draft := materialized_draft
						#- ARRAY['data', 'styles', slice_row.item_key];
				ELSE
					RAISE EXCEPTION
						'Fixed Workshop Draft slices cannot be tombstones'
						USING ERRCODE = '23514';
			END CASE;
			CONTINUE;
		END IF;

		IF NOT ((slice_row.value_envelope -> 'data') ? 'value') THEN
			RAISE EXCEPTION 'Present Workshop Draft slices require content'
				USING ERRCODE = '23514';
		END IF;
		slice_value := slice_row.value_envelope #> '{data,value}';
		CASE slice_row.kind
			WHEN 'basic' THEN
				IF jsonb_typeof(slice_value) IS DISTINCT FROM 'object'
					OR NOT (slice_value ?& ARRAY[
						'version',
						'displayName',
						'summary'
					])
					OR slice_value - ARRAY[
						'version',
						'displayName',
						'summary'
					] <> '{}'::jsonb THEN
					RAISE EXCEPTION 'Workshop Draft basic slice is invalid'
						USING ERRCODE = '23514';
				END IF;
				materialized_draft := jsonb_set(
					materialized_draft,
					'{data,version}',
					slice_value -> 'version',
					false
				);
				materialized_draft := jsonb_set(
					materialized_draft,
					'{data,displayName}',
					slice_value -> 'displayName',
					false
				);
				materialized_draft := jsonb_set(
					materialized_draft,
					'{data,summary}',
					slice_value -> 'summary',
					false
				);
			WHEN 'relations' THEN
				IF jsonb_typeof(slice_value) IS DISTINCT FROM 'object'
					OR NOT (slice_value ?& ARRAY['dependencies', 'conflicts'])
					OR slice_value - ARRAY[
						'dependencies',
						'conflicts'
					] <> '{}'::jsonb THEN
					RAISE EXCEPTION 'Workshop Draft relations slice is invalid'
						USING ERRCODE = '23514';
				END IF;
				materialized_draft := jsonb_set(
					materialized_draft,
					'{data,dependencies}',
					slice_value -> 'dependencies',
					false
				);
				materialized_draft := jsonb_set(
					materialized_draft,
					'{data,conflicts}',
					slice_value -> 'conflicts',
					false
				);
			WHEN 'readme' THEN
				IF jsonb_typeof(slice_value) IS DISTINCT FROM 'string'
					AND jsonb_typeof(slice_value) IS DISTINCT FROM 'null' THEN
					RAISE EXCEPTION 'Workshop Draft README slice is invalid'
						USING ERRCODE = '23514';
				END IF;
				materialized_draft := jsonb_set(
					materialized_draft,
					'{data,readme}',
					slice_value,
					false
				);
			WHEN 'ordering' THEN
				IF jsonb_typeof(slice_value) IS DISTINCT FROM 'object' THEN
					RAISE EXCEPTION 'Workshop Draft ordering slice is invalid'
						USING ERRCODE = '23514';
				END IF;
				materialized_draft := jsonb_set(
					materialized_draft,
					'{data,ordering}',
					slice_value,
					false
				);
			WHEN 'assets' THEN
				IF jsonb_typeof(slice_value) IS DISTINCT FROM 'object' THEN
					RAISE EXCEPTION 'Workshop Draft assets slice is invalid'
						USING ERRCODE = '23514';
				END IF;
				materialized_draft := jsonb_set(
					materialized_draft,
					'{data,assets}',
					slice_value,
					false
				);
			WHEN 'entry' THEN
				IF jsonb_typeof(slice_value) IS DISTINCT FROM 'object' THEN
					RAISE EXCEPTION 'Workshop Draft entry slice is invalid'
						USING ERRCODE = '23514';
				END IF;
				materialized_draft := jsonb_set(
					materialized_draft,
					ARRAY['data', 'entries', slice_row.item_key],
					slice_value,
					true
				);
			WHEN 'style' THEN
				IF jsonb_typeof(slice_value) IS DISTINCT FROM 'string' THEN
					RAISE EXCEPTION 'Workshop Draft style slice is invalid'
						USING ERRCODE = '23514';
				END IF;
				materialized_draft := jsonb_set(
					materialized_draft,
					ARRAY['data', 'styles', slice_row.item_key],
					slice_value,
					true
				);
			ELSE
				RAISE EXCEPTION 'Workshop Draft slice address is invalid'
					USING ERRCODE = '23514';
		END CASE;
	END LOOP;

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
		OR NOT (
			materialized_draft @> (NEW.content_envelope #> '{data,draft}')
		)
		OR jsonb_typeof(materialized_draft #> '{data,assets}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(NEW.content_envelope #> '{data,assetSources}')
			IS DISTINCT FROM 'object'
		OR NEW.content_envelope #>> '{data,catalogHash}' !~ '^[0-9a-f]{64}$'
		OR jsonb_typeof(NEW.content_envelope #> '{data,trustedCatalog}')
			IS DISTINCT FROM 'object'
		OR jsonb_typeof(
			NEW.content_envelope #> '{data,trustedCatalog,schemaVersion}'
		) IS DISTINCT FROM 'number'
		OR (
			NEW.content_envelope #>> '{data,trustedCatalog,schemaVersion}' IS NULL
			OR NEW.content_envelope #>> '{data,trustedCatalog,schemaVersion}'
				NOT IN ('1', '2')
		)
		OR jsonb_typeof(
			NEW.content_envelope #> '{data,trustedCatalog,data}'
		) IS DISTINCT FROM 'object' THEN
		RAISE EXCEPTION 'Workshop validation snapshot is not an exact Draft projection'
			USING ERRCODE = '23514';
	END IF;
	IF draft_row.base_release_id IS NULL THEN
		IF NEW.content_envelope #> '{data,baseRelease}' IS DISTINCT FROM 'null'::jsonb
			OR EXISTS (
				SELECT 1
				FROM jsonb_each(
					NEW.content_envelope #> '{data,assetSources}'
				) AS source(asset_id, value)
				WHERE source.value ->> 'kind' IS DISTINCT FROM 'draft_private'
			) THEN
			RAISE EXCEPTION 'First-release validation cannot inherit release assets'
				USING ERRCODE = '23514';
		END IF;
	ELSE
		SELECT version, environment::text
		INTO base_release_version, base_release_environment
		FROM public.workshop_package_releases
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
		FROM jsonb_each(materialized_draft #> '{data,assets}')
			AS draft_asset(asset_id, value)
		FULL JOIN jsonb_each(
			NEW.content_envelope #> '{data,assetSources}'
		) AS source(asset_id, value)
			USING (asset_id)
		LEFT JOIN public.workshop_package_release_assets AS inherited_asset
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
					OR draft_asset.value #>> '{source,assetId}'
						IS DISTINCT FROM source.asset_id
					OR source.value ->> 'blobId'
						IS DISTINCT FROM inherited_asset.blob_id
					OR source.value ->> 'normalizerVersion'
						IS DISTINCT FROM inherited_asset.normalizer_version
					OR source.value ->> 'sha256'
						IS DISTINCT FROM inherited_asset.sha256
					OR source.value ->> 'mimeType'
						IS DISTINCT FROM inherited_asset.mime_type
					OR (source.value ->> 'width')::integer
						IS DISTINCT FROM inherited_asset.width
					OR (source.value ->> 'height')::integer
						IS DISTINCT FROM inherited_asset.height
					OR (source.value ->> 'byteLength')::bigint
						IS DISTINCT FROM inherited_asset.byte_length
					OR source.value ->> 'environment'
						IS DISTINCT FROM base_release_environment
				)
			) OR source.value ->> 'kind'
				NOT IN ('draft_private', 'inherited_release')
	) THEN
		RAISE EXCEPTION
			'Workshop validation snapshot asset sources do not exactly cover its Draft'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_assert_draft_current_revision_slice()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO pg_catalog, public, pg_temp
AS $function$
BEGIN
	IF NEW.revision IS NOT DISTINCT FROM OLD.revision THEN
		RETURN NULL;
	END IF;
	IF NOT EXISTS (
		SELECT 1
		FROM public.workshop_authoring_drafts AS current_draft
		JOIN public.workshop_authoring_draft_slices AS slice
			ON slice.draft_id = current_draft.draft_id
			AND slice.draft_revision = NEW.revision
			AND slice.updated_at = NEW.updated_at
			AND slice.xmin = current_draft.xmin
		WHERE current_draft.draft_id = NEW.draft_id
	) THEN
		RAISE EXCEPTION
			'Workshop Draft revision must commit with a current-transaction slice'
			USING ERRCODE = '23514';
	END IF;
	RETURN NULL;
END;
$function$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER workshop_authoring_drafts_current_revision_slice
AFTER UPDATE OF revision ON public.workshop_authoring_drafts
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.workshop_assert_draft_current_revision_slice();
