ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_source";--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_source_shape";--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_source" CHECK ((
    jsonb_typeof("workshop_registry_publication_requests"."source_envelope") = 'object'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'schemaVersion') = 'number'
    and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" -> 'data') = 'object'
  ) is true
        and "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' in ('1', '2', '3')
        and "workshop_registry_publication_requests"."source_hash" ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_source_shape" CHECK ((case "workshop_registry_publication_requests"."kind"
        when 'release_published' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is not null
          and "workshop_registry_publication_requests"."planned_release_id" is not null
          and "workshop_registry_publication_requests"."source_availability_revision" = 0
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'release_published'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,releasePublicationId}'
            = "workshop_registry_publication_requests"."release_publication_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,plannedReleaseId}'
            = "workshop_registry_publication_requests"."planned_release_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,packageRecordId}'
            = "workshop_registry_publication_requests"."package_record_id"::text
          and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" #> '{data,package,packageId}')
            = 'string'
          and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" #> '{data,release,version}')
            = 'string'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,release,availability}' = 'available'
          and jsonb_typeof(
            "workshop_registry_publication_requests"."source_envelope" #> '{data,release,artifact,sha256}'
          ) = 'string'
          and (
            "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' = '1'
            or (
              "workshop_registry_publication_requests"."source_envelope" #>> '{data,targetPackage,availability}' = 'available'
              and "workshop_registry_publication_requests"."source_envelope" #>> '{data,targetPackage,packageId}'
                = "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,packageId}'
              and "workshop_registry_publication_requests"."source_envelope" #>> '{data,publisherAuthority,type}'
                = "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,type}'
            )
          )
        when 'package_withdrawn' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'package_withdrawn'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,packageRecordId}'
            = "workshop_registry_publication_requests"."package_record_id"::text
          and case
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' = '1' then
              "workshop_registry_publication_requests"."source_availability_revision" is null
              and jsonb_typeof("workshop_registry_publication_requests"."source_envelope" #> '{data,packageId}') = 'string'
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' in ('2', '3') then
              "workshop_registry_publication_requests"."source_availability_revision" is not null
              and "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityRevision}'
                = "workshop_registry_publication_requests"."source_availability_revision"::text
              and "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,availability}' = 'withdrawn'
            else false
          end
        when 'package_restored' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'package_restored'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,packageRecordId}'
            = "workshop_registry_publication_requests"."package_record_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,package,availability}' = 'available'
          and case
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' = '1' then
              "workshop_registry_publication_requests"."source_availability_revision" is null
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' in ('2', '3') then
              "workshop_registry_publication_requests"."source_availability_revision" is not null
              and "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityRevision}'
                = "workshop_registry_publication_requests"."source_availability_revision"::text
            else false
          end
        when 'release_yanked' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is not null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is not null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'release_yanked'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,releaseId}' = "workshop_registry_publication_requests"."release_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityRevision}'
            = "workshop_registry_publication_requests"."source_availability_revision"::text
          and case
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' = '1' then true
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' in ('2', '3') then
              jsonb_typeof(
                "workshop_registry_publication_requests"."source_envelope" #> '{data,availabilityUpdatedAt}'
              ) = 'string'
              and (
                "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityUpdatedAt}'
              )::timestamp with time zone = "workshop_registry_publication_requests"."source_changed_at"
              and "workshop_registry_publication_requests"."source_availability_revision" % 2 = 1
            else false
          end
        when 'release_restored' then
          "workshop_registry_publication_requests"."package_record_id" is not null
          and "workshop_registry_publication_requests"."release_id" is not null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is not null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}' = 'release_restored'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,releaseId}' = "workshop_registry_publication_requests"."release_id"::text
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityRevision}'
            = "workshop_registry_publication_requests"."source_availability_revision"::text
          and case
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' = '1' then true
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' in ('2', '3') then
              jsonb_typeof(
                "workshop_registry_publication_requests"."source_envelope" #> '{data,availabilityUpdatedAt}'
              ) = 'string'
              and (
                "workshop_registry_publication_requests"."source_envelope" #>> '{data,availabilityUpdatedAt}'
              )::timestamp with time zone = "workshop_registry_publication_requests"."source_changed_at"
              and "workshop_registry_publication_requests"."source_availability_revision" % 2 = 0
            else false
          end
        when 'publisher_profile_changed' then
          "workshop_registry_publication_requests"."package_record_id" is null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,kind}'
            = 'publisher_profile_changed'
          and jsonb_typeof(
            "workshop_registry_publication_requests"."source_envelope" #> '{data,publisherId}'
          ) = 'string'
          and "workshop_registry_publication_requests"."source_envelope" #>> '{data,publisher,publisherId}'
            = "workshop_registry_publication_requests"."source_envelope" #>> '{data,publisherId}'
          and case
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' = '1' then true
            when "workshop_registry_publication_requests"."source_envelope" ->> 'schemaVersion' in ('2', '3') then
              jsonb_typeof(
                "workshop_registry_publication_requests"."source_envelope" #> '{data,publicProjectionRevision}'
              ) = 'number'
              and "workshop_registry_publication_requests"."source_envelope" #>> '{data,publicProjectionRevision}'
                ~ '^(0|[1-9][0-9]*)$'
              and (
                "workshop_registry_publication_requests"."source_envelope" #>> '{data,publicProjectionRevision}'
              )::numeric between 0 and 9007199254740991
              and jsonb_typeof(
                "workshop_registry_publication_requests"."source_envelope" #> '{data,publicProjectionChangedAt}'
              ) = 'string'
              and (
                "workshop_registry_publication_requests"."source_envelope" #>> '{data,publicProjectionChangedAt}'
              )::timestamp with time zone = "workshop_registry_publication_requests"."source_changed_at"
            else false
          end
        else
          "workshop_registry_publication_requests"."package_record_id" is null
          and "workshop_registry_publication_requests"."release_id" is null
          and "workshop_registry_publication_requests"."release_publication_id" is null
          and "workshop_registry_publication_requests"."planned_release_id" is null
          and "workshop_registry_publication_requests"."source_availability_revision" is null
          and "workshop_registry_publication_requests"."source_changed_at" is not null
      end) is true);