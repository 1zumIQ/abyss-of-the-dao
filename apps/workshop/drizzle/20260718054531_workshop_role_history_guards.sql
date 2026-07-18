CREATE UNIQUE INDEX "workshop_role_grants_bootstrap_once_unique" ON "workshop_role_grants" USING btree ("grant_source") WHERE "workshop_role_grants"."grant_source" = 'bootstrap';--> statement-breakpoint
ALTER TABLE "workshop_role_grants" ADD CONSTRAINT "workshop_role_grants_revoked_after_granted" CHECK ("workshop_role_grants"."revoked_at" is null or "workshop_role_grants"."revoked_at" >= "workshop_role_grants"."granted_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_role_grant_update"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop role grant history is immutable' USING ERRCODE = '23514';
	END IF;
	IF NEW.role_grant_id IS DISTINCT FROM OLD.role_grant_id
		OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
		OR NEW.role IS DISTINCT FROM OLD.role
		OR NEW.grant_source IS DISTINCT FROM OLD.grant_source
		OR NEW.granted_at IS DISTINCT FROM OLD.granted_at
		OR NEW.granted_by_profile_id IS DISTINCT FROM OLD.granted_by_profile_id THEN
		RAISE EXCEPTION 'Workshop role grant identity is immutable' USING ERRCODE = '23514';
	END IF;
	IF OLD.revoked_at IS NOT NULL THEN
		RAISE EXCEPTION 'Revoked Workshop role grants are immutable' USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER "workshop_role_grants_guard_update" ON "workshop_role_grants";--> statement-breakpoint
CREATE TRIGGER "workshop_role_grants_guard_update"
BEFORE UPDATE OR DELETE ON "workshop_role_grants"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_role_grant_update"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "workshop_guard_profile_identity"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop publisher profile identity is permanent' USING ERRCODE = '23514';
	END IF;
	IF NEW.profile_id IS DISTINCT FROM OLD.profile_id
		OR NEW.publisher_id IS DISTINCT FROM OLD.publisher_id THEN
		RAISE EXCEPTION 'Workshop publisher identity is immutable' USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;--> statement-breakpoint
DROP TRIGGER "workshop_publisher_profiles_identity_immutable" ON "workshop_publisher_profiles";--> statement-breakpoint
CREATE TRIGGER "workshop_publisher_profiles_identity_immutable"
BEFORE UPDATE OR DELETE ON "workshop_publisher_profiles"
FOR EACH ROW EXECUTE FUNCTION "workshop_guard_profile_identity"();--> statement-breakpoint
CREATE FUNCTION "workshop_reject_security_audit_event_mutation"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'Workshop security audit event history is immutable' USING ERRCODE = '23514';
END;
$$;--> statement-breakpoint
DROP TRIGGER "workshop_security_audit_events_immutable" ON "workshop_security_audit_events";--> statement-breakpoint
CREATE TRIGGER "workshop_security_audit_events_immutable"
BEFORE UPDATE OR DELETE ON "workshop_security_audit_events"
FOR EACH ROW EXECUTE FUNCTION "workshop_reject_security_audit_event_mutation"();
