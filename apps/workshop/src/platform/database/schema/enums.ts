import { pgEnum } from 'drizzle-orm/pg-core';

export const workshopProfileStatus = pgEnum('workshop_profile_status', [
  'active',
  'banned',
]);

export const workshopRole = pgEnum('workshop_role', ['moderator', 'admin']);

export const workshopRoleGrantSource = pgEnum('workshop_role_grant_source', [
  'bootstrap',
  'admin',
]);

export const workshopPackageType = pgEnum('workshop_package_type', ['dlc', 'mod']);

export const workshopWorkItemStatus = pgEnum('workshop_work_item_status', [
  'draft',
  'submitted',
  'awaiting_review',
  'rejected',
  'approved',
  'publishing',
  'publish_failed',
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
    'uploaded',
    'processing',
    'ready',
    'attached',
    'failed',
    'expired',
  ],
);

export const workshopPrivateImageObjectState = pgEnum(
  'workshop_private_image_object_state',
  ['planned', 'active', 'pending_delete', 'deleted', 'abandoning', 'abandoned'],
);

export const workshopValidationSeverity = pgEnum(
  'workshop_validation_severity',
  ['error', 'warning', 'info'],
);

export const workshopValidationRunStatus = pgEnum(
  'workshop_validation_run_status',
  ['queued', 'running', 'completed', 'failed'],
);

export const workshopReviewDecisionOutcome = pgEnum(
  'workshop_review_decision_outcome',
  ['approved', 'rejected'],
);

export const workshopReleasePublicationStatus = pgEnum(
  'workshop_release_publication_status',
  ['pending', 'running', 'failed', 'succeeded'],
);
