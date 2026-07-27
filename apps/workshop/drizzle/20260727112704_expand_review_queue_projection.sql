ALTER TABLE "workshop_submissions" ADD COLUMN "review_queue_summary_envelope" jsonb;--> statement-breakpoint
CREATE INDEX "workshop_submissions_review_queue_keyset_idx" ON "workshop_submissions" USING btree ("submitted_at" DESC NULLS LAST,"submission_id" DESC NULLS LAST);
