ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_environment_path_unique";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_declared_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_declared_mime";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_reserved_bytes_range";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_attachment_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_pathname";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_mime";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_normalizer_version";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_dimensions";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_byte_length";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_blur_data_url";