import { describe, expect, it } from 'vitest';

import { createLocalPreviewDiffV1 } from '@daoyuan/previewer/domain';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from '@daoyuan/previewer/domain/local-snapshot';
import {
  createLocalPreviewProposalStateV1,
  type LocalPreviewProposalStateV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import {
  type LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';
import { type LocalPreviewVerdictResultV1 } from '@daoyuan/previewer/domain/verdict';
import { type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

import { createLocalPreviewDiagnosticOverlayViewModelV1 } from './diagnostic-overlay';
import { createLocalPreviewGraphViewModelV1 } from './graph';
import {
  LocalPreviewViewModelProfileError,
  localPreviewResolutionExplanationFactMaxLengthV1,
  localPreviewResolutionExplanationNameMaxLengthV1,
  localPreviewViewModelProfileV1,
} from './profile';
import type { LocalPreviewResolutionExplanationV1 } from './resolution-explanations';
import { createLocalPreviewUnifiedDiffViewModelV1 } from './unified-diff';
import {
  localPreviewDiagnosticOverlayViewModelSchemaV1,
  localPreviewGraphViewModelSchemaV1,
  localPreviewProjectionSchemaV1,
} from './contracts';

const CORE_ID = 'daoyuan.core';
const OPTIONAL_ID = 'daoyuan.optional';
const CHANGED_ID = 'dlc:daoyuan.changed';
const BLOCKED_ID = 'dlc:daoyuan.blocked';
const ADDED_ID = 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.added';
const REMOVED_ID = 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.removed';
const MISSING_ID = 'dlc:daoyuan.missing';
const CONTEXT_ID = 'dlc:daoyuan.context';
const LEGACY_INJECTION_ID = 'daoyuan.regex.legacy_character_injection';
const WORKSHOP_INJECTION_ID = 'daoyuan.regex.workshop_character_injection';
const CHARACTER_PACKAGE_ID = 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.characters';
const ENTRY_OLD = 'entry_01890d57-02d8-7cc1-98a1-123456789aba';
const ENTRY_NEW = 'entry_01890d57-02d8-7cc1-98a1-123456789abb';
const ENTRY_OPTIONAL = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';

function pinIndexFixture(current: unknown): VerifiedPinnedRegistryIndexV1 {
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

function entry(entryId: string, enabled: boolean) {
  return {
    entryId,
    kind: 'regex' as const,
    enabled,
    effectiveEnabled: enabled ? null : false,
    defaultEnabled: true,
    editable: true,
    source: 'actual' as const,
  };
}

function state(): LocalPreviewProposalStateV1 {
  const actual = {
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact' as const,
    coreVersion: '5.2.0',
    cardManifestHash: `sha256:${'f'.repeat(64)}`,
    closureStatus: 'complete' as const,
    availableComponents: [{
      kind: 'component' as const,
      id: CORE_ID,
      version: '5.2.0',
      required: true,
      addressable: true,
      entries: [],
    }, {
      kind: 'component' as const,
      id: OPTIONAL_ID,
      version: '5.2.0',
      required: false,
      addressable: true,
      entries: [{
        entryId: ENTRY_OPTIONAL,
        kind: 'regex' as const,
        enabled: true,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'recognized' as const,
        diagnostics: [],
      }],
    }],
    components: [{
      kind: 'component' as const,
      id: CORE_ID,
      version: '5.2.0',
      required: true,
      entries: [],
      diagnostics: [],
    }, {
      kind: 'component' as const,
      id: OPTIONAL_ID,
      version: '5.2.0',
      required: false,
      entries: [{
        entryId: ENTRY_OPTIONAL,
        kind: 'regex' as const,
        enabled: true,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'recognized' as const,
        diagnostics: [],
      }],
      diagnostics: [],
    }],
    packages: [CHANGED_ID, BLOCKED_ID, REMOVED_ID].map((id) => ({
      kind: 'package' as const,
      id,
      packageType: id.startsWith('dlc:') ? 'dlc' as const : 'mod' as const,
      installationOwnership: 'manual' as const,
      selectedRelease: {
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available' as const,
      },
      observedReleases: [{
        version: '1.0.0',
        artifactSha256: 'a'.repeat(64),
        availability: 'available' as const,
      }],
      entries: id === CHANGED_ID ? [{
        entryId: ENTRY_OLD,
        kind: 'regex' as const,
        enabled: true,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'recognized' as const,
        diagnostics: [],
      }] : [],
      diagnostics: [],
    })),
    diagnostics: [],
  };
  return deepFreezeLocalPreviewValue({
    actual,
    components: [{
      kind: 'component',
      id: CORE_ID,
      version: '5.2.0',
      required: true,
      entries: [],
    }, {
      kind: 'component',
      id: OPTIONAL_ID,
      version: '5.2.0',
      required: false,
      entries: [entry(ENTRY_OPTIONAL, false)],
    }],
    packages: [{
      kind: 'package',
      id: CHANGED_ID,
      packageType: 'dlc',
      version: '2.0.0',
      artifactSha256: 'b'.repeat(64),
      availability: 'available',
      entries: [entry(ENTRY_NEW, false)],
      installationOwnership: 'manual',
      provenance: 'actual',
    }, {
      kind: 'package',
      id: BLOCKED_ID,
      packageType: 'dlc',
      version: '1.0.0',
      artifactSha256: 'a'.repeat(64),
      availability: 'yanked',
      entries: [],
      installationOwnership: 'manual',
      provenance: 'actual',
    }, {
      kind: 'package',
      id: ADDED_ID,
      packageType: 'mod',
      version: '1.0.0',
      artifactSha256: 'c'.repeat(64),
      availability: 'available',
      entries: [],
      installationOwnership: 'manual',
      provenance: 'user',
    }],
    hardPins: [{ packageId: CHANGED_ID, version: '2.0.0' }],
    hardExclusions: [REMOVED_ID],
    componentExclusions: [],
    resolution: {
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_CONFLICT'],
      incompleteReason: null,
      reasons: [{
        schemaVersion: 1,
        kind: 'conflict',
        sourceNodeId: CHANGED_ID,
        sourceVersion: '2.0.0',
        targetNodeId: BLOCKED_ID,
        range: '^1.0.0',
        targetVersions: ['1.0.0'],
      }],
    },
    sessionRevision: 4,
    usedActionIds: [],
    undoStack: [],
  }) as LocalPreviewProposalStateV1;
}

function packageSelections(proposal: LocalPreviewProposalStateV1) {
  const actual = new Map(
    proposal.actual?.packages.map((pkg) => [pkg.id, pkg] as const) ?? [],
  );
  const proposed = new Map(
    proposal.packages.map((pkg) => [pkg.id, pkg] as const),
  );
  const hardPins = new Set(proposal.hardPins.map(({ packageId }) => packageId));
  const hardExclusions = new Set(proposal.hardExclusions);
  return [...new Set([...actual.keys(), ...proposed.keys()])]
    .sort()
    .map((packageId) => {
      const proposedPackage = proposed.get(packageId);
      const pinnedVersion = hardPins.has(packageId)
        ? proposedPackage?.version
        : null;
      if (hardPins.has(packageId) && pinnedVersion == null) {
        throw new TypeError('Expected a hard pin to have an exact proposal');
      }
      return {
        packageId,
        actualVersion: actual.get(packageId)?.selectedRelease?.version ?? null,
        proposedVersion: proposedPackage?.version ?? null,
        actual: actual.has(packageId),
        proposed: proposedPackage !== undefined,
        hardPinned: hardPins.has(packageId),
        intent: hardExclusions.has(packageId)
          ? { operation: 'remove' as const, version: null }
          : pinnedVersion === null
            ? null
            : { operation: 'pin' as const, version: pinnedVersion },
      };
    });
}

function release(
  version: string,
  dependencies: Readonly<Record<string, string>>,
  conflicts: Readonly<Record<string, string>> = {},
) {
  return { version, displayName: `Release ${version}`, dependencies, conflicts };
}

function verifiedIndex(): VerifiedPinnedRegistryIndexV1 {
  return pinIndexFixture({
      cardManifests: [{
        coreVersion: '5.2.0',
        components: [{
          id: CORE_ID,
          displayName: '道源核心',
          dependencies: {},
          conflicts: {},
        }, {
          id: OPTIONAL_ID,
          displayName: '可选组件',
          dependencies: { [CORE_ID]: '^5.2.0' },
          conflicts: {},
        }],
      }],
      packages: [{
        packageId: BLOCKED_ID,
        availability: 'available',
        releases: [release('1.0.0', { [CORE_ID]: '^5.2.0' })],
      }, {
        packageId: CHANGED_ID,
        availability: 'available',
        releases: [
          release('2.0.0', { [ADDED_ID]: '^1.0.0' }, { [BLOCKED_ID]: '^1.0.0' }),
          release('1.0.0', { [CORE_ID]: '^5.2.0' }),
        ],
      }, {
        packageId: ADDED_ID,
        availability: 'available',
        releases: [release('1.0.0', { [CORE_ID]: '^5.2.0', [MISSING_ID]: '^1.0.0' })],
      }, {
        packageId: REMOVED_ID,
        availability: 'available',
        releases: [release('1.0.0', { [CORE_ID]: '^5.2.0' })],
      }],
  });
}

function dependencyChainIndex(): VerifiedPinnedRegistryIndexV1 {
  const index = verifiedIndex();
  return pinIndexFixture({
    ...index.current,
    packages: index.current.packages.map((pkg) => pkg.packageId === BLOCKED_ID
      ? {
          ...pkg,
          releases: pkg.releases.map((candidate) => ({
            ...candidate,
            dependencies: { [OPTIONAL_ID]: '^5.2.0' },
          })),
        }
      : pkg),
  });
}

function characterImplementationState(
  selected: 'legacy' | 'workshop',
  observationKind: 'reviewed' | 'custom' = 'reviewed',
): LocalPreviewProposalStateV1 {
  const implementation = {
    sourceComponentId: LEGACY_INJECTION_ID,
    generatedComponentId: WORKSHOP_INJECTION_ID,
    observation: observationKind === 'reviewed'
      ? {
          kind: 'reviewed' as const,
          componentId: LEGACY_INJECTION_ID,
        }
      : {
          kind: 'custom' as const,
          componentId: LEGACY_INJECTION_ID,
        },
  } as const;
  const availableComponents = [
    { id: CORE_ID, required: true, implementation: null },
    { id: LEGACY_INJECTION_ID, required: false, implementation: { ...implementation, role: 'source' as const } },
    { id: WORKSHOP_INJECTION_ID, required: false, implementation: { ...implementation, role: 'generated' as const } },
  ].map((component) => ({
    kind: 'component' as const,
    version: '5.3.0',
    addressable: true,
    entries: [],
    ...component,
  }));
  const actualComponents = availableComponents
    .filter(({ id }) => id !== WORKSHOP_INJECTION_ID)
    .map((component) => ({ ...component, diagnostics: [] }));
  const proposedComponents = availableComponents.filter(({ id }) => (
    id === CORE_ID
    || id === (selected === 'legacy' ? LEGACY_INJECTION_ID : WORKSHOP_INJECTION_ID)
  ));
  return deepFreezeLocalPreviewValue({
    actual: {
      coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
      regexExecution: null,
      scriptExecution: null,
      cardContext: 'exact',
      coreVersion: '5.3.0',
      cardManifestHash: `sha256:${'e'.repeat(64)}`,
      closureStatus: 'complete',
      availableComponents,
      components: actualComponents,
      packages: [],
      diagnostics: [],
    },
    components: proposedComponents,
    packages: selected === 'workshop' ? [{
      kind: 'package',
      id: CHARACTER_PACKAGE_ID,
      packageType: 'mod',
      version: '1.0.0',
      artifactSha256: 'c'.repeat(64),
      availability: 'available',
      entries: [],
      installationOwnership: 'manual',
      provenance: 'user',
    }] : [],
    hardPins: [],
    hardExclusions: [],
    componentExclusions: [],
    resolution: {
      status: 'resolved',
      diagnosticCodes: [],
      incompleteReason: null,
    },
    sessionRevision: 0,
    usedActionIds: [],
    undoStack: [],
  }) as LocalPreviewProposalStateV1;
}

function characterImplementationIndex(): VerifiedPinnedRegistryIndexV1 {
  return pinIndexFixture({
    cardManifests: [{
      coreVersion: '5.3.0',
      components: [{
        id: CORE_ID,
        displayName: '道源核心',
        dependencies: {},
        conflicts: {},
      }, {
        id: LEGACY_INJECTION_ID,
        displayName: '原版角色池注入',
        dependencies: { [CORE_ID]: '>=5.2.0 <6.0.0' },
        conflicts: { [WORKSHOP_INJECTION_ID]: '>=5.2.0 <6.0.0' },
      }, {
        id: WORKSHOP_INJECTION_ID,
        displayName: "Workshop Character Pool Injection",
        dependencies: { [CORE_ID]: '>=5.2.0 <6.0.0' },
        conflicts: { [LEGACY_INJECTION_ID]: '>=5.2.0 <6.0.0' },
      }],
    }],
    packages: [{
      packageId: CHARACTER_PACKAGE_ID,
      availability: 'available',
      releases: [release('1.0.0', {
        [WORKSHOP_INJECTION_ID]: '>=5.2.0 <6.0.0',
      })],
    }],
  });
}

function cyclicRangeIndex(): VerifiedPinnedRegistryIndexV1 {
  const current = verifiedIndex();
  return pinIndexFixture({
      ...current.current,
      packages: current.current.packages.map((pkg) => {
        if (pkg.packageId === CHANGED_ID) {
          return {
            ...pkg,
            releases: pkg.releases.map((candidate) => candidate.version === '2.0.0'
              ? {
                  ...candidate,
                  dependencies: { [ADDED_ID]: '^2.0.0' },
                  conflicts: {},
                }
              : candidate),
          };
        }
        if (pkg.packageId === ADDED_ID) {
          return {
            ...pkg,
            releases: pkg.releases.map((candidate) => ({
              ...candidate,
              dependencies: { [CHANGED_ID]: '^2.0.0' },
            })),
          };
        }
        return pkg;
      }),
  });
}

const verdict: LocalPreviewVerdictResultV1 = {
  status: 'verdict',
  verdict: 'invalid',
  reason: null,
  diagnosticCodes: ['DECLARED_CONFLICT', 'UNAVAILABLE_PACKAGE_RELEASE'],
};

function contextState(
  context: 'pending' | 'unsupported',
): LocalPreviewProposalStateV1 {
  const actualPackage = {
    kind: 'package' as const,
    id: CONTEXT_ID,
    packageType: 'dlc' as const,
    installationOwnership: 'manual' as const,
    selectedRelease: {
      version: '1.0.0',
      artifactSha256: 'd'.repeat(64),
      availability: 'available' as const,
    },
    observedReleases: [{
      version: '1.0.0',
      artifactSha256: 'd'.repeat(64),
      availability: 'available' as const,
    }],
    entries: [],
    diagnostics: [],
  };
  const actual = context === 'pending' ? null : {
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'unsupported-card' as const,
    coreVersion: null,
    cardManifestHash: null,
    closureStatus: 'complete' as const,
    availableComponents: [],
    components: [],
    packages: [actualPackage],
    diagnostics: [{
      code: 'CARD_MANIFEST_NAME_MISMATCH' as const,
      effect: 'no-verdict' as const,
    }],
  };
  return deepFreezeLocalPreviewValue({
    actual,
    components: [],
    packages: [{
      kind: 'package',
      id: CONTEXT_ID,
      packageType: 'dlc',
      version: '1.0.0',
      artifactSha256: 'd'.repeat(64),
      availability: 'available',
      entries: [],
      installationOwnership: 'manual',
      provenance: context === 'pending' ? 'user' : 'actual',
    }],
    hardPins: [],
    hardExclusions: [],
    componentExclusions: [],
    resolution: {
      status: 'unchecked',
      diagnosticCodes: [],
      incompleteReason: null,
    },
    sessionRevision: 0,
    usedActionIds: [],
    undoStack: [],
  }) as LocalPreviewProposalStateV1;
}

function contextIndex(): VerifiedPinnedRegistryIndexV1 {
  return pinIndexFixture({
      cardManifests: [],
      packages: [{
        packageId: CONTEXT_ID,
        availability: 'available',
        releases: [{
          ...release('1.0.0', { [CORE_ID]: '^5.2.0' }),
          displayName: '上下文测试包',
        }],
      }],
  });
}

describe('local preview UI view models', () => {
  it.each([
    ['1.0.1', 'available', 'available', '1.0.1'],
    ['1.0.0', 'available', 'available', null],
    ['0.9.0', 'available', 'available', null],
    ['1.0.1', 'yanked', 'available', null],
    ['1.0.1', 'available', 'withdrawn', null],
    ['1.0.1', 'available', 'available', null, true],
  ] as const)('projects available updates from the verified Registry: %s / %s / %s', (
    latestVersion, releaseAvailability, packageAvailability, expectedUpdate, unsupportedCard: boolean = false,
  ) => {
    const actual = state().actual!;
    const baseline = createLocalPreviewProposalStateV1(unsupportedCard
      ? { ...actual, cardContext: 'unsupported-card' }
      : actual);
    const originalIndex = verifiedIndex();
    const registryIndex = pinIndexFixture({
      ...originalIndex.current,
      packages: originalIndex.current.packages.map((pkg) => pkg.packageId === CHANGED_ID
        ? {
          ...pkg,
          availability: packageAvailability,
          releases: [{
            ...release(latestVersion, { [CORE_ID]: '^5.2.0' }),
            availability: releaseAvailability,
          }],
        }
        : pkg),
    });
    const graph = createLocalPreviewGraphViewModelV1({
      state: baseline,
      diff: createLocalPreviewDiffV1(baseline),
      verdict,
      readOnly: false,
      registryIndex,
    });
    const updatedNode = graph.nodes.find(({ ownerId }) => ownerId === CHANGED_ID)!;
    expect(updatedNode.availableUpdateVersion).toBe(expectedUpdate);
    expect(updatedNode.change).toBe('preserved');
    if (expectedUpdate !== null) {
      expect(updatedNode.statusLabels).toContain('update-available');
      for (const invalidUpdate of ['1.0.0', '9007199254740992.0.0']) {
        expect(localPreviewGraphViewModelSchemaV1.safeParse({
          ...graph,
          nodes: graph.nodes.map((item) => item.ownerId === CHANGED_ID
            ? { ...item, availableUpdateVersion: invalidUpdate }
            : item),
        }).success).toBe(false);
      }
      const historical = {
        ...graph,
        nodes: graph.nodes.map(({ availableUpdateVersion: _update, statusLabels, ...rest }) => ({
          ...rest,
          statusLabels: statusLabels.filter((label) => label !== 'update-available'),
        })),
      };
      expect(localPreviewGraphViewModelSchemaV1.parse(historical).nodes.every(
        (item) => item.availableUpdateVersion === null,
      )).toBe(true);
    }
  });

  it('distinguishes component deactivation from package uninstall and restores activation choices', () => {
    const baseline = state();
    const proposal = deepFreezeLocalPreviewValue({
      ...baseline,
      components: baseline.components.filter(({ id }) => id !== OPTIONAL_ID),
      componentExclusions: [...baseline.componentExclusions, OPTIONAL_ID],
    }) as LocalPreviewProposalStateV1;
    const diff = createLocalPreviewDiffV1(proposal);
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      diff,
      verdict,
      registryIndex: verifiedIndex(),
      readOnly: false,
    });
    const unified = createLocalPreviewUnifiedDiffViewModelV1({ diff, graph });

    expect(graph.nodes.map(({ ownerId }) => ownerId)).not.toContain(OPTIONAL_ID);
    expect(graph.nodes.map(({ ownerId }) => ownerId)).not.toContain(REMOVED_ID);
    expect(graph.componentChoices).toEqual(expect.arrayContaining([
      expect.objectContaining({
        ownerId: OPTIONAL_ID,
        action: 'activate',
        actionable: true,
      }),
    ]));
    expect(graph.summary).toMatchObject({
      componentsToDeactivate: 1,
      packagesToUninstall: 1,
    });
    expect(graph.nodes.find(({ ownerId }) => ownerId === CORE_ID))
      .toHaveProperty('canChangeMembership', false);
    expect(graph.nodes.find(({ ownerId }) => ownerId === CHANGED_ID))
      .toHaveProperty('canChangeMembership', true);
    expect(graph.nodes.find(({ ownerId }) => ownerId === ADDED_ID))
      .toMatchObject({
        canChangeMembership: true,
        provenance: 'user',
      });
    expect(unified.groups.find(({ groupId }) => groupId === 'removed')?.items)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({
          ownerId: OPTIONAL_ID,
          kind: 'component',
          status: { kind: 'removed' },
          entryGroups: [expect.objectContaining({ groupId: 'removed' })],
        }),
        expect.objectContaining({
          ownerId: REMOVED_ID,
          kind: 'package',
          beforeVersion: '1.0.0',
          status: { kind: 'removed' },
        }),
      ]));

    const appliedActual = deepFreezeLocalPreviewValue({
      ...baseline.actual!,
      components: baseline.actual!.components.filter(({ id }) => id !== OPTIONAL_ID),
    }) as LocalPreviewActualStateV1;
    const applied = createLocalPreviewProposalStateV1(appliedActual);
    const appliedGraph = createLocalPreviewGraphViewModelV1({
      state: applied,
      diff: createLocalPreviewDiffV1(applied),
      verdict,
      registryIndex: verifiedIndex(),
      readOnly: false,
    });
    expect(appliedGraph.componentChoices).toEqual(expect.arrayContaining([
      expect.objectContaining({
        ownerId: OPTIONAL_ID,
        action: 'activate',
        actionable: true,
      }),
    ]));

    const activationProposal = deepFreezeLocalPreviewValue({
      ...applied,
      components: baseline.components,
    }) as LocalPreviewProposalStateV1;
    const activationGraph = createLocalPreviewGraphViewModelV1({
      state: activationProposal,
      diff: createLocalPreviewDiffV1(activationProposal),
      verdict,
      registryIndex: verifiedIndex(),
      readOnly: false,
    });
    expect(activationGraph.nodes.find(({ ownerId }) => ownerId === OPTIONAL_ID))
      .toMatchObject({
        componentRole: 'ordinary',
        canChangeMembership: true,
        statusLabels: expect.arrayContaining(['activation-prepared']),
      });
    expect(activationGraph.summary.componentsToActivate).toBe(1);

    const readOnlyGraph = createLocalPreviewGraphViewModelV1({
      state: baseline,
      diff: createLocalPreviewDiffV1(baseline),
      verdict,
      registryIndex: verifiedIndex(),
      readOnly: true,
    });
    expect(readOnlyGraph.nodes.every(({ canChangeMembership }) => (
      !canChangeMembership
    ))).toBe(true);
  });

  it('fails package membership changes closed without an effective direct intent', () => {
    const baseline = state();
    const solverProposal = deepFreezeLocalPreviewValue({
      ...baseline,
      packages: baseline.packages.map((pkg) => pkg.id === ADDED_ID
        ? { ...pkg, provenance: 'solver' as const }
        : pkg),
    }) as LocalPreviewProposalStateV1;
    const solverGraph = createLocalPreviewGraphViewModelV1({
      state: solverProposal,
      diff: createLocalPreviewDiffV1(solverProposal),
      verdict,
      registryIndex: verifiedIndex(),
      readOnly: false,
    });
    expect(solverGraph.nodes.find(({ ownerId }) => ownerId === ADDED_ID))
      .toMatchObject({
        canChangeMembership: false,
        provenance: 'solver',
      });

    const excludedProposal = deepFreezeLocalPreviewValue({
      ...baseline,
      hardExclusions: [...baseline.hardExclusions, CHANGED_ID],
    }) as LocalPreviewProposalStateV1;
    const excludedGraph = createLocalPreviewGraphViewModelV1({
      state: excludedProposal,
      diff: createLocalPreviewDiffV1(excludedProposal),
      verdict,
      registryIndex: verifiedIndex(),
      readOnly: false,
    });
    expect(excludedGraph.nodes.find(({ ownerId }) => ownerId === CHANGED_ID))
      .toHaveProperty('canChangeMembership', false);
  });

  it('does not expose membership changes for an unaddressable ordinary component', () => {
    const baseline = state();
    const unaddressableProposal = deepFreezeLocalPreviewValue({
      ...baseline,
      actual: {
        ...baseline.actual!,
        availableComponents: baseline.actual!.availableComponents.map((component) => (
          component.id === OPTIONAL_ID
            ? { ...component, addressable: false }
            : component
        )),
      },
    }) as LocalPreviewProposalStateV1;
    const unaddressableGraph = createLocalPreviewGraphViewModelV1({
      state: unaddressableProposal,
      diff: createLocalPreviewDiffV1(unaddressableProposal),
      verdict,
      registryIndex: verifiedIndex(),
      readOnly: false,
    });
    expect(unaddressableGraph.nodes.find(({ ownerId }) => ownerId === OPTIONAL_ID))
      .toHaveProperty('canChangeMembership', false);
  });

  it('keeps the selected role-pool solution visible and offers its alternative', () => {
    const proposal = characterImplementationState('legacy');
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict,
      registryIndex: characterImplementationIndex(),
    });

    expect(graph.nodes.map(({ ownerId }) => ownerId)).toEqual([
      CORE_ID,
      LEGACY_INJECTION_ID,
    ]);
    expect(graph.nodes.find(({ ownerId }) => (
      ownerId === WORKSHOP_INJECTION_ID
    ))).toBeUndefined();
    expect(graph.nodes.find(({ ownerId }) => ownerId === LEGACY_INJECTION_ID))
      .toMatchObject({
        componentRole: 'role-pool',
        canChangeMembership: false,
        statusLabels: expect.arrayContaining(['role-pool-current']),
      });
    expect(graph).toHaveProperty('componentChoices', [expect.objectContaining({
      ownerId: WORKSHOP_INJECTION_ID,
      label: { kind: 'named', name: "Workshop Character Pool Injection" },
      action: 'switch-role-pool',
      actionable: true,
    })]);
    expect(graph.edges.map(({ edgeId }) => edgeId)).toEqual([
      `dependency:component:${LEGACY_INJECTION_ID}->component:${CORE_ID}`,
    ]);
    expect(graph.unresolvedRelations).toEqual([]);
    expect(graph.summary).toMatchObject({
      nodeCount: 2,
      edgeCount: 1,
      unresolvedRelations: 0,
    });
  });

  it('keeps a custom carrier content warning out of its component title', () => {
    const proposal = characterImplementationState('legacy', 'custom');
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict,
      registryIndex: characterImplementationIndex(),
    });

    expect(graph.nodes.find(({ ownerId }) => ownerId === LEGACY_INJECTION_ID))
      .toMatchObject({ label: { kind: 'named', name: '原版角色池注入' } });
    expect(graph.nodes.some(({ label }) => (
      label.kind === 'named' && label.name === '角色池 Regex（本地自定义）'
    ))).toBe(false);
  });

  it('shows only the proposed Workshop implementation after a package selects it', () => {
    const proposal = characterImplementationState('workshop');
    const diff = createLocalPreviewDiffV1(proposal);
    const registryIndex = characterImplementationIndex();
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff,
      verdict,
      registryIndex,
    });

    expect(graph.nodes.map(({ ownerId }) => ownerId)).toEqual(expect.arrayContaining([
      CORE_ID,
      WORKSHOP_INJECTION_ID,
      CHARACTER_PACKAGE_ID,
    ]));
    expect(graph.nodes.find(({ ownerId }) => (
      ownerId === LEGACY_INJECTION_ID
    ))).toBeUndefined();
    expect(graph.nodes.find(({ ownerId }) => ownerId === WORKSHOP_INJECTION_ID))
      .toMatchObject({ statusLabels: expect.arrayContaining(['switch-prepared']) });
    expect(graph.summary.rolePoolSwitches).toBe(1);
    expect(graph.componentChoices).toEqual([
      expect.objectContaining({
        ownerId: LEGACY_INJECTION_ID,
        label: { kind: 'named', name: '原版角色池注入' },
        action: 'switch-role-pool',
        actionable: true,
      }),
    ]);
    expect(graph.edges.map(({ edgeId }) => edgeId)).toEqual(expect.arrayContaining([
      `dependency:package:${CHARACTER_PACKAGE_ID}->component:${WORKSHOP_INJECTION_ID}`,
      `dependency:component:${WORKSHOP_INJECTION_ID}->component:${CORE_ID}`,
    ]));
  });

  it('keeps active component and package roots with conflicts between visible endpoints', () => {
    const baseline = contextState('pending');
    const proposal = deepFreezeLocalPreviewValue({
      ...baseline,
      components: [{
        kind: 'component',
        id: CORE_ID,
        version: '5.2.0',
        required: true,
        entries: [],
      }],
    }) as LocalPreviewProposalStateV1;
    const registryIndex = pinIndexFixture({
      cardManifests: [{
        coreVersion: '5.2.0',
        components: [{
          id: CORE_ID,
          displayName: '道源核心',
          dependencies: {},
          conflicts: {},
        }],
      }],
      packages: [{
        packageId: CONTEXT_ID,
        availability: 'available',
        releases: [release('1.0.0', {}, { [CORE_ID]: '^5.2.0' })],
      }],
    });
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict: {
        status: 'no-verdict',
        verdict: null,
        reason: 'pending-card-context',
        diagnosticCodes: [],
      },
      registryIndex,
    });

    expect(graph.nodes.map(({ ownerId }) => ownerId)).toEqual([
      CORE_ID,
      CONTEXT_ID,
    ]);
    expect(graph.edges).toEqual([
      expect.objectContaining({
        edgeId: `conflict:component:${CORE_ID}<->package:${CONTEXT_ID}`,
      }),
    ]);
  });

  it('keeps transitive CardComponent dependencies when every member entry is off', () => {
    const baseline = state();
    const graph = createLocalPreviewGraphViewModelV1({
      state: baseline,
      readOnly: false,
      diff: createLocalPreviewDiffV1(baseline),
      verdict,
      registryIndex: dependencyChainIndex(),
    });

    expect(graph.nodes.map(({ ownerId }) => ownerId)).toEqual(expect.arrayContaining([
      BLOCKED_ID,
      OPTIONAL_ID,
      CORE_ID,
    ]));
    expect(graph.edges.map(({ edgeId }) => edgeId)).toEqual(expect.arrayContaining([
      `dependency:package:${BLOCKED_ID}->component:${OPTIONAL_ID}`,
      `dependency:component:${OPTIONAL_ID}->component:${CORE_ID}`,
    ]));
  });

  it('keeps an empty structural aggregate installed with unknown runtime status', () => {
    const proposal = state();
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict,
      registryIndex: verifiedIndex(),
    });

    expect(graph.nodes.find(({ ownerId }) => ownerId === CORE_ID)).toMatchObject({
      membership: { actual: true, proposed: true },
      runtimeStatus: { actual: 'unknown', proposed: 'unknown' },
    });
  });

  it('builds one deterministic proposed-selected graph with readable non-color states', () => {
    const proposal = state();
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict,
      registryIndex: verifiedIndex(),
    });

    expect(graph.nodes.map(({ nodeId }) => nodeId)).toEqual([...graph.nodes]
      .map(({ nodeId }) => nodeId)
      .sort());
    expect(graph.nodes.find(({ ownerId }) => ownerId === ADDED_ID)).toMatchObject({
      membership: { actual: false, proposed: true },
      change: 'added',
      statusTokens: expect.arrayContaining(['proposed', 'added', 'blocked']),
      statusLabels: expect.arrayContaining(['installation-prepared', 'action-required']),
    });
    expect(graph.nodes.find(({ ownerId }) => ownerId === REMOVED_ID)).toBeUndefined();
    expect(graph.nodes.find(({ ownerId }) => ownerId === CHANGED_ID)).toMatchObject({
      versions: { actual: '1.0.0', proposed: '2.0.0' },
      change: 'version-changed',
      hardPinned: true,
      attention: 'conflict',
      blocked: true,
    });
    expect(graph.nodes.find(({ ownerId }) => ownerId === OPTIONAL_ID)).toMatchObject({
      membership: { actual: true, proposed: true },
      runtimeStatus: { actual: 'unknown', proposed: 'disabled' },
    });
    expect(graph.componentChoices).toEqual([]);
    expect(graph.edges.some(({ kind, attention }) => (
      kind === 'conflict' && attention === 'conflict'
    ))).toBe(true);
    expect(graph.unresolvedRelations).toEqual([
      expect.objectContaining({ targetOwnerId: MISSING_ID, attention: 'blocked' }),
    ]);
  });

  it('binds a local content warning to its affected package', () => {
    const proposal = contextState('unsupported');
    const packageContent: LocalPreviewPackageContentInventoryV1 = {
      schemaVersion: 1,
      packageId: CONTEXT_ID,
      version: '1.0.0',
      availability: 'available',
      entries: [{
        detailId: ENTRY_OLD,
        entryId: ENTRY_OLD,
        kind: 'regex',
        title: '上下文测试正则',
        actualContentStatus: 'modified-package-content',
        proposedContentStatus: 'modified-package-content',
        contentChangedFromActual: false,
        actualEnabled: true,
        proposedEnabled: true,
        defaultEnabled: true,
        switchChangedFromActual: false,
        diagnostics: [{
          code: 'PACKAGE_RELEASE_ENTRY_CONTENT_MODIFIED',
          effect: 'warning',
        }],
      }],
    };
    const contentVerdict: LocalPreviewVerdictResultV1 = {
      status: 'no-verdict',
      verdict: null,
      reason: 'unsupported-card',
      diagnosticCodes: [
        'CARD_MANIFEST_NAME_MISMATCH',
        'MODIFIED_LOCAL_CONTENT',
      ],
    };
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict: contentVerdict,
      registryIndex: contextIndex(),
      packageContent: new Map([[
        `${CONTEXT_ID}\u00001.0.0`,
        packageContent,
      ]]),
    });
    const overlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict: contentVerdict,
    });

    expect(graph.nodes[0]).toMatchObject({
      diagnosticCodes: ['MODIFIED_LOCAL_CONTENT'],
      statusLabels: expect.arrayContaining(['warning-content']),
    });
    expect(overlay.items.find(({ code }) => code === 'MODIFIED_LOCAL_CONTENT'))
      .toMatchObject({ nodeIds: [`package:${CONTEXT_ID}`] });
  });

  it('groups one unified diff and keeps conflict evidence minimal and stable', () => {
    const proposal = state();
    const diff = createLocalPreviewDiffV1(proposal);
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff,
      verdict,
      registryIndex: verifiedIndex(),
    });
    const unified = createLocalPreviewUnifiedDiffViewModelV1({ diff, graph });
    const conflictEdge = graph.edges.find(({ attention }) => attention === 'conflict')!;
    const overlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict,
      minimumConflict: {
        diagnosticCodes: ['DECLARED_CONFLICT'],
        nodeIds: [conflictEdge.targetNodeId, 'missing', conflictEdge.sourceNodeId],
        edgeIds: ['missing', conflictEdge.edgeId],
        explanations: [],
      },
    });

    expect(unified.groups.map(({ groupId }) => groupId)).toEqual([
      'added',
      'version-changed',
      'removed',
      'settings-changed',
    ]);
    expect(unified.groups.find(({ groupId }) => groupId === 'version-changed')?.items[0])
      .toMatchObject({
        ownerId: CHANGED_ID,
        entryGroups: [
          expect.objectContaining({ groupId: 'added' }),
          expect.objectContaining({ groupId: 'removed' }),
        ],
      });
    expect(overlay).toMatchObject({
      state: 'conflict',
      minimumConflict: {
        explicit: true,
        nodeIds: [conflictEdge.sourceNodeId, conflictEdge.targetNodeId].sort(),
        edgeIds: [conflictEdge.edgeId],
      },
    });
    expect(overlay.items.map(({ code }) => code)).toEqual([
      'DECLARED_CONFLICT',
      'UNAVAILABLE_PACKAGE_RELEASE',
    ]);
  });

  it('keeps the global no-verdict state while retaining known conflict evidence', () => {
    const proposal = state();
    const checkingVerdict: LocalPreviewVerdictResultV1 = {
      status: 'no-verdict',
      verdict: null,
      reason: 'checking',
      diagnosticCodes: ['DECLARED_CONFLICT'],
    };
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict: checkingVerdict,
      registryIndex: verifiedIndex(),
    });
    const overlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict: checkingVerdict,
    });

    expect(graph.edges.some(({ attention }) => attention === 'conflict')).toBe(true);
    expect(overlay).toMatchObject({
      state: 'checking',
      items: [expect.objectContaining({ code: 'DECLARED_CONFLICT' })],
    });
  });

  it('binds historical missing, range, and cycle evidence to graph references', () => {
    const proposal = state();
    const missingVerdict: LocalPreviewVerdictResultV1 = {
      status: 'no-verdict',
      verdict: null,
      reason: 'resolution-incomplete',
      diagnosticCodes: ['DEPENDENCY_MISSING'],
    };
    const missingGraph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict: missingVerdict,
      registryIndex: verifiedIndex(),
    });
    const missingRelation = missingGraph.unresolvedRelations.find(
      ({ targetOwnerId }) => targetOwnerId === MISSING_ID,
    );
    const missingOverlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph: missingGraph,
      verdict: missingVerdict,
    });

    expect(missingGraph.nodes.find(({ ownerId }) => ownerId === ADDED_ID))
      .toMatchObject({
        attention: 'blocked',
        diagnosticCodes: expect.arrayContaining(['DEPENDENCY_MISSING']),
      });
    expect(missingOverlay.items.find(({ code }) => code === 'DEPENDENCY_MISSING'))
      .toMatchObject({
        nodeIds: [`package:${ADDED_ID}`],
        unresolvedRelationIds: [missingRelation?.relationId],
      });

    const cyclicVerdict: LocalPreviewVerdictResultV1 = {
      status: 'no-verdict',
      verdict: null,
      reason: 'resolution-incomplete',
      diagnosticCodes: ['DEPENDENCY_CYCLE', 'DEPENDENCY_RANGE_UNSATISFIED'],
    };
    const cyclicGraph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict: cyclicVerdict,
      registryIndex: cyclicRangeIndex(),
    });
    const cyclicOverlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph: cyclicGraph,
      verdict: cyclicVerdict,
    });
    const cycleItem = cyclicOverlay.items.find(({ code }) => code === 'DEPENDENCY_CYCLE');
    const rangeItem = cyclicOverlay.items.find(
      ({ code }) => code === 'DEPENDENCY_RANGE_UNSATISFIED',
    );

    expect(cyclicGraph.edges.filter(({ statusLabels }) => (
      statusLabels.includes('dependency-cycle')
    ))).toHaveLength(2);
    expect(cycleItem).toMatchObject({
      nodeIds: [`package:${ADDED_ID}`, `package:${CHANGED_ID}`].sort(),
      edgeIds: expect.arrayContaining([
        `dependency:package:${ADDED_ID}->package:${CHANGED_ID}`,
        `dependency:package:${CHANGED_ID}->package:${ADDED_ID}`,
      ]),
    });
    expect(rangeItem).toMatchObject({
      nodeIds: [`package:${ADDED_ID}`, `package:${CHANGED_ID}`].sort(),
      edgeIds: [`dependency:package:${CHANGED_ID}->package:${ADDED_ID}`],
    });
  });

  it('keeps dependencies installed when a package runtime is fully disabled', () => {
    const proposal = state();
    const unverifiedProposal = deepFreezeLocalPreviewValue({
      ...proposal,
      packages: proposal.packages.map((pkg) => pkg.id === ADDED_ID
        ? { ...pkg, entries: [entry(ENTRY_OPTIONAL, false)] }
        : pkg),
    }) as LocalPreviewProposalStateV1;
    const graph = createLocalPreviewGraphViewModelV1({
      state: unverifiedProposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(unverifiedProposal),
      verdict,
      registryIndex: verifiedIndex(),
    });

    expect(graph.nodes.find(({ ownerId }) => ownerId === ADDED_ID)).toMatchObject({
      membership: { actual: false, proposed: true },
      runtimeStatus: { actual: null, proposed: 'disabled' },
    });
    expect(graph.unresolvedRelations.find(
      ({ targetOwnerId }) => targetOwnerId === MISSING_ID,
    )).toBeDefined();
  });

  it.each([
    ['pending', 'pending-card-context'],
    ['unsupported', 'unsupported-card'],
  ] as const)(
    'keeps component relations warning-only in %s card context',
    (context, reason) => {
      const proposal = contextState(context);
      const contextVerdict: LocalPreviewVerdictResultV1 = {
        status: 'no-verdict',
        verdict: null,
        reason,
        diagnosticCodes: context === 'unsupported'
          ? ['CARD_MANIFEST_NAME_MISMATCH']
          : [],
      };
      const graph = createLocalPreviewGraphViewModelV1({
        state: proposal,
        readOnly: false,
        diff: createLocalPreviewDiffV1(proposal),
        verdict: contextVerdict,
        registryIndex: contextIndex(),
      });
      const coreRelation = graph.unresolvedRelations.find(
        ({ targetOwnerId }) => targetOwnerId === CORE_ID,
      );

      expect(coreRelation).toMatchObject({
        verification: 'core-unverified',
        attention: 'warning',
      });
      expect(graph.nodes[0]).toMatchObject({ attention: 'warning', blocked: false });
      expect(JSON.stringify(graph.nodes[0]!.label)).not.toContain(CONTEXT_ID);
    },
  );

  it('keeps machine IDs out of display labels when Registry names are unavailable', () => {
    const baseline = state();
    const proposal = deepFreezeLocalPreviewValue({
      ...baseline,
      components: baseline.components.filter(({ id }) => id !== OPTIONAL_ID),
    }) as LocalPreviewProposalStateV1;
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict,
      registryIndex: null,
    });

    expect(graph.nodes.length).toBeGreaterThan(0);
    for (const node of graph.nodes) {
      expect(node.label).toEqual({ kind: 'unrecognized', subject: node.kind });
    }

    expect(graph.componentChoices).toHaveLength(1);
    for (const component of graph.componentChoices) {
      expect(component.label).toEqual({ kind: 'unrecognized', subject: 'component' });
    }

    const unified = createLocalPreviewUnifiedDiffViewModelV1({
      diff: createLocalPreviewDiffV1(proposal),
    });
    const changedItems = unified.groups.flatMap(({ items }) => items);
    expect(changedItems.length).toBeGreaterThan(0);
    for (const item of changedItems) {
      expect(item.label).toEqual({ kind: 'unrecognized', subject: item.kind });
    }
  });

  it('requires explanation evidence for an unsatisfiable dependency overlay', () => {
    const proposal = contextState('pending');
    const unsatisfiableVerdict: LocalPreviewVerdictResultV1 = {
      status: 'verdict',
      verdict: 'invalid',
      reason: null,
      diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
    };
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict: unsatisfiableVerdict,
      registryIndex: contextIndex(),
    });

    expect(() => createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict: unsatisfiableVerdict,
    })).toThrowError(TypeError);

    const explanation: LocalPreviewResolutionExplanationV1 = {
      kind: 'dependency',
      source: { kind: 'named', name: 'Extension A' },
      sourceVersions: { items: ['1.0.0'], total: 1 },
      target: { kind: 'named', name: 'Extension B' },
      ranges: { items: ['^1.0.0'], total: 1 },
      targetRemoved: false,
      matchingVersions: { items: [], total: 0 },
    };
    const overlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict: unsatisfiableVerdict,
      diagnosticEvidence: {
        diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
        nodeIds: [],
        edgeIds: [],
        explanations: [explanation],
      },
    });

    expect(() => localPreviewDiagnosticOverlayViewModelSchemaV1.parse(overlay))
      .not.toThrow();
    expect(overlay.items[0]!.explanations).toEqual([explanation]);

    expect(() => createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict: unsatisfiableVerdict,
      diagnosticEvidence: {
        diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
        nodeIds: [],
        edgeIds: [],
        explanations: [explanation, explanation],
      },
    })).toThrowError(TypeError);

    for (const explanations of [
      [],
      [explanation, explanation],
      [{ ...explanation, source: { kind: 'named', name: '' } }],
      [{
        ...explanation,
        source: {
          kind: 'named',
          name: '界'.repeat(localPreviewResolutionExplanationNameMaxLengthV1 + 1),
        },
      }],
      [{
        ...explanation,
        ranges: {
          items: ['界'.repeat(localPreviewResolutionExplanationFactMaxLengthV1 + 1)],
          total: 1,
        },
      }],
      [{ ...explanation, sourceVersions: { items: ['1.0.0'], total: 0 } }],
    ]) {
      expect(localPreviewDiagnosticOverlayViewModelSchemaV1.safeParse({
        ...overlay,
        items: overlay.items.map((item) => ({ ...item, explanations })),
      }).success).toBe(false);
    }

    const boundedOverlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict: unsatisfiableVerdict,
      diagnosticEvidence: {
        diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
        nodeIds: [],
        edgeIds: [],
        explanations: Array.from(
          { length: localPreviewViewModelProfileV1.diagnosticExplanations },
          (_, index): LocalPreviewResolutionExplanationV1 => ({
            kind: 'locked',
            node: {
              kind: 'named',
              name: `${index}${'界'.repeat(localPreviewResolutionExplanationNameMaxLengthV1 - 1)}`,
            },
            version: '1'.repeat(localPreviewResolutionExplanationFactMaxLengthV1),
          }),
        ),
      },
    });

    expect(() => localPreviewDiagnosticOverlayViewModelSchemaV1.parse(boundedOverlay))
      .not.toThrow();
  });

  it('fails closed instead of truncating an over-profile projection', () => {
    const oversizedNodeDiff = {
      nodes: Array.from(
        { length: localPreviewViewModelProfileV1.graphNodes + 1 },
        (_, index) => ({ kind: 'package', id: `dlc:daoyuan.over_${index}` }),
      ),
      summary: {},
    } as unknown as ReturnType<typeof createLocalPreviewDiffV1>;
    expect(() => createLocalPreviewGraphViewModelV1({
      state: contextState('pending'),
      readOnly: false,
      diff: oversizedNodeDiff,
      verdict: {
        status: 'no-verdict',
        verdict: null,
        reason: 'pending-card-context',
        diagnosticCodes: [],
      },
    })).toThrowError(LocalPreviewViewModelProfileError);

    const oversizedEntryDiff = {
      nodes: [{
        kind: 'package',
        id: CONTEXT_ID,
        change: 'unchanged',
        runtimeStatusChanged: false,
        entries: Array.from(
          { length: localPreviewViewModelProfileV1.diffEntryItems + 1 },
          (_, index) => ({ change: 'added', entryId: `entry_${index}` }),
        ),
      }],
      summary: {},
    } as unknown as ReturnType<typeof createLocalPreviewDiffV1>;
    expect(() => createLocalPreviewUnifiedDiffViewModelV1({
      diff: oversizedEntryDiff,
    })).toThrowError(LocalPreviewViewModelProfileError);

    const proposal = contextState('pending');
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff: createLocalPreviewDiffV1(proposal),
      verdict: {
        status: 'no-verdict',
        verdict: null,
        reason: 'pending-card-context',
        diagnosticCodes: [],
      },
      registryIndex: contextIndex(),
    });
    // References are filtered to the graph they belong to, so an overlay can
    // never carry a dangling reference or fail on one.
    const overlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict: graph.verdict,
      minimumConflict: {
        diagnosticCodes: ['DECLARED_CONFLICT'],
        nodeIds: Array.from(
          { length: localPreviewViewModelProfileV1.graphNodes + 1 },
          (_, index) => `node-${index}`,
        ),
        edgeIds: [],
        explanations: [],
      },
    });
    expect(overlay.minimumConflict?.nodeIds).toEqual([]);
  });

  it('accepts the reserved resolved variant and rejects cross-model drift', () => {
    const proposal = state();
    const diff = createLocalPreviewDiffV1(proposal);
    const registryIndex = verifiedIndex();
    const graph = createLocalPreviewGraphViewModelV1({
      state: proposal,
      readOnly: false,
      diff,
      verdict,
      registryIndex,
    });
    const unified = createLocalPreviewUnifiedDiffViewModelV1({
      diff,
      graph,
      registryIndex,
    });
    const overlay = createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict,
    });
    const resolved = {
      kind: 'resolved' as const,
      closure: null,
      packages: packageSelections(proposal),
      capabilities: { repair: false, tavernApply: null },
      graph,
      diff: unified,
      overlay,
    };

    expect(graph.nodes.find(({ ownerId }) => ownerId === OPTIONAL_ID)).toMatchObject({
      runtimeStatus: { actual: 'unknown', proposed: 'disabled' },
    });
    expect(unified.groups.flatMap(({ items }) => items).find(
      ({ ownerId }) => ownerId === OPTIONAL_ID,
    )).toMatchObject({ label: { kind: 'named', name: '可选组件' } });
    expect(localPreviewProjectionSchemaV1.parse(resolved).kind).toBe('resolved');
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      packages: resolved.packages.filter(({ packageId }) => packageId !== CHANGED_ID),
    })).toThrow();
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      packages: resolved.packages.map((selection) => (
        selection.packageId === REMOVED_ID
          ? { ...selection, actual: false, actualVersion: null }
          : selection
      )),
    })).toThrow();
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      kind: 'actual-only',
    })).toThrow();
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      overlay: {
        ...overlay,
        highlightedNodeIds: ['package:missing'],
      },
    })).toThrow();
    const nodeGroup = unified.groups.find(({ items }) => items.length > 0);
    if (!nodeGroup) throw new TypeError('Expected a node diff group');
    const wrongNodeGroupId = nodeGroup.groupId === 'added' ? 'removed' : 'added';
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      diff: {
        ...unified,
        groups: unified.groups.map((group) => group === nodeGroup
          ? { ...group, groupId: wrongNodeGroupId }
          : group),
      },
    })).toThrow();

    const itemWithEntries = unified.groups
      .flatMap(({ items }) => items)
      .find(({ entryGroups }) => entryGroups.some(({ items }) => items.length > 0));
    const entryGroup = itemWithEntries?.entryGroups.find(
      ({ items }) => items.length > 0,
    );
    if (!itemWithEntries || !entryGroup) {
      throw new TypeError('Expected an entry diff group');
    }
    const wrongEntryGroupId = entryGroup.groupId === 'added' ? 'removed' : 'added';
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      diff: {
        ...unified,
        groups: unified.groups.map((group) => ({
          ...group,
          items: group.items.map((item) => item === itemWithEntries
            ? {
              ...item,
              entryGroups: item.entryGroups.map((candidate) => (
                candidate === entryGroup
                  ? { ...candidate, groupId: wrongEntryGroupId }
                  : candidate
              )),
            }
            : item),
        })),
      },
    })).toThrow();

    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      diff: {
        ...unified,
        groups: [],
        summary: {
          ...unified.summary,
          hasChanges: false,
          changedNodes: 0,
          changedEntries: 0,
          unchangedNodes: graph.nodes.length,
        },
      },
    })).toThrow();

    const versionedItem = unified.groups
      .flatMap(({ items }) => items)
      .find(({ beforeVersion }) => beforeVersion !== null);
    if (!versionedItem) throw new TypeError('Expected a versioned diff item');
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      diff: {
        ...unified,
        groups: unified.groups.map((group) => ({
          ...group,
          items: group.items.map((item) => item === versionedItem
            ? { ...item, beforeVersion: '9.9.9' }
            : item),
        })),
      },
    })).toThrow();

    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      overlay: { ...overlay, state: 'clear' },
    })).toThrow();
    const firstOverlayItem = overlay.items[0];
    if (!firstOverlayItem) throw new TypeError('Expected an overlay item');
    const {
      explanations,
      ...overlayItemWithoutExplanations
    } = firstOverlayItem;
    expect(explanations).toEqual([]);
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      overlay: {
        ...overlay,
        items: overlay.items.map((item) => item === firstOverlayItem
          ? overlayItemWithoutExplanations
          : item),
      },
    })).toThrow();
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      overlay: {
        ...overlay,
        items: overlay.items.map((item) => item === firstOverlayItem
          ? {
            ...item,
            severity: item.severity === 'blocked' ? 'warning' : 'blocked',
          }
          : item),
      },
    })).toThrow();
    expect(() => localPreviewProjectionSchemaV1.parse({
      ...resolved,
      graph: {
        ...graph,
        verdict: {
          status: 'verdict',
          verdict: 'valid',
          reason: null,
          diagnosticCodes: graph.verdict.diagnosticCodes,
        },
      },
    })).toThrow();
  });
});
