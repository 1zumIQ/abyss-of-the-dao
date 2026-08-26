import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  WorkshopRebaselineCloudflareBucketInventory,
} from './rebaseline-cloudflare';
import type {
  WorkshopRebaselineCommand,
  WorkshopRebaselineEnvironment,
  WorkshopRebaselineTarget,
} from './rebaseline-contract';
import { withWorkshopRebaselineTransaction } from './rebaseline-transaction';

export type WorkshopRebaselineControlSession = Readonly<{
  query(
    text: string,
    values?: readonly unknown[],
  ): Promise<Readonly<{ rows: readonly unknown[] }>>;
}>;

export const workshopRebaselineR2ProbeByteLength = 32;

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);
const identifierSchema = z.string().regex(/^[a-z_][a-z0-9_]*$/u);
const projectIdSchema = z.string().regex(/^[a-z0-9-]{1,60}$/u);
const accountIdSchema = z.string().regex(/^[a-f0-9]{32}$/u);
const endpointIdSchema = z.string().regex(/^ep-[a-z0-9-]+$/u);
const workerIdentifierSchema = z.string().regex(/^[A-Za-z0-9_-]+$/u);
const bucketNameSchema = z.string().min(3).max(64);
const objectKeySchema = z.string().min(1).max(1_024).superRefine(
  (value, context) => {
    if (
      value.startsWith('/')
      || value.includes('\0')
      || value.split('/').some((part) => part === '' || part === '.' || part === '..')
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Unsafe R2 object key',
      });
    }
  },
);
const objectSchema = z.object({
  key: objectKeySchema,
  size: z.number().int().nonnegative().safe(),
}).strict();
const inventorySchema = z.object({
  name: bucketNameSchema,
  objectCount: z.number().int().nonnegative().safe(),
  totalBytes: z.number().int().nonnegative().safe(),
  inventorySha256: sha256Schema,
  objects: z.array(objectSchema).max(1_000_000),
}).strict().superRefine((inventory, context) => {
  const keys = inventory.objects.map(({ key }) => key);
  const totalBytes = inventory.objects.reduce(
    (total, object) => total + object.size,
    0,
  );
  if (
    inventory.objectCount !== inventory.objects.length
    || inventory.totalBytes !== totalBytes
    || new Set(keys).size !== keys.length
    || JSON.stringify(keys) !== JSON.stringify([...keys].sort())
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Invalid R2 inventory',
    });
  }
});
const operationSchema = z.enum(['asset-in-place', 'destructive-reset']);
const objectKeysSchema = z.array(objectKeySchema).max(1_000_000).superRefine(
  (keys, context) => {
    if (
      new Set(keys).size !== keys.length
      || JSON.stringify(keys) !== JSON.stringify([...keys].sort())
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Invalid R2 object key set',
      });
    }
  },
);

export const workshopRebaselineControlPhaseSchema = z.enum([
  'preparing-fence',
  'fenced',
  'r2-empty',
  'database-reset',
  'database-baselined',
  'registry-write-window',
  'registry-rebuilt',
  'verified',
]);
export type WorkshopRebaselineControlPhase = z.infer<
  typeof workshopRebaselineControlPhaseSchema
>;

export const workshopRebaselineControlSchemaV2 = z.object({
  schemaVersion: z.literal(2),
  operationId: z.uuid(),
  operation: operationSchema,
  environment: z.enum(['preview', 'production']),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  phase: workshopRebaselineControlPhaseSchema,
  r2WriteProbeKey: objectKeySchema,
  target: z.object({
    neonProjectId: projectIdSchema,
    endpointId: endpointIdSchema,
    databaseName: identifierSchema,
    roleName: identifierSchema,
    cloudflareAccountId: accountIdSchema,
    workerName: workerIdentifierSchema,
    publicBucketName: bucketNameSchema,
    privateBucketName: bucketNameSchema,
    targetMigrationsTreeOid: sha256Schema.or(
      z.string().regex(/^[0-9a-f]{40}$/u),
    ),
    targetCatalogManifestSha256: sha256Schema,
  }).strict(),
  initialStorage: z.object({
    public: inventorySchema,
    private: inventorySchema,
  }).strict(),
  assetRawObjectKeys: objectKeysSchema.nullable(),
}).strict().superRefine((control, context) => {
  if (
    control.operation === 'destructive-reset'
    && control.assetRawObjectKeys !== null
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Destructive rebaseline cannot own Asset Raw keys',
    });
  }
});

export type WorkshopRebaselineControl = z.infer<
  typeof workshopRebaselineControlSchemaV2
>;

const controlPresenceSchema = z.object({ exists: z.boolean() }).strict();
const controlPayloadSchema = z.object({ payload: z.unknown() }).strict();

const controlPresenceSql = `
SELECT to_regclass('workshop_rebaseline.control') IS NOT NULL AS "exists"
`;

