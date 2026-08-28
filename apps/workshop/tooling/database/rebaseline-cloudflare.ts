import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { parse as parseJsonc } from 'jsonc-parser';
import { AwsClient } from 'aws4fetch';
import { z } from 'zod';

import {
  counterpartEnvironment,
  type WorkshopRebaselineTarget,
} from './rebaseline-contract';
import {
  workshopCloudflareDatabaseCompatibilityTag,
} from './deployment-compatibility';
import {
  WorkshopRebaselineError,
  wrapWorkshopRebaselineError,
} from './rebaseline-errors';

const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const apiTokenSchema = z.string().min(1).max(65_536).refine(
  (value) => !value.includes('\0'),
);
const r2CredentialSchema = z.string().min(1).max(65_536).refine(
  (value) => !value.includes('\0'),
);
const identifierSchema = z.string().regex(/^[A-Za-z0-9_-]+$/u);
const uuidSchema = z.uuid();
const nonnegativeIntegerSchema = z.number().int().nonnegative().safe();
const r2ObjectSchema = z.looseObject({
  key: z.string().min(1).max(1_024),
  size: nonnegativeIntegerSchema,
});
const r2ObjectListSchema = z.looseObject({
  success: z.literal(true),
  result: z.array(r2ObjectSchema),
  result_info: z.looseObject({
    cursor: z.string().min(1).max(16_384).optional(),
    is_truncated: z.boolean().optional(),
  }).optional(),
});
const r2ObjectDeleteSuccessSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    key: z.string().min(1).max(1_024).optional(),
  }),
});
const r2ObjectDeleteMissingSchema = z.looseObject({
  success: z.literal(false),
  result: z.null(),
  errors: z.array(z.looseObject({
    code: z.literal(10_007),
  })).min(1),
});
const r2ObjectDeleteSchema = z.union([
  r2ObjectDeleteSuccessSchema,
  r2ObjectDeleteMissingSchema,
]);
const r2ObjectUploadSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    key: z.string().min(1).max(1_024).optional(),
    size: z.string().regex(/^(0|[1-9][0-9]*)$/u).optional(),
  }),
});
const accountSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    id: accountIdSchema,
    name: z.string().min(1).max(100),
    type: z.enum(['standard', 'enterprise']),
  }),
});
const bucketSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    name: z.string().min(3).max(64),
  }),
});
const deploymentSchema = z.looseObject({
  id: uuidSchema,
  created_on: z.iso.datetime(),
  source: z.string().min(1).max(128),
  strategy: z.literal('percentage'),
  versions: z.array(z.looseObject({
    percentage: z.number().positive().max(100),
    version_id: uuidSchema,
  })).min(1).max(2),
});
const deploymentListSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    deployments: z.array(deploymentSchema).min(1),
  }),
});
const workerVersionSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    id: uuidSchema,
    annotations: z.looseObject({
      'workers/tag': z.string().min(1).max(128).optional(),
    }).optional(),
  }),
});
const workerSettingsSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    bindings: z.array(z.looseObject({
      name: z.string().min(1).max(255),
      type: z.string().min(1).max(64),
      bucket_name: z.string().min(3).max(64).optional(),
      id: z.string().min(1).max(255).optional(),
      queue_name: z.string().min(1).max(63).optional(),
    })),
  }),
});
const hyperdriveSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    id: z.string().regex(/^[a-f0-9]{32}$/u),
    name: z.string().min(1).max(255),
    origin: z.looseObject({
      database: identifierSchema,
      host: z.string().min(1).max(255),
      port: z.number().int().positive().max(65_535),
      scheme: z.enum(['postgres', 'postgresql']),
      user: identifierSchema,
    }),
  }),
});
const workflowInstancesSchema = z.looseObject({
  complete: nonnegativeIntegerSchema.optional().default(0),
  errored: nonnegativeIntegerSchema.optional().default(0),
  paused: nonnegativeIntegerSchema.optional().default(0),
  queued: nonnegativeIntegerSchema.optional().default(0),
  rollingBack: nonnegativeIntegerSchema.optional().default(0),
  running: nonnegativeIntegerSchema.optional().default(0),
  terminated: nonnegativeIntegerSchema.optional().default(0),
  waiting: nonnegativeIntegerSchema.optional().default(0),
  waitingForPause: nonnegativeIntegerSchema.optional().default(0),
});
const workflowSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    id: uuidSchema,
    name: z.string().min(1).max(64),
    class_name: z.string().min(1).max(255),
    script_name: z.string().min(1).max(255),
    instances: workflowInstancesSchema,
  }),
});
const schedulesSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    schedules: z.array(z.looseObject({
      cron: z.string().min(1).max(256),
    })),
  }),
});

const workshopQueueMessageRetentionPeriodSeconds = 1_209_600 as const;
const workshopWorkerNames = Object.freeze({
  preview: 'daoyuan-workshop-preview',
  production: 'daoyuan-workshop',
});
const workshopQueueLanes = Object.freeze([
  Object.freeze({
    bindingName: 'WORKSHOP_ASSET_EXPIRY_QUEUE',
    nameSuffix: 'asset-expiry',
    maxBatchSize: 20,
    maxBatchTimeoutSeconds: 5,
    maxRetries: 32,
    maxConcurrency: 2,
  }),
  Object.freeze({
    bindingName: 'WORKSHOP_ASSET_GC_QUEUE',
    nameSuffix: 'asset-gc',
    maxBatchSize: 20,
    maxBatchTimeoutSeconds: 5,
    maxRetries: 32,
    maxConcurrency: 4,
  }),
  Object.freeze({
    bindingName: 'WORKSHOP_PUBLICATION_CLEANUP_QUEUE',
    nameSuffix: 'publication-cleanup',
    maxBatchSize: 2,
    maxBatchTimeoutSeconds: 5,
    maxRetries: 100,
    maxConcurrency: 2,
  }),
  Object.freeze({
    bindingName: 'WORKSHOP_REGISTRY_METADATA_QUEUE',
    nameSuffix: 'registry-metadata',
    maxBatchSize: 1,
    maxBatchTimeoutSeconds: 5,
    maxRetries: 32,
    maxConcurrency: 1,
  }),
] as const);

const queueNameSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/u);
const providerQueueNameSchema = z.string()
  .min(1)
  .max(63)
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u);
const queueResourceIdSchema = z.string()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9_-]+$/u);
const queueProducerSchema = z.strictObject({
  binding: z.string().min(1).max(255),
  queue: queueNameSchema,
  remote: z.boolean().optional(),
});
const queueConsumerConfigurationSchema = z.strictObject({
  queue: queueNameSchema,
  type: z.literal('worker').optional(),
  max_batch_size: z.number().int().positive().safe(),
  max_batch_timeout: z.number().int().positive().safe(),
  max_retries: z.number().int().nonnegative().safe(),
  dead_letter_queue: queueNameSchema,
  max_concurrency: z.number().int().positive().safe(),
});
const deployedQueuesSchema = z.strictObject({
  producers: z.array(queueProducerSchema).length(workshopQueueLanes.length),
  consumers: z.array(queueConsumerConfigurationSchema)
    .length(workshopQueueLanes.length),
});

const queueDiscoverySchema = z.looseObject({
  queue_id: queueResourceIdSchema,
  queue_name: providerQueueNameSchema,
});
const queueListSchema = z.looseObject({
  success: z.literal(true),
  result: z.array(queueDiscoverySchema),
  result_info: z.looseObject({
    count: nonnegativeIntegerSchema.optional(),
    page: nonnegativeIntegerSchema.positive().optional(),
    per_page: nonnegativeIntegerSchema.positive().optional(),
    total_count: nonnegativeIntegerSchema.optional(),
    total_pages: nonnegativeIntegerSchema.positive().optional(),
  }).optional(),
});
const queueResourceSchema = z.looseObject({
  queue_id: queueResourceIdSchema,
  queue_name: providerQueueNameSchema,
  consumers_total_count: nonnegativeIntegerSchema,
  settings: z.looseObject({
    message_retention_period: nonnegativeIntegerSchema.positive(),
  }),
});
const queueResourceResponseSchema = z.looseObject({
  success: z.literal(true),
  result: queueResourceSchema,
});
const queueWorkerNameSchema = z.string().min(1).max(255);
const queueWorkerConsumerSchema = z.looseObject({
  consumer_id: queueResourceIdSchema,
  dead_letter_queue: z.union([
    z.literal(''),
    providerQueueNameSchema,
  ]),
  queue_name: providerQueueNameSchema,
  script: queueWorkerNameSchema.optional(),
  script_name: queueWorkerNameSchema.optional(),
  settings: z.looseObject({
    batch_size: nonnegativeIntegerSchema.positive(),
    max_concurrency: nonnegativeIntegerSchema.positive().nullable(),
    max_retries: nonnegativeIntegerSchema,
    max_wait_time_ms: nonnegativeIntegerSchema.positive(),
  }),
  type: z.literal('worker'),
}).superRefine((consumer, context) => {
  if (consumer.script === undefined && consumer.script_name === undefined) {
    context.addIssue({
      code: 'custom',
      message: 'Queue Worker consumer identity is missing',
      path: ['script'],
    });
  }
  if (
    consumer.script !== undefined
    && consumer.script_name !== undefined
    && consumer.script !== consumer.script_name
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Queue Worker consumer identity is ambiguous',
      path: ['script'],
    });
  }
});
const queueConsumerListSchema = z.looseObject({
  success: z.literal(true),
  result: z.array(queueWorkerConsumerSchema),
});

const namedR2BindingSchema = z.object({
  binding: z.string(),
  bucket_name: z.string(),
}).passthrough();
const namedHyperdriveBindingSchema = z.object({
  binding: z.string(),
  id: z.string(),
}).passthrough();
const namedWorkflowBindingSchema = z.object({
  binding: z.string(),
  name: z.string(),
  class_name: z.string(),
}).passthrough();
const wranglerEnvironmentSchema = z.object({
  name: z.string().min(1).max(255),
  hyperdrive: z.array(namedHyperdriveBindingSchema).length(1),
  queues: deployedQueuesSchema,
  r2_buckets: z.array(namedR2BindingSchema).length(2),
  workflows: z.array(namedWorkflowBindingSchema).length(2),
  triggers: z.object({ crons: z.array(z.string()).min(1) }),
  vars: z.object({
    DAOYUAN_ENVIRONMENT: z.enum(['preview', 'production']),
    DAOYUAN_WORKSHOP_ZONE_ENABLED: z.literal('true'),
  }).passthrough(),
}).passthrough();
const wranglerSchema = z.object({
  name: z.string().min(1).max(255),
  queues: z.never().optional(),
  vars: z.object({
    DAOYUAN_ENVIRONMENT: z.literal('development'),
    DAOYUAN_WORKSHOP_ZONE_ENABLED: z.literal('true'),
  }).passthrough(),
  env: z.object({
    preview: wranglerEnvironmentSchema,
    production: wranglerEnvironmentSchema,
  }),
}).passthrough();

export type WorkshopRebaselineCloudflareQueueContract = Readonly<{
  bindingName: string;
  queueName: string;
  deadLetterQueueName: string;
  messageRetentionPeriodSeconds: typeof workshopQueueMessageRetentionPeriodSeconds;
  consumer: Readonly<{
    maxBatchSize: number;
    maxBatchTimeoutSeconds: number;
    maxRetries: number;
    maxConcurrency: number;
  }>;
}>;

export type WorkshopRebaselineCloudflareContract = Readonly<{
  workerName: string;
  publicBucketName: string;
  privateBucketName: string;
  registryPointerKey: 'workshop-static/registry/v1/current.json';
  registryIndexPrefix: 'workshop-static/registry/v1/indexes/';
  hyperdriveId: string;
  validationWorkflowName: string;
  publicationWorkflowName: string;
  deploymentCompatibilityTag: string;
  crons: readonly string[];
  development: Readonly<{
    workerName: string;
    transport: 'cloudflare_queue_http_api';
    queueTargets: readonly Readonly<{
      bindingName: string;
      queueName: string;
    }>[];
  }>;
  queues: readonly WorkshopRebaselineCloudflareQueueContract[];
  counterpart: Readonly<{
    environment: 'preview' | 'production';
    workerName: string;
    bucketNames: readonly string[];
    hyperdriveId: string;
    workflowNames: readonly string[];
    queues: readonly WorkshopRebaselineCloudflareQueueContract[];
  }>;
}>;

export type WorkshopRebaselineCloudflareObject = Readonly<{
  key: string;
  size: number;
}>;

