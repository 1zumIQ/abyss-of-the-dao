import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { initSync, solve_json as solveJson } from '@daoyuan/previewer/resolver-wasm';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';

import { deepFreezeLocalPreviewValue } from '@daoyuan/previewer/domain/actual-state';
import type { VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';
import type { LocalPreviewResolutionRequestV1 } from '@daoyuan/previewer/domain/proposal';
import type { RegistryCardManifestV1 } from '@daoyuan/domain/registry/snapshot';
import { createLocalPreviewResolverV1 } from './adapter';
import {
  createJsonLocalPreviewSolverKernelV1,
  LocalPreviewSolverFailureError,
} from './kernel';
import { decodeLocalPreviewSolverOutputV1, type LocalPreviewSolverInputV1 } from './wire';

const CORE_ID = 'daoyuan.core';
const A_ID = 'dlc:daoyuan.a';
const B_ID = 'dlc:daoyuan.b';
const C_ID = 'dlc:daoyuan.c';
const V53_PACKAGE_ID = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.brave_kira';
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
  runtimeEntries?: number;
}>;

type PackageFixture = Readonly<{
  packageId: string;
  releases: readonly ReleaseFixture[];
  availability?: 'available' | 'withdrawn';
}>;

let wasmMemory: WebAssembly.Memory;

