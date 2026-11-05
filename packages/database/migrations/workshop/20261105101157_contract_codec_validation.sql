ALTER TABLE "workshop_package_audit_events" DROP CONSTRAINT "workshop_package_audit_events_event_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_package_audit_events" DROP CONSTRAINT "workshop_package_audit_events_details_envelope";--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" DROP CONSTRAINT "workshop_authoring_draft_slices_value_envelope";--> statement-breakpoint
ALTER TABLE "workshop_authoring_draft_slices" DROP CONSTRAINT "workshop_authoring_draft_slices_value_hash_format";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_draft_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_content_envelope";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_content_hash_format";--> statement-breakpoint
ALTER TABLE "workshop_authoring_drafts" DROP CONSTRAINT "workshop_authoring_drafts_base_content_hash_format";--> statement-breakpoint
ALTER TABLE "workshop_package_creation_intents" DROP CONSTRAINT "workshop_package_creation_intents_request_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_package_creation_intents" DROP CONSTRAINT "workshop_package_creation_intents_command_hash_format";--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" DROP CONSTRAINT "workshop_package_version_workflows_work_item_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" DROP CONSTRAINT "workshop_package_version_workflows_base_release_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_package_version_workflows" DROP CONSTRAINT "workshop_package_version_workflows_revised_submission_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_image_normalization_permits" DROP CONSTRAINT "workshop_image_normalization_permits_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_client_request_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_private_object_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_lease_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" DROP CONSTRAINT "workshop_upload_intents_kind_attachment_shape";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_delete_lease_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" DROP CONSTRAINT "workshop_private_images_blob_identity";--> statement-breakpoint
ALTER TABLE "workshop_cleanup_outbox" DROP CONSTRAINT "workshop_cleanup_outbox_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_cleanup_outbox" DROP CONSTRAINT "workshop_cleanup_outbox_aggregate_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_cleanup_outbox" DROP CONSTRAINT "workshop_cleanup_outbox_payload_envelope";--> statement-breakpoint
ALTER TABLE "workshop_package_asset_identities" DROP CONSTRAINT "workshop_package_asset_identities_asset_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_package_entry_identities" DROP CONSTRAINT "workshop_package_entry_identities_entry_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_packages" DROP CONSTRAINT "workshop_packages_package_record_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_packages" DROP CONSTRAINT "workshop_packages_slug_format";--> statement-breakpoint
ALTER TABLE "workshop_packages" DROP CONSTRAINT "workshop_packages_slug_length";--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" DROP CONSTRAINT "workshop_publisher_profiles_profile_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" DROP CONSTRAINT "workshop_publisher_profiles_discord_account_id_format";--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" DROP CONSTRAINT "workshop_publisher_profiles_discord_subject_key_format";--> statement-breakpoint
ALTER TABLE "workshop_publisher_profiles" DROP CONSTRAINT "workshop_publisher_profiles_publisher_id_format";--> statement-breakpoint
ALTER TABLE "workshop_role_grants" DROP CONSTRAINT "workshop_role_grants_role_grant_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_security_audit_events" DROP CONSTRAINT "workshop_security_audit_events_event_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_security_audit_events" DROP CONSTRAINT "workshop_security_audit_events_details_envelope";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" DROP CONSTRAINT "workshop_blob_cleanup_batches_failure";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_source_identity";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" DROP CONSTRAINT "workshop_blob_cleanup_items_state";--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_runs" DROP CONSTRAINT "workshop_blob_cleanup_runs_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" DROP CONSTRAINT "workshop_package_release_authoring_snapshots_hashes";--> statement-breakpoint
ALTER TABLE "workshop_package_release_authoring_snapshots" DROP CONSTRAINT "workshop_package_release_authoring_snapshots_envelope";--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" DROP CONSTRAINT "workshop_package_release_entries_order_shape";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" DROP CONSTRAINT "workshop_package_releases_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" DROP CONSTRAINT "workshop_package_releases_version_format";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" DROP CONSTRAINT "workshop_package_releases_hashes";--> statement-breakpoint
ALTER TABLE "workshop_package_releases" DROP CONSTRAINT "workshop_package_releases_envelopes";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_dispatch_lease_token_v7";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_dispatch_shape";--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" DROP CONSTRAINT "workshop_publication_attempts_failure_shape";--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_release_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" DROP CONSTRAINT "workshop_publication_builds_hashes";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_version_format";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_inventory";--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" DROP CONSTRAINT "workshop_release_publication_objects_descriptor";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_hashes_format";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_planned_release_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_version_format";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_execution_input";--> statement-breakpoint
ALTER TABLE "workshop_release_publications" DROP CONSTRAINT "workshop_release_publications_object_plan_shape";--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" DROP CONSTRAINT "workshop_registry_objects_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" DROP CONSTRAINT "workshop_registry_objects_identity";--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_source";--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" DROP CONSTRAINT "workshop_registry_requests_failure_shape";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP CONSTRAINT "workshop_registry_snapshots_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP CONSTRAINT "workshop_registry_snapshots_hashes";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP CONSTRAINT "workshop_registry_snapshots_descriptor_shape";--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" DROP CONSTRAINT "workshop_registry_snapshots_failure_shape";--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" DROP CONSTRAINT "workshop_review_decisions_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" DROP CONSTRAINT "workshop_review_decisions_audit_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" DROP CONSTRAINT "workshop_review_decisions_details_hash_format";--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" DROP CONSTRAINT "workshop_review_decisions_details_envelope";--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP CONSTRAINT "workshop_script_review_attempts_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP CONSTRAINT "workshop_script_review_attempts_snapshot_hash";--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP CONSTRAINT "workshop_script_review_attempts_report_shape";--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP CONSTRAINT "workshop_script_review_attempts_failure_shape";--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" DROP CONSTRAINT "workshop_script_review_attempts_dispatch_shape";--> statement-breakpoint
ALTER TABLE "workshop_script_review_decision_evidence" DROP CONSTRAINT "workshop_script_review_decision_evidence_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" DROP CONSTRAINT "workshop_script_review_report_cleanups_attempt_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" DROP CONSTRAINT "workshop_script_review_report_cleanups_submission_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" DROP CONSTRAINT "workshop_script_review_report_cleanups_package_record_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" DROP CONSTRAINT "workshop_script_review_report_cleanups_report_shape";--> statement-breakpoint
ALTER TABLE "workshop_submissions" DROP CONSTRAINT "workshop_submissions_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_submissions" DROP CONSTRAINT "workshop_submissions_content_hash_format";--> statement-breakpoint
ALTER TABLE "workshop_submissions" DROP CONSTRAINT "workshop_submissions_version_format";--> statement-breakpoint
ALTER TABLE "workshop_submissions" DROP CONSTRAINT "workshop_submissions_review_queue_summary";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_ruleset_version_format";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_claim_token_v7";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_dispatch_lease_token_v7";--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" DROP CONSTRAINT "workshop_validation_runs_result_shape";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_id_v7";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_source_hash_format";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_hash_format";--> statement-breakpoint
ALTER TABLE "workshop_validation_snapshots" DROP CONSTRAINT "workshop_validation_snapshots_content_envelope";--> statement-breakpoint
ALTER TABLE "workshop_image_upload_intents" ADD CONSTRAINT "workshop_upload_intents_kind_attachment_shape" CHECK (((("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attachment_fingerprint" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_draft_revision" is not null))
      and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_at" is not null))
      and ("workshop_image_upload_intents"."attached_draft_revision" is null
        or "workshop_image_upload_intents"."attached_draft_revision" between 0 and 9007199254740991)
      and (("workshop_image_upload_intents"."resource_kind" = 'image'
          and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_asset_id" is not null))
          and "workshop_image_upload_intents"."attached_entry_id" is null)
        or ("workshop_image_upload_intents"."resource_kind" in ('regex_entry', 'script_entry')
          and (("workshop_image_upload_intents"."state" = 'attached') = ("workshop_image_upload_intents"."attached_entry_id" is not null))
          and "workshop_image_upload_intents"."attached_asset_id" is null))) is true);--> statement-breakpoint
ALTER TABLE "workshop_private_image_objects" ADD CONSTRAINT "workshop_private_images_blob_identity" CHECK ("workshop_private_image_objects"."blob_id" = 'sha256:' || "workshop_private_image_objects"."sha256");--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_batches" ADD CONSTRAINT "workshop_blob_cleanup_batches_failure" CHECK (((("workshop_blob_cleanup_batches"."failure_envelope" is null) = ("workshop_blob_cleanup_batches"."failure_hash" is null))
      and (("workshop_blob_cleanup_batches"."status" = 'failed') = ("workshop_blob_cleanup_batches"."failure_envelope" is not null))) is true);--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_source_identity" CHECK (("workshop_blob_cleanup_items"."ordinal" between 0 and 101
      and "workshop_blob_cleanup_items"."byte_length" between 1 and 9007199254740991
      and ("workshop_blob_cleanup_items"."kind" = 'asset'
        and "workshop_blob_cleanup_items"."asset_id" is not null
        and "workshop_blob_cleanup_items"."blob_id" = 'sha256:' || "workshop_blob_cleanup_items"."sha256"
        and "workshop_blob_cleanup_items"."normalizer_version" = 'static-lossless-webp-v3'
        and "workshop_blob_cleanup_items"."width" > 0
        and "workshop_blob_cleanup_items"."height" > 0
        and "workshop_blob_cleanup_items"."mime_type" = 'image/webp'
        or "workshop_blob_cleanup_items"."kind" = 'artifact'
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."normalizer_version" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null
        or "workshop_blob_cleanup_items"."kind" = 'registry_release_document'
        and "workshop_blob_cleanup_items"."build_plan_hash" is null
        and "workshop_blob_cleanup_items"."object_inventory_hash" is null
        and "workshop_blob_cleanup_items"."asset_id" is null
        and "workshop_blob_cleanup_items"."blob_id" is null
        and "workshop_blob_cleanup_items"."normalizer_version" is null
        and "workshop_blob_cleanup_items"."width" is null
        and "workshop_blob_cleanup_items"."height" is null
        and "workshop_blob_cleanup_items"."mime_type" = 'application/json'
        and "workshop_blob_cleanup_items"."pathname" = 'packages/' || "workshop_blob_cleanup_items"."owner_package_record_id"::text
          || '/releases/' || "workshop_blob_cleanup_items"."owner_version" || '/release-document.json')
      and (
        ("workshop_blob_cleanup_items"."url" is null
          and "workshop_blob_cleanup_items"."download_url" is null
          and "workshop_blob_cleanup_items"."etag" is null
          and "workshop_blob_cleanup_items"."content_type" is null)
        or ("workshop_blob_cleanup_items"."url" ~ '^https://[^/?#]+/'
          and right("workshop_blob_cleanup_items"."url", octet_length("workshop_blob_cleanup_items"."pathname") + 1)
            = '/' || "workshop_blob_cleanup_items"."pathname"
          and (
            ("workshop_blob_cleanup_items"."store" = 'public'
              and split_part("workshop_blob_cleanup_items"."download_url", '?', 1) = "workshop_blob_cleanup_items"."url"
              and position('?' in "workshop_blob_cleanup_items"."download_url") > 0)
            or ("workshop_blob_cleanup_items"."store" = 'private' and "workshop_blob_cleanup_items"."download_url" is null)
          )
          and "workshop_blob_cleanup_items"."etag" is not null
          and "workshop_blob_cleanup_items"."content_type" = case
            when "workshop_blob_cleanup_items"."kind" = 'asset' then 'image/webp'
            when "workshop_blob_cleanup_items"."kind" = 'artifact' then 'application/octet-stream'
            else 'application/json'
          end)
      )
      and ("workshop_blob_cleanup_items"."source_object_status" = 'planned' or "workshop_blob_cleanup_items"."url" is not null)) is true);--> statement-breakpoint