export type WorkshopRebaselineCloudflareBucketInventory = Readonly<{
  name: string;
  objectCount: number;
  totalBytes: number;
  inventorySha256: string;
  objects: readonly WorkshopRebaselineCloudflareObject[];
}>;

export function workshopRebaselineCloudflareRetainedInventoryIsExact(
  input: Readonly<{
    initial: WorkshopRebaselineCloudflareBucketInventory;
    current: WorkshopRebaselineCloudflareBucketInventory;
    removedKeys: ReadonlySet<string>;
  }>,
): boolean {
  const retained = input.initial.objects.filter(
    ({ key }) => !input.removedKeys.has(key),
  );
  return input.initial.name === input.current.name
    && JSON.stringify(retained) === JSON.stringify(input.current.objects);
}

export function assertWorkshopRebaselineCloudflareRetainedInventory(
  input: Parameters<
    typeof workshopRebaselineCloudflareRetainedInventoryIsExact
  >[0],
): void {
  if (!workshopRebaselineCloudflareRetainedInventoryIsExact(input)) {
    throw new Error('Workshop Cloudflare R2 retained inventory changed');
  }
}

export type WorkshopRebaselineCloudflareQueueEvidence = Readonly<{
  readbackExact: boolean;
  environmentIsolated: boolean;
  lanes: readonly Readonly<{
    bindingName: string;
    mainQueue: Readonly<{
      id: string;
      name: string;
      messageRetentionPeriodSeconds: number;
      consumerCount: number;
    }>;
    deadLetterQueue: Readonly<{
      id: string;
      name: string;
      messageRetentionPeriodSeconds: number;
      consumerCount: number;
    }>;
    consumers: readonly Readonly<{
      id: string;
      type: 'worker';
      queueName: string;
      workerName: string;
      deadLetterQueueName: string;
      batchSize: number;
      maxBatchTimeoutMilliseconds: number;
      maxRetries: number;
      maxConcurrency: number | null;
    }>[];
    readbackExact: boolean;
  }>[];
}>;

export type WorkshopRebaselineCloudflareEvidence = Readonly<{
  account: Readonly<{ id: string; type: 'standard' | 'enterprise' }>;
  bindingsMatchContract: boolean;
  buckets: Readonly<{
    public: WorkshopRebaselineCloudflareBucketInventory;
    private: WorkshopRebaselineCloudflareBucketInventory;
  }>;
  hyperdrive: Readonly<{
    id: string;
    name: string;
    endpointId: string;
    databaseName: string;
    roleName: string;
  }>;
  workflows: readonly Readonly<{
    id: string;
    name: string;
    className: string;
    scriptName: string;
    instances: z.output<typeof workflowInstancesSchema>;
    activeInstanceCount: number;
  }>[];
  activeWorkflowCount: number;
  deployment: Readonly<{
    id: string;
    createdOn: string;
    source: string;
    strategy: 'percentage';
    compatible: boolean;
    versions: readonly Readonly<{
      percentage: number;
      versionId: string;
      compatibilityTag: string | null;
    }>[];
  }>;
  queues: WorkshopRebaselineCloudflareQueueEvidence;
  schedules: readonly string[];
  providerReadbackExact: boolean;
}>;

type FetchImplementation = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

function byBinding<T extends Readonly<{ binding: string }>>(
  bindings: readonly T[],
  name: string,
): T {
  const matches = bindings.filter(({ binding }) => binding === name);
  if (matches.length !== 1) {
    throw new Error('Workshop rebaseline Cloudflare configuration is invalid');
  }
  return matches[0]!;
}

function byQueueName<T extends Readonly<{ queue: string }>>(
  queues: readonly T[],
  name: string,
): T {
  const matches = queues.filter(({ queue }) => queue === name);
  if (matches.length !== 1) {
    throw new Error('Workshop rebaseline Cloudflare configuration is invalid');
  }
  return matches[0]!;
}

function queueContractsForEnvironment(
  environmentName: 'preview' | 'production',
  environment: z.output<typeof wranglerEnvironmentSchema>,
): readonly WorkshopRebaselineCloudflareQueueContract[] {
  if (environment.name !== workshopWorkerNames[environmentName]) {
    throw new Error('Workshop rebaseline Cloudflare configuration is invalid');
  }
  return Object.freeze(workshopQueueLanes.map((lane) => {
    const queueName = `${environment.name}-${lane.nameSuffix}`;
    const deadLetterQueueName = `${queueName}-dlq`;
    const producer = byBinding(environment.queues.producers, lane.bindingName);
    const consumer = byQueueName(environment.queues.consumers, queueName);
    if (
      producer.queue !== queueName
      || producer.remote !== undefined
      || consumer.dead_letter_queue !== deadLetterQueueName
      || consumer.max_batch_size !== lane.maxBatchSize
      || consumer.max_batch_timeout !== lane.maxBatchTimeoutSeconds
      || consumer.max_retries !== lane.maxRetries
      || consumer.max_concurrency !== lane.maxConcurrency
    ) {
      throw new Error('Workshop rebaseline Cloudflare configuration is invalid');
    }
    return Object.freeze({
      bindingName: lane.bindingName,
      queueName,
      deadLetterQueueName,
      messageRetentionPeriodSeconds:
        workshopQueueMessageRetentionPeriodSeconds,
      consumer: Object.freeze({
        maxBatchSize: lane.maxBatchSize,
        maxBatchTimeoutSeconds: lane.maxBatchTimeoutSeconds,
        maxRetries: lane.maxRetries,
        maxConcurrency: lane.maxConcurrency,
      }),
    });
  }));
}

function developmentQueueTargets(
  previewQueues: readonly WorkshopRebaselineCloudflareQueueContract[],
): readonly Readonly<{
  bindingName: string;
  queueName: string;
}>[] {
  return Object.freeze(previewQueues.map((queue) => Object.freeze({
    bindingName: queue.bindingName,
    queueName: queue.queueName,
  })));
}

