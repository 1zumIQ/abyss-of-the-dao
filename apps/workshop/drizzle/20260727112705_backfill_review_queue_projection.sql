ALTER TABLE "workshop_submissions" DISABLE TRIGGER "workshop_submissions_guard";--> statement-breakpoint
UPDATE "workshop_submissions"
SET "review_queue_summary_envelope" = jsonb_build_object(
  'schemaVersion', 1,
  'data', jsonb_build_object(
    'packageId', "content_envelope" #>> '{data,package,id}',
    'packageType', "content_envelope" #>> '{data,package,type}',
    'version', "content_envelope" #>> '{data,package,version}',
    'displayName', "content_envelope" #>> '{data,package,displayName}'
  )
)
WHERE "review_queue_summary_envelope" IS NULL
  AND "content_envelope" ->> 'schemaVersion' = '1';--> statement-breakpoint
ALTER TABLE "workshop_submissions" ENABLE TRIGGER "workshop_submissions_guard";--> statement-breakpoint
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "workshop_submissions"
    WHERE "review_queue_summary_envelope" IS NULL
  ) THEN
    RAISE EXCEPTION
      'Workshop review queue projection backfill found an unsupported submission envelope'
      USING ERRCODE = '23514';
  END IF;
END;
$migration$;
