CREATE TYPE "public"."workshop_wiki_entry_content_author" AS ENUM('agent', 'human');--> statement-breakpoint
CREATE TYPE "public"."workshop_wiki_entry_visibility" AS ENUM('listed', 'hidden');--> statement-breakpoint
CREATE TABLE "workshop_wiki_builtin_datasets" (
	"dataset_id" text PRIMARY KEY NOT NULL,
	"manifest_revision" text NOT NULL,
	"selected_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workshop_wiki_entries" (
	"entry_id" uuid PRIMARY KEY NOT NULL,
	"head_revision_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workshop_wiki_entry_revisions" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"entry_id" uuid NOT NULL,
	"parent_revision_id" uuid,
	"source_release_id" uuid NOT NULL,
	"document" jsonb NOT NULL,
	"content_author" "workshop_wiki_entry_content_author" NOT NULL,
	"content_author_profile_id" uuid,
	"content_model" text,
	"content_writing_rule_revision" text,
	"actor_profile_id" uuid,
	"visibility" "workshop_wiki_entry_visibility" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_wiki_entry_revisions_revision_entry_unique" UNIQUE("revision_id","entry_id"),
	CONSTRAINT "workshop_wiki_entry_revisions_content_author_shape" CHECK ((
        "workshop_wiki_entry_revisions"."content_author" = 'agent'
        and "workshop_wiki_entry_revisions"."content_author_profile_id" is null
        and "workshop_wiki_entry_revisions"."content_model" is not null
        and "workshop_wiki_entry_revisions"."content_writing_rule_revision" is not null
      ) or (
        "workshop_wiki_entry_revisions"."content_author" = 'human'
        and "workshop_wiki_entry_revisions"."content_author_profile_id" is not null
        and "workshop_wiki_entry_revisions"."content_model" is null
        and "workshop_wiki_entry_revisions"."content_writing_rule_revision" is null
      ))
);
--> statement-breakpoint
ALTER TABLE "workshop_wiki_entries" ADD CONSTRAINT "workshop_wiki_entries_entry_id_workshop_package_entry_identities_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."workshop_package_entry_identities"("entry_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entries" ADD CONSTRAINT "workshop_wiki_entries_head_revision_fk" FOREIGN KEY ("head_revision_id","entry_id") REFERENCES "public"."workshop_wiki_entry_revisions"("revision_id","entry_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD CONSTRAINT "workshop_wiki_entry_revisions_entry_id_workshop_package_entry_identities_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."workshop_package_entry_identities"("entry_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD CONSTRAINT "workshop_wiki_entry_revisions_source_release_id_workshop_package_releases_release_id_fk" FOREIGN KEY ("source_release_id") REFERENCES "public"."workshop_package_releases"("release_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD CONSTRAINT "workshop_wiki_entry_revisions_content_author_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("content_author_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD CONSTRAINT "workshop_wiki_entry_revisions_actor_profile_id_workshop_publisher_profiles_profile_id_fk" FOREIGN KEY ("actor_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD CONSTRAINT "workshop_wiki_entry_revisions_parent_fk" FOREIGN KEY ("parent_revision_id","entry_id") REFERENCES "public"."workshop_wiki_entry_revisions"("revision_id","entry_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_wiki_entry_revisions_entry_idx" ON "workshop_wiki_entry_revisions" USING btree ("entry_id","created_at");