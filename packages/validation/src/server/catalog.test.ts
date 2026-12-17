import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { describe, expect, it } from 'vitest';

import type {
  TrustedCatalogSnapshotDataV2,
  TrustedPackageV2,
} from '@daoyuan/domain/resolution/contracts';
import { WorkshopValidationError } from '@daoyuan/validation/domain';

import { createWorkshopValidationCatalogPort } from './catalog';

const publisherId = `pub_v1_${'a'.repeat(32)}`;

function catalogFixture(
  packages: readonly TrustedPackageV2[] = [],
): TrustedCatalogSnapshotDataV2 {
  return { cardManifests: [], packages: [...packages] };
}

function packageFixture(slug: string, version: string): TrustedPackageV2 {
  return {
    availability: 'available',
    id: `mod:${publisherId}.${slug}`,
    type: 'mod',
    releases: [{
      contentVersion: 1,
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
  it('freezes an immutable catalog identity', async () => {
    const port = createWorkshopValidationCatalogPort(async () => (
      catalogFixture([packageFixture('alpha', '1.0.0')])
    ));

    const catalog = await port.readCurrent({});

    expect(catalog.catalogHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(catalog.canonicalBytes).toBe(Buffer.byteLength(
      canonicalJsonIdentity(catalog.envelope).canonicalJson,
      'utf8',
    ));
    expect(catalog.envelope.data.packages).toMatchObject([
      { id: `mod:${publisherId}.alpha` },
    ]);
    expect(Object.isFrozen(catalog)).toBe(true);
    expect(Object.isFrozen(catalog.envelope.data.packages)).toBe(true);
  });

  it('owns its frozen projection without freezing or retaining provider data', async () => {
    const source = catalogFixture([packageFixture('alpha', '1.0.0')]);
    const catalog = await createWorkshopValidationCatalogPort(async () => source)
      .readCurrent(undefined);

    source.packages[0]!.releases[0]!.version = '2.0.0';

    expect(Object.isFrozen(source.packages)).toBe(false);
    expect(catalog.envelope.data.packages[0]?.releases[0]?.version).toBe('1.0.0');
  });

  it('reports a catalog that cannot be frozen as CATALOG_SNAPSHOT_FAILED', async () => {
    const port = createWorkshopValidationCatalogPort(async () => {
      throw new Error('provider unavailable');
    });

    await expect(port.readCurrent({})).rejects.toMatchObject({
      code: 'CATALOG_SNAPSHOT_FAILED',
    });
  });

  it('rejects a provider catalog that is not a valid trusted snapshot', async () => {
    const port = createWorkshopValidationCatalogPort(async () => (
      catalogFixture([{
        ...packageFixture('snow', '1.0.0'),
        id: 'dlc:daoyuan.snow',
      }])
    ));

    await expect(port.readCurrent({})).rejects.toMatchObject({
      code: 'CATALOG_SNAPSHOT_FAILED',
    });
  });

  it('keeps a typed provider error instead of masking it', async () => {
    const failure = new WorkshopValidationError('DRAFT_NOT_FOUND', 'missing draft');
    const port = createWorkshopValidationCatalogPort(async () => {
      throw failure;
    });

    await expect(port.readCurrent({})).rejects.toBe(failure);
  });
});
