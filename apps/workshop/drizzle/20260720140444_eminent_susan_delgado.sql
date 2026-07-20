CREATE TYPE "public"."workshop_blob_cleanup_object_kind" AS ENUM('asset', 'artifact', 'registry_release_document');--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_counts";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ALTER COLUMN "build_plan_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ALTER COLUMN "object_inventory_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ALTER COLUMN "kind" SET DATA TYPE "public"."workshop_blob_cleanup_object_kind" USING "kind"::text::"public"."workshop_blob_cleanup_object_kind";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_counts" CHECK ("workshop_blob_cleanup_batches"."source_publication_count" > 0
      and "workshop_blob_cleanup_batches"."item_count" between 0 and 102
      and "workshop_blob_cleanup_batches"."deleted_item_count" between 0 and "workshop_blob_cleanup_batches"."item_count"
      and "workshop_blob_cleanup_batches"."run_count" >= 0
      and "workshop_blob_cleanup_batches"."terminated_run_count" between 0 and "workshop_blob_cleanup_batches"."run_count");--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."ordinal" between 0 and 101
      and "workshop_blob_cleanup_items"."owner_version" ~ '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
      and ("workshop_blob_cleanup_items"."sha256" is null) = ("workshop_blob_cleanup_items"."byte_length" is null)
      and ("workshop_blob_cleanup_items"."byte_length" is null
        or "workshop_blob_cleanup_items"."byte_length" between 1 and 9007199254740991)
      and ("workshop_blob_cleanup_items"."sha256" is null or "workshop_blob_cleanup_items"."sha256" ~ '^[0-9a-f]{64}$')
      and ("workshop_blob_cleanup_items"."kind" = 'asset'
        and "workshop_blob_cleanup_items"."build_plan_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_blob_cleanup_items"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_blob_cleanup_items"."asset_id" is not null
        and "workshop_blob_cleanup_items"."blob_id" = 'sha256:' || "workshop_blob_cleanup_items"."sha256"
        and "workshop_blob_cleanup_items"."sha256" is not null
        and "workshop_blob_cleanup_items"."normalizer_version" = 'sharp-static-webp-v1'
        and "workshop_blob_cleanup_items"."width" > 0
        and "workshop_blob_cleanup_items"."height" > 0
        and "workshop_blob_cleanup_items"."mime_type" = 'image/webp'
        or "workshop_blob_cleanup_items"."kind" = 'artifact'
        and "workshop_blob_cleanup_items"."build_plan_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_blob_cleanup_items"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."normalizer_version" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null
        or "workshop_blob_cleanup_items"."kind" = 'registry_release_document'
        and "workshop_blob_cleanup_items"."build_plan_hash" is null
        and "workshop_blob_cleanup_items"."object_inventory_hash" is null
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."sha256" is not null
        and "workshop_blob_cleanup_items"."normalizer_version" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null
        and "workshop_blob_cleanup_items"."mime_type" = 'application/json'
        and "workshop_blob_cleanup_items"."pathname" = 'packages/' || "workshop_blob_cleanup_items"."owner_package_record_id"::text
          || '/releases/' || "workshop_blob_cleanup_items"."owner_version" || '/release-document.json')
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
            when "workshop_blob_cleanup_items"."kind" = 'artifact' then 'application/octet-stream'
            else 'application/json'
          end)
      )
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned' or "workshop_blob_cleanup_items"."url" is not null)) is true);
--> statement-breakpoint
DROP TRIGGER "workshop_registry_snapshots_guard" ON "workshop_registry_snapshots";
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_snapshots_write_guard"
BEFORE INSERT OR UPDATE ON "workshop_registry_snapshots"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_snapshot"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_registry_snapshot_cleanup_delete"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF OLD.status NOT IN ('building', 'failed') OR NOT EXISTS (
		SELECT 1
		FROM workshop_registry_publication_requests AS request
		JOIN workshop_packages AS package
			ON package.package_record_id = request.package_record_id
		WHERE request.request_id = OLD.request_id
			AND request.kind = 'release_published'
			AND request.status IN ('pending', 'failed')
			AND package.first_published_at IS NULL
		FOR UPDATE OF package
	) THEN
		RAISE EXCEPTION 'Workshop Registry published or in-progress snapshot history is immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_snapshots_cleanup_delete_guard"
