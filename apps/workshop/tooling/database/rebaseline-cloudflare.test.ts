import { describe, expect, it } from 'vitest';

import {
  assertWorkshopRebaselineCloudflareRetainedInventory,
  decodeWorkshopRebaselineCloudflareContract,
  deleteWorkshopRebaselineCloudflareBucketObjects,
  deleteWorkshopRebaselineLegacyRawObjectsAndVerifyAbsent,
  probeWorkshopRebaselineCloudflareBucketWrite,
  readWorkshopRebaselineCloudflareBucketInventory,
  readWorkshopRebaselineCloudflareQueueEvidence,
  workshopRebaselineCloudflareRetainedInventoryIsExact,
  type WorkshopRebaselineCloudflareContract,
} from './rebaseline-cloudflare';
import type { WorkshopRebaselineTarget } from './rebaseline-contract';
import { WorkshopRebaselineError } from './rebaseline-errors';

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

const queueFixtureLanes: readonly Readonly<{
  binding: string;
  suffix: string;
  maxBatchSize: number;
  maxBatchTimeout: number;
  maxRetries: number;
  maxConcurrency: number;
}>[] = [
  {
    binding: 'WORKSHOP_ASSET_EXPIRY_QUEUE',
    suffix: 'asset-expiry',
    maxBatchSize: 20,
    maxBatchTimeout: 5,
    maxRetries: 32,
    maxConcurrency: 2,
  },
  {
    binding: 'WORKSHOP_ASSET_GC_QUEUE',
    suffix: 'asset-gc',
    maxBatchSize: 20,
    maxBatchTimeout: 5,
    maxRetries: 32,
    maxConcurrency: 4,
  },
  {
    binding: 'WORKSHOP_PUBLICATION_CLEANUP_QUEUE',
    suffix: 'publication-cleanup',
    maxBatchSize: 2,
    maxBatchTimeout: 5,
    maxRetries: 100,
    maxConcurrency: 2,
  },
  {
    binding: 'WORKSHOP_REGISTRY_METADATA_QUEUE',
    suffix: 'registry-metadata',
    maxBatchSize: 1,
    maxBatchTimeout: 5,
    maxRetries: 32,
    maxConcurrency: 1,
  },
];

function rebaselineTarget(
  environment: 'preview' | 'production',
): WorkshopRebaselineTarget {
  const preview = environment === 'preview';
  return Object.freeze({
    environment,
    platform: 'cloudflare',
    neonProjectId: preview
      ? 'polished-frog-76125629'
      : 'dawn-butterfly-89126363',
    databaseName: 'neondb',
    cloudflare: Object.freeze({
      workerName: preview ? 'daoyuan-workshop-preview' : 'daoyuan-workshop',
      publicBucketName: preview
        ? 'daoyuan-workshop-preview-public'
        : 'daoyuan-workshop-public',
      privateBucketName: preview
        ? 'daoyuan-workshop-preview-private'
        : 'daoyuan-workshop-private',
      hyperdriveId: preview ? 'a'.repeat(32) : 'b'.repeat(32),
      validationWorkflowName: preview
        ? 'daoyuan-workshop-preview-validation'
        : 'daoyuan-workshop-validation',
      publicationWorkflowName: preview
        ? 'daoyuan-workshop-preview-publication'
        : 'daoyuan-workshop-publication',
    }),
  });
}

function deployedEnvironmentFixture(environment: 'preview' | 'production') {
  const target = rebaselineTarget(environment);
  const prefix = target.cloudflare.workerName;
  return {
    name: prefix,
    hyperdrive: [{
      binding: 'WORKSHOP_DATABASE',
      id: target.cloudflare.hyperdriveId,
    }],
    r2_buckets: [
      {
        binding: 'WORKSHOP_PUBLIC_OBJECTS',
        bucket_name: target.cloudflare.publicBucketName,
      },
      {
        binding: 'WORKSHOP_PRIVATE_OBJECTS',
        bucket_name: target.cloudflare.privateBucketName,
      },
    ],
    queues: {
      producers: queueFixtureLanes.map((lane) => ({
        binding: lane.binding,
        queue: `${prefix}-${lane.suffix}`,
      })),
      consumers: queueFixtureLanes.map((lane) => ({
        queue: `${prefix}-${lane.suffix}`,
        dead_letter_queue: `${prefix}-${lane.suffix}-dlq`,
        max_batch_size: lane.maxBatchSize,
        max_batch_timeout: lane.maxBatchTimeout,
        max_retries: lane.maxRetries,
        max_concurrency: lane.maxConcurrency,
      })),
    },
    workflows: [
      {
        binding: 'WORKSHOP_VALIDATION_WORKFLOW',
        name: target.cloudflare.validationWorkflowName,
        class_name: 'WorkshopValidationWorkflow',
      },
      {
        binding: 'WORKSHOP_PUBLICATION_WORKFLOW',
        name: target.cloudflare.publicationWorkflowName,
        class_name: 'WorkshopReleasePublicationWorkflow',
      },
    ],
    triggers: { crons: ['10 */2 * * *'] },
    vars: {
      DAOYUAN_ENVIRONMENT: environment,
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    },
  };
}

