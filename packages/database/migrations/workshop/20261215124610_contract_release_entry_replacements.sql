-- Store entry replacements: existing rows become additions with unchanged order and default checks; a replacement names its target owner and entry instead.
CREATE TYPE "public"."workshop_package_release_entry_operation" AS ENUM('add', 'replace');--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" DROP CONSTRAINT "workshop_package_release_entries_order_shape";--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ALTER COLUMN "order_group" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ALTER COLUMN "ordinal" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ALTER COLUMN "default_enabled" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD COLUMN "operation" "workshop_package_release_entry_operation" DEFAULT 'add' NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD COLUMN "target_owner_id" text;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD COLUMN "target_entry_id" text;--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD CONSTRAINT "workshop_package_release_entries_order_shape" CHECK (("workshop_package_release_entries"."byte_length" between 1 and 9007199254740991
        and (
          ("workshop_package_release_entries"."operation" = 'add'
            and "workshop_package_release_entries"."ordinal" >= 0
            and "workshop_package_release_entries"."default_enabled" is not null
            and "workshop_package_release_entries"."target_owner_id" is null
            and "workshop_package_release_entries"."target_entry_id" is null
            and (
              ("workshop_package_release_entries"."kind" in ('worldbook', 'character') and "workshop_package_release_entries"."order_group" = 'worldbook')
              or ("workshop_package_release_entries"."kind" = 'regex' and "workshop_package_release_entries"."order_group" = 'regex')
              or ("workshop_package_release_entries"."kind"::text = 'script' and "workshop_package_release_entries"."order_group"::text = 'script')
            ))
          or ("workshop_package_release_entries"."operation" = 'replace'
            and "workshop_package_release_entries"."order_group" is null
            and "workshop_package_release_entries"."ordinal" is null
            and "workshop_package_release_entries"."default_enabled" is null
            and "workshop_package_release_entries"."target_owner_id" is not null
            and "workshop_package_release_entries"."target_entry_id" is not null)
        )) is true);