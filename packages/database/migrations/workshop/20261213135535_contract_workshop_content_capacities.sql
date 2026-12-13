ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_kind_declared_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_kind_facets";--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" DROP CONSTRAINT "workshop_profile_usage_unpublished_content_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" DROP CONSTRAINT "workshop_profile_usage_private_blob_total_range";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_counts";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_inventory";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_object_plan_shape";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_kind_declared_shape" CHECK ((("workshop_image_upload_intents"."resource_kind" = 'image'
        and "workshop_image_upload_intents"."declared_byte_length" between 1
          and 10485760
        and "workshop_image_upload_intents"."declared_media_type" in ('image/jpeg', 'image/png', 'image/webp'))
      or ("workshop_image_upload_intents"."resource_kind" in ('regex_entry', 'script_entry')
        and "workshop_image_upload_intents"."declared_byte_length" between 1
          and 6291475
        and "workshop_image_upload_intents"."declared_media_type"
          = 'application/json')) is true);--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_kind_facets" CHECK ((("workshop_private_image_objects"."resource_kind" = 'image'
        and "workshop_private_image_objects"."mime_type" = 'image/webp'
        and "workshop_private_image_objects"."normalizer_version" = 'static-lossless-webp-v3'
        and "workshop_private_image_objects"."width" between 1 and 4096
        and "workshop_private_image_objects"."height" between 1
          and 4096
        and "workshop_private_image_objects"."byte_length" between 1
          and 8388608
        and char_length("workshop_private_image_objects"."blur_data_url") between 1 and 2048
        and "workshop_private_image_objects"."blur_data_url"
          ~ ('^data:image/webp' || chr(59)
            || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')
        and "workshop_private_image_objects"."entry_content_version" is null)
      or ("workshop_private_image_objects"."resource_kind" in ('regex_entry', 'script_entry')
        and "workshop_private_image_objects"."mime_type" = 'application/json'
        and "workshop_private_image_objects"."normalizer_version" = 'entry-content-canonical-json-v1'
        and "workshop_private_image_objects"."width" is null
        and "workshop_private_image_objects"."height" is null
        and "workshop_private_image_objects"."blur_data_url" is null
        and "workshop_private_image_objects"."byte_length" between 1
          and 6291475
        and "workshop_private_image_objects"."entry_content_version" >= 1)) is true);--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_unpublished_content_bytes_range" CHECK ("workshop_profile_usage"."unpublished_content_bytes" between 0 and 16777216);--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_private_blob_total_range" CHECK ("workshop_profile_usage"."unpublished_private_blob_bytes" >= 0
      and "workshop_profile_usage"."private_blob_reserved_bytes" >= 0
      and "workshop_profile_usage"."unpublished_private_blob_bytes" + "workshop_profile_usage"."private_blob_reserved_bytes"
        <= 2147483648);--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_counts" CHECK ("workshop_blob_cleanup_batches"."source_publication_count" > 0
      and "workshop_blob_cleanup_batches"."item_count" between 0 and 1026
      and "workshop_blob_cleanup_batches"."deleted_item_count" between 0 and "workshop_blob_cleanup_batches"."item_count");--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."ordinal" between 0 and 1024
      and "workshop_blob_cleanup_items"."byte_length" between 1 and 9007199254740991
      and ("workshop_blob_cleanup_items"."kind" = 'asset'
        and "workshop_blob_cleanup_items"."asset_id" is not null
        and "workshop_blob_cleanup_items"."blob_id" = 'sha256:' || "workshop_blob_cleanup_items"."sha256"
        and "workshop_blob_cleanup_items"."normalizer_version" = 'static-lossless-webp-v3'
        and "workshop_blob_cleanup_items"."width" > 0
        and "workshop_blob_cleanup_items"."height" > 0
        and "workshop_blob_cleanup_items"."mime_type" = 'image/webp'
        or "workshop_blob_cleanup_items"."kind" = 'artifact'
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
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_inventory" CHECK ("workshop_release_publication_objects"."ordinal" between 0 and 1024);--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_object_plan_shape" CHECK (("workshop_release_publications"."object_plan_count" is null) = ("workshop_release_publications"."object_plan_hash" is null)
      and ("workshop_release_publications"."object_plan_count" is null) = ("workshop_release_publications"."object_plan_sealed_at" is null)
      and ("workshop_release_publications"."object_plan_count" is null
        or "workshop_release_publications"."object_plan_count" between 1 and 1025)
      and ("workshop_release_publications"."object_plan_sealed_at" is null
        or "workshop_release_publications"."object_plan_sealed_at" >= "workshop_release_publications"."created_at")
      and ("workshop_release_publications"."status" <> 'succeeded'
        or "workshop_release_publications"."object_plan_sealed_at" is not null));