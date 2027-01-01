import { readFile } from 'node:fs/promises';

import { parse as parseJsonc } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';

import {
  REGISTRY_METADATA_QUEUE_MAX_RETRIES,
  REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT,
} from '@daoyuan/registry/server/publication/metadata-queue-consumer';

import { workshopRegistryMetadataQueueNames } from '@/platform/registry-metadata-queue-topology';

import { MAINTENANCE_CRON, RECONCILIATION_CRON } from './cron-topology';
import { WORKSHOP_CLEANUP_QUEUE_MAX_RETRIES, workshopCleanupQueueNames } from './cleanup-queue-topology';

type QueueConfiguration = Readonly<{
  producers: readonly Readonly<{ binding: string; queue: string }>[];
  consumers: readonly Readonly<{ queue: string; dead_letter_queue?: string; max_retries?: number }>[];
}>;

type WorkerConfiguration = Readonly<{
  queues: QueueConfiguration;
  triggers: Readonly<{ crons: readonly string[] }>;
}>;

async function workerConfiguration(environment: 'preview' | 'production'): Promise<WorkerConfiguration> {
  const source = parseJsonc(
    await readFile(new URL('../../../../wrangler.jsonc', import.meta.url), 'utf8'),
  ) as { env: Record<string, WorkerConfiguration> };
  return source.env[environment]!;
}

describe('Workshop Queue topology', () => {
  it('leaves most Registry metadata deliveries to the full refresh fallback', () => {
    const deliveries = REGISTRY_METADATA_QUEUE_MAX_RETRIES + 1;
    const scopedOnly = REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT - 1;

    expect(scopedOnly).toBeLessThan(deliveries - scopedOnly);
  });

  it.each(['preview', 'production'] as const)(
    'gives the %s consumers the delivery limits their failure reports count to',
    async (environment) => {
      const { consumers } = (await workerConfiguration(environment)).queues;
      const names = workshopCleanupQueueNames[environment];
      const topics = Object.keys(names) as (keyof typeof names)[];

      expect(Object.fromEntries(consumers.map(({ queue, max_retries }) => [queue, max_retries]))).toEqual({
        ...Object.fromEntries(topics.map((topic) => [names[topic], WORKSHOP_CLEANUP_QUEUE_MAX_RETRIES[topic]])),
        [workshopRegistryMetadataQueueNames[environment]]: REGISTRY_METADATA_QUEUE_MAX_RETRIES,
      });
    },
  );

  it.each(['preview', 'production'] as const)(
    'routes exactly the Queues the %s Worker consumes and produces',
    async (environment) => {
      const { producers, consumers } = (await workerConfiguration(environment)).queues;
      const routed = [
        ...Object.values(workshopCleanupQueueNames[environment]),
        workshopRegistryMetadataQueueNames[environment],
      ].sort();

      expect(consumers.map(({ queue }) => queue).sort()).toEqual(routed);
      expect(producers.map(({ queue }) => queue).sort()).toEqual(routed);
      for (const consumer of consumers) {
        expect(consumer.dead_letter_queue, consumer.queue).toBe(`${consumer.queue}-dlq`);
      }
    },
  );
});

describe('Workshop Cron topology', () => {
  it.each(['preview', 'production'] as const)('triggers exactly the passes the %s Worker runs', async (environment) => {
    const { triggers } = await workerConfiguration(environment);
    expect([...triggers.crons].sort()).toEqual([RECONCILIATION_CRON[environment], MAINTENANCE_CRON].sort());
  });
});
