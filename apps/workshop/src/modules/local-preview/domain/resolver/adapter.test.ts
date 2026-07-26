import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import { initSync, solve_json as solveJson } from '#resolver-wasm';

import { deepFreezeLocalPreviewValue } from '../actual-state';
import type { VerifiedPinnedRegistryIndexV1 } from '../pinned-registry';
import type { LocalPreviewResolutionRequestV1 } from '../proposal';
import { createLocalPreviewResolverV1 } from './adapter';
import { createJsonLocalPreviewSolverKernelV1 } from './kernel';

const CORE_ID = 'daoyuan.core';
const A_ID = 'dlc:daoyuan.a';
const B_ID = 'dlc:daoyuan.b';
const C_ID = 'dlc:daoyuan.c';
const HASHES = {
  [A_ID]: 'a'.repeat(64),
  [B_ID]: 'b'.repeat(64),
  [C_ID]: 'c'.repeat(64),
} as const;

type ReleaseFixture = Readonly<{
  version: string;
  dependencies?: Readonly<Record<string, string>>;
  conflicts?: Readonly<Record<string, string>>;
  availability?: 'available' | 'yanked';
}>;

type PackageFixture = Readonly<{
  packageId: string;
  releases: readonly ReleaseFixture[];
  availability?: 'available' | 'withdrawn';
}>;

let wasmMemory: WebAssembly.Memory;

beforeAll(() => {
  const wasmBytes = readFileSync(fileURLToPath(new URL(
    '../../../../../generated/resolver/workshop_resolver_bg.wasm',
    import.meta.url,
  )));
  wasmMemory = initSync({ module: wasmBytes }).memory;
});

function kernel() {
  return createJsonLocalPreviewSolverKernelV1({
    solveJson,
    memoryByteLength: () => wasmMemory.buffer.byteLength,
  });
}

function pinnedIndex(
  packages: readonly PackageFixture[],
): VerifiedPinnedRegistryIndexV1 {
  const current = {
    schemaVersion: 2,
    cardManifests: [{
      coreVersion: '5.2.0',
      components: [{
        id: CORE_ID,
        displayName: '道源核心',
        dependencies: {},
        conflicts: {},
      }],
      entries: [],
      source: {
        catalogVersion: 'test',
        formalName: 'Test Card',
        aliases: [],
        contentHash: `sha256:${'f'.repeat(64)}`,
      },
    }],
    packages: packages.map((pkg) => pkg.availability === 'withdrawn'
      ? {
          packageId: pkg.packageId,
          availability: 'withdrawn',
          releases: pkg.releases.map((release) => ({
            version: release.version,
            artifact: { sha256: HASHES[pkg.packageId as keyof typeof HASHES] },
            dependencies: release.dependencies ?? {},
            conflicts: release.conflicts ?? {},
          })),
        }
      : {
          packageId: pkg.packageId,
          type: 'dlc',
          availability: 'available',
          publisher: null,
          releases: pkg.releases.map((release) => ({
            version: release.version,
            availability: release.availability ?? 'available',
            artifact: { sha256: HASHES[pkg.packageId as keyof typeof HASHES] },
            dependencies: release.dependencies ?? {},
            conflicts: release.conflicts ?? {},
          })),
        }),
  };
  return deepFreezeLocalPreviewValue({
    sourceSchemaVersion: 2,
    identity: {
      bytes: new Uint8Array([0x7b]),
      byteLength: 1,
      sha256: '1'.repeat(64),
      canonicalJson: '{}',
    },
    current,
  }) as unknown as VerifiedPinnedRegistryIndexV1;
}

function request(options: Readonly<{
  packages: readonly Readonly<{
    packageId: string;
    installedPreference?: string | null;
    proposedVersion?: string | null;
    hardPin?: string | null;
    enabled?: boolean;
    provenance?: 'actual' | 'user' | 'solver';
  }>[];
  hardExclusions?: readonly string[];
  withCard?: boolean;
}>): LocalPreviewResolutionRequestV1 {
  return {
    schemaVersion: 1,
    actionId: 'resolve-test',
    sessionRevision: 1,
    operation: 'reconcile',
    components: options.withCard === false ? [] : [{
      componentId: CORE_ID,
      version: '5.2.0',
      enabled: true,
    }],
    packages: options.packages.map((pkg) => ({
      packageId: pkg.packageId,
      installedPreference: pkg.installedPreference ?? null,
      proposedVersion: pkg.proposedVersion ?? null,
      hardPin: pkg.hardPin ?? null,
      enabled: pkg.enabled ?? true,
      provenance: pkg.provenance ?? 'user',
    })),
    hardExclusions: [...(options.hardExclusions ?? [])],
  };
}

