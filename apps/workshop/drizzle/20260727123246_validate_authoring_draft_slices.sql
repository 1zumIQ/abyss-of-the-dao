ALTER TABLE public.workshop_authoring_drafts
	ADD CONSTRAINT workshop_authoring_drafts_base_content_hash_format
	CHECK (base_content_hash ~ '^[0-9a-f]{64}$') NOT VALID;
--> statement-breakpoint
ALTER TABLE public.workshop_authoring_drafts
	ADD CONSTRAINT workshop_authoring_drafts_base_payload_bytes_nonnegative
	CHECK (base_payload_bytes BETWEEN 0 AND 9007199254740991) NOT VALID;
--> statement-breakpoint
ALTER TABLE public.workshop_authoring_drafts
	VALIDATE CONSTRAINT workshop_authoring_drafts_base_content_hash_format;
--> statement-breakpoint
ALTER TABLE public.workshop_authoring_drafts
	VALIDATE CONSTRAINT workshop_authoring_drafts_base_payload_bytes_nonnegative;
