import { describe, expect, it, vi } from 'vitest';

import type { TrustedCatalogSnapshotDataV2 } from '@/modules/resolution/domain';

import { buildDymodArchive } from './archive-builder';
import { decodeDymodArchiveVerificationContext } from './archive-closure';
import {
  createDymodTestBuild,
  dymodTestSigningKeyId,
} from './archive-test-fixtures';

const unknownPackageId = `mod:pub_v1_${'f'.repeat(32)}.missing` as const;
const knownPackageId = 'dlc:daoyuan.foundation' as const;

function availablePackage(): TrustedCatalogSnapshotDataV2['packages'][number] {
  return {
    availability: 'available',
    id: knownPackageId,
    type: 'dlc',
    releases: [{
      availability: 'available',
      version: '1.0.0',
      artifactSha256: 'b'.repeat(64),
      blobIds: [],
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: {},
      entries: [],
    }],
  };
}

describe('Dymod dependency and conflict target closure', () => {
  it('migrates V1 verification contexts and rejects unknown future versions', () => {
    const fixture = createDymodTestBuild();
    const legacy = {
      ...fixture.options.verificationContext,
      schemaVersion: 1,
      trustedCatalog: {
        ...fixture.options.verificationContext.trustedCatalog,
        packages: [{
          availability: 'available',
          id: knownPackageId,
          type: 'dlc',
          releases: [{
            version: '1.0.0',
            artifactSha256: 'b'.repeat(64),
            blobIds: [],
            dependencies: { 'daoyuan.core': '^5.2.0' },
            conflicts: {},
            entries: [],
          }],
        }],
      },
    };

    expect(decodeDymodArchiveVerificationContext(legacy)).toMatchObject({
      schemaVersion: 2,
      trustedCatalog: {
        packages: [{
          releases: [{ availability: 'available', version: '1.0.0' }],
        }],
      },
    });
    expect(() => decodeDymodArchiveVerificationContext({
      ...fixture.options.verificationContext,
      schemaVersion: 3,
    })).toThrow();
  });

  it.each([
    ['dependency', { dependencies: { [unknownPackageId]: '^1.0.0' }, conflicts: {} }],
    ['conflict', { dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: { [unknownPackageId]: '^1.0.0' } }],
  ] as const)('rejects an unknown %s target before signing', async (relation, relations) => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);

    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        ...relations,
      },
    }, {
      ...fixture.options,
      manifestSigner: { keyId: dymodTestSigningKeyId, sign },
    })).rejects.toMatchObject({
      code: 'DEPENDENCY_CLOSURE_INVALID',
      message: expect.stringContaining(`Manifest ${relation} target`),
    });
    expect(sign).not.toHaveBeenCalled();
  });

  it('rejects a CardComponent ID absent from every trusted CardManifest', async () => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);

    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        conflicts: { 'daoyuan.桃花灼灼': '^5.2.0' },
      },
    }, {
      ...fixture.options,
      manifestSigner: { keyId: dymodTestSigningKeyId, sign },
    })).rejects.toMatchObject({ code: 'DEPENDENCY_CLOSURE_INVALID' });
    expect(sign).not.toHaveBeenCalled();
  });

  it('accepts an unselected conflict target with a trusted package identity', async () => {
    const fixture = createDymodTestBuild();

    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        conflicts: { [knownPackageId]: '^1.0.0' },
      },
    }, {
      ...fixture.options,
      verificationContext: {
        ...fixture.options.verificationContext,
        trustedCatalog: {
          ...fixture.options.verificationContext.trustedCatalog,
          packages: [availablePackage()],
        },
      },
    })).resolves.toMatchObject({
      manifest: { payload: { conflicts: { [knownPackageId]: '^1.0.0' } } },
    });
  });

  it('recognizes a Unicode component present only in another trusted core manifest', async () => {
    const fixture = createDymodTestBuild();
    const secondaryManifest: TrustedCatalogSnapshotDataV2['cardManifests'][number] = {
      coreVersion: '5.1.0',
      cardManifestHash: `sha256:${'d'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }, {
        id: 'daoyuan.桃花灼灼',
        required: false,
        dependencies: { 'daoyuan.core': '^5.1.0' },
        conflicts: {},
        entries: [],
      }],
    };

    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        conflicts: { 'daoyuan.桃花灼灼': '^5.1.0' },
      },
    }, {
      ...fixture.options,
      verificationContext: {
        ...fixture.options.verificationContext,
        trustedCatalog: {
          ...fixture.options.verificationContext.trustedCatalog,
          cardManifests: [
            ...fixture.options.verificationContext.trustedCatalog.cardManifests,
            secondaryManifest,
          ],
        },
      },
    })).resolves.toMatchObject({
      manifest: { payload: { conflicts: { 'daoyuan.桃花灼灼': '^5.1.0' } } },
    });
  });

  it('reports the first unknown target in deterministic UTF-8 order', async () => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);

    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        conflicts: {
          'dlc:daoyuan.zed': '^1.0.0',
          'dlc:daoyuan.alpha': '^1.0.0',
        },
      },
    }, {
      ...fixture.options,
      manifestSigner: { keyId: dymodTestSigningKeyId, sign },
    })).rejects.toMatchObject({
      code: 'DEPENDENCY_CLOSURE_INVALID',
      message: expect.stringContaining('dlc:daoyuan.alpha'),
    });
    expect(sign).not.toHaveBeenCalled();
  });
});