function wranglerFixture() {
  const preview = deployedEnvironmentFixture('preview');
  return {
    name: 'daoyuan-workshop-local',
    vars: {
      DAOYUAN_ENVIRONMENT: 'development',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    },
    env: {
      preview,
      production: deployedEnvironmentFixture('production'),
    },
  };
}

type QueueConsumerFixture = {
  id: string;
  queueName: string;
  workerName: string;
  deadLetterQueueName: string;
  batchSize: number;
  maxBatchTimeoutMilliseconds: number;
  maxRetries: number;
  maxConcurrency: number;
};

type QueueResourceFixture = {
  id: string;
  name: string;
  messageRetentionPeriodSeconds: number;
  consumers: QueueConsumerFixture[];
};

function queueResourceFixtures(
  contract: WorkshopRebaselineCloudflareContract,
): QueueResourceFixture[] {
  let resourceIndex = 1;
  return contract.queues.flatMap((queue) => {
    const mainId = (resourceIndex++).toString(16).padStart(32, '0');
    const deadLetterId = (resourceIndex++).toString(16).padStart(32, '0');
    return [
      {
        id: mainId,
        name: queue.queueName,
        messageRetentionPeriodSeconds: queue.messageRetentionPeriodSeconds,
        consumers: [{
          id: (resourceIndex + 100).toString(16).padStart(32, '0'),
          queueName: queue.queueName,
          workerName: contract.workerName,
          deadLetterQueueName: queue.deadLetterQueueName,
          batchSize: queue.consumer.maxBatchSize,
          maxBatchTimeoutMilliseconds:
            queue.consumer.maxBatchTimeoutSeconds * 1_000,
          maxRetries: queue.consumer.maxRetries,
          maxConcurrency: queue.consumer.maxConcurrency,
        }],
      },
      {
        id: deadLetterId,
        name: queue.deadLetterQueueName,
        messageRetentionPeriodSeconds: queue.messageRetentionPeriodSeconds,
        consumers: [],
      },
    ];
  });
}

function queueApiFetch(
  resources: readonly QueueResourceFixture[],
  unsupportedConsumerQueueName?: string,
  inventoryTotalPages = 1,
  workerNameField: 'script' | 'script_name' = 'script',
) {
  return async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const queueMarker = '/queues';
    const markerIndex = url.pathname.indexOf(queueMarker);
    const queuePath = url.pathname.slice(markerIndex + queueMarker.length);
    if (queuePath === '') {
      return jsonResponse({
        success: true,
        result: resources.map((resource) => ({
          queue_id: resource.id,
          queue_name: resource.name,
        })),
        result_info: {
          count: resources.length,
          page: 1,
          per_page: 100,
          total_count: resources.length + inventoryTotalPages - 1,
          total_pages: inventoryTotalPages,
        },
      });
    }
    const [resourceId, child] = queuePath.slice(1).split('/');
    const resource = resources.find(({ id }) => id === resourceId);
    if (resource === undefined) {
      return new Response('{}', { status: 404 });
    }
    if (child === 'consumers') {
      const consumers = resource.name === unsupportedConsumerQueueName
        ? [{
            consumer_id: 'f'.repeat(32),
            queue_name: resource.name,
            type: 'http_pull',
          }]
        : resource.consumers.map((consumer) => ({
            consumer_id: consumer.id,
            dead_letter_queue: consumer.deadLetterQueueName,
            queue_name: consumer.queueName,
            [workerNameField]: consumer.workerName,
            settings: {
              batch_size: consumer.batchSize,
              max_concurrency: consumer.maxConcurrency,
              max_retries: consumer.maxRetries,
              max_wait_time_ms: consumer.maxBatchTimeoutMilliseconds,
            },
            type: 'worker',
          }));
      return jsonResponse({ success: true, result: consumers });
    }
    return jsonResponse({
      success: true,
      result: {
        queue_id: resource.id,
        queue_name: resource.name,
        consumers_total_count: resource.consumers.length,
        settings: {
          message_retention_period:
            resource.messageRetentionPeriodSeconds,
        },
      },
    });
  };
}

