ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_source";
--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" RENAME CONSTRAINT "workshop_registry_requests_source_v3" TO "workshop_registry_requests_source";
