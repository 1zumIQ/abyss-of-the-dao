import { describe, expect, it, vi } from 'vitest';

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({ reportWorkshopFailure: vi.fn() }));

import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@daoyuan/registry/domain/metadata-queue-message';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  consumeRegistryMetadataQueueBatch,
  REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT,
} from './metadata-queue-consumer';
import type { RegistryQueueWriteResult } from './metadata-queue';

const requestId = '019b1022-8a8e-7a86-96e8-3d458ac39d01';
const recoveredId = '019b1022-8a8e-7a86-96e8-3d458ac39d02';
const refreshFailure = { kind: 'ConsumerPageRefreshFailure', code: 'REFRESH_FAILED' };

function message(data: RegistryMetadataQueueMessageDataV1, attempts = 1) {
  return {
    id: 'queue-message-1',
    body: registryMetadataQueueMessageCodec.encode(data),
    attempts,
    ack: vi.fn<() => void>(),
    retry: vi.fn<(options: { delaySeconds: number }) => void>(),
  };
}

function bindings() {
  const writer = {
    recoverReadySnapshot: vi.fn<() => Promise<RegistryQueueWriteResult>>(async () => ({ status: 'unchanged' })),
    publishRequest: vi.fn<(id: string) => Promise<RegistryQueueWriteResult>>(async () => ({ status: 'unchanged' })),
    readPendingRequestIds: vi.fn<(afterRequestId?: string) => Promise<readonly string[]>>(async () => []),
  };
  const maintenance = {
    runScheduledMaintenance: vi.fn(async () => ({ action: { kind: 'none' as const, reason: 'descriptor_fresh' as const } })),
    runCardManifestReconciliation: vi.fn(async () => ({ action: { kind: 'none' as const, reason: 'current' as const } })),
  };
  return {
    writer,
    maintenance,
    values: {
      getWriter: vi.fn(() => writer),
      getMaintenanceService: () => maintenance,
      refreshConsumerPages: vi.fn(async (_target?: RegistryConsumerCacheRefreshTarget) => {}),
      projectRefreshFailure: vi.fn((_error: unknown) => refreshFailure),
      sendQueueMessage: vi.fn<(data: RegistryMetadataQueueMessageDataV1) => Promise<void>>(async () => {}),
      startWikiWork: vi.fn(async () => true),
    },
  };
}

/** A port fails by rejecting its Promise, or by throwing before it returns one. */
const portFailures: ReadonlyArray<readonly [string, (error: Error) => () => Promise<never>]> = [
  ['rejects', (error) => () => Promise.reject(error)],
  ['throws before it returns a Promise', (error) => () => { throw error; }],
];

function committed(id: string, kind: 'release_published' | 'release_yanked' | 'snapshot_renewal', recovery: 'committed' | 'recovered' = 'committed'): RegistryQueueWriteResult {
  return { status: 'succeeded', requestId: id, kind, generation: '2', recovery };
}