function freezeControl(
  control: WorkshopRebaselineControl,
): WorkshopRebaselineControl {
  return Object.freeze({
    ...control,
    assetRawObjectKeys: control.assetRawObjectKeys === null
      ? null
      : Object.freeze([...control.assetRawObjectKeys]),
    target: Object.freeze({ ...control.target }),
    initialStorage: Object.freeze({
      public: Object.freeze({
        ...control.initialStorage.public,
        objects: Object.freeze(control.initialStorage.public.objects.map(
          (object) => Object.freeze({ ...object }),
        )),
      }),
      private: Object.freeze({
        ...control.initialStorage.private,
        objects: Object.freeze(control.initialStorage.private.objects.map(
          (object) => Object.freeze({ ...object }),
        )),
      }),
    }),
  }) as unknown as WorkshopRebaselineControl;
}

export async function readWorkshopRebaselineControl(
  session: WorkshopRebaselineControlSession,
): Promise<WorkshopRebaselineControl | null> {
  const presence = await session.query(controlPresenceSql);
  if (presence.rows.length !== 1) {
    throw new Error('Workshop rebaseline control state is invalid');
  }
  if (!controlPresenceSchema.parse(presence.rows[0]).exists) return null;

  const result = await session.query(`
SELECT payload
FROM workshop_rebaseline.control
WHERE singleton = true
`);
  if (result.rows.length !== 1) {
    throw new Error('Workshop rebaseline control state is incomplete');
  }
  const payload = controlPayloadSchema.parse(result.rows[0]).payload;
  return freezeControl(workshopRebaselineControlSchemaV2.parse(payload));
}

function projectInventory(
  inventory: WorkshopRebaselineCloudflareBucketInventory,
) {
  return Object.freeze({
    name: inventory.name,
    objectCount: inventory.objectCount,
    totalBytes: inventory.totalBytes,
    inventorySha256: inventory.inventorySha256,
    objects: Object.freeze(inventory.objects.map((object) => Object.freeze({
      key: objectKeySchema.parse(object.key),
      size: object.size,
    }))),
  });
}

export function createWorkshopRebaselineControl(
  input: Readonly<{
    operation: WorkshopRebaselineCommand['operation'];
    target: WorkshopRebaselineTarget;
    endpointId: string;
    roleName: string;
    cloudflareAccountId: string;
    targetMigrationsTreeOid: string;
    targetCatalogManifestSha256: string;
    publicInventory: WorkshopRebaselineCloudflareBucketInventory;
    privateInventory: WorkshopRebaselineCloudflareBucketInventory;
    now?: Date;
    operationId?: string;
  }>,
): WorkshopRebaselineControl {
  const now = (input.now ?? new Date()).toISOString();
  const operationId = input.operationId ?? randomUUID();
  return freezeControl(workshopRebaselineControlSchemaV2.parse({
    schemaVersion: 2,
    operationId,
    operation: input.operation,
    environment: input.target.environment,
    createdAt: now,
    updatedAt: now,
    phase: 'preparing-fence',
    r2WriteProbeKey: `workshop-rebaseline/probes/${operationId}.bin`,
    target: {
      neonProjectId: input.target.neonProjectId,
      endpointId: input.endpointId,
      databaseName: input.target.databaseName,
      roleName: input.roleName,
      cloudflareAccountId: input.cloudflareAccountId,
      workerName: input.target.cloudflare.workerName,
      publicBucketName: input.target.cloudflare.publicBucketName,
      privateBucketName: input.target.cloudflare.privateBucketName,
      targetMigrationsTreeOid: input.targetMigrationsTreeOid,
      targetCatalogManifestSha256: input.targetCatalogManifestSha256,
    },
    initialStorage: {
      public: projectInventory(input.publicInventory),
      private: projectInventory(input.privateInventory),
    },
    assetRawObjectKeys: null,
  }));
}

export function assertWorkshopRebaselineControlTarget(
  control: WorkshopRebaselineControl,
  input: Readonly<{
    operation: WorkshopRebaselineCommand['operation'];
    target: WorkshopRebaselineTarget;
    endpointId: string;
    roleName: string;
    cloudflareAccountId: string;
    targetMigrationsTreeOid: string;
    targetCatalogManifestSha256: string;
  }>,
): void {
  const expected = {
    neonProjectId: input.target.neonProjectId,
    endpointId: input.endpointId,
    databaseName: input.target.databaseName,
    roleName: input.roleName,
    cloudflareAccountId: input.cloudflareAccountId,
    workerName: input.target.cloudflare.workerName,
    publicBucketName: input.target.cloudflare.publicBucketName,
    privateBucketName: input.target.cloudflare.privateBucketName,
    targetMigrationsTreeOid: input.targetMigrationsTreeOid,
    targetCatalogManifestSha256: input.targetCatalogManifestSha256,
  };
  if (
    control.operation !== input.operation
    ||
    control.environment !== input.target.environment
    || JSON.stringify(control.target) !== JSON.stringify(expected)
  ) {
    throw new Error('Workshop rebaseline control target does not match');
  }
}

