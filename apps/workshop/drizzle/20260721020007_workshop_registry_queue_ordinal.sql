CREATE SEQUENCE "public"."workshop_registry_queue_ordinal_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD COLUMN "queue_ordinal" bigint;--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests"
	DISABLE TRIGGER "workshop_registry_publication_requests_write_guard";--> statement-breakpoint
WITH "ordered_registry_requests" AS (
	SELECT "request_id",
		row_number() OVER (ORDER BY "created_at", "request_id") AS "queue_ordinal"
	FROM "workshop_registry_publication_requests"
)
UPDATE "workshop_registry_publication_requests" AS "request"
SET "queue_ordinal" = "ordered_registry_requests"."queue_ordinal"
FROM "ordered_registry_requests"
WHERE "request"."request_id" = "ordered_registry_requests"."request_id";--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests"
	ENABLE TRIGGER "workshop_registry_publication_requests_write_guard";--> statement-breakpoint
SELECT setval(
	'workshop_registry_queue_ordinal_seq',
	greatest(
		coalesce((
			SELECT max("queue_ordinal")
			FROM "workshop_registry_publication_requests"
		), 0) + 1,
		1
	),
	false
);--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests"
	ALTER COLUMN "queue_ordinal" SET DEFAULT nextval('workshop_registry_queue_ordinal_seq'),
	ALTER COLUMN "queue_ordinal" SET NOT NULL;--> statement-breakpoint
DROP INDEX "workshop_registry_requests_claim_idx";--> statement-breakpoint
CREATE INDEX "workshop_registry_requests_claim_idx" ON "workshop_registry_publication_requests" USING btree ("environment","status","queue_ordinal");--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_queue_ordinal_unique" UNIQUE("queue_ordinal");--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_queue_ordinal" CHECK ("workshop_registry_publication_requests"."queue_ordinal" > 0);
