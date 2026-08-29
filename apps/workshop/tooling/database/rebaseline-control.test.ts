import { describe, expect, it } from 'vitest';

import {
  assertWorkshopRebaselineControlTarget,
  createWorkshopRebaselineControl,
  inventoryIsAuthorizedSubset,
  readWorkshopRebaselineControl,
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
    operation: 'destructive-reset',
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
      operation: 'destructive-reset',
      target,
      endpointId: 'ep-preview',
      roleName: 'neondb_owner',
      cloudflareAccountId: 'b'.repeat(32),
      targetMigrationsTreeOid: 'c'.repeat(40),
      targetCatalogManifestSha256: 'd'.repeat(64),
    })).not.toThrow();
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

  it('rejects the discarded in-place checkpoint instead of resuming it', async () => {
    const legacy: Record<string, unknown> = {
      ...createControl(),
      operation: 'asset-in-place',
      assetRawObjectKeys: [],
    };
    let queryCount = 0;
    await expect(readWorkshopRebaselineControl({
      query: async () => {
        queryCount += 1;
        return queryCount === 1
          ? { rows: [{ exists: true }] }
          : { rows: [{ payload: legacy }] };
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
