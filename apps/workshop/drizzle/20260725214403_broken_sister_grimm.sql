ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_normalizer_version";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" DROP CONSTRAINT "workshop_package_release_assets_identity";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_descriptor";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD COLUMN "purpose" text DEFAULT 'asset' NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD COLUMN "blur_data_url" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD COLUMN "blur_data_url" text NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD COLUMN "blur_data_url" text;--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_purpose" CHECK ("workshop_image_upload_intents"."purpose" in ('asset', 'cover'));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_blur_data_url" CHECK (char_length("workshop_private_image_objects"."blur_data_url") between 1 and 2048
      and "workshop_private_image_objects"."blur_data_url"
        ~ ('^data:image/webp' || chr(59)
          || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$'));--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_normalizer_version" CHECK ("workshop_private_image_objects"."normalizer_version" in (
      'sharp-static-webp-v1',
      'sharp-static-lossless-webp-v2',
      'sharp-static-cover-webp-v1'
    ));--> statement-breakpoint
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
        and "workshop_blob_cleanup_items"."normalizer_version" in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2',
          'sharp-static-cover-webp-v1'
        )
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
          and (
            ("workshop_blob_cleanup_items"."store" = 'public'
              and split_part("workshop_blob_cleanup_items"."download_url", '?', 1) = "workshop_blob_cleanup_items"."url"
              and position('?' in "workshop_blob_cleanup_items"."download_url") > 0)
            or ("workshop_blob_cleanup_items"."store" = 'private' and "workshop_blob_cleanup_items"."download_url" is null)
          )
          and "workshop_blob_cleanup_items"."etag" is not null
          and "workshop_blob_cleanup_items"."content_type" = case
            when "workshop_blob_cleanup_items"."kind" = 'asset' then 'image/webp'
            when "workshop_blob_cleanup_items"."kind" = 'artifact' then 'application/octet-stream'
            else 'application/json'
          end)
      )
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned' or "workshop_blob_cleanup_items"."url" is not null)) is true);--> statement-breakpoint
ALTER TABLE "workshop_package_release_assets" ADD CONSTRAINT "workshop_package_release_assets_identity" CHECK ("workshop_package_release_assets"."blob_id" = 'sha256:' || "workshop_package_release_assets"."sha256"
        and "workshop_package_release_assets"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_package_release_assets"."normalizer_version" in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2',
          'sharp-static-cover-webp-v1'
        )
        and "workshop_package_release_assets"."mime_type" = 'image/webp'
        and "workshop_package_release_assets"."width" > 0
        and "workshop_package_release_assets"."height" > 0
        and "workshop_package_release_assets"."byte_length" between 1 and 9007199254740991
        and "workshop_package_release_assets"."blur_data_url"
          ~ ('^data:image/webp' || chr(59)
            || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')
        and char_length("workshop_package_release_assets"."blur_data_url") <= 2048
        and octet_length("workshop_package_release_assets"."virtual_path") between 1 and 240);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_descriptor" CHECK (((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."asset_id" is not null
        and "workshop_release_publication_objects"."blob_id" is not null
        and "workshop_release_publication_objects"."blob_id" = 'sha256:' || "workshop_release_publication_objects"."sha256"
        and "workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
        and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991
        and "workshop_release_publication_objects"."normalizer_version" in (
          'sharp-static-webp-v1',
          'sharp-static-lossless-webp-v2',
          'sharp-static-cover-webp-v1'
        )
        and "workshop_release_publication_objects"."mime_type" = 'image/webp'
        and "workshop_release_publication_objects"."width" > 0
        and "workshop_release_publication_objects"."height" > 0
        and "workshop_release_publication_objects"."blur_data_url"
          ~ ('^data:image/webp' || chr(59)
            || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')
        and char_length("workshop_release_publication_objects"."blur_data_url") <= 2048
      ) or (
        "workshop_release_publication_objects"."kind" = 'artifact'
        and "workshop_release_publication_objects"."asset_id" is null
        and "workshop_release_publication_objects"."blob_id" is null
        and "workshop_release_publication_objects"."normalizer_version" is null
        and "workshop_release_publication_objects"."width" is null
        and "workshop_release_publication_objects"."height" is null
        and "workshop_release_publication_objects"."blur_data_url" is null
        and (
          ("workshop_release_publication_objects"."sha256" is null and "workshop_release_publication_objects"."byte_length" is null)
          or ("workshop_release_publication_objects"."sha256" ~ '^[0-9a-f]{64}$'
            and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991)
        )
      )) is true);--> statement-breakpoint
CREATE FUNCTION "workshop_guard_image_upload_intent_purpose_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.purpose IS DISTINCT FROM OLD.purpose THEN
    RAISE EXCEPTION 'Workshop image upload intent purpose is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_image_upload_intents_guard_purpose_update"
BEFORE UPDATE OF "purpose" ON "workshop_image_upload_intents"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_image_upload_intent_purpose_update"();