function release(
  version: string,
  dependencies: Readonly<Record<string, string>> = { [CORE_ID]: '^5.2.0' },
  conflicts: Readonly<Record<string, string>> = {},
): ReleaseFixture {
  return { version, dependencies, conflicts };
}

function resolver(packages: readonly PackageFixture[], options: Readonly<{
  isCancelled?: () => boolean;
}> = {}) {
  return createLocalPreviewResolverV1({
    registryIndex: pinnedIndex(packages),
    kernel: kernel(),
    isCancelled: options.isCancelled,
  });
}

describe('local PubGrub resolver adapter', () => {
  it('backtracks across versions instead of returning the fixed false UNSAT', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [
        release('2.0.0', { [CORE_ID]: '^5.2.0', [C_ID]: '^2.0.0' }),
        release('1.0.0', { [CORE_ID]: '^5.2.0', [C_ID]: '^1.0.0' }),
      ],
    }, {
      packageId: B_ID,
      releases: [release('1.0.0', { [CORE_ID]: '^5.2.0', [C_ID]: '^1.0.0' })],
    }, {
      packageId: C_ID,
      releases: [release('2.0.0'), release('1.0.0')],
    }]).resolveDetailed(request({
      packages: [{ packageId: A_ID }, { packageId: B_ID }],
    }));

    expect(result.result).toEqual({
      status: 'resolved',
      packages: [{
        packageId: A_ID,
        packageType: 'dlc',
        version: '1.0.0',
        artifactSha256: HASHES[A_ID],
      }, {
        packageId: B_ID,
        packageType: 'dlc',
        version: '1.0.0',
        artifactSha256: HASHES[B_ID],
      }, {
        packageId: C_ID,
        packageType: 'dlc',
        version: '1.0.0',
        artifactSha256: HASHES[C_ID],
      }],
      diagnosticCodes: [],
    });
    expect(result.metrics).toMatchObject({
      solverIterations: expect.any(Number),
      decisions: expect.any(Number),
      wasmMemoryByteLength: expect.any(Number),
    });
    expect(result.metrics?.wasmMemoryByteLength).toBeGreaterThan(0);
  });

  it('uses installed preference, then exact pin, then descending SemVer', async () => {
    const subject = resolver([{
      packageId: A_ID,
      releases: [release('3.0.0'), release('2.0.0'), release('1.0.0')],
    }]);

    await expect(subject.resolve(request({
      packages: [{ packageId: A_ID, installedPreference: '1.0.0' }],
    }))).resolves.toMatchObject({ packages: [{ version: '1.0.0' }] });
    await expect(subject.resolve(request({
      packages: [{
        packageId: A_ID,
        installedPreference: '1.0.0',
        hardPin: '2.0.0',
      }],
    }))).resolves.toMatchObject({ packages: [{ version: '2.0.0' }] });
    await expect(subject.resolve(request({
      packages: [{ packageId: A_ID }],
    }))).resolves.toMatchObject({ packages: [{ version: '3.0.0' }] });
  });

  it('backs off a conflicting release and exposes public conflict reasons when forced', async () => {
    const subject = resolver([{
      packageId: A_ID,
      releases: [
        release('2.0.0', { [CORE_ID]: '^5.2.0' }, { [B_ID]: '^1.0.0' }),
        release('1.0.0'),
      ],
    }, {
      packageId: B_ID,
      releases: [release('1.0.0')],
    }]);

    const fallback = await subject.resolve(request({
      packages: [{ packageId: A_ID }, { packageId: B_ID }],
    }));
    expect(fallback.status).toBe('resolved');
    expect(fallback.packages).toContainEqual(expect.objectContaining({
      packageId: A_ID,
      version: '1.0.0',
    }));

    const forced = await subject.resolveDetailed(request({
      packages: [{ packageId: A_ID, hardPin: '2.0.0' }, { packageId: B_ID }],
    }));
    expect(forced.result).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_CONFLICT', 'DEPENDENCY_UNSATISFIABLE'],
    });
    expect(forced.reasons).toContainEqual({
      schemaVersion: 1,
      kind: 'conflict',
      sourceNodeId: A_ID,
      sourceVersion: '2.0.0',
      targetNodeId: B_ID,
      range: '^1.0.0',
      targetVersions: ['1.0.0'],
    });
    expect(JSON.stringify(forced.reasons)).not.toContain('@daoyuan/');
  });

  it.each([
    ['hard exclusion', [
      'DEPENDENCY_UNSATISFIABLE',
      'HARD_EXCLUSION_REQUIRED',
    ], { hardExclusions: [C_ID] }],
    ['disabled dependency', [
      'DEPENDENCY_UNSATISFIABLE',
      'DISABLED_DEPENDENCY_REQUIRED',
    ], { includeDisabled: true }],
  ] as const)('keeps %s as a hard user boundary', async (
    _label,
    diagnosticCodes,
    options,
  ) => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { [CORE_ID]: '^5.2.0', [C_ID]: '^1.0.0' })],
    }, {
      packageId: C_ID,
      releases: [release('1.0.0')],
    }]).resolve(request({
      packages: [
        { packageId: A_ID },
        ...('includeDisabled' in options && options.includeDisabled
          ? [{ packageId: C_ID, enabled: false }]
          : []),
      ],
      hardExclusions: 'hardExclusions' in options ? options.hardExclusions : [],
    }));

    expect(result).toMatchObject({ status: 'unsatisfiable', diagnosticCodes });
  });

  it.each([
    ['yanked release', {
      availability: 'available' as const,
      releases: [{ ...release('1.0.0'), availability: 'yanked' as const }],
    }],
    ['withdrawn package', {
      availability: 'withdrawn' as const,
      releases: [release('1.0.0')],
    }],
  ])('does not select a %s for a new closure', async (_label, packageState) => {
    const result = await resolver([{
      packageId: A_ID,
      ...packageState,
    }]).resolve(request({
      packages: [{ packageId: A_ID, hardPin: '1.0.0' }],
    }));

    expect(result).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: expect.arrayContaining([
        'DEPENDENCY_UNSATISFIABLE',
        'HARD_PIN_UNAVAILABLE',
      ]),
    });
  });

  it('rejects a selected dependency cycle after version solving', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { [B_ID]: '^1.0.0' })],
    }, {
      packageId: B_ID,
      releases: [release('1.0.0', { [CORE_ID]: '^5.2.0', [A_ID]: '^1.0.0' })],
    }]).resolveDetailed(request({ packages: [{ packageId: A_ID }] }));

    expect(result.result).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_CYCLE', 'DEPENDENCY_UNSATISFIABLE'],
    });
    expect(result.reasons).toContainEqual({
      schemaVersion: 1,
      kind: 'dependency-cycle',
      nodeIds: [A_ID, B_ID],
    });
  });

  it('solves package-only intent while card context is still pending', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0')],
    }]).resolve(request({
      packages: [{ packageId: A_ID }],
      withCard: false,
    }));

    expect(result).toMatchObject({ status: 'resolved', packages: [{ packageId: A_ID }] });
  });

  it('maps cancellation and malformed kernel output to no-verdict states', async () => {
    const packages = [{ packageId: A_ID, releases: [release('1.0.0')] }];
    await expect(resolver(packages, { isCancelled: () => true }).resolve(request({
      packages: [{ packageId: A_ID }],
    }))).resolves.toEqual({
      status: 'incomplete',
      packages: [],
      diagnosticCodes: [],
      reason: 'cancelled',
    });

    const invalid = createLocalPreviewResolverV1({
      registryIndex: pinnedIndex(packages),
      kernel: {
        solve: async () => ({ status: 'future-result' }),
        memoryByteLength: () => null,
      },
    });
    await expect(invalid.resolve(request({
      packages: [{ packageId: A_ID }],
    }))).resolves.toEqual({
      status: 'incomplete',
      packages: [],
      diagnosticCodes: ['RESOLUTION_RESULT_INVALID'],
      reason: 'resolution-incomplete',
    });
  });

  it('is independent of package, request, and relation insertion order', async () => {
    const canonicalPackages: readonly PackageFixture[] = [{
      packageId: A_ID,
      releases: [release('1.0.0', {
        [CORE_ID]: '^5.2.0',
        [C_ID]: '^1.0.0',
      })],
    }, {
      packageId: B_ID,
      releases: [release('1.0.0')],
    }, {
      packageId: C_ID,
      releases: [release('1.0.0')],
    }];
    const permutedPackages: readonly PackageFixture[] = [{
      ...canonicalPackages[2]!,
    }, {
      ...canonicalPackages[1]!,
    }, {
      ...canonicalPackages[0]!,
      releases: [release('1.0.0', {
        [C_ID]: '^1.0.0',
        [CORE_ID]: '^5.2.0',
      })],
    }];

    const canonical = await resolver(canonicalPackages).resolveDetailed(request({
      packages: [{ packageId: A_ID }, { packageId: B_ID }],
    }));
    const permuted = await resolver(permutedPackages).resolveDetailed(request({
      packages: [{ packageId: B_ID }, { packageId: A_ID }],
    }));

    expect(permuted.result).toEqual(canonical.result);
    expect(permuted.reasons).toEqual(canonical.reasons);
  });
});