describe('Workshop rebaseline Cloudflare Queue contract', () => {
  it('decodes exact Development, Preview, and Production Queue topology', () => {
    const fixture = wranglerFixture();
    const preview = decodeWorkshopRebaselineCloudflareContract(
      fixture,
      rebaselineTarget('preview'),
    );
    const production = decodeWorkshopRebaselineCloudflareContract(
      fixture,
      rebaselineTarget('production'),
    );

    expect(preview.development.queueTargets).toHaveLength(4);
    expect(preview.development.queueTargets).toEqual(
      preview.queues.map((queue) => ({
        bindingName: queue.bindingName,
        queueName: queue.queueName,
      })),
    );
    expect(preview.development.transport).toBe('cloudflare_queue_http_api');
    expect(preview.queues).toHaveLength(4);
    expect(preview.queues.map((queue) => [
      queue.queueName,
      queue.deadLetterQueueName,
    ])).toEqual([
      [
        'daoyuan-workshop-preview-asset-expiry',
        'daoyuan-workshop-preview-asset-expiry-dlq',
      ],
      [
        'daoyuan-workshop-preview-asset-gc',
        'daoyuan-workshop-preview-asset-gc-dlq',
      ],
      [
        'daoyuan-workshop-preview-publication-cleanup',
        'daoyuan-workshop-preview-publication-cleanup-dlq',
      ],
      [
        'daoyuan-workshop-preview-registry-metadata',
        'daoyuan-workshop-preview-registry-metadata-dlq',
      ],
    ]);
    expect(preview.counterpart.queues).toEqual(production.queues);
    expect(production.counterpart.queues).toEqual(preview.queues);
    expect(production.development.queueTargets).toEqual(
      preview.development.queueTargets,
    );
  });

  it('rejects Development Queue bindings that Wrangler cannot proxy remotely', () => {
    const withDevelopmentQueues = {
      ...wranglerFixture(),
      queues: {
        producers: deployedEnvironmentFixture('preview').queues.producers.map(
          (producer) => ({ ...producer, remote: true }),
        ),
      },
    };
    expect(() => decodeWorkshopRebaselineCloudflareContract(
      withDevelopmentQueues,
      rebaselineTarget('preview'),
    )).toThrow();
  });

  it.each(['preview', 'production'] as const)(
    'rejects mismatched %s named-environment consumer policy',
    (environment) => {
      const fixture = wranglerFixture();
      fixture.env[environment].queues.consumers[0]!.max_retries = 31;

      expect(() => decodeWorkshopRebaselineCloudflareContract(
        fixture,
        rebaselineTarget('preview'),
      )).toThrow();
    },
  );
});

