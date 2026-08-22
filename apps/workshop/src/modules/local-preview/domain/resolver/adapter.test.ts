import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/registry/domain', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/modules/registry/domain')
  >();
  return { ...actual, requireVerifiedRegistryIndex: (input: unknown) => input };
});

import { initSync, solve_json as solveJson } from '#resolver-wasm';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { loadPublishedCardManifest } from '@daoyuan/catalog-data/workshop-card-manifests';

import { deepFreezeLocalPreviewValue } from '../actual-state';
import type { VerifiedPinnedRegistryIndexV1 } from '../pinned-registry';
import type { LocalPreviewResolutionRequestV2 } from '../proposal';
import { createLocalPreviewResolverV2 } from './adapter';
import {
  createJsonLocalPreviewSolverKernelV1,
  LocalPreviewSolverFailureError,
} from './kernel';

const CORE_ID = 'daoyuan.core';
const OPTIONAL_COMPONENT_ID = 'daoyuan.optional';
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
  componentIds: readonly string[] = [CORE_ID],
): VerifiedPinnedRegistryIndexV1 {
  const current = {
    schemaVersion: 2,
    cardManifests: [{
      coreVersion: '5.2.0',
      components: componentIds.map((componentId) => ({
        id: componentId,
        displayName: componentId === CORE_ID ? '道源核心' : '可选组件',
        dependencies: {},
        conflicts: {},
      })),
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
  componentEnabled?: boolean | null;
}>): LocalPreviewResolutionRequestV2 {
  return {
    schemaVersion: 2,
    actionId: 'resolve-test',
    sessionRevision: 1,
    operation: 'reconcile',
    components: options.withCard === false ? [] : [{
      componentId: CORE_ID,
      version: '5.2.0',
      mode: 'fixed',
      enabled: options.componentEnabled === undefined
        ? true
        : options.componentEnabled,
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
  return createLocalPreviewResolverV2({
    registryIndex: pinnedIndex(packages),
    kernel: kernel(),
    isCancelled: options.isCancelled,
  });
}

function resolvedKernel(
  selections: readonly Readonly<{ nodeId: string; versionId: number }>[],
) {
  return {
    solve: async () => ({
      schemaVersion: 1 as const,
      status: 'resolved' as const,
      selections,
      metrics: {
        solverIterations: 1,
        decisions: 1,
        dependencyLookups: 1,
        prioritizations: 1,
        maxConflictCount: 0,
        elapsedMs: 0,
      },
    }),
    memoryByteLength: () => 0,
  };
}

describe('local PubGrub resolver adapter', () => {
  it('resolves the exact v5.3 graph with one Regex implementation selected', async () => {
    const manifest = await loadPublishedCardManifest('5.3.0');
    const registryIndex = deepFreezeLocalPreviewValue({
      sourceSchemaVersion: 2,
      identity: {
        bytes: new Uint8Array([0x7b]),
        byteLength: 1,
        sha256: '1'.repeat(64),
        canonicalJson: '{}',
      },
      current: {
        schemaVersion: 2,
        cardManifests: [manifest],
        packages: [],
      },
    }) as unknown as VerifiedPinnedRegistryIndexV1;
    const subject = createLocalPreviewResolverV2({
      registryIndex,
      kernel: kernel(),
    });

    const legacyId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy;
    const workshopId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
    const result = await subject.resolve({
      schemaVersion: 2,
      actionId: 'resolve-v53-components',
      sessionRevision: 1,
      operation: 'reconcile',
      components: manifest.components.map((component) => {
        const isImplementation = component.id === (
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy
        ) || component.id === (
          WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop
        );
        return isImplementation
          ? {
              componentId: component.id,
              version: manifest.coreVersion,
              mode: 'implementation-choice' as const,
              selected: component.id === legacyId,
            }
          : {
              componentId: component.id,
              version: manifest.coreVersion,
              mode: 'fixed' as const,
              enabled: true,
            };
      }),
      packages: [],
      hardExclusions: [],
    });
    expect(result).toMatchObject({
      status: 'resolved',
      components: expect.arrayContaining([
        { componentId: legacyId, version: manifest.coreVersion },
      ]),
    });
    expect(result).not.toMatchObject({
      components: expect.arrayContaining([
        { componentId: workshopId, version: manifest.coreVersion },
      ]),
    });
  });

  it('selects a conflicting Regex implementation required by a package', async () => {
    const manifest = await loadPublishedCardManifest('5.3.0');
    const packageId = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.brave_kira';
    const legacyId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy;
    const workshopId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
    const registryIndex = deepFreezeLocalPreviewValue({
      sourceSchemaVersion: 2,
      identity: {
        bytes: new Uint8Array([0x7b]),
        byteLength: 1,
        sha256: '1'.repeat(64),
        canonicalJson: '{}',
      },
      current: {
        schemaVersion: 2,
        cardManifests: [manifest],
        packages: [{
          packageId,
          type: 'mod',
          availability: 'available',
          publisher: null,
          releases: [{
            version: '1.0.0',
            availability: 'available',
            artifact: { sha256: 'b'.repeat(64) },
            dependencies: { [workshopId]: '^5.3.0' },
            conflicts: {},
          }],
        }],
      },
    }) as unknown as VerifiedPinnedRegistryIndexV1;
    const subject = createLocalPreviewResolverV2({
      registryIndex,
      kernel: kernel(),
    });

    const result = await subject.resolve({
      schemaVersion: 2,
      actionId: 'install-package-with-workshop-implementation',
      sessionRevision: 1,
      operation: 'reconcile',
      components: manifest.components.map((component) => {
        const isImplementation = component.id === legacyId || component.id === workshopId;
        return isImplementation
          ? {
              componentId: component.id,
              version: manifest.coreVersion,
              mode: 'implementation-choice' as const,
              selected: false,
            }
          : {
              componentId: component.id,
              version: manifest.coreVersion,
              mode: 'fixed' as const,
              enabled: true,
            };
      }),
      packages: [{
        packageId,
        installedPreference: null,
        proposedVersion: '1.0.0',
        hardPin: null,
        enabled: true,
        provenance: 'user',
      }],
      hardExclusions: [],
    });

    expect(result).toMatchObject({
      status: 'resolved',
      components: expect.arrayContaining([
        { componentId: workshopId, version: '5.3.0' },
      ]),
      packages: [expect.objectContaining({ packageId, version: '1.0.0' })],
    });
    expect(result).not.toMatchObject({
      components: expect.arrayContaining([
        { componentId: legacyId, version: '5.3.0' },
      ]),
    });
  });

  it('keeps genuinely unknown component participation out of resolution', async () => {
    await expect(resolver([]).resolve(request({
      packages: [],
      componentEnabled: null,
    }))).resolves.toEqual({
      status: 'incomplete',
      packages: [],
      diagnosticCodes: ['RESOLUTION_RESULT_INVALID'],
      reason: 'resolution-incomplete',
    });
  });

  it('scopes an unavailable component to relations that actually require it', async () => {
    const packages = [{
      packageId: A_ID,
      releases: [release('1.0.0')],
    }, {
      packageId: B_ID,
      releases: [release('1.0.0', { [OPTIONAL_COMPONENT_ID]: '^5.2.0' })],
    }];
    const subject = createLocalPreviewResolverV2({
      registryIndex: pinnedIndex(packages, [CORE_ID, OPTIONAL_COMPONENT_ID]),
      kernel: kernel(),
    });
    const unavailableOptionalComponent = {
      componentId: OPTIONAL_COMPONENT_ID,
      version: '5.2.0',
      mode: 'unavailable' as const,
    };
    const components = [
      {
        componentId: CORE_ID,
        version: '5.2.0',
        mode: 'fixed' as const,
        enabled: true,
      },
      unavailableOptionalComponent,
    ];

    await expect(subject.resolve({
      ...request({
        packages: [{ packageId: A_ID, proposedVersion: '1.0.0' }],
      }),
      components,
    })).resolves.toMatchObject({
      status: 'resolved',
      components: [{ componentId: CORE_ID, version: '5.2.0' }],
      packages: [expect.objectContaining({ packageId: A_ID })],
    });

    await expect(subject.resolve({
      ...request({
        packages: [{ packageId: B_ID, proposedVersion: '1.0.0' }],
      }),
      components,
    })).resolves.toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: [
        'DEPENDENCY_UNSATISFIABLE',
        'UNAVAILABLE_DEPENDENCY_REQUIRED',
      ],
    });
  });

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
      components: [{ componentId: CORE_ID, version: '5.2.0' }],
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

  it('keeps domain cancellation separate from invalid solver infrastructure output', async () => {
    const packages = [{ packageId: A_ID, releases: [release('1.0.0')] }];
    await expect(resolver(packages, { isCancelled: () => true }).resolve(request({
      packages: [{ packageId: A_ID }],
    }))).resolves.toEqual({
      status: 'incomplete',
      packages: [],
      diagnosticCodes: [],
      reason: 'cancelled',
    });

    const invalid = createLocalPreviewResolverV2({
      registryIndex: pinnedIndex(packages),
      kernel: {
        solve: async () => ({ status: 'future-result' }),
        memoryByteLength: () => null,
      },
    });
    const failure = await invalid.resolve(request({
      packages: [{ packageId: A_ID }],
    })).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LocalPreviewSolverFailureError);
    expect(failure).toMatchObject({ stage: 'output-validation' });
  });

  it.each([
    ['dependency range', [
      {
        packageId: A_ID,
        releases: [release('1.0.0', {
          [CORE_ID]: '^5.2.0',
          [B_ID]: '^2.0.0',
        })],
      },
      {
        packageId: B_ID,
        releases: [release('1.0.0'), release('2.0.0')],
      },
    ]],
    ['declared conflict', [
      {
        packageId: A_ID,
        releases: [release(
          '1.0.0',
          { [CORE_ID]: '^5.2.0' },
          { [B_ID]: '^1.0.0' },
        )],
      },
      {
        packageId: B_ID,
        releases: [release('1.0.0')],
      },
    ]],
  ] as const)('rejects a kernel assignment that violates a %s', async (
    _constraint,
    packages,
  ) => {
    const subject = createLocalPreviewResolverV2({
      registryIndex: pinnedIndex(packages),
      kernel: resolvedKernel([
        { nodeId: CORE_ID, versionId: 1 },
        { nodeId: A_ID, versionId: 1 },
        { nodeId: B_ID, versionId: 1 },
      ]),
    });

    const failure = await subject.resolve(request({
      packages: [{ packageId: A_ID }, { packageId: B_ID }],
    })).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LocalPreviewSolverFailureError);
    expect(failure).toMatchObject({ stage: 'output-validation' });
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

  it('compiles the catalog once and sends only the reachable graph per action', async () => {
    const unrelated = Array.from({ length: 200 }, (_, index) => ({
      packageId: `dlc:daoyuan.unrelated_${index.toString().padStart(3, '0')}`,
      releases: [release('1.0.0')],
    }));
    const solverInputs: unknown[] = [];
    const subject = createLocalPreviewResolverV2({
      registryIndex: pinnedIndex([
        { packageId: A_ID, releases: [release('1.0.0')] },
        ...unrelated,
      ]),
      kernel: {
        async solve(input) {
          solverInputs.push(input);
          return {
            schemaVersion: 1,
            status: 'incomplete',
            reason: 'resource-exhausted',
            metrics: {
              solverIterations: 0,
              decisions: 0,
              dependencyLookups: 0,
              prioritizations: 0,
              maxConflictCount: 0,
              elapsedMs: 0,
            },
          };
        },
        memoryByteLength: () => 0,
      },
    });
    const action = request({ packages: [{ packageId: A_ID }] });

    await subject.resolve(action);
    await subject.resolve(action);

    expect(solverInputs).toHaveLength(2);
    expect((solverInputs[0] as { nodes: unknown[] }).nodes).toHaveLength(2);
    expect((solverInputs[1] as { nodes: unknown[] }).nodes).toHaveLength(2);
    expect((solverInputs[0] as { nodes: { nodeId: string }[] }).nodes
      .map(({ nodeId }) => nodeId)).toEqual([A_ID, CORE_ID].sort());
    expect(subject.compilationMetrics()).toEqual({
      catalogCompilations: 1,
      resolutions: 2,
      catalogNodes: 202,
      reachableNodes: 2,
    });
  });
});