ALTER TABLE "workshop_blob_cleanup_items" ADD CONSTRAINT "workshop_blob_cleanup_items_state" CHECK (("workshop_blob_cleanup_items"."attempt_count" >= 0
      and ("workshop_blob_cleanup_items"."status" = 'pending' or "workshop_blob_cleanup_items"."attempt_count" > 0)
      and (("workshop_blob_cleanup_items"."status" = 'failed') = ("workshop_blob_cleanup_items"."failure_envelope" is not null))
      and ("workshop_blob_cleanup_items"."status" in ('deleting', 'deleted') or "workshop_blob_cleanup_items"."next_attempt_at" is null
        or "workshop_blob_cleanup_items"."next_attempt_at" >= "workshop_blob_cleanup_items"."updated_at")
      and (("workshop_blob_cleanup_items"."status" = 'deleted') = ("workshop_blob_cleanup_items"."deleted_at" is not null))
      and (("workshop_blob_cleanup_items"."failure_envelope" is null) = ("workshop_blob_cleanup_items"."failure_hash" is null))) is true);--> statement-breakpoint
ALTER TABLE "workshop_package_release_entries" ADD CONSTRAINT "workshop_package_release_entries_order_shape" CHECK ("workshop_package_release_entries"."ordinal" >= 0
        and "workshop_package_release_entries"."byte_length" between 1 and 9007199254740991
        and (
          ("workshop_package_release_entries"."kind" in ('worldbook', 'character') and "workshop_package_release_entries"."order_group" = 'worldbook')
          or ("workshop_package_release_entries"."kind" = 'regex' and "workshop_package_release_entries"."order_group" = 'regex')
          or ("workshop_package_release_entries"."kind"::text = 'script' and "workshop_package_release_entries"."order_group"::text = 'script')
        ));--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_dispatch_shape" CHECK ("workshop_publication_attempts"."dispatch_attempt_count" >= 0
      and ("workshop_publication_attempts"."dispatch_lease_token" is null)
        = ("workshop_publication_attempts"."dispatch_lease_expires_at" is null)
      and ("workshop_publication_attempts"."dispatch_lease_expires_at" is null or (
        "workshop_publication_attempts"."dispatch_lease_expires_at" > "workshop_publication_attempts"."dispatch_updated_at"
        and "workshop_publication_attempts"."dispatch_lease_expires_at"
          <= "workshop_publication_attempts"."dispatch_updated_at" + interval '30 seconds'
      ))
      and ("workshop_publication_attempts"."dispatch_failure_envelope" is null)
        = ("workshop_publication_attempts"."dispatch_failure_hash" is null)
      and ("workshop_publication_attempts"."workflow_run_id" is null
        or "workshop_publication_attempts"."dispatch_acknowledged_at" is not null)
      and ("workshop_publication_attempts"."workflow_run_id" is null or (
        "workshop_publication_attempts"."next_dispatch_at" is null
        and "workshop_publication_attempts"."dispatch_lease_token" is null
        and "workshop_publication_attempts"."dispatch_failure_envelope" is null
      ))
      and ("workshop_publication_attempts"."workflow_run_id" is not null
        or "workshop_publication_attempts"."status" <> 'pending'
        or "workshop_publication_attempts"."next_dispatch_at" is not null)
      and "workshop_publication_attempts"."dispatch_updated_at" >= "workshop_publication_attempts"."created_at");--> statement-breakpoint