describe('Workshop rebaseline Cloudflare Queue provider readback', () => {
  const contract = decodeWorkshopRebaselineCloudflareContract(
    wranglerFixture(),
    rebaselineTarget('preview'),
  );

  it('proves six retained resources and three exact Worker consumers', async () => {
    const resources = queueResourceFixtures(contract);
    const evidence = await readWorkshopRebaselineCloudflareQueueEvidence(
      contract,
      { accountId: 'a'.repeat(32), apiToken: 'token' },
      queueApiFetch(resources),
    );

    expect(evidence.readbackExact).toBe(true);
    expect(evidence.environmentIsolated).toBe(true);
    expect(evidence.lanes).toHaveLength(4);
    expect(evidence.lanes.every((lane) => (
      lane.mainQueue.messageRetentionPeriodSeconds === 1_209_600
      && lane.mainQueue.consumerCount === 1
      && lane.deadLetterQueue.messageRetentionPeriodSeconds === 1_209_600
      && lane.deadLetterQueue.consumerCount === 0
      && lane.consumers.length === 1
    ))).toBe(true);
  });

  it('accepts the documented Queue consumer Worker identity field', async () => {
    const resources = queueResourceFixtures(contract);
    const evidence = await readWorkshopRebaselineCloudflareQueueEvidence(
      contract,
      { accountId: 'a'.repeat(32), apiToken: 'token' },
      queueApiFetch(resources, undefined, 1, 'script_name'),
    );

    expect(evidence.readbackExact).toBe(true);
  });

  it.each([
    ['retention', (resources: QueueResourceFixture[]) => {
      resources[0]!.messageRetentionPeriodSeconds = 345_600;
    }],
    ['worker identity', (resources: QueueResourceFixture[]) => {
      resources[0]!.consumers[0]!.workerName = 'another-worker';
    }],
    ['batch policy', (resources: QueueResourceFixture[]) => {
      resources[0]!.consumers[0]!.batchSize = 19;
    }],
    ['DLQ consumer', (resources: QueueResourceFixture[]) => {
      resources[1]!.consumers.push({
        ...resources[0]!.consumers[0]!,
        id: 'e'.repeat(32),
        queueName: resources[1]!.name,
      });
    }],
  ] as const)('fails closed on mismatched %s', async (_label, mutate) => {
    const resources = queueResourceFixtures(contract);
    mutate(resources);

    const evidence = await readWorkshopRebaselineCloudflareQueueEvidence(
      contract,
      { accountId: 'a'.repeat(32), apiToken: 'token' },
      queueApiFetch(resources),
    );

    expect(evidence.readbackExact).toBe(false);
  });

  it('rejects a missing Queue identity', async () => {
    const resources = queueResourceFixtures(contract).slice(1);

    await expect(readWorkshopRebaselineCloudflareQueueEvidence(
      contract,
      { accountId: 'a'.repeat(32), apiToken: 'token' },
      queueApiFetch(resources),
    )).rejects.toThrow();
  });

  it('rejects a truncated Queue inventory instead of trusting one page', async () => {
    const resources = queueResourceFixtures(contract);

    await expect(readWorkshopRebaselineCloudflareQueueEvidence(
      contract,
      { accountId: 'a'.repeat(32), apiToken: 'token' },
      queueApiFetch(resources, undefined, 2),
    )).rejects.toThrow('Workshop Cloudflare Queue inventory is incomplete');
  });

  it('rejects an unsupported pull consumer instead of projecting it as Worker', async () => {
    const resources = queueResourceFixtures(contract);

    await expect(readWorkshopRebaselineCloudflareQueueEvidence(
      contract,
      { accountId: 'a'.repeat(32), apiToken: 'token' },
      queueApiFetch(resources, resources[0]!.name),
    )).rejects.toThrow();
  });
});

