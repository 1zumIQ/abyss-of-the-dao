ALTER TYPE "public"."workshop_role_grant_source" ADD VALUE 'operator';--> statement-breakpoint
ALTER TABLE "workshop_role_grants" DROP CONSTRAINT "workshop_role_grants_source_actor";--> statement-breakpoint
ALTER TABLE "workshop_role_grants" ADD CONSTRAINT "workshop_role_grants_source_actor" CHECK ((
      "workshop_role_grants"."grant_source"::text = 'bootstrap'
      and "workshop_role_grants"."role" = 'admin'
      and "workshop_role_grants"."granted_by_profile_id" is null
    ) or (
      "workshop_role_grants"."grant_source"::text = 'admin'
      and "workshop_role_grants"."granted_by_profile_id" is not null
    ) or (
      "workshop_role_grants"."grant_source"::text = 'operator'
      and "workshop_role_grants"."granted_by_profile_id" is null
    ));