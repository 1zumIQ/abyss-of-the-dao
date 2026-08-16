import 'server-only';

import pMap from 'p-map';

import {
  assetExpiryMessageCodec,
  assetGcMessageCodec,
  publicationCleanupMessageCodec,
} from '@/modules/cleanup/domain';
import type {
  WorkshopImageAssetMaintenanceService,
} from '@/modules/assets/server';
import type {
  WorkshopPublicationCleanupService,
} from '@/modules/publication/server';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

const ASSET_MESSAGE_CONCURRENCY = 4;
const PUBLICATION_MESSAGE_CONCURRENCY = 2;
const INFRASTRUCTURE_RETRY_SECONDS = 60;
const MAX_QUEUE_DELAY_SECONDS = 24 * 60 * 60;
const PUBLICATION_WORK_WINDOW_MS = 2 * 60 * 1_000;

export type WorkshopCleanupQueueMessage = Readonly<{
  body: unknown;
  ack: () => void;
  retry: (options?: Readonly<{ delaySeconds?: number }>) => void;
}>;

export type WorkshopCleanupQueueBatch = Readonly<{
  queue: string;
  messages: readonly WorkshopCleanupQueueMessage[];
}>;

type WorkshopCleanupConsumerDependencies = Readonly<{
  getAssetService: () => WorkshopImageAssetMaintenanceService;
  getPublicationService: () => WorkshopPublicationCleanupService;
  now?: () => number;
}>;

type WorkshopCleanupDeploymentEnvironment = 'preview' | 'production';

const queueNames = Object.freeze({
  preview: Object.freeze({
    assetExpiry: 'daoyuan-workshop-preview-asset-expiry',
    assetGc: 'daoyuan-workshop-preview-asset-gc',
    publicationCleanup: 'daoyuan-workshop-preview-publication-cleanup',
  }),
  production: Object.freeze({
    assetExpiry: 'daoyuan-workshop-asset-expiry',
    assetGc: 'daoyuan-workshop-asset-gc',
    publicationCleanup: 'daoyuan-workshop-publication-cleanup',
  }),
} satisfies Readonly<Record<
  WorkshopCleanupDeploymentEnvironment,
  Readonly<{
    assetExpiry: string;
    assetGc: string;
    publicationCleanup: string;
  }>
>>);

function reportConsumerFailure(
  error: unknown,
  subsystem: 'assets' | 'publication',
  operation: string,
): void {
  reportWorkshopFailure(error, {
    boundary: 'maintenance',
    subsystem,
    operation,
    retryable: true,
  });
}

function retryInfrastructure(message: WorkshopCleanupQueueMessage): void {
  message.retry({ delaySeconds: INFRASTRUCTURE_RETRY_SECONDS });
}

export function retryUntil(targetAt: Date | string, now = Date.now()): number {
  const targetTime = targetAt instanceof Date
    ? targetAt.getTime()
    : Date.parse(targetAt);
  if (!Number.isFinite(targetTime) || !Number.isFinite(now)) {
    throw new TypeError('Workshop cleanup retry time is invalid');
  }
  return Math.min(
    MAX_QUEUE_DELAY_SECONDS,
    Math.max(1, Math.ceil((targetTime - now) / 1_000)),
  );
}

export async function handleAssetExpiryBatch(
  batch: WorkshopCleanupQueueBatch,
  getService: () => WorkshopImageAssetMaintenanceService,
  now: () => number = Date.now,
): Promise<void> {
  let service: WorkshopImageAssetMaintenanceService | undefined;
  await pMap(batch.messages, async (message) => {
    try {
      const envelope = assetExpiryMessageCodec.decode(message.body);
      service ??= getService();
      const result = await service.runExpiryCleanup(
        envelope.data.uploadIntentId,
      );
      switch (result.status) {
        case 'completed':
        case 'terminal':
          message.ack();
          return;
        case 'not_due':
        case 'lease_held':
        case 'retryable':
          message.retry({ delaySeconds: retryUntil(result.retryAt, now()) });
          return;
      }
    } catch (error) {
      reportConsumerFailure(error, 'assets', 'consume_asset_expiry');
      retryInfrastructure(message);
    }
  }, { concurrency: ASSET_MESSAGE_CONCURRENCY });
}

