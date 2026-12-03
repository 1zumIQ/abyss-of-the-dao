import { readFile } from 'node:fs/promises';

import { parse as parseJsonc } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';

import { REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT } from '@daoyuan/registry/server/publication/metadata-queue-consumer';

import { workshopRegistryMetadataQueueNames } from '@/platform/registry-metadata-queue-topology';

import { workshopCleanupQueueNames } from './cleanup-queue-topology';

type QueueConfiguration = Readonly<{
  producers: readonly Readonly<{ binding: string; queue: string }>[];
  consumers: readonly Readonly<{ queue: string; dead_letter_queue?: string; max_retries?: number }>[];
}>;

async function queueConfiguration(environment: 'preview' | 'production'): Promise<QueueConfiguration> {
  const source = parseJsonc(
    await readFile(new URL('../../../../wrangler.jsonc', import.meta.url), 'utf8'),
  ) as { env: Record<string, { queues: QueueConfiguration }> };
  return source.env[environment]!.queues;
}

describe('Workshop Queue topology', () => {
  it.each(['preview', 'production'] as const)(
    'leaves most %s Registry metadata deliveries to the full refresh fallback',
    async (environment) => {
      const { consumers } = await queueConfiguration(environment);
      const consumer = consumers.find(({ queue }) => queue === workshopRegistryMetadataQueueNames[environment]);
      const deliveries = consumer!.max_retries! + 1;
      const scopedOnly = REGISTRY_SCOPED_REFRESH_FALLBACK_ATTEMPT - 1;

      expect(scopedOnly).toBeLessThan(deliveries - scopedOnly);
    },
  );

  it.each(['preview', 'production'] as const)(
    'routes exactly the Queues the %s Worker consumes and produces',
    async (environment) => {
      const { producers, consumers } = await queueConfiguration(environment);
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
