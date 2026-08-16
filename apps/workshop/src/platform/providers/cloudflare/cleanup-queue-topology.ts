import 'server-only';

import type { WorkshopCleanupOutboxTopic } from '@/modules/cleanup/domain';

export type WorkshopCleanupDeploymentEnvironment = 'preview' | 'production';

export const workshopCleanupQueueBindings = Object.freeze({
  asset_expiry: 'WORKSHOP_ASSET_EXPIRY_QUEUE',
  asset_gc: 'WORKSHOP_ASSET_GC_QUEUE',
  publication_cleanup: 'WORKSHOP_PUBLICATION_CLEANUP_QUEUE',
} satisfies Readonly<Record<WorkshopCleanupOutboxTopic, string>>);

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
