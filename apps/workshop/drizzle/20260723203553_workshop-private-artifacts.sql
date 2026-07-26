ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_store";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_store";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" DROP CONSTRAINT "workshop_package_releases_artifact";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_store";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_provider_identity";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ALTER COLUMN "artifact_download_url" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_package_releases" ADD COLUMN "artifact_store" text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_store" CHECK ((("workshop_blob_cleanup_batches"."store" = 'public'
        and (
  ("workshop_blob_cleanup_batches"."environment" = 'production' and "workshop_blob_cleanup_batches"."store_identity" = 'workshop-blob-public')
  or ("workshop_blob_cleanup_batches"."environment" = 'preview' and "workshop_blob_cleanup_batches"."store_identity" = 'workshop-preview-blob-public')
))
      or ("workshop_blob_cleanup_batches"."store" = 'mixed'
        and "workshop_blob_cleanup_batches"."store_identity" = 'workshop-publication-mixed-v1')));--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_store" CHECK ((("workshop_blob_cleanup_items"."kind" in ('asset', 'registry_release_document')
        and "workshop_blob_cleanup_items"."store" = 'public'
        and (
  ("workshop_blob_cleanup_items"."environment" = 'production' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-blob-public')
  or ("workshop_blob_cleanup_items"."environment" = 'preview' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-preview-blob-public')
))
      or ("workshop_blob_cleanup_items"."kind" = 'artifact'
        and (
          ("workshop_blob_cleanup_items"."store" = 'public'
            and (
  ("workshop_blob_cleanup_items"."environment" = 'production' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-blob-public')
  or ("workshop_blob_cleanup_items"."environment" = 'preview' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-preview-blob-public')
))
          or ("workshop_blob_cleanup_items"."store" = 'private'
            and (
  ("workshop_blob_cleanup_items"."environment" = 'production' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-blob-private')
  or ("workshop_blob_cleanup_items"."environment" = 'preview' and "workshop_blob_cleanup_items"."store_identity" = 'workshop-preview-blob-private')
))
        ))));--> statement-breakpoint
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
ALTER TABLE "workshop_package_releases" ADD CONSTRAINT "workshop_package_releases_artifact" CHECK ("workshop_package_releases"."manifest_byte_length" between 1 and 9007199254740991
      and "workshop_package_releases"."artifact_byte_length" between 1 and 9007199254740991
      and "workshop_package_releases"."signature_algorithm" = 'Ed25519'
      and char_length("workshop_package_releases"."signing_key_id") between 1 and 64
      and "workshop_package_releases"."trust_domain" = "workshop_package_releases"."environment"::text
      and (
        ("workshop_package_releases"."artifact_store" = 'public'
          and (
  ("workshop_package_releases"."environment" = 'production' and "workshop_package_releases"."artifact_store_identity" = 'workshop-blob-public')
  or ("workshop_package_releases"."environment" = 'preview' and "workshop_package_releases"."artifact_store_identity" = 'workshop-preview-blob-public')
)
          and "workshop_package_releases"."artifact_download_url" is not null)
        or ("workshop_package_releases"."artifact_store" = 'private'
          and (
  ("workshop_package_releases"."environment" = 'production' and "workshop_package_releases"."artifact_store_identity" = 'workshop-blob-private')
  or ("workshop_package_releases"."environment" = 'preview' and "workshop_package_releases"."artifact_store_identity" = 'workshop-preview-blob-private')
)
          and "workshop_package_releases"."artifact_download_url" is null)
      )
      and "workshop_package_releases"."artifact_pathname" = 'packages/' || "workshop_package_releases"."package_record_id"::text
        || '/releases/' || "workshop_package_releases"."version" || '/artifact.dymod');--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_store" CHECK (((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."store" = 'public'
        and (
  ("workshop_release_publication_objects"."environment" = 'production' and "workshop_release_publication_objects"."store_identity" = 'workshop-blob-public')
  or ("workshop_release_publication_objects"."environment" = 'preview' and "workshop_release_publication_objects"."store_identity" = 'workshop-preview-blob-public')
)
      ) or (
        "workshop_release_publication_objects"."kind" = 'artifact'
        and (
          ("workshop_release_publication_objects"."store" = 'public'
            and (
  ("workshop_release_publication_objects"."environment" = 'production' and "workshop_release_publication_objects"."store_identity" = 'workshop-blob-public')
  or ("workshop_release_publication_objects"."environment" = 'preview' and "workshop_release_publication_objects"."store_identity" = 'workshop-preview-blob-public')
))
          or ("workshop_release_publication_objects"."store" = 'private'
            and (
  ("workshop_release_publication_objects"."environment" = 'production' and "workshop_release_publication_objects"."store_identity" = 'workshop-blob-private')
  or ("workshop_release_publication_objects"."environment" = 'preview' and "workshop_release_publication_objects"."store_identity" = 'workshop-preview-blob-private')
))
        )
      )) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_provider_identity" CHECK (((
        "workshop_release_publication_objects"."status" = 'planned'
        and "workshop_release_publication_objects"."url" is null
        and "workshop_release_publication_objects"."download_url" is null
        and "workshop_release_publication_objects"."etag" is null
        and "workshop_release_publication_objects"."content_type" is null
        and "workshop_release_publication_objects"."written_at" is null
        and "workshop_release_publication_objects"."verified_at" is null
      ) or (
        "workshop_release_publication_objects"."status" = 'written'
        and "workshop_release_publication_objects"."url" is not null
        and (("workshop_release_publication_objects"."store" = 'public' and "workshop_release_publication_objects"."download_url" is not null)
          or ("workshop_release_publication_objects"."store" = 'private' and "workshop_release_publication_objects"."download_url" is null))
        and "workshop_release_publication_objects"."etag" is not null
        and "workshop_release_publication_objects"."content_type" is not null
        and "workshop_release_publication_objects"."written_at" is not null
        and "workshop_release_publication_objects"."verified_at" is null
      ) or (
        "workshop_release_publication_objects"."status" = 'verified'
        and "workshop_release_publication_objects"."url" is not null
        and (("workshop_release_publication_objects"."store" = 'public' and "workshop_release_publication_objects"."download_url" is not null)
          or ("workshop_release_publication_objects"."store" = 'private' and "workshop_release_publication_objects"."download_url" is null))
        and "workshop_release_publication_objects"."etag" is not null
        and "workshop_release_publication_objects"."content_type" is not null
        and "workshop_release_publication_objects"."written_at" is not null
        and "workshop_release_publication_objects"."verified_at" is not null
      )) is true);