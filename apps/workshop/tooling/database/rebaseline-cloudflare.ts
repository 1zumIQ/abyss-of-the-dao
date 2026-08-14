import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { parse as parseJsonc } from 'jsonc-parser';
import { z } from 'zod';

import {
  counterpartEnvironment,
  type WorkshopRebaselineTarget,
} from './rebaseline-contract';

const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const apiTokenSchema = z.string().min(1).max(65_536).refine(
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
const workerSettingsSchema = z.looseObject({
  success: z.literal(true),
  result: z.looseObject({
    bindings: z.array(z.looseObject({
      name: z.string().min(1).max(255),
      type: z.string().min(1).max(64),
      bucket_name: z.string().min(3).max(64).optional(),
      id: z.string().min(1).max(255).optional(),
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
  r2_buckets: z.array(namedR2BindingSchema).length(2),
  workflows: z.array(namedWorkflowBindingSchema).length(2),
  triggers: z.object({ crons: z.array(z.string()).min(1) }),
  vars: z.object({
    DAOYUAN_ENVIRONMENT: z.enum(['preview', 'production']),
    DAOYUAN_WORKSHOP_ZONE_ENABLED: z.literal('true'),
  }).passthrough(),
}).passthrough();
const wranglerSchema = z.object({
  env: z.object({
    preview: wranglerEnvironmentSchema,
    production: wranglerEnvironmentSchema,
  }),
}).passthrough();

export type WorkshopRebaselineCloudflareContract = Readonly<{
  workerName: string;
  publicBucketName: string;
  privateBucketName: string;
  quarantineBucketName: string;
  quarantinePrefix: 'quarantine/';
  registryPointerKey: 'workshop-static/registry/v1/current.json';
  registryIndexPrefix: 'workshop-static/registry/v1/indexes/';
  hyperdriveId: string;
  validationWorkflowName: string;
  publicationWorkflowName: string;
  crons: readonly string[];
  counterpart: Readonly<{
    environment: 'preview' | 'production';
    workerName: string;
    bucketNames: readonly string[];
    hyperdriveId: string;
    workflowNames: readonly string[];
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
    versions: readonly Readonly<{ percentage: number; versionId: string }>[];
  }>;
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

export async function readWorkshopRebaselineCloudflareContract(
  workshopRoot: string,
  target: WorkshopRebaselineTarget,
): Promise<WorkshopRebaselineCloudflareContract> {
  const document = wranglerSchema.parse(parseJsonc(await readFile(
    resolve(workshopRoot, 'wrangler.jsonc'),
    'utf8',
  )) as unknown);
  const selected = document.env[target.environment];
  const counterpartName = counterpartEnvironment(target.environment);
  const counterpart = document.env[counterpartName];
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
  ) {
    throw new Error('Workshop rebaseline Cloudflare configuration is not isolated');
  }
  return Object.freeze({
    workerName: selected.name,
    publicBucketName: publicBucket.bucket_name,
    privateBucketName: privateBucket.bucket_name,
    quarantineBucketName: privateBucket.bucket_name,
    quarantinePrefix: 'quarantine/',
    registryPointerKey: 'workshop-static/registry/v1/current.json',
    registryIndexPrefix: 'workshop-static/registry/v1/indexes/',
    hyperdriveId: hyperdrive.id,
    validationWorkflowName: validation.name,
    publicationWorkflowName: publication.name,
    crons: Object.freeze([...selected.triggers.crons].sort()),
    counterpart: Object.freeze({
      environment: counterpartName,
      workerName: counterpart.name,
      bucketNames: Object.freeze([...counterpartBucketNames].sort()),
      hyperdriveId: counterpartHyperdrive.id,
      workflowNames: Object.freeze([...counterpartWorkflowNames].sort()),
    }),
  });
}

async function cloudflareJson(
  path: string,
  accountId: string,
  apiToken: string,
  fetchImplementation: FetchImplementation,
): Promise<unknown> {
  const endpoint = new URL(
    `/client/v4/accounts/${accountId}${path === '' ? '' : `/${path}`}`,
    'https://api.cloudflare.com',
  );
  const response = await fetchImplementation(endpoint, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${apiToken}`,
    },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Workshop Cloudflare readback failed with HTTP ${response.status}`);
  }
  if (!response.ok || response.redirected) {
    throw new Error(`Workshop Cloudflare readback failed with HTTP ${response.status}`);
  }
  return payload;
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
  const schedules = schedulesSchema.parse(schedulesPayload).result.schedules
    .map(({ cron }) => cron)
    .sort();
  const r2Bindings = settings.bindings.filter(
    (binding) => binding.type === 'r2_bucket',
  );
  const hyperdriveBindings = settings.bindings.filter(
    (binding) => binding.type === 'hyperdrive',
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
    && hyperdriveBindings[0]?.id === contract.hyperdriveId;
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
    && JSON.stringify(schedules) === JSON.stringify(contract.crons);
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
      versions: Object.freeze(deployment.versions.map((version) => Object.freeze({
        percentage: version.percentage,
        versionId: version.version_id,
      }))),
    }),
    schedules: Object.freeze(schedules),
    providerReadbackExact,
  });
}
