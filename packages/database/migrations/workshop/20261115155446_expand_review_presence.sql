CREATE TABLE "workshop_review_presence" (
	"submission_id" uuid NOT NULL,
	"package_record_id" uuid NOT NULL,
	"reviewer_profile_id" uuid NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_review_presence_pk" PRIMARY KEY("submission_id","reviewer_profile_id")
);
--> statement-breakpoint
ALTER TABLE "workshop_review_presence" ADD CONSTRAINT "workshop_review_presence_submission_fk" FOREIGN KEY ("submission_id","package_record_id") REFERENCES "public"."workshop_submissions"("submission_id","package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_review_presence" ADD CONSTRAINT "workshop_review_presence_reviewer_fk" FOREIGN KEY ("reviewer_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_review_presence_reviewer_idx" ON "workshop_review_presence" USING btree ("reviewer_profile_id","last_seen_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workshop_guard_review_presence()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
BEGIN
	-- A heartbeat renews its own row: the reviewer and submission stay, the time is the database's.
	IF TG_OP = 'UPDATE'
		AND (NEW.submission_id, NEW.package_record_id, NEW.reviewer_profile_id)
			IS DISTINCT FROM (OLD.submission_id, OLD.package_record_id, OLD.reviewer_profile_id) THEN
		RAISE EXCEPTION 'Workshop review presence keeps its submission and reviewer'
			USING ERRCODE = '23514';
	END IF;
	NEW.last_seen_at := statement_timestamp();
	RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER workshop_review_presence_guard BEFORE INSERT OR UPDATE ON workshop_review_presence FOR EACH ROW EXECUTE FUNCTION workshop_guard_review_presence();
