ALTER TABLE "workshop_publisher_profiles" ADD COLUMN "discord_account_id" text;--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD CONSTRAINT "workshop_publisher_profiles_discord_account_id_unique" UNIQUE("discord_account_id");--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" ADD CONSTRAINT "workshop_publisher_profiles_discord_account_id_format" CHECK ("workshop_publisher_profiles"."discord_account_id" ~ '^[0-9]{1,32}$');
