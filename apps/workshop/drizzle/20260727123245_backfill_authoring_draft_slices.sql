UPDATE public.workshop_authoring_drafts
SET
	base_content_hash = coalesce(base_content_hash, content_hash),
	base_payload_bytes = coalesce(base_payload_bytes, payload_bytes)
WHERE base_content_hash IS NULL
	OR base_payload_bytes IS NULL;
--> statement-breakpoint
DO $block$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM public.workshop_authoring_drafts
		WHERE base_content_hash IS NULL
			OR base_payload_bytes IS NULL
	) THEN
		RAISE EXCEPTION
			'Workshop Authoring Draft base storage backfill is incomplete'
			USING ERRCODE = '23514';
	END IF;
END;
$block$;