describe('Workshop rebaseline Cloudflare R2 inventory', () => {
  it('accepts a complete single-page response without result_info', async () => {
    const inventory = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async () => jsonResponse({
        success: true,
        result: [{ key: 'packages/a', size: 3 }],
      }),
    );

    expect(inventory).toMatchObject({
      objectCount: 1,
      totalBytes: 3,
      objects: [{ key: 'packages/a', size: 3 }],
    });
  });

  it('follows every cursor and returns a stable sorted inventory', async () => {
    const observedUrls: string[] = [];
    const inventory = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async (input) => {
        const url = new URL(input.toString());
        observedUrls.push(url.toString());
        if (url.searchParams.get('cursor') === null) {
          return jsonResponse({
            success: true,
            result: [{ key: 'packages/z', size: 7 }],
            result_info: { is_truncated: true, cursor: 'next-page' },
          });
        }
        return jsonResponse({
          success: true,
          result: [
            { key: 'packages/b', size: 5 },
            { key: 'packages/a', size: 3 },
          ],
          result_info: { is_truncated: false },
        });
      },
    );

    expect(observedUrls).toEqual([
      expect.stringContaining('per_page=1000'),
      expect.stringContaining('cursor=next-page'),
    ]);
    expect(inventory).toEqual({
      name: 'daoyuan-workshop-preview-public',
      objectCount: 3,
      totalBytes: 15,
      inventorySha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
      objects: [
        { key: 'packages/a', size: 3 },
        { key: 'packages/b', size: 5 },
        { key: 'packages/z', size: 7 },
      ],
    });
  });

  it('rejects duplicate keys across pages instead of authorizing ambiguity', async () => {
    await expect(readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-private',
      async (input) => {
        const cursor = new URL(input.toString()).searchParams.get('cursor');
        return jsonResponse({
          success: true,
          result: [{ key: 'quarantine/item', size: 1 }],
          result_info: cursor === null
            ? { is_truncated: true, cursor: 'again' }
            : { is_truncated: false },
        });
      },
    )).rejects.toThrow(
      'Workshop Cloudflare R2 inventory contains a duplicate key',
    );
  });

  it('reports provider HTTP failures without exposing the response body', async () => {
    const failure = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async () => new Response(JSON.stringify({ secret: 'do-not-expose' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      }),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'CLOUDFLARE_PROVIDER_HTTP_FAILED',
      stage: 'CLOUDFLARE_PROVIDER_REQUEST_FAILED',
      causeCodes: ['CLOUDFLARE_HTTP_503'],
    });
    expect(String(failure)).not.toContain('do-not-expose');
  });

  it('retains malformed provider JSON as a native cause', async () => {
    const parseError = await readWorkshopRebaselineCloudflareBucketInventory(
      'a'.repeat(32),
      'token',
      'daoyuan-workshop-preview-public',
      async () => new Response('{', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ).catch((error: unknown) => error);

    expect(parseError).toBeInstanceOf(WorkshopRebaselineError);
    expect(parseError).toMatchObject({
      code: 'CLOUDFLARE_RESPONSE_JSON_INVALID',
      stage: 'CLOUDFLARE_PROVIDER_REQUEST_FAILED',
      causeCodes: ['CLOUDFLARE_HTTP_200'],
      cause: expect.any(SyntaxError),
    });
  });

  it('deletes only the enumerated keys and preserves literal path separators', async () => {
    const requests: readonly Request[] = [];
    const observed: Request[] = requests as Request[];
    const key = 'workshop-static/registry/v1/indexes/empty index.json';
    const result = await deleteWorkshopRebaselineCloudflareBucketObjects({
      accountId: 'a'.repeat(32),
      apiToken: 'token',
      inventory: {
        name: 'daoyuan-workshop-preview-public',
        objectCount: 1,
        totalBytes: 3,
        inventorySha256: 'b'.repeat(64),
        objects: [{ key, size: 3 }],
      },
    }, async (input, init) => {
      const request = new Request(input, init);
      observed.push(request);
      return jsonResponse({ success: true, result: { key } });
    });

    expect(result).toEqual({ deletedObjectCount: 1 });
    expect(observed).toHaveLength(1);
    expect(observed[0]?.method).toBe('DELETE');
    expect(observed[0]?.url).toContain(
      '/objects/workshop-static/registry/v1/indexes/empty%20index.json',
    );
  });

  it('deletes each exact Raw key and accepts only a signed HEAD 404', async () => {
    const methods: string[] = [];
    const key = 'quarantine/01890d57-02d8-7cc1-98a1-123456789abc/source';
    const result = await deleteWorkshopRebaselineLegacyRawObjectsAndVerifyAbsent({
      accountId: 'a'.repeat(32),
      apiToken: 'token',
      accessKeyId: 'access-key',
      secretAccessKey: 'secret-key',
      bucketName: 'daoyuan-workshop-preview-private',
      objectKeys: [key],
    }, async (input, init) => {
      const request = new Request(input, init);
      methods.push(request.method);
      if (request.method === 'HEAD') {
        expect(request.url).toContain(`/${key}`);
        expect(request.headers.get('authorization')).toContain('AWS4-HMAC-SHA256');
        return new Response(null, { status: 404 });
      }
      return jsonResponse({ success: true, result: { key } });
    });

    expect(result).toEqual({ deletedObjectCount: 1 });
    expect(methods).toEqual(['DELETE', 'HEAD']);
  });

  it('accepts an already absent Raw key only after a signed HEAD 404', async () => {
    const methods: string[] = [];
    const key = 'quarantine/01890d57-02d8-7cc1-98a1-123456789abc/source';
    const result = await deleteWorkshopRebaselineLegacyRawObjectsAndVerifyAbsent({
      accountId: 'a'.repeat(32),
      apiToken: 'token',
      accessKeyId: 'access-key',
      secretAccessKey: 'secret-key',
      bucketName: 'daoyuan-workshop-preview-private',
      objectKeys: [key],
    }, async (input, init) => {
      const request = new Request(input, init);
      methods.push(request.method);
      if (request.method === 'HEAD') {
        return new Response(null, { status: 404 });
      }
      return jsonResponse({
        success: false,
        result: null,
        errors: [{ code: 10_007, message: 'NoSuchKey' }],
      });
    });

    expect(result).toEqual({ deletedObjectCount: 0 });
    expect(methods).toEqual(['DELETE', 'HEAD']);
  });

  it('rejects migration evidence while a deleted Raw key still answers HEAD', async () => {
    const key = 'quarantine/01890d57-02d8-7cc1-98a1-123456789abc/source';
    await expect(deleteWorkshopRebaselineLegacyRawObjectsAndVerifyAbsent({
      accountId: 'a'.repeat(32),
      apiToken: 'token',
      accessKeyId: 'access-key',
      secretAccessKey: 'secret-key',
      bucketName: 'daoyuan-workshop-preview-private',
      objectKeys: [key],
    }, async (input, init) => {
      const request = new Request(input, init);
      return request.method === 'HEAD'
        ? new Response(null, { status: 200 })
        : jsonResponse({ success: true, result: { key } });
    })).rejects.toMatchObject({
      code: 'CLOUDFLARE_R2_OBJECT_ABSENCE_UNVERIFIED',
    });
  });

  it('proves every non-Raw key and size survives exact deletion', () => {
    const initial = {
      name: 'daoyuan-workshop-preview-private',
      objectCount: 3,
      totalBytes: 18,
      inventorySha256: 'a'.repeat(64),
      objects: [
        { key: 'packages/retained', size: 10 },
        { key: 'quarantine/first/source', size: 3 },
        { key: 'quarantine/second/source', size: 5 },
      ],
    } as const;
    const removedKeys = new Set([
      'quarantine/first/source',
      'quarantine/second/source',
    ]);

    const exact = {
      initial,
      current: {
        name: initial.name,
        objectCount: 1,
        totalBytes: 10,
        inventorySha256: 'b'.repeat(64),
        objects: [{ key: 'packages/retained', size: 10 }],
      },
      removedKeys,
    } as const;
    expect(workshopRebaselineCloudflareRetainedInventoryIsExact(exact))
      .toBe(true);
    expect(() => assertWorkshopRebaselineCloudflareRetainedInventory(exact))
      .not.toThrow();
    expect(() => assertWorkshopRebaselineCloudflareRetainedInventory({
      initial,
      current: {
        name: initial.name,
        objectCount: 0,
        totalBytes: 0,
        inventorySha256: 'c'.repeat(64),
        objects: [],
      },
      removedKeys,
    })).toThrow('Workshop Cloudflare R2 retained inventory changed');
    expect(() => assertWorkshopRebaselineCloudflareRetainedInventory({
      initial,
      current: {
        name: initial.name,
        objectCount: 1,
        totalBytes: 9,
        inventorySha256: 'd'.repeat(64),
        objects: [{ key: 'packages/retained', size: 9 }],
      },
      removedKeys,
    })).toThrow('Workshop Cloudflare R2 retained inventory changed');
  });

  it('rejects ambiguous dot-segment object keys before deletion', async () => {
    await expect(deleteWorkshopRebaselineCloudflareBucketObjects({
      accountId: 'a'.repeat(32),
      apiToken: 'token',
      inventory: {
        name: 'daoyuan-workshop-preview-public',
        objectCount: 1,
        totalBytes: 1,
        inventorySha256: 'b'.repeat(64),
        objects: [{ key: 'indexes/../unexpected', size: 1 }],
      },
    }, async () => jsonResponse({ success: true, result: {} })))
      .rejects.toThrow('Workshop Cloudflare R2 object key is unsafe');
  });

  it('proves write permission with an observed upload and exact cleanup', async () => {
    const objects = new Map<string, number>([['existing/object', 7]]);
    const methods: string[] = [];
    await probeWorkshopRebaselineCloudflareBucketWrite({
      accountId: 'a'.repeat(32),
      apiToken: 'token',
      bucketName: 'daoyuan-workshop-preview-private',
      objectKey: 'workshop-rebaseline/probes/operation.bin',
      byteLength: 32,
    }, async (input, init) => {
      const request = new Request(input, init);
      methods.push(request.method);
      const marker = '/objects/';
      const markerIndex = new URL(request.url).pathname.indexOf(marker);
      if (markerIndex === -1) {
        return jsonResponse({
          success: true,
          result: [...objects].map(([key, size]) => ({ key, size })),
        });
      }
      const key = decodeURIComponent(
        new URL(request.url).pathname.slice(markerIndex + marker.length),
      );
      if (request.method === 'PUT') {
        const size = (await request.arrayBuffer()).byteLength;
        objects.set(key, size);
        return jsonResponse({
          success: true,
          result: { key, size: String(size) },
        });
      }
      objects.delete(key);
      return jsonResponse({ success: true, result: { key } });
    });

    expect(methods).toEqual(['GET', 'PUT', 'GET', 'DELETE', 'GET']);
    expect([...objects]).toEqual([['existing/object', 7]]);
  });
});
