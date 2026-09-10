-- Atomically replace version gates with supersets; preserve all historical rows and checks.
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_hashes";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_execution_input";--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_hashes" CHECK ("workshop_publication_builds"."generation" between 1 and 9007199254740991
      and char_length("workshop_publication_builds"."workflow_run_id") between 1 and 512
      and "workshop_publication_builds"."build_plan_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_publication_builds"."build_profile_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_publication_builds"."object_inventory_hash" ~ '^[0-9a-f]{64}$'
      and "workshop_publication_builds"."build_hash" ~ '^[0-9a-f]{64}$'
      and (
    jsonb_typeof("workshop_publication_builds"."build_envelope") = 'object'
    and jsonb_typeof("workshop_publication_builds"."build_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_publication_builds"."build_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_publication_builds"."build_envelope" ->> 'schemaVersion' in ('1', '2', '3')
      and "workshop_publication_builds"."built_at" >= "workshop_publication_builds"."created_at");--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_execution_input" CHECK ((
      (
    jsonb_typeof("workshop_release_publications"."input_envelope") = 'object'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_release_publications"."input_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_release_publications"."input_envelope" ->> 'schemaVersion' in ('1', '2')
      and "workshop_release_publications"."planned_release_id" is not null
    ) is true);