import { Miniflare } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  classifyPrefixes,
  retireVersions,
  RetirementFenceError,
  RetirementInterruptedError,
  takeInventory,
  type CacheBucket,
  type Deployment,
  type DeploymentSource,
  type WorkerVersion,
} from './retention';
import { runPromise } from '@daoyuan/effect-kit/run';

const HOUR = 60 * 60 * 1000;
const now = Date.parse('2026-10-24T12:00:00Z');
const at = (hoursAgo: number) => new Date(now - hoursAgo * HOUR).toISOString();

const active = '11111111-1111-4111-8111-111111111111';
const rollback = '22222222-2222-4222-8222-222222222222';
const retiredDeployed = '33333333-3333-4333-8333-333333333333';
const retiredUploaded = '44444444-4444-4444-8444-444444444444';
const candidate = '55555555-5555-4555-8555-555555555555';
const foreign = '66666666-6666-4666-8666-666666666666';

const deployments: Deployment[] = [
  { createdOn: at(0.5), versionIds: [active] },
  { createdOn: at(3), versionIds: [rollback] },
  { createdOn: at(10), versionIds: [retiredDeployed] },
];
const versions: WorkerVersion[] = [
  { id: active, createdOn: at(0.6) },
  { id: rollback, createdOn: at(3.1) },
  { id: retiredDeployed, createdOn: at(10.1) },
  { id: retiredUploaded, createdOn: at(20) },
  { id: candidate, createdOn: at(0.1) },
];
const policy = { rollbackDepth: 1, retain: [], settleMs: HOUR };

const objects: Record<string, string> = {
  [`runtime-cache/${active}/r2-v2/a1/active`]: 'active one',
  [`runtime-cache/${active}/r2-v2/a2/active`]: 'tombstone',
  [`runtime-cache/${rollback}/r2-v2/b1/active`]: 'rollback',
  [`runtime-cache/${retiredDeployed}/r2-v2/c1/active`]: 'retired 1',
  [`runtime-cache/${retiredDeployed}/r2-v2/c2/active`]: 'retired two',
  [`runtime-cache/${retiredDeployed}/r2-v2/shards-4/c3/active`]: 'sharded',
  [`runtime-cache/${retiredDeployed}/r1/c4/active`]: 'older layout',
  [`runtime-cache/${retiredUploaded}/r2-v2/d1/active`]: 'uploaded only',
  [`runtime-cache/${candidate}/r2-v2/e1/active`]: 'candidate',
  [`runtime-cache/${foreign}/r2-v2/f1/active`]: 'foreign',
  [`runtime-cache/${retiredDeployed}-copy/r2-v2/g1/active`]: 'similar prefix',
  'runtime-cache/README': 'loose',
  [`runtime-cache-archive/${retiredDeployed}/r2-v2/h1/active`]: 'sibling root',
  'packages/p1/drafts/d1/asset': 'business object',
};
const retiredKeys = Object.keys(objects).filter((key) => (
  key.startsWith(`runtime-cache/${retiredDeployed}/`) || key.startsWith(`runtime-cache/${retiredUploaded}/`)
));

let miniflare: Miniflare;
let r2: Awaited<ReturnType<Miniflare['getR2Bucket']>>;

// Pages of two objects exercise every cursor path of the real R2 listing.
function fixtureBucket(failingKeys: ReadonlySet<string> = new Set()): CacheBucket {
  return {
    async list({ prefix, delimiter, cursor }) {
      const page = await r2.list({ prefix, delimiter, cursor, limit: 2 });
      return {
        objects: page.objects.map(({ key, size }) => ({ key, size })),
        prefixes: page.delimitedPrefixes,
        cursor: page.truncated ? page.cursor : undefined,
      };
    },
    async delete(keys) {
      await r2.delete(keys.filter((key) => !failingKeys.has(key)));
      if (keys.some((key) => failingKeys.has(key))) throw new Error('injected delete failure');
    },
  };
}

function source(history: readonly Deployment[] = deployments): DeploymentSource {
  return { deployments: async () => history, versions: async () => versions };
}

async function snapshot(): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  let cursor: string | undefined;
  do {
    const page = await r2.list({ cursor });
    for (const object of page.objects) result[object.key] = object.etag;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return result;
}

function without(state: Record<string, string>, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(state).filter(([key]) => !keys.includes(key)));
}

const targets = [
  { versionId: retiredDeployed, layouts: ['r1', 'r2-v2', 'r2-v2/shards-4'] },
  { versionId: retiredUploaded, layouts: ['r2-v2'] },
];

