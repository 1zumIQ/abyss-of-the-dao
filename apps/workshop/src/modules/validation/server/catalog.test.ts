import { describe, expect, it } from 'vitest';

import type { TrustedCatalogSnapshotDataV1 } from '@/modules/resolution/domain';
import type { TrustedPackageV1 } from '@/modules/resolution/domain';

import { createWorkshopValidationCatalogPort } from './catalog';

const publisherId = `pub_v1_${'a'.repeat(32)}`;

function catalogFixture(
  packages: readonly TrustedPackageV1[] = [],
): TrustedCatalogSnapshotDataV1 {
  return { cardManifests: [], packages: [...packages] };
}

function packageFixture(slug: string, version: string): TrustedPackageV1 {
  return {
    availability: 'available',
    id: `mod:${publisherId}.${slug}`,
    type: 'mod',
    releases: [{
      availability: 'available',
      version,
      artifactSha256: 'b'.repeat(64),
      blobIds: [],
      dependencies: { 'daoyuan.core': '>=4.9.0 <6.0.0' },
      conflicts: {},
      entries: [],
    }],
  };
}

describe('Workshop validation catalog port', () => {
  it('reads the catalog once per transaction', async () => {
    const transaction = {};
    let loads = 0;
    const port = createWorkshopValidationCatalogPort(async () => {
      loads += 1;
      return catalogFixture([packageFixture('alpha', '1.0.0')]);
    });

    const first = await port.readCurrent(transaction);
    const second = await port.readCurrent(transaction);

    expect(loads).toBe(1);
    expect(second).toBe(first);
  });

  it('coalesces concurrent reads on one transaction', async () => {
    const transaction = {};
    let loads = 0;
    const port = createWorkshopValidationCatalogPort(async () => {
      loads += 1;
      return catalogFixture([packageFixture('alpha', '1.0.0')]);
    });

    const [first, second] = await Promise.all([
      port.readCurrent(transaction),
      port.readCurrent(transaction),
    ]);

    expect(loads).toBe(1);
    expect(second).toBe(first);
  });

  it('reads again for a different transaction', async () => {
    let loads = 0;
    const port = createWorkshopValidationCatalogPort(async () => {
      loads += 1;
      return catalogFixture([packageFixture('alpha', '1.0.0')]);
    });

    await port.readCurrent({});
    await port.readCurrent({});

    expect(loads).toBe(2);
  });

  it('does not freeze a failed read for the rest of the transaction', async () => {
    const transaction = {};
    let loads = 0;
    const port = createWorkshopValidationCatalogPort(async () => {
      loads += 1;
      if (loads === 1) throw new Error('provider unavailable');
      return catalogFixture([packageFixture('alpha', '1.0.0')]);
    });

    await expect(port.readCurrent(transaction)).rejects.toMatchObject({
      code: 'CATALOG_SNAPSHOT_FAILED',
    });
    await expect(port.readCurrent(transaction)).resolves.toMatchObject({
      catalogHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
    });

    expect(loads).toBe(2);
  });

  it('reads without caching when the provider ignores its transaction', async () => {
    let loads = 0;
    const port = createWorkshopValidationCatalogPort(async () => {
      loads += 1;
      return catalogFixture([packageFixture('alpha', '1.0.0')]);
    });

    await port.readCurrent(undefined);
    await port.readCurrent(undefined);

    expect(loads).toBe(2);
  });
});
