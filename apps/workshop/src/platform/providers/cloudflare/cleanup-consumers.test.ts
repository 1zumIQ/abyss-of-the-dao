import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assetExpiryMessageCodec,
  assetGcMessageCodec,
  publicationCleanupMessageCodec,
  scriptReviewReportCleanupMessageCodec,
} from '@daoyuan/database/workshop/cleanup-outbox/messages';
import type {
  WorkshopImageAssetMaintenanceOperations,
} from '@daoyuan/assets/server/maintenance-operations';
import type { WorkshopPublicationCleanupService } from '@daoyuan/publication/server';
import type { ScriptReviewReportCleanupService } from '@daoyuan/script-review/server/report-cleanup';
import type { WorkshopFailureContext } from '@daoyuan/workshop-observability/failure';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import {
  handleAssetExpiryBatch,
  handleAssetGcBatch,
  handlePublicationCleanupBatch,
  handleScriptReviewReportCleanupBatch,
  routeWorkshopCleanupQueueBatch,
} from './cleanup-consumers';
import {
  retryWorkshopQueueUntil,
  type WorkshopCloudflareQueueBatch,
  type WorkshopCloudflareQueueMessage,
} from './queue-consumer';

const now = Date.parse('2026-08-16T12:00:00.000Z');
const ids = Object.freeze({
  outbox: '019b1022-8a8e-7a86-96e8-3d458ac31001',
  uploadIntent: '019b1022-8a8e-7a86-96e8-3d458ac31002',
  otherUploadIntent: '019b1022-8a8e-7a86-96e8-3d458ac31003',
  privateObject: '019b1022-8a8e-7a86-96e8-3d458ac31004',
  cleanupBatch: '019b1022-8a8e-7a86-96e8-3d458ac31005',
  otherCleanupBatch: '019b1022-8a8e-7a86-96e8-3d458ac31006',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac31007',
});

type QueueDecision =
  | Readonly<{ kind: 'ack' }>
  | Readonly<{ kind: 'retry'; delaySeconds?: number }>;

afterEach(() => installWorkshopFailureReporter(() => undefined));

function queueMessage(body: unknown, attempts = 1) {
  const decisions: QueueDecision[] = [];
  const message = {
    body,
    attempts,
    ack: () => decisions.push({ kind: 'ack' }),
    retry: (options?: Readonly<{ delaySeconds?: number }>) => decisions.push({
      kind: 'retry',
      ...(options?.delaySeconds === undefined
        ? {}
        : { delaySeconds: options.delaySeconds }),
    }),
  } satisfies WorkshopCloudflareQueueMessage;
  return Object.freeze({ message, decisions });
}

function queueBatch(
  queue: string,
  messages: readonly WorkshopCloudflareQueueMessage[],
): WorkshopCloudflareQueueBatch {
  return {
    queue,
    messages,
  };
}

function assetService(
  overrides: Partial<WorkshopImageAssetMaintenanceOperations>,
): WorkshopImageAssetMaintenanceOperations {
  return {
    runExpiryCleanup: async () => ({ status: 'completed' }),
    runGcCleanup: async () => ({ status: 'completed' }),
    ...overrides,
  };
}

