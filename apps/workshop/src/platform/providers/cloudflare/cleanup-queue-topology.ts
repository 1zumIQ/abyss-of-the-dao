import 'server-only';

import type { WorkshopCleanupOutboxTopic } from '@daoyuan/database/workshop/cleanup-outbox/messages';

export type WorkshopCleanupDeploymentEnvironment = 'preview' | 'production';

export const workshopCleanupQueueNames = Object.freeze({
  preview: Object.freeze({
    asset_expiry: 'daoyuan-workshop-preview-asset-expiry',
    asset_gc: 'daoyuan-workshop-preview-asset-gc',
    publication_cleanup: 'daoyuan-workshop-preview-publication-cleanup',
    script_review_report_cleanup: 'daoyuan-workshop-preview-script-review-report-cleanup',
  }),
  production: Object.freeze({
    asset_expiry: 'daoyuan-workshop-asset-expiry',
    asset_gc: 'daoyuan-workshop-asset-gc',
    publication_cleanup: 'daoyuan-workshop-publication-cleanup',
    script_review_report_cleanup: 'daoyuan-workshop-script-review-report-cleanup',
  }),
} satisfies Readonly<Record<
  WorkshopCleanupDeploymentEnvironment,
  Readonly<Record<WorkshopCleanupOutboxTopic, string>>
>>);

/** Each queue's `max_retries` in `wrangler.jsonc`, whose topology test compares the two. */
export const WORKSHOP_CLEANUP_QUEUE_MAX_RETRIES = Object.freeze({
  asset_expiry: 32,
  asset_gc: 32,
  publication_cleanup: 100,
  script_review_report_cleanup: 32,
} satisfies Readonly<Record<WorkshopCleanupOutboxTopic, number>>);
