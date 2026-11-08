ALTER TABLE "workshop_unpublished_private_image_allocations" DROP CONSTRAINT "workshop_unpublished_private_image_allocations_object_fk";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_private_image_sources" DROP CONSTRAINT "workshop_validation_snapshot_private_images_object_fk";--> statement-breakpoint
ALTER TABLE "workshop_unpublished_private_image_allocations" ADD CONSTRAINT "workshop_unpublished_private_image_allocations_object_fk" FOREIGN KEY ("private_object_id") REFERENCES "public"."workshop_private_image_objects"("private_object_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshot_private_image_sources" ADD CONSTRAINT "workshop_validation_snapshot_private_images_object_fk" FOREIGN KEY ("private_object_id","blob_id") REFERENCES "public"."workshop_private_image_objects"("private_object_id","blob_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_private_images_package_idx" ON "workshop_private_image_objects" USING btree ("package_record_id");--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_package_object_unique";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_package_object_blob_unique";
