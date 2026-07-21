ALTER TABLE "workshop_packages" ADD COLUMN "availability_revision" bigint;--> statement-breakpoint
ALTER TABLE "workshop_packages" ADD COLUMN "availability_updated_at" timestamp with time zone;--> statement-breakpoint
DO $$
DECLARE
	package_row record;
	audit_row record;
	previous_deleted_at timestamp with time zone;
	previous_deleted_by_profile_id uuid;
	previous_availability_at timestamp with time zone;
	audit_before_deleted_at timestamp with time zone;
	audit_before_deleted_by_profile_id uuid;
	audit_after_deleted_at timestamp with time zone;
	audit_after_deleted_by_profile_id uuid;
	backfilled_revision bigint;
	expected_action text;
BEGIN
	FOR package_row IN
		SELECT package_record_id, package_id, first_published_at,
			deleted_at, deleted_by_profile_id, created_at
		FROM workshop_packages
		ORDER BY package_record_id
	LOOP
		previous_deleted_at := NULL;
		previous_deleted_by_profile_id := NULL;
		previous_availability_at := package_row.created_at;
		backfilled_revision := 0;

		FOR audit_row IN
			SELECT event_id, event_type, actor_profile_id,
				details_envelope, occurred_at
			FROM workshop_package_audit_events
			WHERE package_record_id = package_row.package_record_id
				AND event_type IN ('package_soft_deleted', 'package_restored')
			ORDER BY occurred_at, event_id
		LOOP
			IF audit_row.occurred_at <= previous_availability_at THEN
				RAISE EXCEPTION 'Workshop package availability audit history is invalid'
					USING ERRCODE = '23514',
					DETAIL = format(
						'Package %s availability events must be strictly later than their prior epoch',
						package_row.package_record_id
					);
			END IF;

			expected_action := CASE audit_row.event_type
				WHEN 'package_soft_deleted' THEN 'soft_delete'
				WHEN 'package_restored' THEN 'restore'
			END;
			IF audit_row.actor_profile_id IS NULL
				OR jsonb_typeof(audit_row.details_envelope) IS DISTINCT FROM 'object'
				OR audit_row.details_envelope -> 'schemaVersion' IS DISTINCT FROM '1'::jsonb
				OR jsonb_typeof(audit_row.details_envelope -> 'data') IS DISTINCT FROM 'object'
				OR jsonb_typeof(audit_row.details_envelope #> '{data,action}') IS DISTINCT FROM 'string'
				OR audit_row.details_envelope #>> '{data,action}' IS DISTINCT FROM expected_action
				OR jsonb_typeof(audit_row.details_envelope #> '{data,actor}') IS DISTINCT FROM 'object'
				OR (audit_row.details_envelope #> '{data,actor}') - 'profileId'
					IS DISTINCT FROM '{}'::jsonb
				OR jsonb_typeof(audit_row.details_envelope #> '{data,actor,profileId}') IS DISTINCT FROM 'string'
				OR audit_row.details_envelope #>> '{data,actor,profileId}'
					IS DISTINCT FROM audit_row.actor_profile_id::text
				OR jsonb_typeof(audit_row.details_envelope #> '{data,target}') IS DISTINCT FROM 'object'
				OR (audit_row.details_envelope #> '{data,target}')
					- ARRAY['packageRecordId', 'packageId']::text[] IS DISTINCT FROM '{}'::jsonb
				OR jsonb_typeof(audit_row.details_envelope #> '{data,target,packageRecordId}') IS DISTINCT FROM 'string'
				OR audit_row.details_envelope #>> '{data,target,packageRecordId}'
					IS DISTINCT FROM package_row.package_record_id::text
				OR jsonb_typeof(audit_row.details_envelope #> '{data,target,packageId}') IS DISTINCT FROM 'string'
				OR audit_row.details_envelope #>> '{data,target,packageId}'
					IS DISTINCT FROM package_row.package_id
				OR jsonb_typeof(audit_row.details_envelope #> '{data,before}') IS DISTINCT FROM 'object'
				OR (audit_row.details_envelope #> '{data,before}')
					- ARRAY['deletedAt', 'deletedByProfileId']::text[] IS DISTINCT FROM '{}'::jsonb
				OR jsonb_typeof(audit_row.details_envelope #> '{data,after}') IS DISTINCT FROM 'object'
				OR (audit_row.details_envelope #> '{data,after}')
					- ARRAY['deletedAt', 'deletedByProfileId']::text[] IS DISTINCT FROM '{}'::jsonb
				OR jsonb_typeof(audit_row.details_envelope #> '{data,reason}') IS DISTINCT FROM 'string'
				OR char_length(audit_row.details_envelope #>> '{data,reason}') NOT BETWEEN 1 AND 1000
				OR btrim(audit_row.details_envelope #>> '{data,reason}')
					IS DISTINCT FROM audit_row.details_envelope #>> '{data,reason}'
				OR position(chr(13) in audit_row.details_envelope #>> '{data,reason}') <> 0 THEN
				RAISE EXCEPTION 'Workshop package availability audit history is invalid'
					USING ERRCODE = '23514',
					DETAIL = format(
						'Package %s event %s is not a canonical moderation V1 event',
						package_row.package_record_id,
						audit_row.event_id
					);
			END IF;

			IF jsonb_typeof(audit_row.details_envelope #> '{data,before,deletedAt}') = 'null' THEN
				audit_before_deleted_at := NULL;
			ELSIF jsonb_typeof(audit_row.details_envelope #> '{data,before,deletedAt}') = 'string' THEN
				audit_before_deleted_at :=
					(audit_row.details_envelope #>> '{data,before,deletedAt}')::timestamp with time zone;
			ELSE
				RAISE EXCEPTION 'Workshop package availability audit history is invalid'
					USING ERRCODE = '23514';
			END IF;
			IF jsonb_typeof(audit_row.details_envelope #> '{data,before,deletedByProfileId}') = 'null' THEN
				audit_before_deleted_by_profile_id := NULL;
			ELSIF jsonb_typeof(audit_row.details_envelope #> '{data,before,deletedByProfileId}') = 'string' THEN
				audit_before_deleted_by_profile_id :=
					(audit_row.details_envelope #>> '{data,before,deletedByProfileId}')::uuid;
			ELSE
				RAISE EXCEPTION 'Workshop package availability audit history is invalid'
					USING ERRCODE = '23514';
			END IF;
			IF jsonb_typeof(audit_row.details_envelope #> '{data,after,deletedAt}') = 'null' THEN
				audit_after_deleted_at := NULL;
			ELSIF jsonb_typeof(audit_row.details_envelope #> '{data,after,deletedAt}') = 'string' THEN
				audit_after_deleted_at :=
					(audit_row.details_envelope #>> '{data,after,deletedAt}')::timestamp with time zone;
			ELSE
				RAISE EXCEPTION 'Workshop package availability audit history is invalid'
					USING ERRCODE = '23514';
			END IF;
			IF jsonb_typeof(audit_row.details_envelope #> '{data,after,deletedByProfileId}') = 'null' THEN
				audit_after_deleted_by_profile_id := NULL;
			ELSIF jsonb_typeof(audit_row.details_envelope #> '{data,after,deletedByProfileId}') = 'string' THEN
				audit_after_deleted_by_profile_id :=
					(audit_row.details_envelope #>> '{data,after,deletedByProfileId}')::uuid;
			ELSE
				RAISE EXCEPTION 'Workshop package availability audit history is invalid'
					USING ERRCODE = '23514';
			END IF;

			IF (audit_before_deleted_at IS NULL) <> (audit_before_deleted_by_profile_id IS NULL)
				OR (audit_after_deleted_at IS NULL) <> (audit_after_deleted_by_profile_id IS NULL)
				OR audit_before_deleted_at IS DISTINCT FROM previous_deleted_at
				OR audit_before_deleted_by_profile_id IS DISTINCT FROM previous_deleted_by_profile_id
				OR (
					expected_action = 'soft_delete'
					AND (
						audit_before_deleted_at IS NOT NULL
						OR audit_after_deleted_at IS NULL
						OR audit_after_deleted_at IS DISTINCT FROM audit_row.occurred_at
						OR audit_after_deleted_by_profile_id
							IS DISTINCT FROM audit_row.actor_profile_id
					)
				)
				OR (
					expected_action = 'restore'
					AND (
						audit_before_deleted_at IS NULL
						OR audit_after_deleted_at IS NOT NULL
						OR audit_after_deleted_by_profile_id IS NOT NULL
					)
				) THEN
				RAISE EXCEPTION 'Workshop package availability audit history is invalid'
					USING ERRCODE = '23514',
					DETAIL = format(
						'Package %s event %s breaks its availability state chain',
						package_row.package_record_id,
						audit_row.event_id
					);
			END IF;

			previous_deleted_at := audit_after_deleted_at;
			previous_deleted_by_profile_id := audit_after_deleted_by_profile_id;
			previous_availability_at := audit_row.occurred_at;
			backfilled_revision := backfilled_revision + 1;
		END LOOP;

		IF backfilled_revision > 9007199254740991
			OR (package_row.first_published_at IS NULL AND backfilled_revision <> 0)
			OR previous_deleted_at IS DISTINCT FROM package_row.deleted_at
			OR previous_deleted_by_profile_id IS DISTINCT FROM package_row.deleted_by_profile_id THEN
			RAISE EXCEPTION 'Workshop package availability audit history is invalid'
				USING ERRCODE = '23514',
				DETAIL = format(
					'Package %s persisted availability does not match its audit chain',
					package_row.package_record_id
				);
		END IF;

		UPDATE workshop_packages
		SET availability_revision = backfilled_revision,
			availability_updated_at = previous_availability_at
		WHERE package_record_id = package_row.package_record_id;
	END LOOP;
END;
$$;--> statement-breakpoint
ALTER TABLE "workshop_packages"
	ALTER COLUMN "availability_revision" SET DEFAULT 0,
	ALTER COLUMN "availability_revision" SET NOT NULL,
	ALTER COLUMN "availability_updated_at" SET DEFAULT now(),
	ALTER COLUMN "availability_updated_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_packages" ADD CONSTRAINT "workshop_packages_availability_revision_range" CHECK ("workshop_packages"."availability_revision" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_packages" ADD CONSTRAINT "workshop_packages_availability_revision_parity" CHECK (("workshop_packages"."availability_revision" % 2 = 0) = ("workshop_packages"."deleted_at" is null));--> statement-breakpoint
ALTER TABLE "workshop_packages" ADD CONSTRAINT "workshop_packages_availability_time" CHECK ("workshop_packages"."availability_updated_at" >= "workshop_packages"."created_at"
	and "workshop_packages"."updated_at" >= "workshop_packages"."availability_updated_at"
	and ("workshop_packages"."deleted_at" is null
		or "workshop_packages"."deleted_at" = "workshop_packages"."availability_updated_at"));--> statement-breakpoint
ALTER TABLE "workshop_packages" ADD CONSTRAINT "workshop_packages_unpublished_availability" CHECK ("workshop_packages"."first_published_at" is not null
	or ("workshop_packages"."deleted_at" is null and "workshop_packages"."availability_revision" = 0));--> statement-breakpoint
CREATE FUNCTION "workshop_guard_package_availability"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.deleted_at IS NOT NULL
			OR NEW.deleted_by_profile_id IS NOT NULL
			OR NEW.availability_revision <> 0
			OR NEW.availability_updated_at IS DISTINCT FROM NEW.created_at THEN
			RAISE EXCEPTION 'Workshop package must start active at availability revision zero'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	IF (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN
		IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
			OR NEW.deleted_by_profile_id IS DISTINCT FROM OLD.deleted_by_profile_id
			OR NEW.availability_revision IS DISTINCT FROM OLD.availability_revision
			OR NEW.availability_updated_at IS DISTINCT FROM OLD.availability_updated_at THEN
			RAISE EXCEPTION 'Workshop package availability tuple is immutable without a state transition'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;

	IF NEW.availability_revision IS DISTINCT FROM OLD.availability_revision + 1
		OR NEW.availability_updated_at <= OLD.availability_updated_at
		OR NEW.updated_at IS DISTINCT FROM NEW.availability_updated_at
		OR (
			NEW.deleted_at IS NOT NULL
			AND (
				NEW.deleted_at IS DISTINCT FROM NEW.availability_updated_at
				OR NEW.deleted_by_profile_id IS NULL
			)
		)
		OR (
			NEW.deleted_at IS NULL
			AND NEW.deleted_by_profile_id IS NOT NULL
		) THEN
		RAISE EXCEPTION 'Invalid Workshop package availability transition'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workshop_packages_availability_guard"
BEFORE INSERT OR UPDATE ON "workshop_packages"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_package_availability"();--> statement-breakpoint
CREATE FUNCTION "workshop_reject_package_audit_event_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE'
		AND pg_trigger_depth() > 1
		AND NOT EXISTS (
			SELECT 1
			FROM workshop_packages
			WHERE package_record_id = OLD.package_record_id
		) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'Workshop package audit event history is immutable'
		USING ERRCODE = '23514';
END;
$$;--> statement-breakpoint
DROP TRIGGER "workshop_package_audit_events_immutable" ON "workshop_package_audit_events";--> statement-breakpoint
CREATE TRIGGER "workshop_package_audit_events_immutable"
BEFORE UPDATE OR DELETE ON "workshop_package_audit_events"
FOR EACH ROW EXECUTE FUNCTION "workshop_reject_package_audit_event_mutation"();