beforeAll(async () => {
  miniflare = new Miniflare({
    workers: [{
      config: {
        name: 'response-store-retention-fixture',
        compatibilityDate: '2026-10-12',
        manifest: {
          mainModule: 'worker.mjs',
          modules: {
            'worker.mjs': {
              type: 'esm',
              contents: 'export default { fetch() { return new Response(null, { status: 204 }); } };',
            },
          },
        },
        env: { CACHE_BODIES: { type: 'r2', name: 'response-store-retention-fixture' } },
      },
    }],
  });
  r2 = await miniflare.getR2Bucket('CACHE_BODIES');
});

afterAll(async () => {
  await miniflare.dispose();
});

beforeEach(async () => {
  const existing = Object.keys(await snapshot());
  if (existing.length > 0) await r2.delete(existing);
  for (const [key, body] of Object.entries(objects)) await r2.put(key, body);
});

describe('Response Store version retirement against local R2', () => {
  it('inventories every version prefix without deleting anything', async () => {
    const before = await snapshot();
    const inventory = await runPromise(takeInventory({
      bucket: fixtureBucket(), source: source(), policy, now, maxPagesPerPrefix: 10,
    }));

    expect(inventory.prefixes.map(({ prefix, class: kind }) => [prefix, kind])).toEqual([
      [`runtime-cache/${active}/`, 'active'],
      [`runtime-cache/${rollback}/`, 'rollback-protected'],
      [`runtime-cache/${retiredDeployed}-copy/`, 'unknown'],
      [`runtime-cache/${retiredDeployed}/`, 'retired'],
      [`runtime-cache/${retiredUploaded}/`, 'retired'],
      [`runtime-cache/${candidate}/`, 'rollback-protected'],
      [`runtime-cache/${foreign}/`, 'unknown'],
    ]);
    expect(inventory.prefixes.find(({ versionId }) => versionId === retiredDeployed)).toMatchObject({
      objects: 4,
      bytes: ['retired 1', 'retired two', 'sharded', 'older layout'].join('').length,
      complete: true,
      layouts: ['r1', 'r2-v2', 'r2-v2/shards-4'],
    });
    expect(inventory.looseObjects).toEqual(['runtime-cache/README']);
    expect(await snapshot()).toEqual(before);
  });

  it('reports a bounded listing as incomplete', async () => {
    const inventory = await runPromise(takeInventory({
      bucket: fixtureBucket(), source: source(), policy, now, maxPagesPerPrefix: 1,
    }));

    expect(inventory.prefixes.find(({ versionId }) => versionId === retiredDeployed))
      .toMatchObject({ objects: 2, complete: false });
  });

  it('removes whole retired prefixes, keeps everything else and can be repeated', async () => {
    const before = await snapshot();

    const receipt = await runPromise(retireVersions({ bucket: fixtureBucket(), source: source(), policy, targets, now }));

    expect(receipt.versions).toEqual([
      expect.objectContaining({
        versionId: retiredDeployed, outcome: 'removed', objectsDeleted: 4, remainingObjects: 0, failures: [],
      }),
      expect.objectContaining({
        versionId: retiredUploaded, outcome: 'removed', objectsDeleted: 1, bytesDeleted: 13, remainingObjects: 0,
      }),
    ]);
    expect(receipt.metadataStorage).toEqual({
      outcome: 'deferred',
      reason: expect.any(String),
      durableObjectNames: [
        `${retiredDeployed}:r2-v2`,
        ...[0, 1, 2, 3].map((index) => `${retiredDeployed}:r2-v2:metadata-shard:${index}-of-4`),
        `${retiredUploaded}:r2-v2`,
      ],
    });
    const after = await snapshot();
    expect(after).toEqual(without(before, retiredKeys));

    const repeated = await runPromise(retireVersions({ bucket: fixtureBucket(), source: source(), policy, targets, now }));

    expect(repeated.versions.map(({ outcome, objectsDeleted }) => [outcome, objectsDeleted]))
      .toEqual([['already-absent', 0], ['already-absent', 0]]);
    expect(await snapshot()).toEqual(after);
  });

  it('deletes nothing when a planned version returned to the deployment history', async () => {
    const before = await snapshot();
    const rolledBack = [{ createdOn: at(0.1), versionIds: [retiredDeployed] }, ...deployments];

    await expect(runPromise(retireVersions({
      bucket: fixtureBucket(), source: source(rolledBack), policy, targets, now,
    }))).rejects.toThrow(RetirementFenceError);
    expect(await snapshot()).toEqual(before);
  });

  it('records failed deletions and finishes them on a later run', async () => {
    const before = await snapshot();
    const failing = `runtime-cache/${retiredDeployed}/r2-v2/c2/active`;

    const partial = await runPromise(retireVersions({
      bucket: fixtureBucket(new Set([failing])), source: source(), policy, targets: targets.slice(0, 1), now,
    }));

    expect(partial.versions[0]).toMatchObject({
      outcome: 'incomplete',
      objectsDeleted: 3,
      remainingObjects: 1,
      failures: [{ key: failing, message: 'injected delete failure' }],
    });

    const retry = await runPromise(retireVersions({
      bucket: fixtureBucket(), source: source(), policy, targets: targets.slice(0, 1), now,
    }));

    expect(retry.versions[0]).toMatchObject({ outcome: 'removed', objectsDeleted: 1, remainingObjects: 0 });
    expect(await snapshot()).toEqual(without(before, retiredKeys.filter((key) => key.includes(retiredDeployed))));
  });

  it('retires a prefix larger than the provider batch limit', async () => {
    const prefix = `runtime-cache/${retiredDeployed}/`;
    const keys = Array.from({ length: 1001 }, (_, index) => `${prefix}r2-v2/${index}/active`);
    const remaining = new Set([...keys, 'business/keep']);
    const bucket: CacheBucket = {
      async list({ prefix: requestedPrefix }) {
        return {
          objects: [...remaining].filter((key) => key.startsWith(requestedPrefix))
            .map((key) => ({ key, size: 1 })),
          prefixes: [],
        };
      },
      async delete(batch) {
        if (batch.length > 1000) throw new Error('provider batch limit exceeded');
        for (const key of batch) remaining.delete(key);
      },
    };

    const receipt = await runPromise(retireVersions({ bucket, source: source(), policy, targets: targets.slice(0, 1), now }));

    expect(receipt.versions[0]).toMatchObject({
      outcome: 'removed', objectsDeleted: 1001, bytesDeleted: 1001, remainingObjects: 0, failures: [],
    });
    expect([...remaining]).toEqual(['business/keep']);
  });

  it('keeps the deletions of a run interrupted by a failed listing', async () => {
    const bucket = fixtureBucket();
    let deletions = 0;
    const interrupted: CacheBucket = {
      async list(options) {
        if (deletions > 0) throw new Error('injected listing failure');
        return bucket.list(options);
      },
      async delete(keys) {
        await bucket.delete(keys);
        deletions += 1;
      },
    };

    const failure = await runPromise(retireVersions({ bucket: interrupted, source: source(), policy, targets, now }))
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RetirementInterruptedError);
    expect((failure as RetirementInterruptedError).receipt.versions).toEqual([{
      versionId: retiredDeployed,
      outcome: 'incomplete',
      objectsDeleted: 4,
      bytesDeleted: ['retired 1', 'retired two', 'sharded', 'older layout'].join('').length,
      remainingObjects: null,
      failures: [],
      error: 'injected listing failure',
    }]);
    expect((failure as Error).cause).toEqual(new Error('injected listing failure'));
  });
});

