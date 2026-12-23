import { describe, expect, it, vi } from 'vitest';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
} from '@daoyuan/domain/normalized-image';
import { WORKSHOP_PACKAGE_TITLE_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';
import { DYMOD_MAX_ENTRY_DOCUMENT_BYTES } from '@daoyuan/domain/dymod/build-profile';
import { dymodManifestPayloadSourceSchemaV3 } from '@daoyuan/domain/dymod/manifest-wire';
import type { TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution/contracts';

import {
  DymodArchiveError,
  inspectDymodRawZipProfile,
} from '@daoyuan/domain/dymod/archive-profile';

import { buildDymodArchive, rebuildSignedDymodArchive } from './builder';
import { readDymodArchive } from './reader';
import {
  createDymodTestBuild,
  dymodTestEntryId,
} from '@daoyuan/rules/testing/dymod-archive-fixtures';
import {
  createDymodTestWorldbook,
} from '@daoyuan/domain/mod-content/testing/fixtures';

/** Manifest v1/v2 entry indexes predate scripts and operations. */
function scriptlessEntries<Entry extends Readonly<{ type: string; operation?: string }>>(
  entries: Readonly<Record<string, Entry>>,
): Record<string, Omit<Exclude<Entry, { type: 'script' } | { operation: 'replace' }>, 'operation'>> {
  return Object.fromEntries(Object.entries(entries).map(([entryId, entry]) => {
    if (entry.type === 'script') throw new Error('Historical manifests cannot contain scripts');
    if (entry.operation !== undefined) throw new Error('Historical manifests cannot state operations');
    return [entryId, entry as unknown as Omit<Exclude<Entry, { type: 'script' } | { operation: 'replace' }>, 'operation'>];
  }));
}

describe('deterministic Dymod archive builder', () => {
  it('reconstructs a sealed archive with its original signature and exact bytes', async () => {
    const fixture = createDymodTestBuild();
    const sealed = await buildDymodArchive(fixture.input, fixture.options);
    const rebuilt = await rebuildSignedDymodArchive({
      manifest: sealed.manifest,
      files: fixture.input.files,
    }, {
      expectedSigningKeyId: fixture.options.expectedSigningKeyId,
      signatureVerifier: fixture.options.signatureVerifier,
      verificationContext: fixture.options.verificationContext,
    });
    expect(rebuilt.artifactBytes).toEqual(sealed.artifactBytes);
    expect(rebuilt.manifest).toEqual(sealed.manifest);
  });

  it('refuses to rebuild a sealed manifest with an own __proto__ relation key', async () => {
    const fixture = createDymodTestBuild();
    const sealed = await buildDymodArchive(fixture.input, fixture.options);
    const manifest = structuredClone(sealed.manifest);
    Object.defineProperty(manifest.payload.dependencies, '__proto__', { enumerable: true, value: '^1.0.0' });

    // The signature covers the original payload, so only the manifest schema sees the extra key.
    await expect(rebuildSignedDymodArchive({ manifest, files: fixture.input.files }, fixture.options))
      .rejects.toMatchObject({ issues: [expect.objectContaining({ path: ['payload', 'dependencies', '__proto__'] })] });
  });

  it('reconstructs the historical V1 golden ZIP from the pre-upgrade implementation', async () => {
    const fixture = createDymodTestBuild({ assetCount: 2, manifestVersion: 3 });
    const { contentVersion, openingPresets, ordering, entries, ...source } = dymodManifestPayloadSourceSchemaV3.parse(fixture.input.manifestPayloadSource);
    const { openingPresetOrder, scriptOrder, ...historicalOrdering } = ordering;
    void contentVersion; void openingPresets; void openingPresetOrder; void scriptOrder;
    const historical = await buildDymodArchive({
      manifestVersion: 1,
      manifestPayloadSource: { ...source, entries: scriptlessEntries(entries), ordering: historicalOrdering },
      files: fixture.input.files,
    }, fixture.options);
    const replayed = await rebuildSignedDymodArchive({
      manifest: historical.manifest,
      files: fixture.input.files,
    }, {
      expectedSigningKeyId: fixture.options.expectedSigningKeyId,
      signatureVerifier: fixture.options.signatureVerifier,
      verificationContext: fixture.options.verificationContext,
    });
    // Frozen golden from db875d0814dd69ec7dc820d820e0d01bb8eea975's
    // archive-builder.test.ts; its fixture differs only by the new preset fields.
    expect(replayed.artifactSha256).toBe('3ed0aee9c8063f66e119b56164282a62d627f92fe273edb5a2d032b40db45950');
    expect(replayed.artifactBytes).toEqual(historical.artifactBytes);
    expect(replayed.manifest.schemaVersion).toBe(1);
  });

  it('reconstructs the historical V2 golden ZIP from the pre-script implementation', async () => {
    const fixture = createDymodTestBuild({ assetCount: 2, manifestVersion: 3 });
    const { contentVersion, ordering, entries, ...source } = dymodManifestPayloadSourceSchemaV3.parse(fixture.input.manifestPayloadSource);
    const { scriptOrder, ...historicalOrdering } = ordering;
    void contentVersion; void scriptOrder;
    const historical = await buildDymodArchive({
      manifestVersion: 2,
      manifestPayloadSource: { ...source, entries: scriptlessEntries(entries), ordering: historicalOrdering },
      files: fixture.input.files,
    }, fixture.options);
    const replayed = await rebuildSignedDymodArchive({
      manifest: historical.manifest,
      files: fixture.input.files,
    }, {
      expectedSigningKeyId: fixture.options.expectedSigningKeyId,
      signatureVerifier: fixture.options.signatureVerifier,
      verificationContext: fixture.options.verificationContext,
    });
    // Frozen golden of the V2 writer before script entries existed.
    expect(replayed.artifactSha256).toBe('38549d4c84d8ce3fdf63d4c4ac9590343d4489c5a68fbb22b46a0572a7ac9e00');
    expect(replayed.artifactBytes).toEqual(historical.artifactBytes);
    expect(replayed.manifest.schemaVersion).toBe(2);
  });

  it('reconstructs the historical V3 golden ZIP with release-keyed images', async () => {
    const fixture = createDymodTestBuild({ assetCount: 2, manifestVersion: 3 });
    const historical = await buildDymodArchive(fixture.input, fixture.options);
    const replayed = await rebuildSignedDymodArchive({
      manifest: historical.manifest,
      files: fixture.input.files,
    }, {
      expectedSigningKeyId: fixture.options.expectedSigningKeyId,
      signatureVerifier: fixture.options.signatureVerifier,
      verificationContext: fixture.options.verificationContext,
    });
    // Frozen golden of the V3 writer before package-shared images; it was the
    // current-output golden until Manifest v4.
    expect(replayed.artifactSha256).toBe('0651bad2ee27c1c02ee44843ef7820bc05896da5c57d23178f776dff9f5ddd05');
    expect(replayed.artifactBytes).toEqual(historical.artifactBytes);
    expect(replayed.manifest.schemaVersion).toBe(3);
  });

  it('produces a byte-identical golden artifact from equivalent insertion order', async () => {
    const firstFixture = createDymodTestBuild({ assetCount: 2 });
    const first = await buildDymodArchive(firstFixture.input, firstFixture.options);

    const reversedAssets = Object.fromEntries(
      Object.entries(firstFixture.input.manifestPayloadSource.assets).reverse(),
    );
    const equivalentInput = {
      manifestPayloadSource: {
        ...structuredClone(firstFixture.input.manifestPayloadSource),
        assets: reversedAssets,
      },
      files: [...firstFixture.input.files].reverse(),
    };
    const second = await buildDymodArchive(equivalentInput, firstFixture.options);

    expect(second.artifactBytes).toEqual(first.artifactBytes);
    expect(second.artifactSha256).toBe(first.artifactSha256);
    expect(first.manifest.schemaVersion).toBe(4);
    expect(first.artifactSha256).toBe(
      '5f077de9b90122797e1249d568847dec33e7536cb1cb13b96da52460fa97345b',
    );
    expect(inspectDymodRawZipProfile(first.artifactBytes).entries.map(({ path }) => path)).toEqual([
      'manifest.json',
      'README.md',
      `worldbooks/${dymodTestEntryId}.json`,
    ]);
  });

  it('returns immutable manifest state and defensive byte snapshots', async () => {
    const fixture = createDymodTestBuild();
    const built = await buildDymodArchive(fixture.input, fixture.options);
    const originalArtifactByte = built.artifactBytes[0];
    const originalFileByte = built.files[0].bytes[0];

    built.artifactBytes[0] ^= 0xff;
    built.files[0].bytes[0] ^= 0xff;

    expect(built.artifactBytes[0]).toBe(originalArtifactByte);
    expect(built.files[0].bytes[0]).toBe(originalFileByte);
    expect(Object.isFrozen(built.manifest)).toBe(true);
    expect(Object.isFrozen(built.manifest.payload)).toBe(true);
    expect(Object.isFrozen(built.manifest.payload.package)).toBe(true);
  });

  it('uses the same strict reader as the final self-check', async () => {
    const fixture = createDymodTestBuild();
    const verify = vi.fn(fixture.options.signatureVerifier.verify);
    const built = await buildDymodArchive(fixture.input, {
      ...fixture.options,
      signatureVerifier: { verify },
    });

    expect(verify).toHaveBeenCalledTimes(1);
    await expect(readDymodArchive(built.artifactBytes, {
      ...fixture.options,
      expectedArtifactSha256: built.artifactSha256,
    })).resolves.toMatchObject({ artifactSha256: built.artifactSha256 });
  });

  it('rejects oversized build input before signing or copying it', async () => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    const oversizedInput = {
      ...fixture.input,
      files: [{
        path: `worldbooks/${dymodTestEntryId}.json`,
        bytes: new Uint8Array(DYMOD_MAX_ENTRY_DOCUMENT_BYTES + 1),
      }],
    };

    await expect(buildDymodArchive(oversizedInput, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
    })).rejects.toMatchObject({ code: 'ARCHIVE_ENTRY_LIMIT_EXCEEDED' });
    expect(sign).not.toHaveBeenCalled();
  });

  it('rejects changed file bytes after signing even when the build owns the supplied buffer', async () => {
    const { input, options } = createDymodTestBuild();
    await expect(buildDymodArchive(input, {
      ...options,
      filesOwned: true,
      manifestSigner: {
        ...options.manifestSigner,
        async sign(unsigned) {
          const signed = await options.manifestSigner.sign(unsigned);
          input.files[0]!.bytes[0] ^= 1;
          return signed;
        },
      },
    })).rejects.toMatchObject({ code: 'FILE_INTEGRITY_INVALID' });
  });

  it('checks the current catalog if it changes during signing', async () => {
    const { input, options } = createDymodTestBuild();
    const context = structuredClone(options.verificationContext);
    await expect(buildDymodArchive(input, {
      ...options,
      verificationContext: context,
      manifestSigner: {
        ...options.manifestSigner,
        async sign(unsigned) {
          const signed = await options.manifestSigner.sign(unsigned);
          context.trustedCatalog.cardManifests.length = 0;
          return signed;
        },
      },
    })).rejects.toMatchObject({ code: 'DEPENDENCY_CLOSURE_INVALID' });
  });

  it('does not permit a signer to change the frozen payload', async () => {
    const fixture = createDymodTestBuild();
    await expect(buildDymodArchive(fixture.input, {
      ...fixture.options,
      manifestSigner: {
        keyId: fixture.options.manifestSigner.keyId,
        async sign(input) {
          const signed = await fixture.options.manifestSigner.sign(input);
          if (signed.schemaVersion !== 4) throw new Error('Expected current manifest');
          return {
            ...signed,
            payload: {
              ...signed.payload,
              package: { ...signed.payload.package, displayName: 'Changed' },
            },
          };
        },
      },
    })).rejects.toEqual(expect.objectContaining({
      code: 'MANIFEST_INVALID',
    } satisfies Partial<DymodArchiveError>));
  });

  it('freezes an independent payload snapshot across an async signer hand-off', async () => {
    const fixture = createDymodTestBuild();
    let mutationFailed = false;
    const built = await buildDymodArchive(fixture.input, {
      ...fixture.options,
      manifestSigner: {
        keyId: fixture.options.manifestSigner.keyId,
        async sign(input) {
          await Promise.resolve();
          try {
            (input.payload.package as { displayName: string }).displayName = 'Tampered';
          } catch {
            mutationFailed = true;
          }
          return fixture.options.manifestSigner.sign(input);
        },
      },
    });

    expect(mutationFailed).toBe(true);
    expect(built.manifest.payload.package.displayName).toBe('Snow');
  });

  it('runs complete dependency closure before calling the signer', async () => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    const invalidInput = {
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        dependencies: { 'daoyuan.core': '^9.0.0' },
      },
    };

    await expect(buildDymodArchive(invalidInput, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
    })).rejects.toMatchObject({ code: 'DEPENDENCY_CLOSURE_INVALID' });
    expect(sign).not.toHaveBeenCalled();
  });

  it('rejects prototype-named relation keys instead of silently dropping them', async () => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    const dependencies = JSON.parse(
      '{"daoyuan.core":"^5.2.0","__proto__":"^1.0.0"}',
    ) as Record<string, string>;

    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        dependencies,
      },
    }, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
    })).rejects.toMatchObject({ code: 'MANIFEST_INVALID' });
    expect(sign).not.toHaveBeenCalled();
  });

  it('rejects payload accessors without invoking them or signing', async () => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    const dependencyGetter = vi.fn(() => ({ 'daoyuan.core': '^5.2.0' }));
    const hostileSource = { ...fixture.input.manifestPayloadSource };
    Object.defineProperty(hostileSource, 'dependencies', {
      enumerable: true,
      get: dependencyGetter,
    });
    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: hostileSource,
    }, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
    })).rejects.toMatchObject({ code: 'MANIFEST_INVALID' });
    expect(dependencyGetter).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
  });

  it('rejects an oversized manifest title before calling the signer', async () => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    const invalidInput = {
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        package: {
          ...fixture.packageIdentity,
          displayName: 'x'.repeat(WORKSHOP_PACKAGE_TITLE_MAX_LENGTH + 1),
        },
      },
    };

    await expect(buildDymodArchive(invalidInput, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
    })).rejects.toMatchObject({ code: 'MANIFEST_INVALID' });
    expect(sign).not.toHaveBeenCalled();
  });

  it('accepts a 240-byte path and rejects 241 bytes before signing', async () => {
    const acceptedFixture = createDymodTestBuild();
    const acceptedPath = `assets/${'a'.repeat(229)}.css`;
    const acceptedSign = vi.fn(acceptedFixture.options.manifestSigner.sign);
    await expect(buildDymodArchive({
      manifestPayloadSource: {
        ...acceptedFixture.input.manifestPayloadSource,
        ordering: {
          ...acceptedFixture.input.manifestPayloadSource.ordering,
          styleOrder: [acceptedPath],
        },
      },
      files: [...acceptedFixture.input.files, {
        path: acceptedPath,
        bytes: new Uint8Array(),
      }],
    }, {
      ...acceptedFixture.options,
      manifestSigner: {
        keyId: acceptedFixture.options.manifestSigner.keyId,
        sign: acceptedSign,
      },
    })).resolves.toMatchObject({ manifest: { payload: { files: expect.any(Array) } } });
    expect(new TextEncoder().encode(acceptedPath)).toHaveLength(240);
    expect(acceptedSign).toHaveBeenCalledTimes(1);

    const rejectedFixture = createDymodTestBuild();
    const rejectedPath = `assets/${'a'.repeat(230)}.css`;
    const rejectedSign = vi.fn(rejectedFixture.options.manifestSigner.sign);
    await expect(buildDymodArchive({
      manifestPayloadSource: {
        ...rejectedFixture.input.manifestPayloadSource,
        ordering: {
          ...rejectedFixture.input.manifestPayloadSource.ordering,
          styleOrder: [rejectedPath],
        },
      },
      files: [...rejectedFixture.input.files, {
        path: rejectedPath,
        bytes: new Uint8Array(),
      }],
    }, {
      ...rejectedFixture.options,
      manifestSigner: {
        keyId: rejectedFixture.options.manifestSigner.keyId,
        sign: rejectedSign,
      },
    })).rejects.toMatchObject({ code: 'ARCHIVE_PATH_INVALID' });
    expect(new TextEncoder().encode(rejectedPath)).toHaveLength(241);
    expect(rejectedSign).not.toHaveBeenCalled();
  });

  it('resolves components present in only a subset of trusted core versions', async () => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    const cardManifests: TrustedCatalogSnapshotDataV2['cardManifests'] = [{
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core' as const,
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }, {
        id: 'daoyuan.worldbook.core' as const,
        required: false,
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    }, {
      coreVersion: '5.3.0',
      cardManifestHash: `sha256:${'d'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core' as const,
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }];

    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        dependencies: { 'daoyuan.worldbook.core': '^5.2.0' },
      },
    }, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
      verificationContext: {
        ...fixture.options.verificationContext,
        trustedCatalog: { cardManifests, packages: [] },
      },
    })).resolves.toMatchObject({ manifest: { payload: { package: fixture.packageIdentity } } });
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it('treats soft-deleted dependency targets as known but unavailable', async () => {
    const fixture = createDymodTestBuild();
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    const dependencyId = 'dlc:daoyuan.foundation' as const;
    await expect(buildDymodArchive({
      ...fixture.input,
      manifestPayloadSource: {
        ...fixture.input.manifestPayloadSource,
        dependencies: { [dependencyId]: '^1.0.0' },
      },
    }, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
      verificationContext: {
        ...fixture.options.verificationContext,
        trustedCatalog: {
          ...fixture.options.verificationContext.trustedCatalog,
          packages: [{
            availability: 'unavailable',
            id: dependencyId,
            type: 'dlc',
            reason: 'soft_deleted',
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
          }],
        },
      },
    })).rejects.toMatchObject({ code: 'DEPENDENCY_CLOSURE_INVALID' });
    expect(sign).not.toHaveBeenCalled();
  });

  it('signs and verifies a full 1 GiB image inventory without embedding image bytes', async () => {
    const fixture = createDymodTestBuild({ assetCount: 1_024 });
    for (const blob of fixture.input.manifestPayloadSource.blobs) blob.byteLength = 1024 * 1024;
    const built = await buildDymodArchive(fixture.input, fixture.options);
    expect(built.manifest.payload.blobs).toHaveLength(1_024);
    expect(built.artifactBytes.byteLength).toBeLessThan(2 * 1024 * 1024);
  });

  it('rechecks all image release limits before signing', async () => {
    const cases = [
      (() => {
        const fixture = createDymodTestBuild({ assetCount: 1 });
        fixture.input.manifestPayloadSource.blobs[0].height =
          WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1;
        return fixture;
      })(),
      (() => {
        const fixture = createDymodTestBuild({ assetCount: 1 });
        fixture.input.manifestPayloadSource.blobs[0].byteLength =
          WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + 1;
        return fixture;
      })(),
      createDymodTestBuild({ assetCount: 1_025 }),
      (() => {
        const fixture = createDymodTestBuild({ assetCount: 129 });
        fixture.input.manifestPayloadSource.blobs.forEach((blob) => {
          blob.byteLength = WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
        });
        return fixture;
      })(),
    ];

    for (const [index, fixture] of cases.entries()) {
      const sign = vi.fn(fixture.options.manifestSigner.sign);
      await expect(buildDymodArchive(fixture.input, {
        ...fixture.options,
        manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
      })).rejects.toMatchObject({ code: index === 3 ? 'RESOURCE_CLOSURE_INVALID' : 'MANIFEST_INVALID' });
      expect(sign).not.toHaveBeenCalled();
    }
  });

  it.each(['worldbook', 'character'] as const)(
    'rejects a %s image URL outside the signed manifest asset closure',
    async (kind) => {
      const fixture = createDymodTestBuild({ assetCount: 1 });
      const entryPath = kind === 'character'
        ? `characters/${dymodTestEntryId}.json` as const
        : `worldbooks/${dymodTestEntryId}.json` as const;
      const sourceEntryPath = `worldbooks/${dymodTestEntryId}.json`;
      const input = {
        manifestPayloadSource: {
          ...fixture.input.manifestPayloadSource,
          entries: {
            [dymodTestEntryId]: {
              type: kind,
              path: entryPath,
              defaultEnabled: true,
            },
          },
        },
        files: [
          ...fixture.input.files.filter(({ path }) => path !== sourceEntryPath),
          {
            path: entryPath,
            bytes: new TextEncoder().encode(canonicalizeJson({
              displayName: `Hostile ${kind}`,
              worldbook: createDymodTestWorldbook(),
              images: [{
                url: 'https://evil.example/outside.webp',
                theme: 'default',
                tags: ['hostile'],
              }],
            })),
          },
        ],
      };
      const sign = vi.fn(fixture.options.manifestSigner.sign);

      await expect(buildDymodArchive(input, {
        ...fixture.options,
        manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
      })).rejects.toMatchObject({ code: 'SEMANTIC_CLOSURE_INVALID' });
      expect(sign).not.toHaveBeenCalled();
    },
  );

  it('fails before signing when the operation is already aborted', async () => {
    const fixture = createDymodTestBuild();
    const controller = new AbortController();
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    const reason = new Error('stop');
    controller.abort(reason);

    await expect(buildDymodArchive(fixture.input, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
      signal: controller.signal,
    })).rejects.toBe(reason);
    expect(sign).not.toHaveBeenCalled();
  });

  it('binds the archive to the expected public package lineage', async () => {
    const fixture = createDymodTestBuild();
    await expect(buildDymodArchive(fixture.input, {
      ...fixture.options,
      verificationContext: {
        ...fixture.options.verificationContext,
        expectedPackage: {
          ...fixture.packageIdentity,
          version: '1.0.1',
        },
      },
    })).rejects.toMatchObject({ code: 'RESOURCE_CLOSURE_INVALID' });
  });

  it('signs the current Manifest v4 by default and the shipped v3 only when asked', async () => {
    const current = createDymodTestBuild({ assetCount: 1 });
    const historical = createDymodTestBuild({ assetCount: 1, manifestVersion: 3 });
    expect((await buildDymodArchive(current.input, current.options)).manifest.schemaVersion).toBe(4);
    expect((await buildDymodArchive(historical.input, historical.options)).manifest.schemaVersion).toBe(3);
  });

  it.each([
    ['Manifest v4 over release-keyed image URLs', 3, 4],
    ['Manifest v3 over package-shared image URLs', 4, 3],
  ] as const)('refuses to sign %s', async (_name, layoutOf, manifestVersion) => {
    const fixture = createDymodTestBuild({ assetCount: 1, manifestVersion: layoutOf });
    const sign = vi.fn(fixture.options.manifestSigner.sign);
    await expect(buildDymodArchive({ ...fixture.input, manifestVersion }, {
      ...fixture.options,
      manifestSigner: { keyId: fixture.options.manifestSigner.keyId, sign },
    })).rejects.toMatchObject({ code: 'RESOURCE_CLOSURE_INVALID' });
    expect(sign).not.toHaveBeenCalled();
  });
});

describe('verified manifest hand-off', () => {
  it('freezes the historical wire value before invoking an injected verifier', async () => {
    const fixture = createDymodTestBuild();
    const built = await buildDymodArchive(fixture.input, fixture.options);
    let mutationFailed = false;

    const result = await readDymodArchive(built.artifactBytes, {
      ...fixture.options,
      signatureVerifier: {
        verify(manifest) {
          expect(Object.isFrozen(manifest)).toBe(true);
          expect(Object.isFrozen(manifest.payload.package)).toBe(true);
          try {
            (manifest.payload.package as { displayName: string }).displayName = 'Tampered';
          } catch {
            mutationFailed = true;
          }
        },
      },
    });

    expect(mutationFailed).toBe(true);
    expect(result.manifest.payload.package.displayName).toBe('Snow');
  });
});