ALTER TABLE "workshop_publication_attempts" ADD CONSTRAINT "workshop_publication_attempts_failure_shape" CHECK (("workshop_publication_attempts"."failure_envelope" is null) = ("workshop_publication_attempts"."failure_hash" is null));--> statement-breakpoint
ALTER TABLE "workshop_publication_builds" ADD CONSTRAINT "workshop_publication_builds_hashes" CHECK ("workshop_publication_builds"."generation" between 1 and 9007199254740991
      and char_length("workshop_publication_builds"."workflow_run_id") between 1 and 512
      and "workshop_publication_builds"."built_at" >= "workshop_publication_builds"."created_at");--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_inventory" CHECK ("workshop_release_publication_objects"."ordinal" between 0 and 100);--> statement-breakpoint
ALTER TABLE "workshop_release_publication_objects" ADD CONSTRAINT "workshop_release_publication_objects_descriptor" CHECK (((
        "workshop_release_publication_objects"."kind" = 'asset'
        and "workshop_release_publication_objects"."asset_id" is not null
        and "workshop_release_publication_objects"."blob_id" is not null
        and "workshop_release_publication_objects"."blob_id" = 'sha256:' || "workshop_release_publication_objects"."sha256"
        and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991
        and "workshop_release_publication_objects"."normalizer_version" = 'static-lossless-webp-v3'
        and "workshop_release_publication_objects"."mime_type" = 'image/webp'
        and "workshop_release_publication_objects"."width" > 0
        and "workshop_release_publication_objects"."height" > 0
        and "workshop_release_publication_objects"."blur_data_url"
          ~ ('^data:image/webp' || chr(59)
            || 'base64,([A-Za-z0-9+/]{4})*([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$')
        and char_length("workshop_release_publication_objects"."blur_data_url") <= 2048
      ) or (
        "workshop_release_publication_objects"."kind" = 'artifact'
        and "workshop_release_publication_objects"."asset_id" is null
        and "workshop_release_publication_objects"."blob_id" is null
        and "workshop_release_publication_objects"."normalizer_version" is null
        and "workshop_release_publication_objects"."width" is null
        and "workshop_release_publication_objects"."height" is null
        and "workshop_release_publication_objects"."blur_data_url" is null
        and "workshop_release_publication_objects"."byte_length" between 1 and 9007199254740991
      )) is true);--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_execution_input" CHECK ("workshop_release_publications"."planned_release_id" is not null);--> statement-breakpoint