describe('Response Store prefix classification', () => {
  const prefix = (id: string) => `runtime-cache/${id}/`;
  const classes = (overrides: Partial<Parameters<typeof classifyPrefixes>[0]>) => classifyPrefixes({
    prefixes: [prefix(rollback), prefix(retiredDeployed), prefix(retiredUploaded)],
    deployments,
    versions,
    policy,
    now,
    ...overrides,
  }).map(({ class: kind, reason }) => `${kind}: ${reason}`);

  it('never retires a lookalike prefix even if the embedded version is retired', () => {
    expect(classes({ prefixes: [`another-cache/${retiredDeployed}/`, `runtime-cache/${retiredDeployed}x`] }))
      .toEqual(['unknown: not a Worker version ID', 'unknown: not a Worker version ID']);
  });

  it('keeps explicitly retained versions', () => {
    expect(classes({ policy: { ...policy, retain: [retiredUploaded] } })[2])
      .toBe('rollback-protected: explicitly retained');
  });

  it('protects a version that left traffic within the settling window', () => {
    expect(classes({ policy: { ...policy, rollbackDepth: 0 } }).slice(0, 2)).toEqual([
      'rollback-protected: left traffic within the settling window',
      'retired: not deployed, retained or settling',
    ]);
  });

  it('extends the rollback set with the deployment depth', () => {
    expect(classes({ policy: { ...policy, rollbackDepth: 2 } })[1])
      .toBe('rollback-protected: in one of the previous 2 deployments');
  });

  it('never infers retirement without a current deployment', () => {
    expect(() => classes({ deployments: [] })).toThrow('no deployment');
  });
});
