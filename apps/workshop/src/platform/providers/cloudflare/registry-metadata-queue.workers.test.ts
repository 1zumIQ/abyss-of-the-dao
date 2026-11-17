import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registryMetadataQueueMessageCodec } from '@daoyuan/registry/domain/metadata-queue-message';

import { sendWorkshopRegistryMetadataQueueMessage } from './registry-metadata-queue';

const queueMetrics = Object.freeze({ backlogBytes: 0, backlogCount: 0 });

function queueBinding(send: Queue<unknown>['send']): Queue<unknown> {
  return {
    metrics: vi.fn().mockResolvedValue(queueMetrics),
    send,
    sendBatch: vi.fn().mockResolvedValue({
      metadata: { metrics: queueMetrics },
    }),
  };
}

afterEach(() => {
  delete (env as Partial<CloudflareEnv>).WORKSHOP_REGISTRY_METADATA_QUEUE;
});

describe('deployed Cloudflare Registry metadata Queue transport', () => {
  it('publishes the current envelope through the single native binding', async () => {
    const send = vi.fn<Queue<unknown>['send']>().mockResolvedValue({
      metadata: { metrics: queueMetrics },
    });
    Object.assign(env, {
      WORKSHOP_REGISTRY_METADATA_QUEUE: queueBinding(send),
    });
    const message = registryMetadataQueueMessageCodec.encode({
      kind: 'card_manifest_reconciliation',
    });

    await sendWorkshopRegistryMetadataQueueMessage(
      message,
      { delaySeconds: 30 },
    );

    expect(send).toHaveBeenCalledExactlyOnceWith(
      message,
      { delaySeconds: 30 },
    );
  });

  it('fails closed when the Queue binding is absent', async () => {
    await expect(sendWorkshopRegistryMetadataQueueMessage(
      registryMetadataQueueMessageCodec.encode({ kind: 'scheduled_reconciliation' }),
    )).rejects.toThrow(
      'Workshop Registry metadata Queue binding is unavailable',
    );
  });
});