describe('Workshop Cloudflare cleanup Queue consumers', () => {
  it('reports an infrastructure failure with the delivery attempt it belongs to', async () => {
    const contexts: WorkshopFailureContext[] = [];
    installWorkshopFailureReporter((_error, context) => { contexts.push(context); });
    const redelivered = queueMessage(assetGcMessageCodec.encode({
      outboxId: ids.outbox,
      privateObjectId: ids.privateObject,
    }), 3);

    await handleAssetGcBatch(queueBatch('gc', [redelivered.message]), () => assetService({
      runGcCleanup: async () => { throw new Error('R2 unavailable'); },
    }));

    expect(redelivered.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
    expect(contexts).toEqual([{
      boundary: 'maintenance',
      subsystem: 'assets',
      operation: 'consume_asset_gc',
      attempt: 3,
      workItemId: ids.privateObject,
      retryable: true,
      errorProjection: {
        kind: 'UnknownFailure',
        phase: 'cleanup_run',
        counters: { batchMessages: 1, concurrency: 4 },
      },
    }]);
  });

  it('reports the provider failure behind a retryable private image GC', async () => {
    const reports: Array<Readonly<{ error: unknown; context: WorkshopFailureContext }>> = [];
    installWorkshopFailureReporter((error, context) => { reports.push({ error, context }); });
    const providerError = new Error('R2 delete timed out');
    const delivered = queueMessage(assetGcMessageCodec.encode({
      outboxId: ids.outbox,
      privateObjectId: ids.privateObject,
    }), 2);

    await handleAssetGcBatch(queueBatch('gc', [delivered.message]), () => assetService({
      runGcCleanup: async () => ({
        status: 'retryable',
        retryAt: new Date(now + 60_000),
        failure: { cause: providerError, phase: 'blob_delete_verify', deleteAttempt: 4 },
      }),
    }), () => now);

    // The service already settled the retry; the consumer only reports and keeps that decision.
    expect(delivered.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
    expect(reports).toEqual([{
      error: providerError,
      context: {
        level: 'warning',
        boundary: 'maintenance',
        subsystem: 'assets',
        operation: 'consume_asset_gc',
        attempt: 2,
        workItemId: ids.privateObject,
        retryable: true,
        errorProjection: {
          kind: 'PrivateImageGcFailure',
          code: 'BLOB_DELETE_FAILED',
          phase: 'blob_delete_verify',
          retryable: true,
          counters: { deleteAttempt: 4 },
        },
      },
    }]);
  });

  it('separates an undecodable message from a failed handoff after settled work', async () => {
    const contexts: WorkshopFailureContext[] = [];
    installWorkshopFailureReporter((_error, context) => { contexts.push(context); });
    const poison = queueMessage({ schemaVersion: 2, data: {} });
    const notDue = queueMessage(assetExpiryMessageCodec.encode({
      outboxId: ids.outbox,
      uploadIntentId: ids.uploadIntent,
    }));

    await handleAssetExpiryBatch(
      queueBatch('expiry', [poison.message, notDue.message]),
      () => assetService({
        runExpiryCleanup: async () => ({ status: 'not_due', retryAt: new Date(now + 1_001) }),
      }),
      () => now,
      async () => { throw new Error('Queue send unavailable'); },
    );

    expect(contexts.map(context => [context.workItemId, context.errorProjection?.phase])).toEqual([
      [undefined, 'decode_message'],
      [ids.uploadIntent, 'queue_handoff'],
    ]);
  });

  it('rounds and clamps authoritative retry times to the Queue delay range', () => {
    expect(retryWorkshopQueueUntil(new Date(now - 1), now)).toBe(1);
    expect(retryWorkshopQueueUntil(new Date(now + 1_001), now)).toBe(2);
    expect(retryWorkshopQueueUntil(
      new Date(now + 48 * 60 * 60 * 1_000),
      now,
    )).toBe(86_400);
    expect(() => retryWorkshopQueueUntil('not-a-date', now)).toThrow(
      'Workshop Queue retry time is invalid',
    );
  });

  it('settles each expiry message once and keeps poison messages out of the domain', async () => {
    const completed = queueMessage(assetExpiryMessageCodec.encode({
      outboxId: ids.outbox,
      uploadIntentId: ids.uploadIntent,
    }));
    const notDue = queueMessage(assetExpiryMessageCodec.encode({
      outboxId: ids.outbox,
      uploadIntentId: ids.otherUploadIntent,
    }));
    const poison = queueMessage({ schemaVersion: 2, data: {} });
    const handled: string[] = [];
    const service = assetService({
      runExpiryCleanup: async (uploadIntentId) => {
        handled.push(uploadIntentId);
        return uploadIntentId === ids.uploadIntent
          ? { status: 'completed' }
          : { status: 'not_due', retryAt: new Date(now + 1_001) };
      },
    });
    const send = vi.fn(async () => undefined);

    await handleAssetExpiryBatch(
      queueBatch('expiry', [completed.message, notDue.message, poison.message]),
      () => service,
      () => now,
      send,
    );

    expect(handled).toEqual([ids.uploadIntent, ids.otherUploadIntent]);
    expect(completed.decisions).toEqual([{ kind: 'ack' }]);
    expect(send).toHaveBeenCalledWith(
      'asset_expiry',
      assetExpiryMessageCodec.encode({
        outboxId: ids.outbox,
        uploadIntentId: ids.otherUploadIntent,
      }),
      { delaySeconds: 2 },
    );
    expect(notDue.decisions).toEqual([{ kind: 'ack' }]);
    expect(poison.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
  });

  it('uses the GC lease expiry without sharing the expiry message contract', async () => {
    const message = queueMessage(assetGcMessageCodec.encode({
      outboxId: ids.outbox,
      privateObjectId: ids.privateObject,
    }));

    await handleAssetGcBatch(
      queueBatch('gc', [message.message]),
      () => assetService({
        runGcCleanup: async () => ({
          status: 'lease_held',
          retryAt: new Date(now + 2_001),
        }),
      }),
      () => now,
      vi.fn(async (topic, payload, options) => {
        expect(topic).toBe('asset_gc');
        expect(payload).toEqual(assetGcMessageCodec.encode({
          outboxId: ids.outbox,
          privateObjectId: ids.privateObject,
        }));
        expect(options).toEqual({ delaySeconds: 3 });
      }),
    );

    expect(message.decisions).toEqual([{ kind: 'ack' }]);
  });

  it('retries the current Asset GC message on provider failure', async () => {
    const failed = queueMessage(assetGcMessageCodec.encode({
      outboxId: ids.outbox,
      privateObjectId: ids.privateObject,
    }));
    const send = vi.fn(async () => undefined);

    await handleAssetGcBatch(
      queueBatch('asset', [failed.message]),
      () => assetService({
        runGcCleanup: async () => ({
          status: 'retryable',
          retryAt: new Date(now + 1_001),
        }),
      }),
      () => now,
      send,
    );

    expect(send).not.toHaveBeenCalled();
    expect(failed.decisions).toEqual([{ kind: 'retry', delaySeconds: 2 }]);
  });

  it('keeps publication continuation immediate and Workflow waiting delayed', async () => {
    const continuation = queueMessage(publicationCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      cleanupBatchId: ids.cleanupBatch,
    }));
    const workflowWait = queueMessage(publicationCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      cleanupBatchId: ids.otherCleanupBatch,
    }));
    const service: WorkshopPublicationCleanupService = {
      runCleanupById: async (cleanupBatchId) => cleanupBatchId === ids.cleanupBatch
        ? { status: 'continue' }
        : { status: 'workflow_wait' },
    };
    const send = vi.fn(async () => undefined);

    await handlePublicationCleanupBatch(
      queueBatch('publication', [continuation.message, workflowWait.message]),
      () => service,
      () => now,
      send,
    );

    expect(send).toHaveBeenCalledWith(
      'publication_cleanup',
      publicationCleanupMessageCodec.encode({
        outboxId: ids.outbox,
        cleanupBatchId: ids.cleanupBatch,
      }),
      {},
    );
    expect(send).toHaveBeenCalledWith(
      'publication_cleanup',
      publicationCleanupMessageCodec.encode({
        outboxId: ids.outbox,
        cleanupBatchId: ids.otherCleanupBatch,
      }),
      { delaySeconds: 60 },
    );
    expect(continuation.decisions).toEqual([{ kind: 'ack' }]);
    expect(workflowWait.decisions).toEqual([{ kind: 'ack' }]);
  });

  it.each(['completed', 'terminal'] as const)(
    'acknowledges a %s publication without scheduling duplicate work',
    async (status) => {
      const settled = queueMessage(publicationCleanupMessageCodec.encode({
        outboxId: ids.outbox,
        cleanupBatchId: ids.cleanupBatch,
      }));
      const send = vi.fn(async () => undefined);

      await handlePublicationCleanupBatch(
        queueBatch('publication', [settled.message]),
        () => ({ runCleanupById: async () => ({ status }) }),
        () => now,
        send,
      );

      expect(send).not.toHaveBeenCalled();
      expect(settled.decisions).toEqual([{ kind: 'ack' }]);
    },
  );

  it.each([
    [
      'not_due' as const,
      { status: 'not_due' as const, nextAttemptAt: new Date(now + 1_001).toISOString() },
    ],
    [
      'lease_held' as const,
      { status: 'lease_held' as const, retryAt: new Date(now + 1_001).toISOString() },
    ],
  ])('reschedules the DB-authoritative %s result without spending Queue retries', async (
    _status,
    result,
  ) => {
    const delayed = queueMessage(publicationCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      cleanupBatchId: ids.cleanupBatch,
    }));
    const send = vi.fn(async () => undefined);

    await handlePublicationCleanupBatch(
      queueBatch('publication', [delayed.message]),
      () => ({ runCleanupById: async () => result }),
      () => now,
      send,
    );

    expect(send).toHaveBeenCalledWith(
      'publication_cleanup',
      publicationCleanupMessageCodec.encode({
        outboxId: ids.outbox,
        cleanupBatchId: ids.cleanupBatch,
      }),
      { delaySeconds: 2 },
    );
    expect(delayed.decisions).toEqual([{ kind: 'ack' }]);
  });

  it('retries the current publication message for a retryable failure', async () => {
    const failed = queueMessage(publicationCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      cleanupBatchId: ids.cleanupBatch,
    }));
    const send = vi.fn(async () => undefined);

    await handlePublicationCleanupBatch(
      queueBatch('publication', [failed.message]),
      () => ({
        runCleanupById: async () => ({
          status: 'retryable',
          nextAttemptAt: new Date(now + 1_001).toISOString(),
        }),
      }),
      () => now,
      send,
    );

    expect(send).not.toHaveBeenCalled();
    expect(failed.decisions).toEqual([{ kind: 'retry', delaySeconds: 2 }]);
  });

  it('retries the current message when a continuation self-send fails', async () => {
    const continuation = queueMessage(publicationCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      cleanupBatchId: ids.cleanupBatch,
    }));

    await handlePublicationCleanupBatch(
      queueBatch('publication', [continuation.message]),
      () => ({ runCleanupById: async () => ({ status: 'continue' }) }),
      () => now,
      async () => {
        throw new Error('Queue send unavailable');
      },
    );

    expect(continuation.decisions).toEqual([{
      kind: 'retry',
      delaySeconds: 60,
    }]);
  });

  it('uses the short retry when publication settlement is uncertain', async () => {
    const uncertain = queueMessage(publicationCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      cleanupBatchId: ids.cleanupBatch,
    }));
    const poison = queueMessage({ schemaVersion: 1, data: { outboxId: 'invalid' } });
    let calls = 0;

    await handlePublicationCleanupBatch(
      queueBatch('publication', [uncertain.message, poison.message]),
      () => ({
        runCleanupById: async () => {
          calls += 1;
          throw new Error('settlement uncertain');
        },
      }),
      () => now,
    );

    expect(calls).toBe(1);
    expect(uncertain.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
    expect(poison.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
  });

  it('caps expiry work at four messages per invocation wave', async () => {
    let active = 0;
    let maxActive = 0;
    let release!: () => void;
    let saturated!: () => void;
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fourActive = new Promise<void>((resolve) => {
      saturated = resolve;
    });
    const messages = Array.from({ length: 5 }, (_, index) => queueMessage(
      assetExpiryMessageCodec.encode({
        outboxId: ids.outbox,
        uploadIntentId: index === 0 ? ids.uploadIntent : ids.otherUploadIntent,
      }),
    ));
    const service = assetService({
      runExpiryCleanup: async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        if (active === 4) saturated();
        await blocked;
        active -= 1;
        return { status: 'completed' };
      },
    });

    const handling = handleAssetExpiryBatch(
      queueBatch('expiry', messages.map(({ message }) => message)),
      () => service,
      () => now,
    );
    await fourActive;
    expect(active).toBe(4);
    release();
    await handling;

    expect(maxActive).toBe(4);
    expect(messages.every(({ decisions }) => decisions.length === 1)).toBe(true);
  });

  it('settles Script Review report cleanup by its ledger result', async () => {
    const message = () => queueMessage(scriptReviewReportCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      packageRecordId: ids.packageRecord,
    }), 3);
    const retryAt = new Date(now + 90_000);
    const results = [
      { status: 'completed' },
      { status: 'continue' },
      { status: 'not_due', retryAt },
      {
        status: 'retryable',
        retryAt,
        failure: { cause: new Error('R2 unavailable'), code: 'REPORT_DELETE_FAILED', failureCount: 2 },
      },
    ] as const;
    const deliveries = results.map(message);
    const reports: WorkshopFailureContext[] = [];
    installWorkshopFailureReporter((_error, context) => reports.push(context));
    const service: ScriptReviewReportCleanupService = {
      runCleanup: vi.fn(async () => results[deliveries.findIndex(({ decisions }) => decisions.length === 0)]!),
    };
    const send = vi.fn(async (_topic: string, _payload: unknown, _options?: unknown) => undefined);

    for (const delivery of deliveries) {
      await handleScriptReviewReportCleanupBatch(
        queueBatch('script-review-report-cleanup', [delivery.message]),
        () => service,
        () => now,
        send,
      );
    }

    expect(service.runCleanup).toHaveBeenCalledWith(ids.packageRecord);
    expect(deliveries.map(({ decisions }) => decisions)).toEqual([
      [{ kind: 'ack' }],
      [{ kind: 'ack' }],
      [{ kind: 'ack' }],
      [{ kind: 'retry', delaySeconds: 90 }],
    ]);
    // Continuation and waiting hand off a fresh copy instead of spending Queue retries.
    expect(send.mock.calls.map(([, , options]) => options)).toEqual([{}, { delaySeconds: 90 }]);
    expect(reports).toEqual([expect.objectContaining({
      level: 'warning',
      subsystem: 'script_review',
      operation: 'consume_script_review_report_cleanup',
      attempt: 3,
      workItemId: ids.packageRecord,
      errorProjection: {
        kind: 'ScriptReviewReportCleanupFailure',
        code: 'REPORT_DELETE_FAILED',
        retryable: true,
        counters: { failureCount: 2 },
      },
    })]);
  });

  it('routes only an exact physical source in a deployed environment', async () => {
    const dependencies = {
      getAssetService: () => assetService({}),
      getPublicationService: (): WorkshopPublicationCleanupService => ({
        runCleanupById: async () => ({ status: 'completed' }),
      }),
      getScriptReviewReportCleanupService: (): ScriptReviewReportCleanupService => ({
        runCleanup: async () => ({ status: 'completed' }),
      }),
      now: () => now,
    };

    await expect(routeWorkshopCleanupQueueBatch(
      queueBatch('daoyuan-workshop-preview-asset-expiry', []),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      dependencies,
    )).resolves.toBeUndefined();
    await expect(routeWorkshopCleanupQueueBatch(
      queueBatch('daoyuan-workshop-asset-expiry', []),
      { DAOYUAN_ENVIRONMENT: 'preview' },
      dependencies,
    )).rejects.toThrow('Workshop cleanup Queue source is invalid');
    await expect(routeWorkshopCleanupQueueBatch(
      queueBatch('daoyuan-workshop-preview-asset-expiry', []),
      { DAOYUAN_ENVIRONMENT: 'development' },
      dependencies,
    )).rejects.toThrow('Workshop cleanup Queue consumer environment is invalid');
    await expect(routeWorkshopCleanupQueueBatch(
      queueBatch('daoyuan-workshop-script-review-report-cleanup', []),
      { DAOYUAN_ENVIRONMENT: 'production' },
      dependencies,
    )).resolves.toBeUndefined();
    await expect(routeWorkshopCleanupQueueBatch(
      queueBatch('daoyuan-workshop-preview-script-review-report-cleanup', []),
      { DAOYUAN_ENVIRONMENT: 'production' },
      dependencies,
    )).rejects.toThrow('Workshop cleanup Queue source is invalid');
  });
});