export function decodeWorkshopRebaselineCloudflareContract(
  input: unknown,
  target: WorkshopRebaselineTarget,
): WorkshopRebaselineCloudflareContract {
  const document = wranglerSchema.parse(input);
  const selected = document.env[target.environment];
  const counterpartName = counterpartEnvironment(target.environment);
  const counterpart = document.env[counterpartName];
  const selectedQueues = queueContractsForEnvironment(
    target.environment,
    selected,
  );
  const counterpartQueues = queueContractsForEnvironment(
    counterpartName,
    counterpart,
  );
  const previewQueues = target.environment === 'preview'
    ? selectedQueues
    : counterpartQueues;
  const developmentTargets = developmentQueueTargets(
    previewQueues,
  );
  const selectedQueueNames = selectedQueues.flatMap(
    ({ queueName, deadLetterQueueName }) => [queueName, deadLetterQueueName],
  );
  const counterpartQueueNames = counterpartQueues.flatMap(
    ({ queueName, deadLetterQueueName }) => [queueName, deadLetterQueueName],
  );
  const allQueueNames = [...selectedQueueNames, ...counterpartQueueNames];
  const publicBucket = byBinding(selected.r2_buckets, 'WORKSHOP_PUBLIC_OBJECTS');
  const privateBucket = byBinding(selected.r2_buckets, 'WORKSHOP_PRIVATE_OBJECTS');
  const hyperdrive = byBinding(selected.hyperdrive, 'WORKSHOP_DATABASE');
  const validation = byBinding(
    selected.workflows,
    'WORKSHOP_VALIDATION_WORKFLOW',
  );
  const publication = byBinding(
    selected.workflows,
    'WORKSHOP_PUBLICATION_WORKFLOW',
  );
  const counterpartBucketNames = counterpart.r2_buckets.map(
    ({ bucket_name: name }) => name,
  );
  const counterpartWorkflowNames = counterpart.workflows.map(({ name }) => name);
  const counterpartHyperdrive = byBinding(
    counterpart.hyperdrive,
    'WORKSHOP_DATABASE',
  );
  if (
    selected.vars.DAOYUAN_ENVIRONMENT !== target.environment
    || counterpart.vars.DAOYUAN_ENVIRONMENT !== counterpartName
    || selected.name !== target.cloudflare.workerName
    || selected.name === counterpart.name
    || publicBucket.bucket_name !== target.cloudflare.publicBucketName
    || privateBucket.bucket_name !== target.cloudflare.privateBucketName
    || hyperdrive.id !== target.cloudflare.hyperdriveId
    || validation.name !== target.cloudflare.validationWorkflowName
    || publication.name !== target.cloudflare.publicationWorkflowName
    || counterpartBucketNames.includes(publicBucket.bucket_name)
    || counterpartBucketNames.includes(privateBucket.bucket_name)
    || counterpart.hyperdrive.some(({ id }) => id === hyperdrive.id)
    || counterpartWorkflowNames.includes(validation.name)
    || counterpartWorkflowNames.includes(publication.name)
    || selectedQueueNames.length !== workshopQueueLanes.length * 2
    || counterpartQueueNames.length !== workshopQueueLanes.length * 2
    || new Set(allQueueNames).size !== allQueueNames.length
  ) {
    throw new Error('Workshop rebaseline Cloudflare configuration is not isolated');
  }
  return Object.freeze({
    workerName: selected.name,
    publicBucketName: publicBucket.bucket_name,
    privateBucketName: privateBucket.bucket_name,
    registryPointerKey: 'workshop-static/registry/v1/current.json',
    registryIndexPrefix: 'workshop-static/registry/v1/indexes/',
    hyperdriveId: hyperdrive.id,
    validationWorkflowName: validation.name,
    publicationWorkflowName: publication.name,
    deploymentCompatibilityTag:
      workshopCloudflareDatabaseCompatibilityTag,
    crons: Object.freeze([...selected.triggers.crons].sort()),
    development: Object.freeze({
      workerName: document.name,
      transport: 'cloudflare_queue_http_api' as const,
      queueTargets: developmentTargets,
    }),
    queues: selectedQueues,
    counterpart: Object.freeze({
      environment: counterpartName,
      workerName: counterpart.name,
      bucketNames: Object.freeze([...counterpartBucketNames].sort()),
      hyperdriveId: counterpartHyperdrive.id,
      workflowNames: Object.freeze([...counterpartWorkflowNames].sort()),
      queues: counterpartQueues,
    }),
  });
}

export async function readWorkshopRebaselineCloudflareContract(
  workshopRoot: string,
  target: WorkshopRebaselineTarget,
): Promise<WorkshopRebaselineCloudflareContract> {
  return decodeWorkshopRebaselineCloudflareContract(parseJsonc(await readFile(
    resolve(workshopRoot, 'wrangler.jsonc'),
    'utf8',
  )) as unknown, target);
}

async function cloudflareJson(
  path: string,
  accountId: string,
  apiToken: string,
  fetchImplementation: FetchImplementation,
  method: 'DELETE' | 'GET' | 'PUT' = 'GET',
  body?: BodyInit,
): Promise<unknown> {
  const endpoint = new URL(
    `/client/v4/accounts/${accountId}${path === '' ? '' : `/${path}`}`,
    'https://api.cloudflare.com',
  );
  let response: Response;
  try {
    response = await fetchImplementation(endpoint, {
      method,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiToken}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/octet-stream' }),
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw wrapWorkshopRebaselineError(error, {
      code: 'CLOUDFLARE_REQUEST_FAILED',
      stage: 'CLOUDFLARE_PROVIDER_REQUEST_FAILED',
    });
  }
  const httpCode = `CLOUDFLARE_HTTP_${response.status}`;
  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    throw new WorkshopRebaselineError({
      code: 'CLOUDFLARE_RESPONSE_JSON_INVALID',
      stage: 'CLOUDFLARE_PROVIDER_REQUEST_FAILED',
      causeCodes: [httpCode],
      cause: error,
    });
  }
  if (!response.ok || response.redirected) {
    throw new WorkshopRebaselineError({
      code: 'CLOUDFLARE_PROVIDER_HTTP_FAILED',
      stage: 'CLOUDFLARE_PROVIDER_REQUEST_FAILED',
      causeCodes: [httpCode],
    });
  }
  return payload;
}

