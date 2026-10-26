import 'server-only';

import type { WorkshopCleanupOutboxTopic } from '@daoyuan/database/workshop/cleanup-outbox/messages';

export type WorkshopCleanupDeploymentEnvironment = 'preview' | 'production';

export const workshopCleanupQueueNames = Object.freeze({
  preview: Object.freeze({
    asset_expiry: 'daoyuan-workshop-preview-asset-expiry',
    asset_gc: 'daoyuan-workshop-preview-asset-gc',
    publication_cleanup: 'daoyuan-workshop-preview-publication-cleanup',
  }),
  production: Object.freeze({
    asset_expiry: 'daoyuan-workshop-asset-expiry',
    asset_gc: 'daoyuan-workshop-asset-gc',
    publication_cleanup: 'daoyuan-workshop-publication-cleanup',
  }),
} satisfies Readonly<Record<
  WorkshopCleanupDeploymentEnvironment,
  Readonly<Record<WorkshopCleanupOutboxTopic, string>>
>>);