export function requireWorkshopRebaselineAssetRawObjectKeys(
  control: WorkshopRebaselineControl,
): readonly string[] {
  if (
    control.operation !== 'asset-in-place'
    || control.assetRawObjectKeys === null
  ) {
    throw new Error('Workshop Asset rebaseline Raw inventory is missing');
  }
  return control.assetRawObjectKeys;
}

export function inventoryIsAuthorizedSubset(
  current: WorkshopRebaselineCloudflareBucketInventory,
  initial: WorkshopRebaselineControl['initialStorage']['public'],
  additionalObjects: ReadonlyMap<string, number> = new Map(),
): boolean {
  if (current.name !== initial.name) return false;
  const allowed = new Map(initial.objects.map(({ key, size }) => [key, size]));
  return current.objects.every(({ key, size }) => (
    allowed.get(key) === size || additionalObjects.get(key) === size
  ));
}

export async function createWorkshopRebaselineControlState(
  session: WorkshopRebaselineControlSession,
  control: WorkshopRebaselineControl,
): Promise<void> {
  await withWorkshopRebaselineTransaction(
    session,
    { code: 'REBASELINE_CONTROL_CREATE_FAILED' },
    async () => {
    await session.query('CREATE SCHEMA IF NOT EXISTS workshop_rebaseline');
    await session.query('REVOKE ALL ON SCHEMA workshop_rebaseline FROM PUBLIC');
    await session.query(`
CREATE TABLE workshop_rebaseline.control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton = true),
  payload jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
)
`);
    await session.query('REVOKE ALL ON workshop_rebaseline.control FROM PUBLIC');
    await session.query(`
INSERT INTO workshop_rebaseline.control (singleton, payload)
VALUES (true, $1::jsonb)
`, [JSON.stringify(control)]);
    },
  );
}

export async function updateWorkshopRebaselineControlPhase(
  session: WorkshopRebaselineControlSession,
  control: WorkshopRebaselineControl,
  phase: WorkshopRebaselineControlPhase,
  now: Date = new Date(),
): Promise<WorkshopRebaselineControl> {
  const next = freezeControl(workshopRebaselineControlSchemaV2.parse({
    ...control,
    phase,
    updatedAt: now.toISOString(),
  }));
  const result = await session.query(`
UPDATE workshop_rebaseline.control
SET payload = $1::jsonb,
    updated_at = statement_timestamp()
WHERE singleton = true
  AND payload->>'operationId' = $2
RETURNING singleton
`, [JSON.stringify(next), control.operationId]);
  if (result.rows.length !== 1) {
    throw new Error('Workshop rebaseline control state changed concurrently');
  }
  return next;
}

export async function recordWorkshopRebaselineAssetRawObjectKeys(
  session: WorkshopRebaselineControlSession,
  control: WorkshopRebaselineControl,
  objectKeys: readonly string[],
  now: Date = new Date(),
): Promise<WorkshopRebaselineControl> {
  if (control.operation !== 'asset-in-place') {
    throw new Error('Workshop rebaseline operation does not own Asset Raw keys');
  }
  const parsedKeys = objectKeysSchema.parse([...objectKeys]);
  if (control.assetRawObjectKeys !== null) {
    if (
      JSON.stringify(control.assetRawObjectKeys)
      !== JSON.stringify(parsedKeys)
    ) {
      throw new Error('Workshop Asset rebaseline Raw inventory changed');
    }
    return control;
  }
  const next = freezeControl(workshopRebaselineControlSchemaV2.parse({
    ...control,
    assetRawObjectKeys: parsedKeys,
    updatedAt: now.toISOString(),
  }));
  const result = await session.query(`
UPDATE workshop_rebaseline.control
SET payload = $1::jsonb,
    updated_at = statement_timestamp()
WHERE singleton = true
  AND payload->>'operationId' = $2
  AND payload->'assetRawObjectKeys' = 'null'::jsonb
RETURNING singleton
`, [JSON.stringify(next), control.operationId]);
  if (result.rows.length !== 1) {
    throw new Error('Workshop rebaseline control state changed concurrently');
  }
  return next;
}

export async function dropWorkshopRebaselineControlState(
  session: WorkshopRebaselineControlSession,
): Promise<void> {
  await session.query('DROP SCHEMA workshop_rebaseline CASCADE');
}

export function rebaselineControlEnvironment(
  control: WorkshopRebaselineControl,
): WorkshopRebaselineEnvironment {
  return control.environment;
}
