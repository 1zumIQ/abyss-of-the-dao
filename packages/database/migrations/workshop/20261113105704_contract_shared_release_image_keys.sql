ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_destination_unique";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_pathname";--> statement-breakpoint
DROP INDEX "workshop_release_publication_objects_destination_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_blob_cleanup_items_release_destination_unique" ON "workshop_blob_cleanup_items" USING btree ("environment","store_identity","pathname") WHERE split_part("workshop_blob_cleanup_items"."pathname", '/', 3) = 'releases';--> statement-breakpoint
CREATE UNIQUE INDEX "workshop_release_publication_objects_release_destination_unique" ON "workshop_release_publication_objects" USING btree ("environment","store_identity","pathname") WHERE split_part("workshop_release_publication_objects"."pathname", '/', 3) = 'releases';--> statement-breakpoint
CREATE INDEX "workshop_release_publication_objects_shared_image_idx" ON "workshop_release_publication_objects" USING btree ("environment","store_identity","pathname") WHERE split_part("workshop_release_publication_objects"."pathname", '/', 3) = 'assets';--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_pathname" CHECK ((octet_length("workshop_release_publication_objects"."pathname") between 1 and 512
        and (("workshop_release_publication_objects"."kind" = 'artifact'
            and "workshop_release_publication_objects"."pathname" = 'packages/' || "workshop_release_publication_objects"."package_record_id"::text
              || '/releases/' || "workshop_release_publication_objects"."version" || '/artifact.dymod')
          or ("workshop_release_publication_objects"."kind" = 'asset'
            and "workshop_release_publication_objects"."pathname" in (
              'packages/' || "workshop_release_publication_objects"."package_record_id"::text
                || '/releases/' || "workshop_release_publication_objects"."version" || '/assets/' || "workshop_release_publication_objects"."sha256" || '.webp',
              'packages/' || "workshop_release_publication_objects"."package_record_id"::text
                || '/assets/' || "workshop_release_publication_objects"."sha256" || '.webp')))) is true);