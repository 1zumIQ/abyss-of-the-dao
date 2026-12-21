import { describe, expect, it, vi } from 'vitest';

import type { TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution/contracts';

import { buildDymodArchive } from './builder';
import { decodeDymodArchiveVerificationContext } from './closure';
import {
  createDymodTestBuild,
  dymodTestSigningKeyId,
} from '@daoyuan/rules/testing/dymod-archive-fixtures';

const unknownPackageId = `mod:pub_v1_${'f'.repeat(32)}.missing` as const;
const knownPackageId = 'dlc:daoyuan.foundation' as const;

/** A thrown ZodError, identified by one issue's path and code. */
const zodIssue = (path: readonly PropertyKey[], code: string) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code })]) });

function availablePackage(): TrustedCatalogSnapshotDataV2['packages'][number] {
  return {
    availability: 'available',
    id: knownPackageId,
    type: 'dlc',
    releases: [{
      contentVersion: 1,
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
  it('accepts only current verification contexts and rejects malformed versions', () => {
    const fixture = createDymodTestBuild();
    expect(decodeDymodArchiveVerificationContext(
      fixture.options.verificationContext,
    )).toEqual(fixture.options.verificationContext);
    expect(() => decodeDymodArchiveVerificationContext({
      ...fixture.options.verificationContext,
      schemaVersion: 2,
    })).toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
    expect(() => decodeDymodArchiveVerificationContext({
      ...fixture.options.verificationContext,
      trustedCatalog: { packages: [] },
    })).toThrow(zodIssue(['trustedCatalog', 'cardManifests'], 'invalid_type'));
    expect(() => decodeDymodArchiveVerificationContext({
      ...fixture.options.verificationContext,
      schemaVersion: 3,
    })).toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
  });

  it.each([
    ['dependency', { dependencies: { [unknownPackageId]: '^1.0.0' }, conflicts: {} }],
    ['conflict', { dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: { [unknownPackageId]: '^1.0.0' } }],
  ] as const)('rejects an unknown %s target before signing', async (_relation, relations) => {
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
      // The error carries only a code; its message names the unknown target.
      message: expect.stringContaining(unknownPackageId),
    });
    expect(sign).not.toHaveBeenCalled();
  });

  it.each([
    ['a dependency on the character-injection component', {
      dependencies: { 'daoyuan.regex.workshop_character_injection': '^5.2.0' },
      conflicts: {},
    }],
    ['a dependency on another card component', {
      dependencies: { 'daoyuan.core': '^5.2.0', 'daoyuan.realm.xuantian': '^5.2.0' },
      conflicts: {},
    }],
    ['a conflict on a card component', {
      dependencies: { 'daoyuan.core': '^5.2.0' },
      conflicts: { 'daoyuan.桃花灼灼': '^5.2.0' },
    }],
  ] as const)('keeps the signed history of %s absent from the single-core catalog', async (_case, relations) => {
    // Shipped releases may name card components; the catalog of one core no
    // longer lists them, and installation reads them through the historical
    // relation mapping rather than the archive closure rejecting them.
    const fixture = createDymodTestBuild();

    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        ...relations,
      },
    }, fixture.options)).resolves.toMatchObject({
      manifest: { payload: relations },
    });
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
      // The error carries only a code; its message names the first unknown target in path order.
      message: expect.stringContaining('dlc:daoyuan.alpha'),
    });
    expect(sign).not.toHaveBeenCalled();
  });
});