export async function handleAssetGcBatch(
  batch: WorkshopCleanupQueueBatch,
  getService: () => WorkshopImageAssetMaintenanceService,
  now: () => number = Date.now,
): Promise<void> {
  let service: WorkshopImageAssetMaintenanceService | undefined;
  await pMap(batch.messages, async (message) => {
    try {
      const envelope = assetGcMessageCodec.decode(message.body);
      service ??= getService();
      const result = await service.runGcCleanup(envelope.data.privateObjectId);
      switch (result.status) {
        case 'completed':
        case 'terminal':
          message.ack();
          return;
        case 'not_due':
        case 'lease_held':
        case 'retryable':
          message.retry({ delaySeconds: retryUntil(result.retryAt, now()) });
          return;
      }
    } catch (error) {
      reportConsumerFailure(error, 'assets', 'consume_asset_gc');
      retryInfrastructure(message);
    }
  }, { concurrency: ASSET_MESSAGE_CONCURRENCY });
}

export async function handlePublicationCleanupBatch(
  batch: WorkshopCleanupQueueBatch,
  getService: () => WorkshopPublicationCleanupService,
  now: () => number = Date.now,
): Promise<void> {
  let service: WorkshopPublicationCleanupService | undefined;
  await pMap(batch.messages, async (message) => {
    try {
      const envelope = publicationCleanupMessageCodec.decode(message.body);
      service ??= getService();
      const startedAt = now();
      const result = await service.runCleanupById(
        envelope.data.cleanupBatchId,
        { deadlineAt: startedAt + PUBLICATION_WORK_WINDOW_MS },
      );
      switch (result.status) {
        case 'completed':
        case 'terminal':
          message.ack();
          return;
        case 'continue':
          message.retry();
          return;
        case 'workflow_wait':
        case 'not_due':
        case 'retryable':
          message.retry({
            delaySeconds: retryUntil(result.nextAttemptAt, now()),
          });
          return;
        case 'lease_held':
          message.retry({ delaySeconds: retryUntil(result.retryAt, now()) });
          return;
      }
    } catch (error) {
      reportConsumerFailure(error, 'publication', 'consume_publication_cleanup');
      retryInfrastructure(message);
    }
  }, { concurrency: PUBLICATION_MESSAGE_CONCURRENCY });
}

function requireDeploymentEnvironment(
  environment: Readonly<{ DAOYUAN_ENVIRONMENT?: string }>,
): WorkshopCleanupDeploymentEnvironment {
  const value = environment.DAOYUAN_ENVIRONMENT;
  if (value === 'preview' || value === 'production') return value;
  throw new Error('Workshop cleanup Queue consumer environment is invalid');
}

export async function routeWorkshopCleanupQueueBatch(
  batch: WorkshopCleanupQueueBatch,
  environment: Readonly<{ DAOYUAN_ENVIRONMENT?: string }>,
  dependencies: WorkshopCleanupConsumerDependencies,
): Promise<void> {
  const deploymentEnvironment = requireDeploymentEnvironment(environment);
  const expected = queueNames[deploymentEnvironment];
  if (batch.queue === expected.assetExpiry) {
    await handleAssetExpiryBatch(
      batch,
      dependencies.getAssetService,
      dependencies.now,
    );
    return;
  }
  if (batch.queue === expected.assetGc) {
    await handleAssetGcBatch(
      batch,
      dependencies.getAssetService,
      dependencies.now,
    );
    return;
  }
  if (batch.queue === expected.publicationCleanup) {
    await handlePublicationCleanupBatch(
      batch,
      dependencies.getPublicationService,
      dependencies.now,
    );
    return;
  }
  throw new Error('Workshop cleanup Queue source is invalid');
}
