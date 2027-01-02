import { commitProposalAction } from '../../../testing/proposal-actions';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { loadPublishedCardCoreSnapshot } from '@daoyuan/card-data/manifests';
import { cardDlcs } from '@daoyuan/content/workshop-identity';
import { initSync, solve_json as solveJson } from '@daoyuan/previewer/resolver-wasm';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';

import {
  deepFreezeLocalPreviewValue, type LocalPreviewActualCoreV1, type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import type { VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';
import {
  automaticBuiltinDlcs, createLocalPreviewProposalStateV1, prepareLocalPreviewProposalActionV1,
  type LocalPreviewResolutionRequestV1,
  type LocalPreviewResolutionResultV1,
} from '@daoyuan/previewer/domain/proposal';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import { createLocalPreviewResolverV1 } from './adapter';
import {
  createJsonLocalPreviewSolverKernelV1,
  LocalPreviewSolverFailureError,
} from './kernel';
import { decodeLocalPreviewSolverOutputV1, localPreviewSolverInputSchemaV1 } from './wire';

const CORE_ID = 'daoyuan.core';
const A_ID = 'dlc:daoyuan.a';
const B_ID = 'dlc:daoyuan.b';
const C_ID = 'dlc:daoyuan.c';
const POOL_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId;
const INJECTION_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;
const LEGACY_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.legacy;
const HASHES: Readonly<Record<string, string>> = {
  [A_ID]: 'a'.repeat(64),
  [B_ID]: 'b'.repeat(64),
  [C_ID]: 'c'.repeat(64),
  [POOL_ID]: 'd'.repeat(64),
};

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

beforeAll(() => {
  const wasmBytes = readFileSync(fileURLToPath(new URL(
    '../../../generated/resolver/workshop_resolver_bg.wasm',
    import.meta.url,
  )));
  initSync({ module: wasmBytes });
});

function kernel() {
  return createJsonLocalPreviewSolverKernelV1({
    solveJson,
  });
}

/**
 * A pinned Index as shipped: its CardManifests still list card components,
 * which resolution never reads as nodes.
 */
function pinnedIndex(
  packages: readonly PackageFixture[],
  coreVersions: readonly string[] = ['5.2.0'],
): VerifiedPinnedRegistryIndexV1 {
  const current = {
    schemaVersion: 2,
    cardManifests: coreVersions.map((coreVersion) => ({
      coreVersion,
      components: [{
        id: CORE_ID,
        displayName: '道源核心',
        dependencies: {},
        conflicts: {},
      }, {
        id: LEGACY_ID,
        displayName: 'Legacy',
        dependencies: {},
        conflicts: { [A_ID]: '*' },
      }],
      entries: [],
      source: {
        catalogVersion: 'test',
        formalName: 'Test Card',
        aliases: [],
        contentHash: `sha256:${'f'.repeat(64)}`,
      },
    })),
    packages: packages.map((pkg) => pkg.availability === 'withdrawn'
      ? {
          packageId: pkg.packageId,
          availability: 'withdrawn',
          releases: pkg.releases.map((release) => ({
            version: release.version,
            artifact: { sha256: HASHES[pkg.packageId] },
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
            artifact: { sha256: HASHES[pkg.packageId] },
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
  coreVersion?: string;
}>): LocalPreviewResolutionRequestV1 {
  return {
    operation: 'reconcile',
    coreVersion: options.withCard === false ? null : options.coreVersion ?? '5.2.0',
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

/** Proposal ports over a real resolver that records each result. */
function proposalPorts(subject: ReturnType<typeof resolver>) {
  const solved: unknown[] = [];
  const ports = {
    resolver: { resolve: async (request: LocalPreviewResolutionRequestV1) => {
      const result = await subject.resolve(request);
      solved.push(result);
      return result;
    } },
    releaseDefaults: { hydrate: async (packages: readonly Readonly<{
      packageId: string; packageType: 'dlc' | 'mod'; version: string; artifactSha256: string;
    }>[]) => ({ status: 'complete' as const, releases: packages.map(pkg => ({ ...pkg, entries: [] })) }) },
  };
  return { solved, ports };
}

/** An exact 5.2.0 card that offers injection, with its recorded membership and packages. */
function actualCard(
  membership: Pick<LocalPreviewActualCoreV1, 'installedBuiltinDlcs' | 'automaticBuiltinDlcs'> = {},
  packages: LocalPreviewActualStateV1['packages'] = [],
): LocalPreviewActualStateV1 {
  return {
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1, regexExecution: null, scriptExecution: null,
    cardContext: 'exact', coreVersion: '5.2.0',
    closureStatus: 'complete', packages, diagnostics: [],
    core: { id: CORE_ID, kind: 'core', version: '5.2.0', entries: [], diagnostics: [], entryGroups: [], ...membership },
  };
}

function reasonsOf(result: LocalPreviewResolutionResultV1) {
  return result.status === 'unsatisfiable' ? result.reasons : [];
}

function resolver(packages: readonly PackageFixture[], options: Readonly<{
  isCancelled?: () => boolean;
  coreVersions?: readonly string[];
}> = {}) {
  return createLocalPreviewResolverV1({
    registryIndex: pinnedIndex(packages, options.coreVersions),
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

  it.each([
    ['compilation-failed', request({ packages: [], coreVersion: '9.9.9' })],
    ['request-invalid', { ...request({ packages: [] }), coreVersion: 1 } as unknown as LocalPreviewResolutionRequestV1],
  ])('leaves the check incomplete and says the solver never ran: %s', async (reason, input) => {
    const reportIncompleteCheck = vi.fn();
    const subject = createLocalPreviewResolverV1({ registryIndex: pinnedIndex([]), kernel: kernel(), reportIncompleteCheck });
    expect(await subject.resolve(input)).toMatchObject({ status: 'incomplete', diagnosticCodes: ['RESOLUTION_RESULT_INVALID'] });
    expect(reportIncompleteCheck).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ _tag: 'LocalPreviewSolverInputError', reason, cause: expect.any(Error) }),
    );
  });

  it('reads a historical card-component dependency as a dependency on the core', async () => {
    const subject = resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { 'daoyuan.realm.immortal': '^5.3.0' })],
    }], { coreVersions: ['5.3.0'] });

    await expect(subject.resolve(request({
      coreVersion: '5.3.0',
      packages: [{ packageId: A_ID }],
    }))).resolves.toEqual({
      status: 'resolved',
      loadOrder: [CORE_ID, A_ID],
      packages: [expect.objectContaining({ packageId: A_ID, version: '1.0.0' })],
      diagnosticCodes: [],
    });

    const outOfRange = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { 'daoyuan.realm.immortal': '^5.4.0' })],
    }], { coreVersions: ['5.3.0'] }).resolve(request({
      coreVersion: '5.3.0',
      packages: [{ packageId: A_ID }],
    }));
    expect(outOfRange).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
    });
    expect(reasonsOf(outOfRange)).toContainEqual(expect.objectContaining({
      kind: 'dependency',
      sourceNodeId: A_ID,
      targetNodeId: CORE_ID,
      ranges: ['^5.4.0'],
    }));
  });

  it('selects the character-pool DLC for a historical injection dependency', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { [INJECTION_ID]: '^5.2.0' })],
    }, {
      packageId: POOL_ID,
      availability: 'withdrawn',
      releases: [release('5.2.0')],
    }]).resolve(request({ packages: [{ packageId: A_ID }] }));

    expect(result).toEqual({
      status: 'resolved',
      loadOrder: [CORE_ID, POOL_ID, A_ID],
      packages: [
        expect.objectContaining({ packageId: A_ID, version: '1.0.0' }),
      ],
      diagnosticCodes: [],
    });
  });

  it('drops the character-pool DLC a removed Mod pulled in', async () => {
    const subject = resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { [INJECTION_ID]: '^5.2.0' })],
    }]);
    const { solved, ports } = proposalPorts(subject);
    const start = createLocalPreviewProposalStateV1(actualCard());

    const added = await commitProposalAction(start, {
      action: { kind: 'add-package', packageId: A_ID, packageType: 'dlc' }, ...ports,
    });
    expect(solved.at(-1)).toMatchObject({ status: 'resolved', loadOrder: [CORE_ID, POOL_ID, A_ID] });
    expect(added.core?.installedBuiltinDlcs).toEqual([POOL_ID]);
    // The apply plan records it as automatic, so a later import keeps it out of the roots.
    expect(automaticBuiltinDlcs(added.core)).toEqual([POOL_ID]);

    const removed = await commitProposalAction(added, {
      action: { kind: 'remove-package', packageId: A_ID }, ...ports,
    });
    expect(solved.at(-1)).toMatchObject({ status: 'resolved', loadOrder: [CORE_ID] });
    expect(removed.core?.installedBuiltinDlcs).toEqual([]);
    expect(removed.packages).toEqual([]);
  });

  it.each([
    ['drops an automatic', [POOL_ID], []],
    ['keeps an explicitly selected', undefined, [POOL_ID]],
  ])('%s character-pool DLC when a later session removes its dependent Mod', async (_, automatic, expected) => {
    const subject = resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { [INJECTION_ID]: '^5.2.0' })],
    }]);
    const { ports } = proposalPorts(subject);
    const observed = { version: '1.0.0', artifactSha256: 'a'.repeat(64), availability: 'available' as const };
    const imported = createLocalPreviewProposalStateV1(actualCard({
      installedBuiltinDlcs: [POOL_ID], ...(automatic && { automaticBuiltinDlcs: automatic }),
    }, [{
      kind: 'package', id: A_ID, packageType: 'dlc', installationOwnership: 'manual',
      selectedRelease: observed, observedReleases: [observed], entries: [], diagnostics: [],
    }]));

    const removed = await commitProposalAction(imported, {
      action: { kind: 'remove-package', packageId: A_ID }, ...ports,
    });
    expect(removed.packages).toEqual([]);
    expect(removed.core?.installedBuiltinDlcs).toEqual(expected);
  });

  it('rejects a mismatched exact injection version', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { [INJECTION_ID]: '5.5.5' })],
    }]).resolve(request({ packages: [{ packageId: A_ID }] }));

    expect(result).toMatchObject({ status: 'unsatisfiable' });
    expect(reasonsOf(result)).toContainEqual(expect.objectContaining({
      kind: 'dependency', sourceNodeId: A_ID, targetNodeId: POOL_ID,
    }));
  });

  it('keeps native selections and lets transitive dependencies select any offered built-in without artifacts', async () => {
    const { card } = await loadPublishedCardCoreSnapshot('5.7.0');
    const version = card.coreVersion;
    const bundles = card.preinstalledDlcs!;
    const offered = cardDlcs(version).map(dlc => dlc.packageId).sort();
    const dependencies = Object.fromEntries(offered.map(id => [id, version]));
    const index = pinnedIndex([
      { packageId: A_ID, releases: [release('2.0.0', { [B_ID]: '*' })] },
      { packageId: B_ID, releases: [release('1.0.0', dependencies)] },
    ]);
    const subject = createLocalPreviewResolverV1({
      registryIndex: { ...index, current: { ...index.current, cardManifests: [card] } },
      kernel: kernel(),
    });
    const bundleOwners = Object.fromEntries(bundles.flatMap(({ packageId, memberEntryIds }) =>
      memberEntryIds.map(entryId => [entryId, { packageId, entryId }])));
    const capture = (installedBuiltinDlcs: string[]) => createLocalPreviewProposalStateV1({
      coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1, regexExecution: null, scriptExecution: null,
      cardContext: 'exact', coreVersion: version, closureStatus: 'complete',
      packages: [], diagnostics: [],
      core: {
        id: CORE_ID, kind: 'core', version, entries: [], diagnostics: [], entryGroups: [],
        installedBuiltinDlcs, bundleOwners,
      },
    });
    for (let mask = 0; mask < 2 ** bundles.length; mask++) {
      const ids = bundles.filter((_, i) => mask & (1 << i)).map(item => item.packageId).sort();
      const solve = await prepareLocalPreviewProposalActionV1(capture(ids), {
        resolver: subject, action: { kind: 'repair' },
      });
      expect(solve.result).toMatchObject({ status: 'resolved', packages: [], loadOrder: [CORE_ID, ...ids] });
    }
    const { ports, solved } = proposalPorts(subject);
    const added = await commitProposalAction(capture([]), {
      action: { kind: 'add-package', packageId: A_ID, packageType: 'dlc' }, ...ports,
    });
    expect(solved).toEqual([expect.objectContaining({ status: 'resolved', loadOrder: [CORE_ID, ...offered, B_ID, A_ID] })]);
    expect(added.packages.map(pkg => pkg.id)).toEqual([B_ID, A_ID]);
    expect(automaticBuiltinDlcs(added.core)).toEqual(offered);
    const removed = await commitProposalAction(added, {
      action: { kind: 'remove-package', packageId: A_ID }, ...ports,
    });
    expect(removed.core?.installedBuiltinDlcs).toEqual([]);
  });

  it('cannot remove the character-pool DLC while a historical dependent remains', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { [INJECTION_ID]: '^5.2.0' })],
    }]).resolve(request({
      packages: [
        { packageId: A_ID, installedPreference: '1.0.0', provenance: 'actual' },
      ],
      hardExclusions: [POOL_ID],
    }));

    expect(result).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE', 'HARD_EXCLUSION_REQUIRED'],
    });
  });

  it('never offers a release that conflicts with a card component as a candidate', async () => {
    const subject = resolver([{
      packageId: A_ID,
      releases: [
        release('2.0.0', { [CORE_ID]: '^5.2.0' }, { [LEGACY_ID]: '<5.4.0' }),
        release('1.0.0'),
      ],
    }]);

    // An unpinned solve chooses another eligible release.
    await expect(subject.resolve(request({
      packages: [{ packageId: A_ID }],
    }))).resolves.toEqual({
      status: 'resolved',
      loadOrder: [CORE_ID, A_ID],
      packages: [expect.objectContaining({ packageId: A_ID, version: '1.0.0' })],
      diagnosticCodes: [],
    });
    // Even as an installed or proposed preference it is no option.
    await expect(subject.resolve(request({
      packages: [{ packageId: A_ID, installedPreference: '2.0.0', proposedVersion: '2.0.0' }],
    }))).resolves.toMatchObject({
      status: 'resolved',
      packages: [{ packageId: A_ID, version: '1.0.0' }],
    });
  });

  it('fails a pinned ineligible release and names its card components', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [
        release('2.0.0', { [CORE_ID]: '^5.2.0' }, {
          ['daoyuan.unknown']: '<5.4.0',
          'daoyuan.retired': '*',
        }),
        release('1.0.0'),
      ],
    }]).resolve(request({
      packages: [{ packageId: A_ID, hardPin: '2.0.0' }],
    }));

    expect(result).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE', 'HARD_PIN_UNAVAILABLE', 'RELEASE_INELIGIBLE'],
    });
    expect(reasonsOf(result)).toContainEqual({
      kind: 'release-ineligible',
      nodeId: A_ID,
      version: '2.0.0',
      componentIds: ['daoyuan.retired', 'daoyuan.unknown'],
    });
  });

  it('names the ineligible releases of a package left without any candidate', async () => {
    const result = await resolver([{
      packageId: A_ID,
      releases: [release('1.0.0', { [CORE_ID]: '^5.2.0' }, { ['daoyuan.unknown']: '*' })],
    }]).resolve(request({ packages: [{ packageId: A_ID }] }));

    expect(result).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: expect.arrayContaining(['RELEASE_INELIGIBLE']),
    });
    expect(reasonsOf(result)).toContainEqual(expect.objectContaining({
      kind: 'release-ineligible', nodeId: A_ID, version: '1.0.0', componentIds: ['daoyuan.unknown'],
    }));
  });

  it('ignores the components a shipped CardManifest lists', async () => {
    // The fixture's Legacy component conflicts with A; it is not a node.
    await expect(resolver([{
      packageId: A_ID,
      releases: [release('1.0.0')],
    }]).resolve(request({ packages: [{ packageId: A_ID }] }))).resolves.toMatchObject({
      status: 'resolved',
      packages: [{ packageId: A_ID, version: '1.0.0' }],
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
      loadOrder: [CORE_ID],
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

    if (result.status !== 'resolved') throw new TypeError('Expected resolution');
    expect(result.packages.map(({ packageId }) => packageId)).toEqual([
      B_ID,
      A_ID,
    ]);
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
    }]).resolve(request({
      packages: [{ packageId: A_ID }, { packageId: B_ID }],
    }));

    expect(result).toEqual({
      status: 'resolved',
      loadOrder: [CORE_ID, C_ID, A_ID, B_ID],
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

    const forced = await subject.resolve(request({
      packages: [{ packageId: A_ID, hardPin: '2.0.0' }, { packageId: B_ID }],
    }));
    expect(forced).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_CONFLICT', 'DEPENDENCY_UNSATISFIABLE'],
    });
    expect(reasonsOf(forced)).toContainEqual({
      kind: 'conflict',
      sourceNodeId: A_ID,
      sourceVersion: '2.0.0',
      targetNodeId: B_ID,
      range: '^1.0.0',
      targetVersions: ['1.0.0'],
    });
    expect(JSON.stringify(reasonsOf(forced))).not.toContain('@daoyuan/');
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
    }]).resolve(request({ packages: [{ packageId: A_ID }] }));

    expect(result).toMatchObject({
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_CYCLE', 'DEPENDENCY_UNSATISFIABLE'],
    });
    expect(reasonsOf(result)).toContainEqual({
      kind: 'dependency-cycle',
      nodeIds: [A_ID, B_ID],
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
      },
    });

    await expect(subject.resolve(request({ packages: [{ packageId: A_ID }] }))).rejects.toMatchObject({
      code: 'LOCAL_PREVIEW_SOLVER_FAILED', stage: 'solver-execution', cause,
    });
  });

  it('does not satisfy a core dependency while card context is absent', async () => {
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

  it('compiles every catalog to a graph the input schema and the solver accept', async () => {
    const ids = [A_ID, B_ID, C_ID];
    const range = fc.constantFrom('*', '^1.0.0', '>=1.1.0', '^3.0.0');
    const relations = fc.dictionary(fc.constantFrom(INJECTION_ID, ...ids), range);
    const packages = fc.record(Object.fromEntries(ids.map((packageId) => [packageId, fc.uniqueArray(fc.record({
      version: fc.constantFrom('1.0.0', '1.1.0', '2.0.0'),
      dependencies: relations,
      conflicts: relations,
    }), { selector: ({ version }) => version, minLength: 1 })])));
    const selections = fc.uniqueArray(fc.record({
      packageId: fc.constantFrom(...ids),
      installedPreference: fc.constantFrom(null, '1.0.0', '9.0.0'),
      hardPin: fc.constantFrom(null, null, '1.1.0'),
    }), { selector: ({ packageId }) => packageId });
    const solver = kernel();

    await fc.assert(fc.asyncProperty(packages, selections, fc.subarray(ids), async (catalog, selected, hardExclusions) => {
      const without = (record: Readonly<Record<string, string>>, self: string) => (
        Object.fromEntries(Object.entries(record).filter(([id]) => id !== self))
      );
      const solve = vi.fn(solver.solve);
      const reportIncompleteCheck = vi.fn();
      await createLocalPreviewResolverV1({
        registryIndex: pinnedIndex(Object.entries(catalog).map(([packageId, releases]) => ({
          packageId,
          releases: releases.map((item) => ({
            version: item.version,
            dependencies: { [CORE_ID]: '^5.2.0', ...without(item.dependencies, packageId) },
            conflicts: without(item.conflicts, packageId),
          })),
        }))),
        kernel: { solve },
        reportIncompleteCheck,
      }).resolve(request({ packages: selected, hardExclusions }));

      expect(solve).toHaveBeenCalled();
      for (const [wire] of solve.mock.calls) {
        expect(localPreviewSolverInputSchemaV1.safeParse(wire).error?.issues ?? []).toEqual([]);
      }
      expect(reportIncompleteCheck).not.toHaveBeenCalled();
    }), { numRuns: 200 });
  });

  it('leaves the check incomplete when the solver refuses the compiled graph', async () => {
    const reportIncompleteCheck = vi.fn();
    // A release that depends on itself is not a graph the solver accepts.
    const result = await createLocalPreviewResolverV1({
      registryIndex: pinnedIndex([{ packageId: A_ID, releases: [release('1.0.0', { [A_ID]: '^1.0.0' })] }]),
      kernel: kernel(),
      reportIncompleteCheck,
    }).resolve(request({ packages: [{ packageId: A_ID }] }));

    expect(result).toMatchObject({ status: 'incomplete', diagnosticCodes: ['RESOLUTION_RESULT_INVALID'] });
    expect(reportIncompleteCheck).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      code: 'LOCAL_PREVIEW_SOLVER_REJECTED', reason: 'invalid-input',
    }));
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

    const canonical = await resolver(canonicalPackages).resolve(request({
      packages: [{ packageId: A_ID }, { packageId: B_ID }],
    }));
    const permuted = await resolver(permutedPackages).resolve(request({
      packages: [{ packageId: B_ID }, { packageId: A_ID }],
    }));

    expect(permuted).toEqual(canonical);
    expect(reasonsOf(permuted)).toEqual(reasonsOf(canonical));
  });

  it('compiles and sends only the reachable graph per action', async () => {
    const unrelated = Array.from({ length: 200 }, (_, index) => ({
      packageId: `dlc:daoyuan.unrelated_${index.toString().padStart(3, '0')}`,
      releases: [release('1.0.0')],
    }));
    const solverInputs: unknown[] = [];
    const index = pinnedIndex([
      { packageId: A_ID, releases: [release('1.0.0')] },
      ...unrelated,
    ]);
    // Reading a package ID is enough to index it. Its releases are off the solve path.
    const registryIndex = { ...index, current: { ...index.current, packages: index.current.packages.map(
      pkg => pkg.packageId === A_ID ? pkg : { ...pkg, get releases(): never { throw new Error('Unreachable package'); } },
    ) } };
    const subject = createLocalPreviewResolverV1({
      registryIndex,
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
      },
    });
    const action = request({ packages: [{ packageId: A_ID }] });

    await subject.resolve(action);
    await subject.resolve(action);

    expect(solverInputs).toHaveLength(2);
    expect((solverInputs[1] as { nodes: unknown[] }).nodes).toHaveLength(2);
    expect((solverInputs[0] as { nodes: { nodeId: string }[] }).nodes
      .map(({ nodeId }) => nodeId)).toEqual([A_ID, CORE_ID].sort());
  });
});
