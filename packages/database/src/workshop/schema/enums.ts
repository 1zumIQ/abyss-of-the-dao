import { pgEnum } from 'drizzle-orm/pg-core';

export const workshopProfileStatus = pgEnum('workshop_profile_status', [
  'active',
  'banned',
]);

export const workshopRole = pgEnum('workshop_role', ['moderator', 'admin']);

export const workshopRoleGrantSource = pgEnum('workshop_role_grant_source', [
  'bootstrap',
  'admin',
  'operator',
]);

export const workshopPackageType = pgEnum('workshop_package_type', ['dlc', 'mod']);

export const workshopWorkItemStatus = pgEnum('workshop_work_item_status', [
  'draft',
  'awaiting_review',
  'rejected',
  'approved',
  'published',
]);

export const workshopBlobEnvironment = pgEnum('workshop_blob_environment', [
  'preview',
  'production',
]);

export const workshopImageUploadIntentState = pgEnum(
  'workshop_image_upload_intent_state',
  [
    'reserved',
    'processing',
    'ready',
    'attached',
    'failed',
    'expired',
  ],
);

export const workshopPrivateImageObjectState = pgEnum(
  'workshop_private_image_object_state',
  ['planned', 'active', 'pending_delete', 'deleted'],
);

/**
 * The private-resource kinds that store one canonical native Regex/script
 * entry as JSON. Every entry-content CHECK renders this list.
 */
export const WORKSHOP_STORED_ENTRY_RESOURCE_KINDS = Object.freeze(['regex_entry', 'script_entry'] as const);
export type WorkshopStoredEntryResourceKind = typeof WORKSHOP_STORED_ENTRY_RESOURCE_KINDS[number];

/**
 * Private uploads share one object lifecycle. Images keep their normalized
 * WebP facets; entry-content kinds store one canonical native Regex/script
 * entry as JSON.
 */
export const workshopPrivateResourceKind = pgEnum(
  'workshop_private_resource_kind',
  ['image', ...WORKSHOP_STORED_ENTRY_RESOURCE_KINDS],
);

export const workshopValidationSeverity = pgEnum(
  'workshop_validation_severity',
  ['error', 'warning', 'info'],
);

export const workshopValidationRunStatus = pgEnum(
  'workshop_validation_run_status',
  ['queued', 'running', 'completed', 'failed'],
);

export const workshopScriptReviewAttemptStatus = pgEnum(
  'workshop_script_review_attempt_status',
  ['pending', 'running', 'completed', 'failed'],
);

export const workshopScriptReviewAttemptReason = pgEnum(
  'workshop_script_review_attempt_reason',
  ['initial', 'retry'],
);

export const workshopScriptReviewEvidenceKind = pgEnum(
  'workshop_script_review_evidence_kind',
  ['not_shown', 'no_attempt', 'unavailable', 'attempt'],
);

export const workshopScriptReviewReportShown = pgEnum(
  'workshop_script_review_report_shown',
  ['none', 'unavailable', 'present'],
);

export const workshopScriptReviewReportCleanupState = pgEnum(
  'workshop_script_review_report_cleanup_state',
  ['pending', 'deleted', 'blocked'],
);

export const workshopReviewDecisionOutcome = pgEnum(
  'workshop_review_decision_outcome',
  ['approved', 'rejected'],
);

export const workshopReleasePublicationStatus = pgEnum(
  'workshop_release_publication_status',
  ['pending', 'running', 'failed', 'succeeded'],
);

export const workshopPublicationAttemptStatus = pgEnum(
  'workshop_publication_attempt_status',
  ['pending', 'running', 'failed', 'succeeded'],
);

export const workshopPublicationAttemptReason = pgEnum(
  'workshop_publication_attempt_reason',
  ['initial', 'manual_retry'],
);

export const workshopPublicationObjectKind = pgEnum(
  'workshop_publication_object_kind',
  ['asset', 'artifact'],
);

export const workshopPublicationObjectStatus = pgEnum(
  'workshop_publication_object_status',
  ['planned', 'written', 'verified'],
);

export const workshopPackageReleaseRelationKind = pgEnum(
  'workshop_package_release_relation_kind',
  ['dependency', 'conflict'],
);

export const workshopPackageReleaseRelationTargetKind = pgEnum(
  'workshop_package_release_relation_target_kind',
  ['component', 'package'],
);

export const workshopPackageReleaseEntryKind = pgEnum(
  'workshop_package_release_entry_kind',
  ['worldbook', 'character', 'regex', 'script'],
);

export const workshopPackageReleaseEntryOperation = pgEnum(
  'workshop_package_release_entry_operation',
  ['add', 'replace'],
);

export const workshopPackageReleaseEntryOrderGroup = pgEnum(
  'workshop_package_release_entry_order_group',
  ['worldbook', 'regex', 'script'],
);

export const workshopBlobCleanupStatus = pgEnum(
  'workshop_blob_cleanup_status',
  ['waiting_for_workflows', 'pending', 'failed', 'succeeded'],
);

export const workshopBlobCleanupItemStatus = pgEnum(
  'workshop_blob_cleanup_item_status',
  ['pending', 'deleted'],
);

export const workshopBlobCleanupObjectKind = pgEnum(
  'workshop_blob_cleanup_object_kind',
  ['asset', 'artifact', 'registry_release_document'],
);

export const workshopCleanupOutboxTopic = pgEnum(
  'workshop_cleanup_outbox_topic',
  ['asset_expiry', 'asset_gc', 'publication_cleanup', 'script_review_report_cleanup'],
);

export const workshopRegistryRequestKind = pgEnum(
  'workshop_registry_request_kind',
  [
    'release_published',
    'package_withdrawn',
    'package_restored',
    'release_yanked',
    'release_restored',
    'publisher_profile_changed',
    'card_manifests_changed',
    'snapshot_renewal',
  ],
);

export const workshopRegistryRequestStatus = pgEnum(
  'workshop_registry_request_status',
  ['pending', 'running', 'failed', 'succeeded'],
);

export const workshopRegistryObjectKind = pgEnum(
  'workshop_registry_object_kind',
  ['index', 'release_document', 'opening_directory'],
);

export const workshopRegistryObjectStatus = pgEnum(
  'workshop_registry_object_status',
  ['planned', 'written', 'verified'],
);

export const workshopRegistrySnapshotStatus = pgEnum(
  'workshop_registry_snapshot_status',
  ['building', 'ready', 'published', 'failed'],
);
