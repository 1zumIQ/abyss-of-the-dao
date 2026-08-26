import { describe, expect, it } from 'vitest';

import {
  assertWorkshopRebaselineControlTarget,
  createWorkshopRebaselineControl,
  inventoryIsAuthorizedSubset,
  readWorkshopRebaselineControl,
  recordWorkshopRebaselineAssetRawObjectKeys,
  requireWorkshopRebaselineAssetRawObjectKeys,
} from './rebaseline-control';
import type { WorkshopRebaselineTarget } from './rebaseline-contract';

const target = Object.freeze({
  environment: 'preview',
  platform: 'cloudflare',
  neonProjectId: 'polished-frog-76125629',
  databaseName: 'neondb',
  cloudflare: Object.freeze({
    workerName: 'daoyuan-workshop-preview',
    publicBucketName: 'daoyuan-workshop-preview-public',
    privateBucketName: 'daoyuan-workshop-preview-private',
    hyperdriveId: 'a'.repeat(32),
    validationWorkflowName: 'daoyuan-workshop-preview-validation',
    publicationWorkflowName: 'daoyuan-workshop-preview-publication',
  }),
} satisfies WorkshopRebaselineTarget);

function createControl() {
  return createWorkshopRebaselineControl({
    operation: 'asset-in-place',
    target,
    endpointId: 'ep-preview',
    roleName: 'neondb_owner',
    cloudflareAccountId: 'b'.repeat(32),
    targetMigrationsTreeOid: 'c'.repeat(40),
    targetCatalogManifestSha256: 'd'.repeat(64),
    publicInventory: {
      name: target.cloudflare.publicBucketName,
      objectCount: 2,
      totalBytes: 5,
      inventorySha256: 'e'.repeat(64),
      objects: [
        { key: 'indexes/a.json', size: 2 },
        { key: 'indexes/b.json', size: 3 },
      ],
    },
    privateInventory: {
      name: target.cloudflare.privateBucketName,
      objectCount: 1,
      totalBytes: 1,
      inventorySha256: 'f'.repeat(64),
      objects: [{ key: 'current.json', size: 1 }],
    },
    now: new Date('2026-08-14T00:00:00.000Z'),
    operationId: '019b0000-0000-7000-8000-000000000001',
  });
}

describe('Workshop rebaseline persistent control contract', () => {
  it('pins identities and accepts only exact remaining subsets', () => {
    const control = createControl();
    expect(() => assertWorkshopRebaselineControlTarget(control, {
      operation: 'asset-in-place',
      target,
      endpointId: 'ep-preview',
      roleName: 'neondb_owner',
      cloudflareAccountId: 'b'.repeat(32),
      targetMigrationsTreeOid: 'c'.repeat(40),
      targetCatalogManifestSha256: 'd'.repeat(64),
    })).not.toThrow();
    expect(() => assertWorkshopRebaselineControlTarget(control, {
      operation: 'destructive-reset',
      target,
      endpointId: 'ep-preview',
      roleName: 'neondb_owner',
      cloudflareAccountId: 'b'.repeat(32),
      targetMigrationsTreeOid: 'c'.repeat(40),
      targetCatalogManifestSha256: 'd'.repeat(64),
    })).toThrow('Workshop rebaseline control target does not match');
    expect(inventoryIsAuthorizedSubset({
      ...control.initialStorage.public,
      objectCount: 1,
      totalBytes: 3,
      inventorySha256: '0'.repeat(64),
      objects: [{ key: 'indexes/b.json', size: 3 }],
    }, control.initialStorage.public)).toBe(true);
    expect(inventoryIsAuthorizedSubset({
      ...control.initialStorage.public,
      objectCount: 1,
      totalBytes: 3,
      inventorySha256: '0'.repeat(64),
      objects: [{ key: 'indexes/new.json', size: 3 }],
    }, control.initialStorage.public)).toBe(false);
  });

  it('persists one immutable exact Raw key set before Asset deletion', async () => {
    const control = createControl();
    let updateCount = 0;
    const session = {
      query: async (_text: string, values?: readonly unknown[]) => {
        updateCount += 1;
        expect(JSON.parse(String(values?.[0]))).toMatchObject({
          operation: 'asset-in-place',
          assetRawObjectKeys: [
            'quarantine/first/source',
            'quarantine/second/source',
          ],
        });
        return { rows: [{ singleton: true }] };
      },
    };
    const recorded = await recordWorkshopRebaselineAssetRawObjectKeys(
      session,
      control,
      ['quarantine/first/source', 'quarantine/second/source'],
      new Date('2026-08-14T00:01:00.000Z'),
    );

    expect(recorded.assetRawObjectKeys).toEqual([
      'quarantine/first/source',
      'quarantine/second/source',
    ]);
    expect(requireWorkshopRebaselineAssetRawObjectKeys(recorded)).toEqual(
      recorded.assetRawObjectKeys,
    );
    await expect(recordWorkshopRebaselineAssetRawObjectKeys(
      session,
      recorded,
      requireWorkshopRebaselineAssetRawObjectKeys(recorded),
    )).resolves.toBe(recorded);
    expect(updateCount).toBe(1);
    await expect(recordWorkshopRebaselineAssetRawObjectKeys(
      session,
      recorded,
      ['quarantine/first/source'],
    )).rejects.toThrow('Workshop Asset rebaseline Raw inventory changed');
    await expect(recordWorkshopRebaselineAssetRawObjectKeys(
      session,
      control,
      ['quarantine/second/source', 'quarantine/first/source'],
    )).rejects.toThrow();
  });

  it('rejects Asset Raw state on a destructive checkpoint', async () => {
    const destructive = createWorkshopRebaselineControl({
      operation: 'destructive-reset',
      target,
      endpointId: 'ep-preview',
      roleName: 'neondb_owner',
      cloudflareAccountId: 'b'.repeat(32),
      targetMigrationsTreeOid: 'c'.repeat(40),
      targetCatalogManifestSha256: 'd'.repeat(64),
      publicInventory: createControl().initialStorage.public,
      privateInventory: createControl().initialStorage.private,
    });
    expect(() => requireWorkshopRebaselineAssetRawObjectKeys(destructive))
      .toThrow('Workshop Asset rebaseline Raw inventory is missing');
    await expect(recordWorkshopRebaselineAssetRawObjectKeys(
      { query: async () => ({ rows: [] }) },
      destructive,
      [],
    )).rejects.toThrow(
      'Workshop rebaseline operation does not own Asset Raw keys',
    );
  });

  it('rejects the discarded checkpoint shape instead of resuming it', async () => {
    const legacy: Record<string, unknown> = { ...createControl() };
    Reflect.deleteProperty(legacy, 'operation');
    Reflect.deleteProperty(legacy, 'assetRawObjectKeys');
    let queryCount = 0;
    await expect(readWorkshopRebaselineControl({
      query: async () => {
        queryCount += 1;
        return queryCount === 1
          ? { rows: [{ exists: true }] }
          : { rows: [{ payload: { ...legacy, schemaVersion: 1 } }] };
      },
    })).rejects.toThrow();
  });

  it('fails closed on an unknown future persisted version', async () => {
    let queryCount = 0;
    await expect(readWorkshopRebaselineControl({
      query: async () => {
        queryCount += 1;
        return queryCount === 1
          ? { rows: [{ exists: true }] }
          : { rows: [{ payload: { ...createControl(), schemaVersion: 3 } }] };
      },
    })).rejects.toThrow();
  });
});