ALTER TABLE "workshop_release_publications" ADD CONSTRAINT "workshop_release_publications_object_plan_shape" CHECK (("workshop_release_publications"."object_plan_count" is null) = ("workshop_release_publications"."object_plan_hash" is null)
      and ("workshop_release_publications"."object_plan_count" is null) = ("workshop_release_publications"."object_plan_sealed_at" is null)
      and ("workshop_release_publications"."object_plan_count" is null
        or "workshop_release_publications"."object_plan_count" between 1 and 101)
      and ("workshop_release_publications"."object_plan_sealed_at" is null
        or "workshop_release_publications"."object_plan_sealed_at" >= "workshop_release_publications"."created_at")
      and ("workshop_release_publications"."status" <> 'succeeded'
        or "workshop_release_publications"."object_plan_sealed_at" is not null));--> statement-breakpoint
ALTER TABLE "workshop_registry_objects" ADD CONSTRAINT "workshop_registry_objects_identity" CHECK ("workshop_registry_objects"."canonical_byte_length" between 1 and 9007199254740991
        and "workshop_registry_objects"."representation_byte_length" between 1 and 9007199254740991
        and "workshop_registry_objects"."media_type" = 'application/json'
        and ("workshop_registry_objects"."content_encoding" is null or "workshop_registry_objects"."content_encoding" = 'br'));--> statement-breakpoint