async function listWorkshopCloudflareQueues(
  accountId: string,
  apiToken: string,
  fetchImplementation: FetchImplementation,
): Promise<readonly z.output<typeof queueDiscoverySchema>[]> {
  const payload = queueListSchema.parse(await cloudflareJson(
    'queues',
    accountId,
    apiToken,
    fetchImplementation,
  ));
  if (
    payload.result_info !== undefined
    && (
      (payload.result_info.count !== undefined
        && payload.result_info.count !== payload.result.length)
      || (payload.result_info.page !== undefined
        && payload.result_info.page !== 1)
      || (payload.result_info.total_count !== undefined
        && payload.result_info.total_count !== payload.result.length)
      || (payload.result_info.total_pages !== undefined
        && payload.result_info.total_pages !== 1)
    )
  ) {
    throw new Error('Workshop Cloudflare Queue inventory is incomplete');
  }
  const observedIds = new Set<string>();
  const observedNames = new Set<string>();
  for (const queue of payload.result) {
    if (
      observedIds.has(queue.queue_id)
      || observedNames.has(queue.queue_name)
    ) {
      throw new Error('Workshop Cloudflare Queue inventory is ambiguous');
    }
    observedIds.add(queue.queue_id);
    observedNames.add(queue.queue_name);
  }
  return Object.freeze(payload.result);
}

type CloudflareQueueReadback = Readonly<{
  discovery: z.output<typeof queueDiscoverySchema>;
  resource: z.output<typeof queueResourceSchema>;
  consumers: readonly z.output<typeof queueWorkerConsumerSchema>[];
}>;