beforeAll(() => {
  const wasmBytes = readFileSync(fileURLToPath(new URL(
    '../../../generated/resolver/workshop_resolver_bg.wasm',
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
            contentVersion: 1,
            counts: {worldbookEntries: release.runtimeEntries ?? 1, characterEntries: 0, regexEntries: 0, openingPresets: release.runtimeEntries === 0 ? 1 : 0},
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
    provenance?: 'actual' | 'user' | 'solver';
  }>[];
  hardExclusions?: readonly string[];
  withCard?: boolean;
  retainedComponentIds?: readonly string[];
  implementationPreference?: Readonly<{
    preferredComponentId: string;
    candidateComponentIds: readonly [string, string];
  }> | null;
}>): LocalPreviewResolutionRequestV1 {
  const coreVersion = options.withCard === false ? null : '5.2.0';
  return {
    schemaVersion: 1,
    actionId: 'resolve-test',
    sessionRevision: 1,
    operation: 'reconcile',
    coreVersion,
    availableComponents: coreVersion === null ? [] : [{
      componentId: CORE_ID,
      version: coreVersion,
    }],
    rootComponents: coreVersion === null
      ? []
      : [...(options.retainedComponentIds ?? [CORE_ID])],
    preferredComponents: [],
    excludedComponents: [],
    implementationPreferences: coreVersion === null
      || options.implementationPreference == null
      ? []
      : [{
          ...options.implementationPreference,
          candidateComponentIds: [
            ...options.implementationPreference.candidateComponentIds,
          ],
          version: coreVersion,
        }],
    packages: options.packages.map((pkg) => ({
      packageId: pkg.packageId,
      installedPreference: pkg.installedPreference ?? null,
      proposedVersion: pkg.proposedVersion ?? null,
      hardPin: pkg.hardPin ?? null,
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

async function v53Resolver(packageRelations?: Readonly<{
  dependencies?: Readonly<Record<string, string>>;
  conflicts?: Readonly<Record<string, string>>;
}>) {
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
      packages: packageRelations === undefined ? [] : [{
        packageId: V53_PACKAGE_ID,
        type: 'mod',
        availability: 'available',
        publisher: null,
        releases: [{
          version: '1.0.0',
          availability: 'available',
          contentVersion: 1,
          counts: {worldbookEntries: 1, characterEntries: 0, regexEntries: 0, openingPresets: 0},
          artifact: { sha256: 'b'.repeat(64) },
          dependencies: packageRelations.dependencies ?? {},
          conflicts: packageRelations.conflicts ?? {},
        }],
      }],
    },
  }) as unknown as VerifiedPinnedRegistryIndexV1;
  return {
    manifest,
    registryIndex,
    subject: createLocalPreviewResolverV1({ registryIndex, kernel: kernel() }),
  };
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

function componentCandidates(
  manifest: RegistryCardManifestV1,
  componentIds: readonly string[],
) {
  const available = new Set(componentIds);
  return manifest.components
    .filter(({ id }) => available.has(id))
    .map(({ id }) => ({ componentId: id, version: manifest.coreVersion }));
}

function ordinaryComponentPreferenceRequest(
  manifest: RegistryCardManifestV1,
  componentId: string,
): LocalPreviewResolutionRequestV1 {
  return {
    schemaVersion: 1,
    actionId: 'resolve-ordinary-preference',
    sessionRevision: 1,
    operation: 'reconcile',
    coreVersion: manifest.coreVersion,
    availableComponents: componentCandidates(manifest, [CORE_ID, componentId]),
    rootComponents: [CORE_ID],
    preferredComponents: [componentId],
    excludedComponents: [],
    implementationPreferences: [],
    packages: [],
    hardExclusions: [],
  };
}

function fakeSolverMetrics(solverIterations: number, elapsedMs: number) {
  return {
    solverIterations,
    decisions: solverIterations,
    dependencyLookups: solverIterations,
    prioritizations: solverIterations,
    maxConflictCount: 0,
    elapsedMs,
  };
}

describe('local PubGrub resolver adapter', () => {
  it('excludes pure preset versions from roots and transitive runtime dependency candidates', async () => {
    const registryIndex = pinnedIndex([
      {packageId: A_ID, releases: [{version: '1.0.0', dependencies: {[B_ID]: '^1.0.0', [CORE_ID]: '^5.2.0'}}]},
      {packageId: B_ID, releases: [{version: '1.0.0', runtimeEntries: 0}]},
    ]);
    const subject = createLocalPreviewResolverV1({registryIndex, kernel: kernel()});
    for (const packageId of [A_ID, B_ID]) {
      const result = await subject.resolve(request({packages: [{packageId}]}));
      expect(result.status).not.toBe('resolved');
      expect(result.packages).toEqual([]);
    }
  });

  it('keeps the preferred Legacy implementation without requiring Manifest-wide intent', async () => {
    const { manifest, subject } = await v53Resolver();

    const legacyId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy;
    const workshopId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
    await expect(subject.resolve({
      schemaVersion: 1,
      actionId: 'resolve-v53-components',
      sessionRevision: 1,
      operation: 'reconcile',
      coreVersion: manifest.coreVersion,
      availableComponents: componentCandidates(manifest, [
        CORE_ID,
        legacyId,
        workshopId,
      ]),
      rootComponents: [CORE_ID],
      preferredComponents: [],
      excludedComponents: [],
      implementationPreferences: [{
        preferredComponentId: legacyId,
        version: manifest.coreVersion,
        candidateComponentIds: [legacyId, workshopId],
      }],
      packages: [],
      hardExclusions: [],
    })).resolves.toEqual({
      status: 'resolved',
      components: [
        { componentId: CORE_ID, version: manifest.coreVersion },
        { componentId: legacyId, version: manifest.coreVersion },
      ],
      packages: [],
      diagnosticCodes: [],
    });
  });

  it('selects a conflicting Regex implementation required by a package', async () => {
    const legacyId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy;
    const workshopId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
    const { manifest, subject } = await v53Resolver({
      dependencies: { [workshopId]: '^5.3.0' },
    });

    const result = await subject.resolve({
      schemaVersion: 1,
      actionId: 'install-package-with-workshop-implementation',
      sessionRevision: 1,
      operation: 'reconcile',
      coreVersion: manifest.coreVersion,
      availableComponents: componentCandidates(manifest, [
        CORE_ID,
        legacyId,
        workshopId,
      ]),
      rootComponents: [CORE_ID],
      preferredComponents: [],
      excludedComponents: [],
      implementationPreferences: [{
        preferredComponentId: legacyId,
        version: manifest.coreVersion,
        candidateComponentIds: [legacyId, workshopId],
      }],
      packages: [{
        packageId: V53_PACKAGE_ID,
        installedPreference: null,
        proposedVersion: '1.0.0',
        hardPin: null,
        provenance: 'user',
      }],
      hardExclusions: [],
    });

    expect(result).toMatchObject({
      status: 'resolved',
      components: expect.arrayContaining([
        { componentId: workshopId, version: '5.3.0' },
      ]),
      packages: [expect.objectContaining({
        packageId: V53_PACKAGE_ID,
        version: '1.0.0',
      })],
    });
    expect(result).not.toMatchObject({
      components: expect.arrayContaining([
        { componentId: legacyId, version: '5.3.0' },
      ]),
    });
  });

  it('falls back to Workshop when the preferred Legacy peer conflicts with the closure', async () => {
    const legacyId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy;
    const workshopId = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
    const { manifest, subject } = await v53Resolver({
      dependencies: { [CORE_ID]: '^5.3.0' },
      conflicts: { [legacyId]: '^5.3.0' },
    });

    await expect(subject.resolve({
      schemaVersion: 1,
      actionId: 'fallback-to-workshop-implementation',
      sessionRevision: 1,
      operation: 'reconcile',
      coreVersion: manifest.coreVersion,
      availableComponents: componentCandidates(manifest, [
        CORE_ID,
        legacyId,
        workshopId,
      ]),
      rootComponents: [CORE_ID],
      preferredComponents: [],
      excludedComponents: [],
      implementationPreferences: [{
        preferredComponentId: legacyId,
        version: manifest.coreVersion,
        candidateComponentIds: [legacyId, workshopId],
      }],
      packages: [{
        packageId: V53_PACKAGE_ID,
        installedPreference: null,
        proposedVersion: '1.0.0',
        hardPin: null,
        provenance: 'user',
      }],
      hardExclusions: [],
    })).resolves.toMatchObject({
      status: 'resolved',
      components: expect.arrayContaining([
        { componentId: workshopId, version: manifest.coreVersion },
      ]),
    });
  });

  it('drops a preferred ordinary CardComponent when a package conflicts with it', async () => {
    const statusbarId = 'daoyuan.regex.core.mvu.statusbar';
    const { manifest, subject } = await v53Resolver({
      dependencies: { [CORE_ID]: '^5.3.0' },
      conflicts: { [statusbarId]: '^5.3.0' },
    });

    const result = await subject.resolve({
      schemaVersion: 1,
      actionId: 'replace-built-in-statusbar',
      sessionRevision: 1,
      operation: 'reconcile',
      coreVersion: manifest.coreVersion,
      availableComponents: componentCandidates(manifest, [CORE_ID, statusbarId]),
      rootComponents: [CORE_ID],
      preferredComponents: [statusbarId],
      excludedComponents: [],
      implementationPreferences: [],
      packages: [{
        packageId: V53_PACKAGE_ID,
        installedPreference: null,
        proposedVersion: '1.0.0',
        hardPin: null,
        provenance: 'user',
      }],
      hardExclusions: [],
    });

    expect(result).toMatchObject({
      status: 'resolved',
      components: [{ componentId: CORE_ID, version: manifest.coreVersion }],
      packages: [expect.objectContaining({ packageId: V53_PACKAGE_ID })],
    });
  });

  it('shares one iteration and duration budget across component preference attempts', async () => {
    const statusbarId = 'daoyuan.regex.core.mvu.statusbar';
    const { manifest, registryIndex } = await v53Resolver();
    const solverInputs: LocalPreviewSolverInputV1[] = [];
    const subject = createLocalPreviewResolverV1({
      registryIndex,
      maxSolverIterations: 10,
      maxDurationMs: 10_000,
      kernel: {
        async solve(input) {
          solverInputs.push(input);
          if (solverInputs.length === 1) {
            return {
              schemaVersion: 1,
              status: 'resolved',
              selections: [{ nodeId: CORE_ID, versionId: 1 }],
              metrics: fakeSolverMetrics(6, 2_000),
            };
          }
          return {
            schemaVersion: 1,
            status: 'incomplete',
            reason: 'resource-exhausted',
            metrics: fakeSolverMetrics(4, 1),
          };
        },
        memoryByteLength: () => 0,
      },
    });

    await expect(subject.resolve(
      ordinaryComponentPreferenceRequest(manifest, statusbarId),
    )).resolves.toEqual({
      status: 'incomplete',
      packages: [],
      diagnosticCodes: [],
      reason: 'resource-exhausted',
    });
    expect(solverInputs).toHaveLength(2);
    expect(solverInputs[0]?.limits).toMatchObject({
      maxSolverIterations: 10,
    });
    expect(solverInputs[1]?.limits.maxSolverIterations).toBe(4);
    expect(solverInputs[1]?.limits.maxDurationMs).toBeGreaterThan(0);
    expect(solverInputs[1]?.limits.maxDurationMs).toBeLessThanOrEqual(8_000);
  });

  it('does not start another preference solve after request cancellation', async () => {
    const statusbarId = 'daoyuan.regex.core.mvu.statusbar';
    const { manifest, registryIndex } = await v53Resolver();
    let cancelled = false;
    const solve = vi.fn(async () => {
      cancelled = true;
      return {
        schemaVersion: 1 as const,
        status: 'resolved' as const,
        selections: [{ nodeId: CORE_ID, versionId: 1 }],
        metrics: fakeSolverMetrics(1, 0),
      };
    });
    const subject = createLocalPreviewResolverV1({
      registryIndex,
      isCancelled: () => cancelled,
      kernel: {
        solve,
        memoryByteLength: () => 0,
      },
    });

    await expect(subject.resolve(
      ordinaryComponentPreferenceRequest(manifest, statusbarId),
    )).resolves.toEqual({
      status: 'incomplete',
      packages: [],
      diagnosticCodes: [],
      reason: 'cancelled',
    });
    expect(solve).toHaveBeenCalledTimes(1);
  });

  it('does not synthesize an inactive builtin dependency as a candidate', async () => {
    const { manifest, subject } = await v53Resolver({
      dependencies: { 'daoyuan.realm.immortal': '^5.3.0' },
    });

    await expect(subject.resolve({
      schemaVersion: 1,
      actionId: 'missing-builtin-dependency',
      sessionRevision: 1,
      operation: 'reconcile',
      coreVersion: manifest.coreVersion,
      availableComponents: componentCandidates(manifest, [CORE_ID]),
      rootComponents: [CORE_ID],
      preferredComponents: [],
      excludedComponents: [],
      implementationPreferences: [],
      packages: [{
        packageId: V53_PACKAGE_ID,
        installedPreference: null,
        proposedVersion: '1.0.0',
        hardPin: null,
        provenance: 'user',
      }],
      hardExclusions: [],
    })).resolves.toMatchObject({
      status: 'unsatisfiable',
      packages: [],
      diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
    });
  });

  it('selects an addressable all-off CardComponent required by a package', async () => {
    const dependencyId = 'daoyuan.realm.immortal';
    const { manifest, subject } = await v53Resolver({
      dependencies: { [dependencyId]: '^5.3.0' },
    });

    await expect(subject.resolve({
      schemaVersion: 1,
      actionId: 'install-package-with-addressable-component',
      sessionRevision: 1,
      operation: 'reconcile',
      coreVersion: manifest.coreVersion,
      availableComponents: componentCandidates(manifest, [CORE_ID, dependencyId]),
      rootComponents: [CORE_ID],
      preferredComponents: [],
      excludedComponents: [],
      implementationPreferences: [],
      packages: [{
        packageId: V53_PACKAGE_ID,
        installedPreference: null,
        proposedVersion: '1.0.0',
        hardPin: null,
        provenance: 'user',
      }],
      hardExclusions: [],
    })).resolves.toMatchObject({
      status: 'resolved',
      components: [
        { componentId: CORE_ID, version: manifest.coreVersion },
        { componentId: dependencyId, version: manifest.coreVersion },
      ],
      packages: [expect.objectContaining({ packageId: V53_PACKAGE_ID })],
    });
  });

  it('does not retain an unpinned solver-only package as an installation root', async () => {
    await expect(resolver([{
      packageId: A_ID,
      releases: [release('1.0.0')],
    }]).resolve(request({
      packages: [{ packageId: A_ID, provenance: 'solver' }],
    }))).resolves.toEqual({
      status: 'resolved',
      components: [{ componentId: CORE_ID, version: '5.2.0' }],
      packages: [],
      diagnosticCodes: [],
    });
  });

  it('returns selected packages in dependency-first load order', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', {
        [CORE_ID]: '^5.2.0',
        [B_ID]: '^1.0.0',
      })],
    }, {
      packageId: B_ID,
      releases: [release('1.0.0', { [CORE_ID]: '^5.2.0' })],
    }]).resolve(request({
      packages: [{ packageId: A_ID }],
    }));

    expect(result).toMatchObject({ status: 'resolved' });
    if (result.status !== 'resolved') throw new TypeError('Expected resolution');
    expect(result.packages.map(({ packageId }) => packageId)).toEqual([
      B_ID,
      A_ID,
    ]);
  });

  it('rejects an implementation group that is not the reviewed physical pair', async () => {
    await expect(resolver([]).resolve(request({
      packages: [],
      implementationPreference: {
        preferredComponentId: 'daoyuan.regex.unreviewed_a',
        candidateComponentIds: [
          'daoyuan.regex.unreviewed_a',
          'daoyuan.regex.unreviewed_b',
        ],
      },
    }))).resolves.toEqual({
      status: 'incomplete',
      packages: [],
      diagnosticCodes: ['RESOLUTION_RESULT_INVALID'],
      reason: 'resolution-incomplete',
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
        packageId: C_ID,
        packageType: 'dlc',
        version: '1.0.0',
        artifactSha256: HASHES[C_ID],
      }, {
        packageId: A_ID,
        packageType: 'dlc',
        version: '1.0.0',
        artifactSha256: HASHES[A_ID],
      }, {
        packageId: B_ID,
        packageType: 'dlc',
        version: '1.0.0',
        artifactSha256: HASHES[B_ID],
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

  it('uses proposed intent, installed preference, exact pin, then descending SemVer', async () => {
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
        proposedVersion: '2.0.0',
      }],
    }))).resolves.toMatchObject({ packages: [{ version: '2.0.0' }] });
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

  it('upgrades an incompatible installed preference before declaring the current graph unsatisfiable', async () => {
    const subject = resolver([{
      packageId: A_ID,
      releases: [
        release('2.0.0', { [CORE_ID]: '^5.2.0' }),
        release('1.0.0', { [CORE_ID]: '~5.1.0' }),
      ],
    }]);

    await expect(subject.resolve(request({
      packages: [{ packageId: A_ID, installedPreference: '1.0.0' }],
    }))).resolves.toMatchObject({
      status: 'resolved',
      packages: [{ packageId: A_ID, version: '2.0.0' }],
      diagnosticCodes: [],
    });
  });

  it('enforces installed-package conflicts without consulting runtime enabled state', async () => {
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

  it('keeps a hard exclusion as an installation boundary', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { [CORE_ID]: '^5.2.0', [C_ID]: '^1.0.0' })],
    }, {
      packageId: C_ID,
      releases: [release('1.0.0')],
    }]).resolve(request({
      packages: [{ packageId: A_ID }],
      hardExclusions: [C_ID],
    }));

    expect(result).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE', 'HARD_EXCLUSION_REQUIRED'],
    });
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

  it('keeps cycle exclusions local when selecting a preferred implementation', async () => {
    const { legacy, workshop } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds;
    const { manifest } = await v53Resolver();
    const index = pinnedIndex([{
      packageId: A_ID,
      releases: [
        release('2.0.0', { [CORE_ID]: '^5.3.0', [B_ID]: '*' }),
        release('1.0.0', { [CORE_ID]: '^5.3.0' }),
      ],
    }, {
      packageId: B_ID,
      releases: [
        release('2.0.0', { [CORE_ID]: '^5.3.0', [A_ID]: '^2.0.0' }),
        release('1.0.0', { [CORE_ID]: '^5.3.0' }),
      ],
    }]);
    const subject = createLocalPreviewResolverV1({
      registryIndex: {
        ...index,
        current: {
          ...index.current,
          cardManifests: [{
            ...manifest,
            components: manifest.components.map(component => component.id === legacy
              ? { ...component, conflicts: { ...component.conflicts, [A_ID]: '^1.0.0' } }
              : component),
          }],
        },
      },
      kernel: kernel(),
    });
    const result = await subject.resolve({
      ...request({ packages: [{ packageId: A_ID }] }),
      coreVersion: manifest.coreVersion,
      availableComponents: componentCandidates(manifest, [CORE_ID, legacy, workshop]),
      implementationPreferences: [{
        preferredComponentId: legacy,
        candidateComponentIds: [legacy, workshop],
        version: manifest.coreVersion,
      }],
    });

    expect(result).toMatchObject({
      status: 'resolved',
      components: expect.arrayContaining([{ componentId: legacy, version: manifest.coreVersion }]),
      packages: [
        expect.objectContaining({ packageId: B_ID, version: '1.0.0' }),
        expect.objectContaining({ packageId: A_ID, version: '2.0.0' }),
      ],
    });
  });

  it.each(['iterations', 'duration', 'cancelled'] as const)(
    'stops cycle alternatives when the shared %s budget is exhausted',
    async (stop) => {
      const realKernel = kernel();
      let cancelled = false;
      const subject = createLocalPreviewResolverV1({
        registryIndex: pinnedIndex([{
          packageId: A_ID,
          releases: [release('2.0.0', { [B_ID]: '*' }), release('1.0.0')],
        }, {
          packageId: B_ID,
          releases: [release('1.0.0', { [CORE_ID]: '^5.2.0', [A_ID]: '^2.0.0' })],
        }]),
        maxSolverIterations: 100_000,
        maxDurationMs: 10_000,
        isCancelled: () => cancelled,
        kernel: {
          async solve(input) {
            const output = decodeLocalPreviewSolverOutputV1(await realKernel.solve(input));
            if (output.status !== 'resolved') throw new Error('Expected the cyclic fixture to reach graph validation');
            if (stop === 'cancelled') cancelled = true;
            return {
              ...output,
              metrics: {
                ...output.metrics,
                ...(stop === 'iterations' ? { solverIterations: 100_000 } : {}),
                ...(stop === 'duration' ? { elapsedMs: 10_000 } : {}),
              },
            };
          },
          memoryByteLength: realKernel.memoryByteLength,
        },
      });

      await expect(subject.resolve(request({ packages: [{ packageId: A_ID }] }))).resolves.toEqual({
        status: 'incomplete',
        packages: [],
        diagnosticCodes: [],
        reason: stop === 'cancelled' ? 'cancelled' : 'resource-exhausted',
      });
    },
  );

  it('preserves an infrastructure failure while trying a cycle alternative', async () => {
    const realKernel = kernel();
    const cause = new Error('Worker transport failed');
    let solvedOnce = false;
    const subject = createLocalPreviewResolverV1({
      registryIndex: pinnedIndex([{
        packageId: A_ID,
        releases: [release('2.0.0', { [B_ID]: '*' }), release('1.0.0')],
      }, {
        packageId: B_ID,
        releases: [release('1.0.0', { [CORE_ID]: '^5.2.0', [A_ID]: '^2.0.0' })],
      }]),
      kernel: {
        async solve(input) {
          if (solvedOnce) throw cause;
          solvedOnce = true;
          return realKernel.solve(input);
        },
        memoryByteLength: realKernel.memoryByteLength,
      },
    });

    await expect(subject.resolve(request({ packages: [{ packageId: A_ID }] }))).rejects.toMatchObject({
      code: 'LOCAL_PREVIEW_SOLVER_FAILED', stage: 'solver-execution', cause,
    });
  });

  it('does not erase a component dependency while card context is absent', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0')],
    }]).resolve(request({
      packages: [{ packageId: A_ID }],
      withCard: false,
    }));

    expect(result).toMatchObject({
      status: 'unsatisfiable',
      packages: [],
      diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
    });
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

    const invalid = createLocalPreviewResolverV1({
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
    const subject = createLocalPreviewResolverV1({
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
    const subject = createLocalPreviewResolverV1({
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
