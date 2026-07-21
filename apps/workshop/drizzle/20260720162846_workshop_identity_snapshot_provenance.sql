ALTER TABLE "workshop_publisher_profiles" ADD COLUMN "identity_snapshot_observed_at" timestamp with time zone;--> statement-breakpoint
UPDATE "workshop_publisher_profiles"
SET "identity_snapshot_observed_at" = "last_seen_at";--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles"
ALTER COLUMN "identity_snapshot_observed_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles"
ALTER COLUMN "identity_snapshot_observed_at" SET NOT NULL;