BEFORE DELETE ON "workshop_registry_snapshots"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_snapshot_cleanup_delete"();
--> statement-breakpoint
DROP TRIGGER "workshop_registry_objects_guard" ON "workshop_registry_objects";
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_objects_write_guard"
BEFORE INSERT OR UPDATE ON "workshop_registry_objects"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_object"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_registry_object_cleanup_delete"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF OLD.kind <> 'release_document' OR NOT EXISTS (
		SELECT 1
		FROM workshop_registry_publication_requests AS request
		JOIN workshop_packages AS package
			ON package.package_record_id = request.package_record_id
		WHERE request.kind = 'release_published'
			AND request.status IN ('pending', 'failed')
			AND request.release_publication_id = OLD.release_publication_id
			AND request.planned_release_id = OLD.planned_release_id
			AND package.first_published_at IS NULL
			AND NOT EXISTS (
				SELECT 1 FROM workshop_registry_snapshots AS snapshot
				WHERE snapshot.request_id = request.request_id
					AND snapshot.status IN ('ready', 'current', 'superseded')
			)
		FOR UPDATE OF package
	) THEN
		RAISE EXCEPTION 'Workshop Registry published or in-progress object history is immutable'
			USING ERRCODE = '23514';
	END IF;
	IF NOT EXISTS (
		SELECT 1
		FROM workshop_blob_cleanup_items AS item
		JOIN workshop_blob_cleanup_batches AS batch
			ON batch.cleanup_batch_id = item.cleanup_batch_id
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = OLD.release_publication_id
			AND publication.planned_release_id = OLD.planned_release_id
		WHERE item.source_object_id = OLD.object_id
			AND item.source_release_publication_id = OLD.release_publication_id
			AND item.source_object_status = OLD.status::text::workshop_publication_object_status
			AND item.kind = 'registry_release_document'
			AND item.owner_package_record_id = publication.package_record_id
			AND item.owner_package_id = publication.package_id
			AND item.owner_version = publication.version
			AND batch.source_package_record_id = publication.package_record_id
			AND item.pathname = OLD.pathname
			AND item.sha256 = OLD.representation_sha256
			AND item.byte_length = OLD.representation_byte_length
			AND item.mime_type = 'application/json'
			AND (
				(OLD.status = 'planned'
					AND item.url IS NULL
					AND item.download_url IS NULL
					AND item.etag IS NULL
					AND item.content_type IS NULL)
				OR (OLD.status IN ('written', 'verified')
					AND item.url = OLD.url
					AND item.etag = OLD.etag
					AND item.content_type = 'application/json')
			)
	) THEN
		RAISE EXCEPTION 'Workshop Registry object requires a durable cleanup handoff'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_objects_cleanup_delete_guard"
BEFORE DELETE ON "workshop_registry_objects"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_object_cleanup_delete"();
--> statement-breakpoint
DROP TRIGGER "workshop_registry_publication_requests_guard"
ON "workshop_registry_publication_requests";
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_publication_requests_write_guard"
BEFORE INSERT OR UPDATE ON "workshop_registry_publication_requests"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_publication_request"();
--> statement-breakpoint
CREATE FUNCTION "workshop_guard_registry_request_cleanup_delete"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF OLD.kind <> 'release_published'
		OR OLD.status NOT IN ('pending', 'failed')
		OR NOT EXISTS (
			SELECT 1 FROM workshop_packages AS package
			WHERE package.package_record_id = OLD.package_record_id
				AND package.first_published_at IS NULL
			FOR UPDATE
		)
		OR EXISTS (
			SELECT 1 FROM workshop_registry_snapshots AS snapshot
			WHERE snapshot.request_id = OLD.request_id
		)
		OR EXISTS (
			SELECT 1 FROM workshop_registry_objects AS object
			WHERE object.kind = 'release_document'
				AND object.release_publication_id = OLD.release_publication_id
				AND object.planned_release_id = OLD.planned_release_id
		) THEN
		RAISE EXCEPTION 'Workshop Registry publication request history is immutable'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "workshop_registry_publication_requests_cleanup_delete_guard"