ALTER TABLE "workshop_registry_publication_requests" ADD CONSTRAINT "workshop_registry_requests_failure_shape" CHECK ((
        "workshop_registry_publication_requests"."status" = 'failed'
        and "workshop_registry_publication_requests"."failure_envelope" is not null
        and "workshop_registry_publication_requests"."failure_hash" is not null
      ) or (
        "workshop_registry_publication_requests"."status" <> 'failed'
        and "workshop_registry_publication_requests"."failure_envelope" is null
        and "workshop_registry_publication_requests"."failure_hash" is null
      ));--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_hashes" CHECK ("workshop_registry_snapshots"."index_byte_length" between 1 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_descriptor_shape" CHECK ((
        "workshop_registry_snapshots"."descriptor_envelope" is null
        and "workshop_registry_snapshots"."descriptor_hash" is null
      ) or (
        "workshop_registry_snapshots"."descriptor_envelope" ->> 'trustDomain' = "workshop_registry_snapshots"."trust_domain"
        and "workshop_registry_snapshots"."descriptor_envelope" ->> 'generation' = "workshop_registry_snapshots"."generation"::text
        and "workshop_registry_snapshots"."descriptor_envelope" ->> 'indexPath' = "workshop_registry_snapshots"."index_pathname"
        and "workshop_registry_snapshots"."descriptor_envelope" ->> 'indexSha256' = "workshop_registry_snapshots"."index_sha256"
        and "workshop_registry_snapshots"."descriptor_envelope" -> 'indexByteLength'
          = to_jsonb("workshop_registry_snapshots"."index_byte_length")
        and "workshop_registry_snapshots"."descriptor_hash" is not null
      ) is true);--> statement-breakpoint
ALTER TABLE "workshop_registry_snapshots" ADD CONSTRAINT "workshop_registry_snapshots_failure_shape" CHECK ((
        "workshop_registry_snapshots"."status" = 'failed'
        and "workshop_registry_snapshots"."failure_envelope" is not null
        and "workshop_registry_snapshots"."failure_hash" is not null
      ) or (
        "workshop_registry_snapshots"."status" <> 'failed'
        and "workshop_registry_snapshots"."failure_envelope" is null
        and "workshop_registry_snapshots"."failure_hash" is null
      ));--> statement-breakpoint
ALTER TABLE "workshop_review_decisions" ADD CONSTRAINT "workshop_review_decisions_details_envelope" CHECK (("workshop_review_decisions"."details_envelope" #>> '{data,outcome}' = "workshop_review_decisions"."outcome"::text
      and octet_length("workshop_review_decisions"."details_envelope"::text) <= 32768) is true);--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD CONSTRAINT "workshop_script_review_attempts_report_shape" CHECK ((("workshop_script_review_attempts"."report_pathname" is null) = ("workshop_script_review_attempts"."report_sha256" is null)
      and ("workshop_script_review_attempts"."report_pathname" is null) = ("workshop_script_review_attempts"."report_byte_length" is null)
      and ("workshop_script_review_attempts"."report_pathname" is null) = ("workshop_script_review_attempts"."report_etag" is null)
      and ("workshop_script_review_attempts"."report_pathname" is null or (
        "workshop_script_review_attempts"."report_pathname" = 'packages/' || "workshop_script_review_attempts"."package_record_id"::text
          || '/submissions/' || "workshop_script_review_attempts"."submission_id"::text
          || '/script-review/' || "workshop_script_review_attempts"."attempt_id"::text || '/report.json'
        and "workshop_script_review_attempts"."report_byte_length" between 1 and 9007199254740991
        and char_length("workshop_script_review_attempts"."report_etag") between 1 and 1024
      ))) is true);--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD CONSTRAINT "workshop_script_review_attempts_failure_shape" CHECK ((("workshop_script_review_attempts"."failure_envelope" is null) = ("workshop_script_review_attempts"."failure_hash" is null)) is true);--> statement-breakpoint