async function readCloudflareQueue(
  discovery: z.output<typeof queueDiscoverySchema>,
  accountId: string,
  apiToken: string,
  fetchImplementation: FetchImplementation,
): Promise<CloudflareQueueReadback> {
  const queueId = encodeURIComponent(discovery.queue_id);
  const [resourcePayload, consumersPayload] = await Promise.all([
    cloudflareJson(
      `queues/${queueId}`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
    cloudflareJson(
      `queues/${queueId}/consumers`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
  ]);
  return Object.freeze({
    discovery,
    resource: queueResourceResponseSchema.parse(resourcePayload).result,
    consumers: Object.freeze(
      queueConsumerListSchema.parse(consumersPayload).result,
    ),
  });
}

export async function readWorkshopRebaselineCloudflareQueueEvidence(
  contract: WorkshopRebaselineCloudflareContract,
  input: Readonly<{
    accountId: string;
    apiToken: string;
  }>,
  fetchImplementation: FetchImplementation = fetch,
): Promise<WorkshopRebaselineCloudflareQueueEvidence> {
  const accountId = accountIdSchema.parse(input.accountId);
  const apiToken = apiTokenSchema.parse(input.apiToken);
  const inventory = await listWorkshopCloudflareQueues(
    accountId,
    apiToken,
    fetchImplementation,
  );
  const inventoryByName = new Map(inventory.map(
    (queue) => [queue.queue_name, queue] as const,
  ));
  const selectedNames = contract.queues.flatMap(
    ({ queueName, deadLetterQueueName }) => [queueName, deadLetterQueueName],
  );
  const counterpartNames = contract.counterpart.queues.flatMap(
    ({ queueName, deadLetterQueueName }) => [queueName, deadLetterQueueName],
  );
  const discoveries = selectedNames.map((name) => {
    const discovery = inventoryByName.get(name);
    if (discovery === undefined) {
      throw new Error('Workshop Cloudflare Queue resource identity is unresolved');
    }
    return discovery;
  });
  const readbacks = await Promise.all(discoveries.map(
    (discovery) => readCloudflareQueue(
      discovery,
      accountId,
      apiToken,
      fetchImplementation,
    ),
  ));
  const readbackByExpectedName = new Map(readbacks.map(
    (readback, index) => [selectedNames[index]!, readback] as const,
  ));
  const selectedNameSet = new Set(selectedNames);
  const counterpartNameSet = new Set(counterpartNames);
  const selectedIds = new Set(discoveries.map(({ queue_id: id }) => id));
  const counterpartIds = new Set(inventory.filter(
    ({ queue_name: name }) => counterpartNameSet.has(name),
  ).map(({ queue_id: id }) => id));
  const environmentIsolated = contract.queues.length === workshopQueueLanes.length
    && contract.counterpart.queues.length === workshopQueueLanes.length
    && selectedNameSet.size === workshopQueueLanes.length * 2
    && counterpartNameSet.size === workshopQueueLanes.length * 2
    && selectedIds.size === workshopQueueLanes.length * 2
    && selectedNames.every((name) => !counterpartNameSet.has(name))
    && [...selectedIds].every((id) => !counterpartIds.has(id));
  const lanes = contract.queues.map((queue) => {
    const main = readbackByExpectedName.get(queue.queueName);
    const deadLetter = readbackByExpectedName.get(queue.deadLetterQueueName);
    if (main === undefined || deadLetter === undefined) {
      throw new Error('Workshop Cloudflare Queue readback is incomplete');
    }
    const consumers = main.consumers.map((consumer) => {
      const workerName = consumer.script_name ?? consumer.script;
      if (workerName === undefined) {
        throw new Error('Workshop Cloudflare Queue Worker identity is missing');
      }
      return Object.freeze({
        id: consumer.consumer_id,
        type: consumer.type,
        queueName: consumer.queue_name,
        workerName,
        deadLetterQueueName: consumer.dead_letter_queue,
        batchSize: consumer.settings.batch_size,
        maxBatchTimeoutMilliseconds: consumer.settings.max_wait_time_ms,
        maxRetries: consumer.settings.max_retries,
        maxConcurrency: consumer.settings.max_concurrency,
      });
    });
    const consumer = consumers[0];
    const readbackExact = main.discovery.queue_name === queue.queueName
      && main.resource.queue_id === main.discovery.queue_id
      && main.resource.queue_name === queue.queueName
      && main.resource.settings.message_retention_period
        === queue.messageRetentionPeriodSeconds
      && main.resource.consumers_total_count === main.consumers.length
      && main.consumers.length === 1
      && consumer?.type === 'worker'
      && consumer.queueName === queue.queueName
      && consumer.workerName === contract.workerName
      && consumer.deadLetterQueueName === queue.deadLetterQueueName
      && consumer.batchSize === queue.consumer.maxBatchSize
      && consumer.maxBatchTimeoutMilliseconds
        === queue.consumer.maxBatchTimeoutSeconds * 1_000
      && consumer.maxRetries === queue.consumer.maxRetries
      && consumer.maxConcurrency === queue.consumer.maxConcurrency
      && deadLetter.discovery.queue_name === queue.deadLetterQueueName
      && deadLetter.resource.queue_id === deadLetter.discovery.queue_id
      && deadLetter.resource.queue_name === queue.deadLetterQueueName
      && deadLetter.resource.settings.message_retention_period
        === queue.messageRetentionPeriodSeconds
      && deadLetter.resource.consumers_total_count
        === deadLetter.consumers.length
      && deadLetter.consumers.length === 0;
    return Object.freeze({
      bindingName: queue.bindingName,
      mainQueue: Object.freeze({
        id: main.resource.queue_id,
        name: main.resource.queue_name,
        messageRetentionPeriodSeconds:
          main.resource.settings.message_retention_period,
        consumerCount: main.resource.consumers_total_count,
      }),
      deadLetterQueue: Object.freeze({
        id: deadLetter.resource.queue_id,
        name: deadLetter.resource.queue_name,
        messageRetentionPeriodSeconds:
          deadLetter.resource.settings.message_retention_period,
        consumerCount: deadLetter.resource.consumers_total_count,
      }),
      consumers: Object.freeze(consumers),
      readbackExact,
    });
  });
  return Object.freeze({
    readbackExact: environmentIsolated
      && lanes.every(({ readbackExact }) => readbackExact),
    environmentIsolated,
    lanes: Object.freeze(lanes),
  });
}

function encodeR2ObjectKey(key: string): string {
  if (
    key.startsWith('/')
    || key.includes('\0')
    || key.split('/').some((part) => part === '' || part === '.' || part === '..')
  ) {
    throw new Error('Workshop Cloudflare R2 object key is unsafe');
  }
  // Cloudflare requires slash separators to remain literal for this REST API.
  return key.split('/').map((part) => encodeURIComponent(part)).join('/');
}

export async function deleteWorkshopRebaselineCloudflareBucketObjects(
  input: Readonly<{
    accountId: string;
    apiToken: string;
    inventory: WorkshopRebaselineCloudflareBucketInventory;
  }>,
  fetchImplementation: FetchImplementation = fetch,
): Promise<Readonly<{ deletedObjectCount: number }>> {
  const accountId = accountIdSchema.parse(input.accountId);
  const apiToken = apiTokenSchema.parse(input.apiToken);
  const bucketName = input.inventory.name;
  let deletedObjectCount = 0;
  for (const object of input.inventory.objects) {
    const deleted = await deleteWorkshopRebaselineCloudflareObject({
      accountId,
      apiToken,
      bucketName,
      objectKey: object.key,
    }, fetchImplementation);
    if (deleted) deletedObjectCount += 1;
  }
  return Object.freeze({ deletedObjectCount });
}

async function deleteWorkshopRebaselineCloudflareObject(
  input: Readonly<{
    accountId: string;
    apiToken: string;
    bucketName: string;
    objectKey: string;
  }>,
  fetchImplementation: FetchImplementation,
): Promise<boolean> {
  const payload = r2ObjectDeleteSchema.parse(await cloudflareJson(
    `r2/buckets/${encodeURIComponent(input.bucketName)}/objects/${
      encodeR2ObjectKey(input.objectKey)
    }`,
    input.accountId,
    input.apiToken,
    fetchImplementation,
    'DELETE',
  ));
  if (!payload.success) return false;
  if (
    payload.result.key !== undefined
    && payload.result.key !== input.objectKey
  ) {
    throw new Error('Workshop Cloudflare R2 deletion target differed');
  }
  return true;
}

export async function deleteWorkshopRebaselineLegacyRawObjectsAndVerifyAbsent(
  input: Readonly<{
    accountId: string;
    apiToken: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucketName: string;
    objectKeys: readonly string[];
  }>,
  fetchImplementation: FetchImplementation = fetch,
): Promise<Readonly<{ deletedObjectCount: number }>> {
  const accountId = accountIdSchema.parse(input.accountId);
  const apiToken = apiTokenSchema.parse(input.apiToken);
  const client = new AwsClient({
    accessKeyId: r2CredentialSchema.parse(input.accessKeyId),
    secretAccessKey: r2CredentialSchema.parse(input.secretAccessKey),
    service: 's3',
    region: 'auto',
    retries: 0,
  });
  let deletedObjectCount = 0;
  for (const objectKey of input.objectKeys) {
    const encodedKey = encodeR2ObjectKey(objectKey);
    const deleted = await deleteWorkshopRebaselineCloudflareObject({
      accountId,
      apiToken,
      bucketName: input.bucketName,
      objectKey,
    }, fetchImplementation);

    const head = await client.sign(new URL(
      `/${encodeURIComponent(input.bucketName)}/${encodedKey}`,
      `https://${accountId}.r2.cloudflarestorage.com`,
    ), { method: 'HEAD' });
    let response: Response;
    try {
      response = await fetchImplementation(head, {
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
    } catch (error) {
      throw wrapWorkshopRebaselineError(error, {
        code: 'CLOUDFLARE_R2_ABSENCE_REQUEST_FAILED',
        stage: 'CLOUDFLARE_R2_ABSENCE_VERIFICATION_FAILED',
      });
    }
    if (response.status !== 404 || response.redirected) {
      throw new WorkshopRebaselineError({
        code: 'CLOUDFLARE_R2_OBJECT_ABSENCE_UNVERIFIED',
        stage: 'CLOUDFLARE_R2_ABSENCE_VERIFICATION_FAILED',
        causeCodes: [`CLOUDFLARE_R2_HEAD_${response.status}`],
      });
    }
    if (deleted) deletedObjectCount += 1;
  }
  return Object.freeze({ deletedObjectCount });
}

export async function probeWorkshopRebaselineCloudflareBucketWrite(
  input: Readonly<{
    accountId: string;
    apiToken: string;
    bucketName: string;
    objectKey: string;
    byteLength: number;
  }>,
  fetchImplementation: FetchImplementation = fetch,
): Promise<void> {
  const accountId = accountIdSchema.parse(input.accountId);
  const apiToken = apiTokenSchema.parse(input.apiToken);
  const byteLength = nonnegativeIntegerSchema.positive().max(4_096).parse(
    input.byteLength,
  );
  const encodedKey = encodeR2ObjectKey(input.objectKey);
  const endpointPath = `r2/buckets/${encodeURIComponent(
    input.bucketName,
  )}/objects/${encodedKey}`;
  const before = await readWorkshopRebaselineCloudflareBucketInventory(
    accountId,
    apiToken,
    input.bucketName,
    fetchImplementation,
  );
  const existing = before.objects.filter(({ key }) => key === input.objectKey);
  if (existing.length > 1 || (existing[0] !== undefined
    && existing[0].size !== byteLength)) {
    throw new Error('Workshop Cloudflare R2 write probe key is unsafe');
  }
  if (existing.length === 1) {
    await deleteWorkshopRebaselineCloudflareBucketObjects({
      accountId,
      apiToken,
      inventory: Object.freeze({
        name: input.bucketName,
        objectCount: 1,
        totalBytes: byteLength,
        inventorySha256: inventoryFingerprint(existing),
        objects: Object.freeze(existing),
      }),
    }, fetchImplementation);
  }

  const bytes = new Uint8Array(byteLength);
  const upload = r2ObjectUploadSchema.parse(await cloudflareJson(
    endpointPath,
    accountId,
    apiToken,
    fetchImplementation,
    'PUT',
    new Blob([bytes]),
  ));
  if (
    upload.result.key !== undefined && upload.result.key !== input.objectKey
    || upload.result.size !== undefined && Number(upload.result.size) !== byteLength
  ) {
    throw new Error('Workshop Cloudflare R2 write probe upload differed');
  }
  const uploaded = await readWorkshopRebaselineCloudflareBucketInventory(
    accountId,
    apiToken,
    input.bucketName,
    fetchImplementation,
  );
  const probe = uploaded.objects.filter(({ key }) => key === input.objectKey);
  if (probe.length !== 1 || probe[0]?.size !== byteLength) {
    throw new Error('Workshop Cloudflare R2 write probe was not visible');
  }
  await deleteWorkshopRebaselineCloudflareBucketObjects({
    accountId,
    apiToken,
    inventory: Object.freeze({
      name: input.bucketName,
      objectCount: 1,
      totalBytes: byteLength,
      inventorySha256: inventoryFingerprint(probe),
      objects: Object.freeze(probe),
    }),
  }, fetchImplementation);
  const after = await readWorkshopRebaselineCloudflareBucketInventory(
    accountId,
    apiToken,
    input.bucketName,
    fetchImplementation,
  );
  if (after.objects.some(({ key }) => key === input.objectKey)) {
    throw new Error('Workshop Cloudflare R2 write probe cleanup failed');
  }
}

function inventoryFingerprint(
  objects: readonly WorkshopRebaselineCloudflareObject[],
): string {
  return createHash('sha256')
    .update(JSON.stringify(objects), 'utf8')
    .digest('hex');
}

export async function readWorkshopRebaselineCloudflareBucketInventory(
  accountId: string,
  apiToken: string,
  bucketName: string,
  fetchImplementation: FetchImplementation,
): Promise<WorkshopRebaselineCloudflareBucketInventory> {
  const objects: WorkshopRebaselineCloudflareObject[] = [];
  const observedKeys = new Set<string>();
  const observedCursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 100_000; page += 1) {
    const query = new URLSearchParams({ per_page: '1000' });
    if (cursor !== undefined) query.set('cursor', cursor);
    const payload = r2ObjectListSchema.parse(await cloudflareJson(
      `r2/buckets/${encodeURIComponent(bucketName)}/objects?${query.toString()}`,
      accountId,
      apiToken,
      fetchImplementation,
    ));
    for (const object of payload.result) {
      if (observedKeys.has(object.key)) {
        throw new Error('Workshop Cloudflare R2 inventory contains a duplicate key');
      }
      observedKeys.add(object.key);
      objects.push(Object.freeze({ key: object.key, size: object.size }));
    }
    if (payload.result_info?.is_truncated !== true) break;
    const nextCursor = payload.result_info.cursor;
    if (nextCursor === undefined || observedCursors.has(nextCursor)) {
      throw new Error('Workshop Cloudflare R2 inventory cursor is invalid');
    }
    observedCursors.add(nextCursor);
    cursor = nextCursor;
    if (page === 99_999) {
      throw new Error('Workshop Cloudflare R2 inventory exceeded its page bound');
    }
  }
  objects.sort((left, right) => left.key.localeCompare(right.key));
  const totalBytes = objects.reduce((total, object) => total + object.size, 0);
  if (!Number.isSafeInteger(totalBytes)) {
    throw new Error('Workshop Cloudflare R2 inventory size is unsafe');
  }
  const stableObjects = Object.freeze(objects);
  return Object.freeze({
    name: bucketName,
    objectCount: stableObjects.length,
    totalBytes,
    inventorySha256: inventoryFingerprint(stableObjects),
    objects: stableObjects,
  });
}

function endpointIdFromHost(host: string): string {
  const label = host.split('.')[0]?.replace(/-pooler$/u, '');
  if (label === undefined || !/^ep-[a-z0-9-]+$/u.test(label)) {
    throw new Error('Workshop Cloudflare Hyperdrive endpoint is invalid');
  }
  return label;
}

function activeWorkflowCount(
  instances: z.output<typeof workflowInstancesSchema>,
): number {
  return instances.paused
    + instances.queued
    + instances.rollingBack
    + instances.running
    + instances.waiting
    + instances.waitingForPause;
}

export async function readWorkshopRebaselineCloudflareEvidence(
  contract: WorkshopRebaselineCloudflareContract,
  input: Readonly<{
    accountId: string;
    apiToken: string;
  }>,
  fetchImplementation: FetchImplementation = fetch,
): Promise<WorkshopRebaselineCloudflareEvidence> {
  const accountId = accountIdSchema.parse(input.accountId);
  const apiToken = apiTokenSchema.parse(input.apiToken);
  const [
    accountPayload,
    publicBucketPayload,
    privateBucketPayload,
    publicInventory,
    privateInventory,
    settingsPayload,
    hyperdrivePayload,
    validationPayload,
    publicationPayload,
    deploymentPayload,
    schedulesPayload,
    queueEvidence,
  ] = await Promise.all([
    cloudflareJson('', accountId, apiToken, fetchImplementation),
    cloudflareJson(
      `r2/buckets/${encodeURIComponent(contract.publicBucketName)}`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
    cloudflareJson(
      `r2/buckets/${encodeURIComponent(contract.privateBucketName)}`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
    readWorkshopRebaselineCloudflareBucketInventory(
      accountId,
      apiToken,
      contract.publicBucketName,
      fetchImplementation,
    ),
    readWorkshopRebaselineCloudflareBucketInventory(
      accountId,
      apiToken,
      contract.privateBucketName,
      fetchImplementation,
    ),
    cloudflareJson(
      `workers/scripts/${encodeURIComponent(contract.workerName)}/settings`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
    cloudflareJson(
      `hyperdrive/configs/${contract.hyperdriveId}`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
    cloudflareJson(
      `workflows/${encodeURIComponent(contract.validationWorkflowName)}`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
    cloudflareJson(
      `workflows/${encodeURIComponent(contract.publicationWorkflowName)}`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
    cloudflareJson(
      `workers/scripts/${encodeURIComponent(contract.workerName)}/deployments`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
    cloudflareJson(
      `workers/scripts/${encodeURIComponent(contract.workerName)}/schedules`,
      accountId,
      apiToken,
      fetchImplementation,
    ),
    readWorkshopRebaselineCloudflareQueueEvidence(
      contract,
      { accountId, apiToken },
      fetchImplementation,
    ),
  ]);
  const account = accountSchema.parse(accountPayload).result;
  const publicBucket = bucketSchema.parse(publicBucketPayload).result;
  const privateBucket = bucketSchema.parse(privateBucketPayload).result;
  const settings = workerSettingsSchema.parse(settingsPayload).result;
  const hyperdrive = hyperdriveSchema.parse(hyperdrivePayload).result;
  const workflowPayloads = [validationPayload, publicationPayload].map(
    (payload) => workflowSchema.parse(payload).result,
  );
  const workflows = workflowPayloads.map((workflow) => {
    const activeCount = activeWorkflowCount(workflow.instances);
    return Object.freeze({
      id: workflow.id,
      name: workflow.name,
      className: workflow.class_name,
      scriptName: workflow.script_name,
      instances: Object.freeze({ ...workflow.instances }),
      activeInstanceCount: activeCount,
    });
  });
  const deployment = deploymentListSchema.parse(deploymentPayload)
    .result.deployments[0]!;
  const versionDetails = await Promise.all(deployment.versions.map(
    async ({ version_id: versionId }) => workerVersionSchema.parse(
      await cloudflareJson(
        `workers/scripts/${encodeURIComponent(
          contract.workerName
        )}/versions/${versionId}`,
        accountId,
        apiToken,
        fetchImplementation,
      ),
    ).result,
  ));
  const versionDetailsById = new Map(versionDetails.map(
    (version) => [version.id, version] as const,
  ));
  const deploymentVersions = deployment.versions.map((version) => {
    const details = versionDetailsById.get(version.version_id);
    if (details === undefined) {
      throw new Error('Workshop Cloudflare deployment version is incomplete');
    }
    return Object.freeze({
      percentage: version.percentage,
      versionId: version.version_id,
      compatibilityTag: details.annotations?.['workers/tag'] ?? null,
    });
  });
  const deploymentCompatible = deploymentVersions.length === 1
    && deploymentVersions[0]?.percentage === 100
    && deploymentVersions[0]?.compatibilityTag
      === contract.deploymentCompatibilityTag;
  const schedules = schedulesSchema.parse(schedulesPayload).result.schedules
    .map(({ cron }) => cron)
    .sort();
  const r2Bindings = settings.bindings.filter(
    (binding) => binding.type === 'r2_bucket',
  );
  const hyperdriveBindings = settings.bindings.filter(
    (binding) => binding.type === 'hyperdrive',
  );
  const queueBindings = settings.bindings.filter(
    (binding) => binding.type === 'queue',
  );
  const bindingsMatchContract = r2Bindings.length === 2
    && r2Bindings.some((binding) => (
      binding.name === 'WORKSHOP_PUBLIC_OBJECTS'
      && binding.bucket_name === contract.publicBucketName
    ))
    && r2Bindings.some((binding) => (
      binding.name === 'WORKSHOP_PRIVATE_OBJECTS'
      && binding.bucket_name === contract.privateBucketName
    ))
    && hyperdriveBindings.length === 1
    && hyperdriveBindings[0]?.name === 'WORKSHOP_DATABASE'
    && hyperdriveBindings[0]?.id === contract.hyperdriveId
    && queueBindings.length === contract.queues.length
    && contract.queues.every((queue) => queueBindings.some((binding) => (
      binding.name === queue.bindingName
      && binding.queue_name === queue.queueName
    )));
  const workflowNames = workflows.map(({ name }) => name).sort();
  const expectedWorkflowNames = [
    contract.publicationWorkflowName,
    contract.validationWorkflowName,
  ].sort();
  const providerReadbackExact = account.id === accountId
    && publicBucket.name === contract.publicBucketName
    && privateBucket.name === contract.privateBucketName
    && hyperdrive.id === contract.hyperdriveId
    && bindingsMatchContract
    && JSON.stringify(workflowNames) === JSON.stringify(expectedWorkflowNames)
    && workflows.every(({ scriptName }) => scriptName === contract.workerName)
    && JSON.stringify(schedules) === JSON.stringify(contract.crons)
    && queueEvidence.readbackExact
    && new Set(deploymentVersions.map(({ versionId }) => versionId)).size
      === deploymentVersions.length
    && deploymentVersions.reduce(
      (total, { percentage }) => total + percentage,
      0,
    ) === 100;
  return Object.freeze({
    account: Object.freeze({
      id: account.id,
      type: account.type,
    }),
    bindingsMatchContract,
    buckets: Object.freeze({
      public: publicInventory,
      private: privateInventory,
    }),
    hyperdrive: Object.freeze({
      id: hyperdrive.id,
      name: hyperdrive.name,
      endpointId: endpointIdFromHost(hyperdrive.origin.host),
      databaseName: hyperdrive.origin.database,
      roleName: hyperdrive.origin.user,
    }),
    workflows: Object.freeze(workflows),
    activeWorkflowCount: workflows.reduce(
      (total, workflow) => total + workflow.activeInstanceCount,
      0,
    ),
    deployment: Object.freeze({
      id: deployment.id,
      createdOn: deployment.created_on,
      source: deployment.source,
      strategy: deployment.strategy,
      compatible: deploymentCompatible,
      versions: Object.freeze(deploymentVersions),
    }),
    queues: queueEvidence,
    schedules: Object.freeze(schedules),
    providerReadbackExact,
  });
}
