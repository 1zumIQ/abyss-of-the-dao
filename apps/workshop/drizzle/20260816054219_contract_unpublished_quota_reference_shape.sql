ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_reference_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_reference_shape" CHECK ("workshop_private_image_objects"."reference_count" >= 0
      and "workshop_private_image_objects"."mutable_reference_count" between 0 and "workshop_private_image_objects"."reference_count"
      and ("workshop_private_image_objects"."state" not in ('planned', 'abandoning', 'abandoned') or (
        "workshop_private_image_objects"."reference_count" = 0
        and "workshop_private_image_objects"."mutable_reference_count" = 0
        and "workshop_private_image_objects"."unreferenced_at" is null
      ))
      and ("workshop_private_image_objects"."state" in ('planned', 'abandoning', 'abandoned') or (
        (("workshop_private_image_objects"."reference_count" = 0) = ("workshop_private_image_objects"."unreferenced_at" is not null))
      ))
      and ("workshop_private_image_objects"."state" = 'active' or "workshop_private_image_objects"."reference_count" = 0)
      and ("workshop_private_image_objects"."mutable_reference_count" = 0 or "workshop_private_image_objects"."quota_released_at" is null));