import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assetExpiryMessageCodec,
  assetGcMessageCodec,
  publicationCleanupMessageCodec,
  scriptReviewReportCleanupMessageCodec,
  WORKSHOP_CLEANUP_OUTBOX_TOPICS,
} from '@daoyuan/database/workshop/cleanup-outbox/messages';
import type {
  WorkshopImageAssetMaintenanceOperations,
} from '@daoyuan/assets/server/maintenance-operations';
import type {
  WorkshopPublicationCleanupService,
} from '@daoyuan/publication/server/cleanup-service';
import type { ScriptReviewReportCleanupService } from '@daoyuan/script-review/server/report-cleanup';
import type { WorkshopFailureContext } from '@daoyuan/workshop-observability/failure/contract';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import {
  routeWorkshopCleanupQueueBatch,
} from './cleanup-consumers';
import { workshopCleanupQueueNames } from './cleanup-queue-topology';
import {
  workshopQueueRetryDelaySeconds,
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

const queueMessageId = '6b1c1d0f3f1c4a5e9a0f2f7f0c1d2e3f';

function queueMessage(body: unknown, attempts = 1) {
  const decisions: QueueDecision[] = [];
  const message = {
    id: queueMessageId,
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

type CleanupServices = Parameters<typeof routeWorkshopCleanupQueueBatch>[2];

const serviceOfTopic = {
  asset_expiry: 'getAssetService',
  asset_gc: 'getAssetService',
  publication_cleanup: 'getPublicationService',
  script_review_report_cleanup: 'getScriptReviewReportCleanupService',
} as const;

/** Delivers messages through the topic's real queue; composing any other service fails the test. */
function consume<Topic extends keyof typeof serviceOfTopic>(
  topic: Topic,
  messages: readonly WorkshopCloudflareQueueMessage[],
  getService: CleanupServices[(typeof serviceOfTopic)[Topic]],
  clock?: () => number,
  sendQueueMessage?: CleanupServices['sendQueueMessage'],
): Promise<void> {
  const unexpected = () => { throw new Error(`${topic} composes only its own service`); };
  return routeWorkshopCleanupQueueBatch(
    queueBatch(workshopCleanupQueueNames.preview[topic], messages),
    { DAOYUAN_ENVIRONMENT: 'preview' },
    {
      getAssetService: unexpected,
      getPublicationService: unexpected,
      getScriptReviewReportCleanupService: unexpected,
      [serviceOfTopic[topic]]: getService,
      ...(clock === undefined ? {} : { now: clock }),
      ...(sendQueueMessage === undefined ? {} : { sendQueueMessage }),
    },
  );
}

describe('Workshop Cloudflare cleanup Queue consumers', () => {
  it('reports an infrastructure failure with the delivery attempt it belongs to', async () => {
    const contexts: WorkshopFailureContext[] = [];
    installWorkshopFailureReporter((_error, context) => { contexts.push(context); });
    const redelivered = queueMessage(assetGcMessageCodec.encode({
      outboxId: ids.outbox,
      privateObjectId: ids.privateObject,
    }), 3);

    await consume('asset_gc', [redelivered.message], () => assetService({
      runGcCleanup: async () => { throw new Error('R2 unavailable'); },
    }));

    expect(redelivered.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
    expect(contexts).toEqual([{
      boundary: 'maintenance',
      subsystem: 'assets',
      operation: 'consume_asset_gc',
      level: 'warning',
      attempt: 3,
      terminal: false,
      workItemId: ids.privateObject,
      errorProjection: {
        kind: 'UnknownFailure',
        phase: 'cleanup_run',
        counters: { batchMessages: 1, concurrency: 4 },
      },
    }]);
  });

  it('reports a tagged failure by its own kind and reason instead of a generic one', async () => {
    const contexts: WorkshopFailureContext[] = [];
    installWorkshopFailureReporter((_error, context) => { contexts.push(context); });
    const redelivered = queueMessage(assetGcMessageCodec.encode({
      outboxId: ids.outbox,
      privateObjectId: ids.privateObject,
    }), 1);
    const failure = Object.assign(new Error('lease lost'), { _tag: 'CleanupLeaseLost', reason: 'lease_expired' });

    await consume('asset_gc', [redelivered.message], () => assetService({
      runGcCleanup: async () => { throw failure; },
    }));

    expect(contexts[0]?.errorProjection).toMatchObject({ kind: 'CleanupLeaseLost', reason: 'lease_expired', phase: 'cleanup_run' });
  });

  it('reports the provider failure behind a retryable private image GC', async () => {
    const reports: Array<Readonly<{ error: unknown; context: WorkshopFailureContext }>> = [];
    installWorkshopFailureReporter((error, context) => { reports.push({ error, context }); });
    const providerError = new Error('R2 delete timed out');
    const delivered = queueMessage(assetGcMessageCodec.encode({
      outboxId: ids.outbox,
      privateObjectId: ids.privateObject,
    }), 2);
    const send = vi.fn(async () => undefined);

    await consume('asset_gc', [delivered.message], () => assetService({
      runGcCleanup: async () => ({
        status: 'retryable',
        failure: { cause: providerError, phase: 'blob_delete_verify' },
      }),
    }), () => now, send);

    // Without a domain due time, a later delivery still uses the fixed fallback.
    expect(delivered.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
    expect(send).not.toHaveBeenCalled();
    expect(reports).toEqual([{
      error: providerError,
      context: {
        level: 'warning',
        boundary: 'maintenance',
        subsystem: 'assets',
        operation: 'consume_asset_gc',
        attempt: 2,
        terminal: false,
        workItemId: ids.privateObject,
        retryable: true,
        errorProjection: {
          kind: 'PrivateImageGcFailure',
          code: 'BLOB_DELETE_FAILED',
          phase: 'blob_delete_verify',
          retryable: true,
        },
      },
    }]);
  });

  it.each([
    ['a failure the service settled as retryable', () => assetService({
      runGcCleanup: async () => ({ status: 'retryable', failure: { cause: new Error('R2 delete timed out'), phase: 'blob_delete_verify' } }),
    })],
    ['a failure it threw', () => assetService({ runGcCleanup: async () => { throw new Error('R2 unavailable'); } })],
  ])('reports %s as the message\'s last once its deliveries run out', async (_name, service) => {
    const contexts: WorkshopFailureContext[] = [];
    installWorkshopFailureReporter((_error, context) => { contexts.push(context); });
    for (const attempts of [32, 33]) {
      const delivered = queueMessage(assetGcMessageCodec.encode({
        outboxId: ids.outbox, privateObjectId: ids.privateObject,
      }), attempts);
      await consume('asset_gc', [delivered.message], service);
      expect(delivered.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
    }

    expect(contexts.map(({ level, attempt, terminal, workItemId }) => [level, attempt, terminal, workItemId])).toEqual([
      ['warning', 32, false, ids.privateObject],
      ['error', 33, true, ids.privateObject],
    ]);
  });

  it('reports a publication cleanup whose own retries outlast the queue', async () => {
    const reports: Array<Readonly<{ error: unknown; context: WorkshopFailureContext }>> = [];
    installWorkshopFailureReporter((error, context) => { reports.push({ error, context }); });
    for (const attempts of [100, 101]) {
      const delivered = queueMessage(publicationCleanupMessageCodec.encode({
        outboxId: ids.outbox, cleanupBatchId: ids.cleanupBatch,
      }), attempts);
      await consume('publication_cleanup', [delivered.message], () => ({
        runCleanupById: async () => ({ status: 'retryable', retryAfterMs: 5_000 }),
      }), () => now);
    }

    expect(reports).toMatchObject([{
      error: { reason: 'deliveries_exhausted' },
      context: { level: 'error', attempt: 101, terminal: true, workItemId: ids.cleanupBatch },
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

    await consume(
      'asset_expiry',
      [poison.message, notDue.message],
      () => assetService({
        runExpiryCleanup: async () => ({ status: 'not_due', retryAt: new Date(now + 1_001) }),
      }),
      () => now,
      async () => { throw new Error('Queue send unavailable'); },
    );

    expect(contexts.map(context => [context.workItemId, context.errorProjection?.phase])).toEqual([
      [queueMessageId, 'decode_message'],
      [ids.uploadIntent, 'queue_handoff'],
    ]);
    expect(notDue.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
  });

  it('names an undecodable message by its own kind and reason and keeps the decoder issues', async () => {
    const reports: Array<Readonly<{ error: unknown; context: WorkshopFailureContext }>> = [];
    installWorkshopFailureReporter((error, context) => { reports.push({ error, context }); });
    const poison = queueMessage({ schemaVersion: 1, data: { outboxId: 'invalid' } });

    await consume('publication_cleanup', [poison.message], () => {
      throw new Error('a message that does not decode reaches no service');
    });

    expect(reports).toHaveLength(1);
    expect(reports[0]?.context).toMatchObject({
      operation: 'consume_publication_cleanup',
      errorProjection: { kind: 'CleanupQueueMessageRejected', reason: 'message_invalid', phase: 'decode_message' },
    });
    expect(reports[0]?.error).toMatchObject({ cause: { name: 'ZodError' } });
    expect(poison.decisions).toEqual([{ kind: 'retry', delaySeconds: 60 }]);
  });

  it('rounds and clamps authoritative retry times to the Queue delay range', () => {
    expect(workshopQueueRetryDelaySeconds(-1)).toBe(1);
    expect(workshopQueueRetryDelaySeconds(1_001)).toBe(2);
    expect(workshopQueueRetryDelaySeconds(48 * 60 * 60 * 1_000)).toBe(86_400);
    expect(() => workshopQueueRetryDelaySeconds(Number.NaN)).toThrow(TypeError);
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

    await consume(
      'asset_expiry',
      [completed.message, notDue.message, poison.message],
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

  it('waits for the source upload deadline without spending GC retries', async () => {
    const payload = assetGcMessageCodec.encode({
      outboxId: ids.outbox,
      privateObjectId: ids.privateObject,
    });
    const message = queueMessage(payload);
    const send = vi.fn(async () => undefined);

    await consume(
      'asset_gc',
      [message.message],
      () => assetService({
        runGcCleanup: async () => ({
          status: 'not_due',
          retryAt: new Date(now + 2_001),
        }),
      }),
      () => now,
      send,
    );

    expect(send.mock.calls).toEqual([['asset_gc', payload, { delaySeconds: 3 }]]);
    expect(message.decisions).toEqual([{ kind: 'ack' }]);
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

    await consume(
      'publication_cleanup',
      [continuation.message, workflowWait.message],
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

      await consume(
        'publication_cleanup',
        [settled.message],
        () => ({ runCleanupById: async () => ({ status }) }),
        () => now,
        send,
      );

      expect(send).not.toHaveBeenCalled();
      expect(settled.decisions).toEqual([{ kind: 'ack' }]);
    },
  );

  it('retries the current publication message at its domain due time', async () => {
    const failed = queueMessage(publicationCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      cleanupBatchId: ids.cleanupBatch,
    }), 5);
    const send = vi.fn(async () => undefined);

    await consume(
      'publication_cleanup',
      [failed.message],
      () => ({
        runCleanupById: async () => ({
          status: 'retryable',
          retryAfterMs: 4_001,
        }),
      }),
      () => now,
      send,
    );

    // The due time wins over both the fallback and the delivery count.
    expect(send).not.toHaveBeenCalled();
    expect(failed.decisions).toEqual([{ kind: 'retry', delaySeconds: 5 }]);
  });

  it('uses the short retry when publication settlement is uncertain', async () => {
    const uncertain = queueMessage(publicationCleanupMessageCodec.encode({
      outboxId: ids.outbox,
      cleanupBatchId: ids.cleanupBatch,
    }));
    const poison = queueMessage({ schemaVersion: 1, data: { outboxId: 'invalid' } });
    let calls = 0;

    await consume(
      'publication_cleanup',
      [uncertain.message, poison.message],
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

    const handling = consume(
      'asset_expiry',
      messages.map(({ message }) => message),
      () => service,
      () => now,
    );
    await fourActive;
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
    const results = [
      { status: 'completed' },
      { status: 'continue' },
      {
        status: 'retryable',
        failure: { cause: new Error('R2 unavailable'), code: 'REPORT_DELETE_FAILED' },
      },
    ] as const;
    const deliveries = results.map(message);
    const reports: WorkshopFailureContext[] = [];
    installWorkshopFailureReporter((_error, context) => reports.push(context));
    const send = vi.fn(async () => undefined);
    const runCleanup = vi.fn<ScriptReviewReportCleanupService['runCleanup']>();
    for (const [index, result] of results.entries()) {
      runCleanup.mockResolvedValueOnce(result);
      await consume(
        'script_review_report_cleanup',
        [deliveries[index]!.message],
        () => ({ runCleanup }),
        () => now,
        send,
      );
    }

    expect(runCleanup.mock.calls).toEqual(results.map(() => [ids.packageRecord]));
    expect(deliveries.map(({ decisions }) => decisions)).toEqual([
      [{ kind: 'ack' }],
      [{ kind: 'ack' }],
      [{ kind: 'retry', delaySeconds: 60 }],
    ]);
    // Continuation hands off a fresh copy instead of spending Queue retries.
    expect(send.mock.calls).toEqual([['script_review_report_cleanup', deliveries[1]!.message.body, {}]]);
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
      queueBatch('daoyuan-workshop-preview-script-review-report-cleanup', []),
      { DAOYUAN_ENVIRONMENT: 'production' },
      dependencies,
    )).rejects.toThrow('Workshop cleanup Queue source is invalid');
  });

  it('routes the physical Queue of every cleanup topic in both environments', async () => {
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
    for (const environment of ['preview', 'production'] as const) {
      for (const topic of WORKSHOP_CLEANUP_OUTBOX_TOPICS) {
        await expect(routeWorkshopCleanupQueueBatch(
          queueBatch(workshopCleanupQueueNames[environment][topic], []),
          { DAOYUAN_ENVIRONMENT: environment },
          dependencies,
        ), `${environment} ${topic}`).resolves.toBeUndefined();
      }
    }
  });
});