describe('Registry Queue consumer', () => {
  it('redrives pending rows with their exact IDs and retries an interrupted send', async () => {
    const data = { kind: 'scheduled_reconciliation' } as const;
    const first = message(data);
    const retry = message(data, 2);
    const fixture = bindings();
    fixture.writer.readPendingRequestIds.mockResolvedValue([requestId, recoveredId]);
    fixture.values.sendQueueMessage.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Queue unavailable'));

    await consumeRegistryMetadataQueueBatch([first], fixture.values);
    expect(first.ack).not.toHaveBeenCalled();
    expect(first.retry).toHaveBeenCalledOnce();

    await consumeRegistryMetadataQueueBatch([retry], fixture.values);
    expect(fixture.values.sendQueueMessage.mock.calls.slice(-2)).toEqual([
      [{ kind: 'request_committed', requestId }],
      [{ kind: 'request_committed', requestId: recoveredId }],
    ]);
    expect(retry.ack).toHaveBeenCalledOnce();
  });

  it('recovers the prior commit before applying a different request and scopes refresh to both', async () => {
    const pending = message({ kind: 'request_committed', requestId });
    const fixture = bindings();
    let finishRecovery!: (result: RegistryQueueWriteResult) => void;
    const recovery = new Promise<RegistryQueueWriteResult>(resolve => { finishRecovery = resolve; });
    fixture.writer.recoverReadySnapshot.mockReturnValue(recovery);
    fixture.writer.publishRequest.mockResolvedValue(committed(requestId, 'release_yanked'));
    fixture.values.startWikiWork.mockRejectedValueOnce(new Error('Workflow API unavailable'));

    const consumed = consumeRegistryMetadataQueueBatch([pending], fixture.values);
    expect(fixture.writer.publishRequest).not.toHaveBeenCalled();
    finishRecovery(committed(recoveredId, 'release_published', 'recovered'));
    await consumed;

    expect(fixture.writer.publishRequest).toHaveBeenCalledExactlyOnceWith(requestId);
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith({
      kind: 'requests', requestIds: [recoveredId, requestId],
    });
    // The recovered release publication and the yank each change Wiki membership.
    expect(fixture.values.startWikiWork.mock.calls).toEqual([[recoveredId], [requestId]]);
    expect(pending.ack).toHaveBeenCalledOnce();
  });

  it('refreshes consumer pages without waiting for Wiki startup and acknowledges once both settle', async () => {
    const pending = message({ kind: 'request_committed', requestId });
    const fixture = bindings();
    fixture.writer.publishRequest.mockResolvedValue(committed(requestId, 'release_published'));
    let finishWiki!: () => void;
    fixture.values.startWikiWork.mockReturnValueOnce(new Promise(resolve => { finishWiki = () => resolve(true); }));

    const consumed = consumeRegistryMetadataQueueBatch([pending], fixture.values);
    await vi.waitFor(() => expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith({
      kind: 'requests', requestIds: [requestId],
    }));
    expect(fixture.values.startWikiWork).toHaveBeenCalledExactlyOnceWith(requestId);
    expect(pending.ack).not.toHaveBeenCalled();

    finishWiki();
    await consumed;
    expect(pending.ack).toHaveBeenCalledOnce();
    expect(pending.retry).not.toHaveBeenCalled();
  });

  it.each(portFailures)('acknowledges a refreshed message whose Wiki startup %s and reports it without retry', async (_mode, fail) => {
    const pending = message({ kind: 'request_committed', requestId });
    const fixture = bindings();
    fixture.writer.publishRequest.mockResolvedValue(committed(requestId, 'release_published'));
    const wikiError = new Error('Workflow API unavailable');
    fixture.values.startWikiWork.mockImplementationOnce(fail(wikiError));

    await consumeRegistryMetadataQueueBatch([pending], fixture.values);
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledOnce();
    expect(reportWorkshopFailure).toHaveBeenCalledExactlyOnceWith(wikiError, expect.objectContaining({
      operation: 'consume_registry_metadata_wiki_work', workItemId: requestId, retryable: false,
    }));
    expect(pending.ack).toHaveBeenCalledOnce();
    expect(pending.retry).not.toHaveBeenCalled();
  });

  it('redelivers a failed refresh only after the Wiki startup beside it settles', async () => {
    const pending = message({ kind: 'request_committed', requestId });
    const fixture = bindings();
    fixture.writer.publishRequest.mockResolvedValue(committed(requestId, 'release_published'));
    const refreshError = new Error('consumer page refresh failed');
    fixture.values.refreshConsumerPages.mockRejectedValueOnce(refreshError);
    let failWiki!: () => void;
    fixture.values.startWikiWork.mockReturnValueOnce(new Promise((_resolve, reject) => {
      failWiki = () => reject(new Error('Workflow API unavailable'));
    }));

    const consumed = consumeRegistryMetadataQueueBatch([pending], fixture.values);
    await vi.waitFor(() => expect(fixture.values.refreshConsumerPages).toHaveBeenCalledOnce());
    await Promise.resolve();
    expect(pending.retry).not.toHaveBeenCalled();

    failWiki();
    await consumed;
    expect(pending.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 60 });
    expect(pending.ack).not.toHaveBeenCalled();
    expect(reportWorkshopFailure).toHaveBeenCalledWith(refreshError, expect.objectContaining({
      operation: 'consume_registry_metadata_refresh', terminal: false,
    }));
  });

  it('redelivers a failed request after the recovered request\'s Wiki startup settles', async () => {
    const pending = message({ kind: 'request_committed', requestId });
    const fixture = bindings();
    fixture.writer.recoverReadySnapshot.mockResolvedValue(committed(recoveredId, 'release_published', 'recovered'));
    const publishError = new Error('Registry writer unavailable');
    fixture.writer.publishRequest.mockRejectedValueOnce(publishError);
    let finishWiki!: () => void;
    fixture.values.startWikiWork.mockReturnValueOnce(new Promise(resolve => { finishWiki = () => resolve(true); }));

    const consumed = consumeRegistryMetadataQueueBatch([pending], fixture.values);
    await vi.waitFor(() => expect(fixture.writer.publishRequest).toHaveBeenCalledExactlyOnceWith(requestId));
    await Promise.resolve();
    expect(pending.retry).not.toHaveBeenCalled();

    finishWiki();
    await consumed;
    expect(fixture.values.startWikiWork).toHaveBeenCalledExactlyOnceWith(recoveredId);
    expect(fixture.values.refreshConsumerPages).not.toHaveBeenCalled();
    expect(pending.retry).toHaveBeenCalledOnce();
    expect(pending.ack).not.toHaveBeenCalled();
    expect(reportWorkshopFailure).toHaveBeenCalledWith(publishError, expect.objectContaining({
      operation: 'consume_registry_publish_request', terminal: false,
    }));
  });

  it('keeps a committed request\'s scope when its refresh is retried', async () => {
    const data = { kind: 'request_committed', requestId } as const;
    const first = message(data);
    const retry = message(data, 2);
    const fixture = bindings();
    fixture.writer.publishRequest.mockResolvedValueOnce(committed(requestId, 'release_published'));
    const refreshError = new Error('consumer page refresh failed');
    fixture.values.refreshConsumerPages.mockRejectedValueOnce(refreshError);

    await consumeRegistryMetadataQueueBatch([first], fixture.values);
    expect(first.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 60 });
    expect(reportWorkshopFailure).toHaveBeenCalledWith(refreshError, expect.objectContaining({
      operation: 'consume_registry_metadata_refresh',
      workItemId: requestId,
      errorProjection: refreshFailure,
    }));

    // The ledger already finalized, so the redelivered request resolves to its own scope.
    fixture.writer.publishRequest.mockResolvedValueOnce({ status: 'unchanged', refreshRequestId: requestId });
    await consumeRegistryMetadataQueueBatch([retry], fixture.values);
    expect(fixture.values.refreshConsumerPages).toHaveBeenLastCalledWith({
      kind: 'requests', requestIds: [requestId],
    });
    expect(retry.ack).toHaveBeenCalledOnce();
  });

  it.each([
    { kind: 'scheduled_reconciliation' },
    { kind: 'redrive', afterRequestId: recoveredId },
  ] as const)(
    'a redelivered $kind that commits nothing keeps every cache', async data => {
      const fixture = bindings();
      const redelivered = message(data, 2);

      await consumeRegistryMetadataQueueBatch([redelivered], fixture.values);
      expect(fixture.values.refreshConsumerPages).not.toHaveBeenCalled();
      expect(redelivered.ack).toHaveBeenCalledOnce();
    },
  );

  it.each(portFailures)('falls back to one full refresh when a late delivery\'s scoped refresh %s', async (_mode, fail) => {
    const fixture = bindings();
    const late = message({ kind: 'request_committed', requestId }, REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT);
    fixture.writer.publishRequest.mockResolvedValueOnce({ status: 'unchanged', refreshRequestId: requestId });
    const refreshError = new Error('consumer page refresh failed');
    fixture.values.refreshConsumerPages.mockImplementationOnce(fail(refreshError));

    await consumeRegistryMetadataQueueBatch([late], fixture.values);
    expect(fixture.values.refreshConsumerPages.mock.calls).toEqual([
      [{ kind: 'requests', requestIds: [requestId] }],
      [],
    ]);
    expect(late.ack).toHaveBeenCalledOnce();
    expect(reportWorkshopFailure).toHaveBeenCalledExactlyOnceWith(refreshError, expect.objectContaining({
      level: 'warning',
      operation: 'consume_registry_metadata_scoped_refresh',
      errorProjection: refreshFailure,
    }));
  });

  it('keeps a late delivery\'s successful scoped refresh scoped', async () => {
    const fixture = bindings();
    const late = message({ kind: 'request_committed', requestId }, REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT);
    fixture.writer.publishRequest.mockResolvedValueOnce({ status: 'unchanged', refreshRequestId: requestId });

    await consumeRegistryMetadataQueueBatch([late], fixture.values);
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith({
      kind: 'requests', requestIds: [requestId],
    });
    expect(late.ack).toHaveBeenCalledOnce();
    expect(reportWorkshopFailure).not.toHaveBeenCalled();
  });

  it('retries a refused scoped refresh before the fallback attempt without widening it', async () => {
    const fixture = bindings();
    const early = message(
      { kind: 'request_committed', requestId },
      REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT - 1,
    );
    fixture.writer.publishRequest.mockResolvedValueOnce({ status: 'unchanged', refreshRequestId: requestId });
    fixture.values.refreshConsumerPages.mockRejectedValueOnce(new Error('consumer page refresh failed'));

    await consumeRegistryMetadataQueueBatch([early], fixture.values);
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith({
      kind: 'requests', requestIds: [requestId],
    });
    expect(early.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 60 });
    expect(early.ack).not.toHaveBeenCalled();
  });

  it('retries when the late full fallback also fails', async () => {
    const fixture = bindings();
    const late = message({ kind: 'request_committed', requestId }, REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT);
    fixture.writer.publishRequest.mockResolvedValueOnce({ status: 'unchanged', refreshRequestId: requestId });
    const fullError = new Error('full consumer page refresh failed');
    fixture.values.refreshConsumerPages
      .mockRejectedValueOnce(new Error('consumer page refresh failed'))
      .mockRejectedValueOnce(fullError);

    await consumeRegistryMetadataQueueBatch([late], fixture.values);
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledTimes(2);
    expect(late.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 60 });
    expect(reportWorkshopFailure).toHaveBeenLastCalledWith(fullError, expect.objectContaining({
      operation: 'consume_registry_metadata_refresh',
      errorProjection: refreshFailure,
    }));
  });

  it('keeps renewal from invalidating content while explicit catalog reconciliation refreshes it', async () => {
    const fixture = bindings();
    fixture.writer.recoverReadySnapshot.mockResolvedValueOnce(committed(recoveredId, 'snapshot_renewal', 'recovered'));
    const scheduled = message({ kind: 'scheduled_reconciliation' });

    await consumeRegistryMetadataQueueBatch([scheduled], fixture.values);
    expect(fixture.maintenance.runScheduledMaintenance).toHaveBeenCalledOnce();
    expect(fixture.values.refreshConsumerPages).not.toHaveBeenCalled();

    const explicit = message({ kind: 'card_manifest_reconciliation' });
    await consumeRegistryMetadataQueueBatch([explicit], fixture.values);
    expect(fixture.maintenance.runCardManifestReconciliation).toHaveBeenCalledOnce();
    expect(fixture.values.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith();
  });

  it('retries malformed messages before loading the writer', async () => {
    const fixture = bindings();
    const malformed = {
      ...message({ kind: 'scheduled_reconciliation' }),
      body: { schemaVersion: 0, data: { kind: 'legacy' } },
    };
    await consumeRegistryMetadataQueueBatch([malformed], fixture.values);
    expect(malformed.retry).toHaveBeenCalledExactlyOnceWith({ delaySeconds: 60 });
    expect(malformed.ack).not.toHaveBeenCalled();
    expect(fixture.values.getWriter).not.toHaveBeenCalled();
  });

  it('reports a malformed message by its own kind and reason with the decoder issues', async () => {
    vi.mocked(reportWorkshopFailure).mockClear();
    const malformed = {
      ...message({ kind: 'scheduled_reconciliation' }),
      body: { schemaVersion: 0, data: { kind: 'legacy' } },
    };

    await consumeRegistryMetadataQueueBatch([malformed], bindings().values);

    expect(reportWorkshopFailure).toHaveBeenCalledOnce();
    const [error, context] = vi.mocked(reportWorkshopFailure).mock.calls[0]!;
    expect(context).toMatchObject({ operation: 'consume_registry_metadata_decode' });
    expect(context).not.toHaveProperty('errorProjection');
    // With no owner projection, the record is named after the error's own tag and reason.
    expect(projectWorkshopError(error)).toEqual({ kind: 'RegistryMetadataQueueMessageRejected', reason: 'message_invalid' });
    expect(error).toMatchObject({ cause: { name: 'ZodError' } });
  });
});
