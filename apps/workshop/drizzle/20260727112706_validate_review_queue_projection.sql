ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_review_queue_summary" CHECK ((
      (
    jsonb_typeof("workshop_submissions"."review_queue_summary_envelope") = 'object'
    and jsonb_typeof("workshop_submissions"."review_queue_summary_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_submissions"."review_queue_summary_envelope" -> 'data') = 'object'
  ) is true
      and "workshop_submissions"."review_queue_summary_envelope" ->> 'schemaVersion' = '1'
      and jsonb_typeof(
        "workshop_submissions"."review_queue_summary_envelope" #> '{data,packageId}'
      ) = 'string'
      and "workshop_submissions"."review_queue_summary_envelope" #>> '{data,packageId}'
        = "workshop_submissions"."package_id"
      and jsonb_typeof(
        "workshop_submissions"."review_queue_summary_envelope" #> '{data,packageType}'
      ) = 'string'
      and "workshop_submissions"."review_queue_summary_envelope" #>> '{data,packageType}'
        in ('dlc', 'mod')
      and jsonb_typeof(
        "workshop_submissions"."review_queue_summary_envelope" #> '{data,version}'
      ) = 'string'
      and "workshop_submissions"."review_queue_summary_envelope" #>> '{data,version}'
        = "workshop_submissions"."version"
      and jsonb_typeof(
        "workshop_submissions"."review_queue_summary_envelope" #> '{data,displayName}'
      ) = 'string'
      and char_length(btrim(
        "workshop_submissions"."review_queue_summary_envelope" #>> '{data,displayName}'
      )) > 0
      and workshop_utf16_length(
        "workshop_submissions"."review_queue_summary_envelope" #>> '{data,displayName}'
      ) <= 120
      and octet_length("workshop_submissions"."review_queue_summary_envelope"::text) <= 1024
    ) is true) NOT VALID;--> statement-breakpoint
ALTER TABLE "workshop_submissions" VALIDATE CONSTRAINT "workshop_submissions_review_queue_summary";
