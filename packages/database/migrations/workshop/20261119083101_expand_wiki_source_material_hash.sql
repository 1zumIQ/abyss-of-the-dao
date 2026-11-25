ALTER TABLE "workshop_wiki_entry_revisions" ADD COLUMN "source_material_hash" text;--> statement-breakpoint
ALTER TABLE "workshop_wiki_entry_revisions" ADD CONSTRAINT "workshop_wiki_entry_revisions_source_material_hash_shape" CHECK ("workshop_wiki_entry_revisions"."source_material_hash" is null or (
        "workshop_wiki_entry_revisions"."content_author" = 'agent' and "workshop_wiki_entry_revisions"."source_material_hash" ~ '^[0-9a-f]{64}$'
      ));