BEFORE DELETE ON "workshop_registry_publication_requests"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_registry_request_cleanup_delete"();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_package_publication_delete"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	source_count integer;
	object_count integer;
	registry_object_count integer;
	run_count integer;
	batch_row record;
BEGIN
	IF EXISTS (
		SELECT 1 FROM workshop_package_releases
		WHERE package_record_id = OLD.package_record_id
	) THEN
		RAISE EXCEPTION 'Published Workshop packages cannot be hard deleted'
			USING ERRCODE = '23514';
	END IF;
	SELECT count(*)::integer INTO object_count
	FROM workshop_release_publication_objects AS object
	JOIN workshop_release_publications AS publication
		ON publication.release_publication_id = object.release_publication_id
	WHERE publication.package_record_id = OLD.package_record_id;
	SELECT count(*)::integer INTO run_count
	FROM workshop_publication_attempts AS attempt
	JOIN workshop_release_publications AS publication
		ON publication.release_publication_id = attempt.release_publication_id
	WHERE publication.package_record_id = OLD.package_record_id
		AND attempt.workflow_run_id IS NOT NULL;
	SELECT * INTO batch_row
	FROM workshop_blob_cleanup_batches
	WHERE source_package_record_id = OLD.package_record_id;
	IF FOUND THEN
		SELECT count(*)::integer INTO registry_object_count
		FROM workshop_blob_cleanup_items AS item
		WHERE item.cleanup_batch_id = batch_row.cleanup_batch_id
			AND item.kind = 'registry_release_document';
	ELSE
		registry_object_count := 0;
	END IF;
	SELECT count(*)::integer INTO source_count
	FROM (
		SELECT object.release_publication_id
		FROM workshop_release_publication_objects AS object
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = object.release_publication_id
		WHERE publication.package_record_id = OLD.package_record_id
		UNION
		SELECT attempt.release_publication_id
		FROM workshop_publication_attempts AS attempt
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = attempt.release_publication_id
		WHERE publication.package_record_id = OLD.package_record_id
			AND attempt.workflow_run_id IS NOT NULL
		UNION
		SELECT item.source_release_publication_id
		FROM workshop_blob_cleanup_items AS item
		WHERE batch_row.cleanup_batch_id IS NOT NULL
			AND item.cleanup_batch_id = batch_row.cleanup_batch_id
			AND item.kind = 'registry_release_document'
	) AS source;
	IF source_count = 0 THEN RETURN OLD; END IF;
	object_count := object_count + registry_object_count;
	IF batch_row.cleanup_batch_id IS NULL
		OR batch_row.source_publication_count IS DISTINCT FROM source_count
		OR batch_row.item_count IS DISTINCT FROM object_count
		OR batch_row.run_count IS DISTINCT FROM run_count
		OR batch_row.deleted_item_count IS DISTINCT FROM 0
		OR batch_row.terminated_run_count IS DISTINCT FROM 0
		OR (run_count = 0 AND batch_row.status IS DISTINCT FROM 'pending')
		OR (run_count > 0 AND batch_row.status IS DISTINCT FROM 'waiting_for_workflows') THEN
		RAISE EXCEPTION 'Unpublished Workshop package deletion requires its complete cleanup handoff'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM workshop_release_publication_objects AS object
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = object.release_publication_id
		LEFT JOIN workshop_blob_cleanup_items AS item
			ON item.cleanup_batch_id = batch_row.cleanup_batch_id
			AND item.source_object_id = object.object_id
		WHERE publication.package_record_id = OLD.package_record_id
			AND (
				item.cleanup_item_id IS NULL
				OR item.source_release_publication_id IS DISTINCT FROM object.release_publication_id
				OR item.source_object_status IS DISTINCT FROM object.status
				OR item.ordinal IS DISTINCT FROM object.ordinal
				OR item.build_plan_hash IS DISTINCT FROM object.build_plan_hash
				OR item.object_inventory_hash IS DISTINCT FROM object.object_inventory_hash
				OR item.owner_package_record_id IS DISTINCT FROM object.package_record_id
				OR item.owner_package_id IS DISTINCT FROM object.package_id
				OR item.owner_version IS DISTINCT FROM object.version
				OR item.kind::text IS DISTINCT FROM object.kind::text
				OR item.asset_id IS DISTINCT FROM object.asset_id
				OR item.environment IS DISTINCT FROM object.environment
				OR item.store IS DISTINCT FROM object.store
				OR item.store_identity IS DISTINCT FROM object.store_identity
				OR item.public_origin IS DISTINCT FROM object.public_origin
				OR item.pathname IS DISTINCT FROM object.pathname
				OR item.url IS DISTINCT FROM object.url
				OR item.download_url IS DISTINCT FROM object.download_url
				OR item.etag IS DISTINCT FROM object.etag
				OR item.blob_id IS DISTINCT FROM object.blob_id
				OR item.sha256 IS DISTINCT FROM object.sha256
				OR item.byte_length IS DISTINCT FROM object.byte_length
				OR item.normalizer_version IS DISTINCT FROM object.normalizer_version
				OR item.mime_type IS DISTINCT FROM object.mime_type
				OR item.content_type IS DISTINCT FROM object.content_type
				OR item.width IS DISTINCT FROM object.width
				OR item.height IS DISTINCT FROM object.height
			)
	) OR EXISTS (
		SELECT 1
		FROM workshop_publication_attempts AS attempt
		JOIN workshop_release_publications AS publication
			ON publication.release_publication_id = attempt.release_publication_id
		LEFT JOIN workshop_blob_cleanup_runs AS run
			ON run.cleanup_batch_id = batch_row.cleanup_batch_id
			AND run.source_attempt_id = attempt.attempt_id
		WHERE publication.package_record_id = OLD.package_record_id
			AND attempt.workflow_run_id IS NOT NULL
			AND (
				run.cleanup_run_id IS NULL
				OR run.source_release_publication_id IS DISTINCT FROM attempt.release_publication_id
				OR run.workflow_run_id IS DISTINCT FROM attempt.workflow_run_id
				OR run.status IS DISTINCT FROM 'active'
			)
	) OR EXISTS (
		SELECT 1
		FROM workshop_blob_cleanup_items AS item
		WHERE item.cleanup_batch_id = batch_row.cleanup_batch_id
			AND item.kind = 'registry_release_document'
			AND (
				item.owner_package_record_id IS DISTINCT FROM OLD.package_record_id
				OR item.ordinal IS DISTINCT FROM 101
				OR item.build_plan_hash IS NOT NULL
				OR item.object_inventory_hash IS NOT NULL
				OR item.mime_type IS DISTINCT FROM 'application/json'
				OR NOT (
					(item.source_object_status = 'planned'
						AND item.url IS NULL
						AND item.download_url IS NULL
						AND item.etag IS NULL
						AND item.content_type IS NULL)
					OR (item.source_object_status IN ('written', 'verified')
						AND item.url IS NOT NULL
						AND item.download_url IS NOT NULL
						AND item.etag IS NOT NULL
						AND item.content_type = 'application/json')
				)
			)
	) THEN
		RAISE EXCEPTION 'Workshop cleanup handoff must preserve every public object and Workflow run identity'
			USING ERRCODE = '23514';
	END IF;
	RETURN OLD;
END;
$$;