ALTER TABLE "workshop_script_review_attempts" ADD CONSTRAINT "workshop_script_review_attempts_dispatch_shape" CHECK (("workshop_script_review_attempts"."dispatch_attempt_count" >= 0
      and ("workshop_script_review_attempts"."dispatch_lease_token" is null) = ("workshop_script_review_attempts"."dispatch_lease_expires_at" is null)
      and ("workshop_script_review_attempts"."workflow_run_id" is null or (
        char_length("workshop_script_review_attempts"."workflow_run_id") between 1 and 512
        and "workshop_script_review_attempts"."workflow_run_id" = btrim("workshop_script_review_attempts"."workflow_run_id")
      ))
      and ("workshop_script_review_attempts"."dispatch_lease_token" is null
        or ("workshop_script_review_attempts"."status" = 'pending' and "workshop_script_review_attempts"."workflow_run_id" is null))) is true);--> statement-breakpoint
ALTER TABLE "workshop_script_review_report_cleanups" ADD CONSTRAINT "workshop_script_review_report_cleanups_report_shape" CHECK (("workshop_script_review_report_cleanups"."report_pathname" = 'packages/' || "workshop_script_review_report_cleanups"."package_record_id"::text
        || '/submissions/' || "workshop_script_review_report_cleanups"."submission_id"::text
        || '/script-review/' || "workshop_script_review_report_cleanups"."attempt_id"::text || '/report.json'
      and "workshop_script_review_report_cleanups"."report_byte_length" between 1 and 9007199254740991
      and char_length("workshop_script_review_report_cleanups"."report_etag") between 1 and 1024) is true);--> statement-breakpoint
ALTER TABLE "workshop_submissions" ADD CONSTRAINT "workshop_submissions_review_queue_summary" CHECK (("workshop_submissions"."review_queue_summary_envelope" #>> '{data,packageId}' = "workshop_submissions"."package_id"
      and "workshop_submissions"."review_queue_summary_envelope" #>> '{data,version}' = "workshop_submissions"."version") is true);--> statement-breakpoint
ALTER TABLE "workshop_validation_runs" ADD CONSTRAINT "workshop_validation_runs_result_shape" CHECK (("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."report_envelope" is not null)
      and ("workshop_validation_runs"."status" in ('completed', 'failed')) = ("workshop_validation_runs"."report_hash" is not null)
      and ("workshop_validation_runs"."status" = 'completed') = ("workshop_validation_runs"."error_count" is not null)
      and ("workshop_validation_runs"."status" = 'completed') = ("workshop_validation_runs"."warning_count" is not null)
      and ("workshop_validation_runs"."status" = 'completed') = ("workshop_validation_runs"."info_count" is not null)
      and ("workshop_validation_runs"."error_count" is null or "workshop_validation_runs"."error_count" >= 0)
      and ("workshop_validation_runs"."warning_count" is null or "workshop_validation_runs"."warning_count" >= 0)
      and ("workshop_validation_runs"."info_count" is null or "workshop_validation_runs"."info_count" >= 0)
      and ((
        "workshop_validation_runs"."status" = 'completed' and "workshop_validation_runs"."error_count" = 0
      ) = ("workshop_validation_runs"."submission_candidate_envelope" is not null))
      and (("workshop_validation_runs"."submission_candidate_envelope" is not null)
        = ("workshop_validation_runs"."submission_content_hash" is not null))
      and (("workshop_validation_runs"."submission_candidate_envelope" is not null)
        = ("workshop_validation_runs"."submission_payload_bytes" is not null))
      and ("workshop_validation_runs"."submission_payload_bytes" is null
        or "workshop_validation_runs"."submission_payload_bytes" between 1 and 9007199254740991));