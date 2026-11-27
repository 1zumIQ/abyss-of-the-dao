CREATE TABLE "workshop_wiki_generation_operations" (
	"key" text PRIMARY KEY NOT NULL,
	"receipt" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_runs" ALTER COLUMN "model" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_wiki_generation_runs" ALTER COLUMN "sdk_revision" DROP NOT NULL;