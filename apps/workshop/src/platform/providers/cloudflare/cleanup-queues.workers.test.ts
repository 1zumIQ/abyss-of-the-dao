import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopCleanupOutboxTopic } from '@daoyuan/database/workshop/cleanup-outbox/messages';

import { sendWorkshopCleanupQueueMessage } from './cleanup-queues';

const queueMetrics = Object.freeze({
  backlogBytes: 0,
  backlogCount: 0,
});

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
  delete (env as Partial<CloudflareEnv>).WORKSHOP_ASSET_EXPIRY_QUEUE;
  delete (env as Partial<CloudflareEnv>).WORKSHOP_ASSET_GC_QUEUE;
  delete (env as Partial<CloudflareEnv>).WORKSHOP_PUBLICATION_CLEANUP_QUEUE;
  delete (env as Partial<CloudflareEnv>).WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_QUEUE;
});

describe('deployed Cloudflare cleanup Queue transport', () => {
  it.each<readonly [
    WorkshopCleanupOutboxTopic,
    keyof Pick<
      CloudflareEnv,
      | 'WORKSHOP_ASSET_EXPIRY_QUEUE'
      | 'WORKSHOP_ASSET_GC_QUEUE'
      | 'WORKSHOP_PUBLICATION_CLEANUP_QUEUE'
      | 'WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_QUEUE'
    >,
  ]>([
    ['asset_expiry', 'WORKSHOP_ASSET_EXPIRY_QUEUE'],
    ['asset_gc', 'WORKSHOP_ASSET_GC_QUEUE'],
    ['publication_cleanup', 'WORKSHOP_PUBLICATION_CLEANUP_QUEUE'],
    ['script_review_report_cleanup', 'WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_QUEUE'],
  ])('publishes %s through its native binding', async (topic, binding) => {
    const send = vi.fn<Queue<unknown>['send']>().mockResolvedValue({
      metadata: { metrics: queueMetrics },
    });
    Object.assign(env, { [binding]: queueBinding(send) });

    await sendWorkshopCleanupQueueMessage(
      topic,
      { schemaVersion: 1 },
      { delaySeconds: 30 },
    );

    expect(send).toHaveBeenCalledWith(
      { schemaVersion: 1 },
      { delaySeconds: 30 },
    );
  });
});
