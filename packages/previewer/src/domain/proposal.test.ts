import { describe, expect, it, vi } from 'vitest';

import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from './actual-state';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from './local-snapshot';
import { createLocalPreviewDiffV1 } from './diff';
import {
  LocalPreviewProposalInvariantError,
  applyLocalPreviewDirectSwitchActionV1,
  createLocalPreviewProposalStateV1,
  discardLastLocalPreviewProposalUndoFrameV1,
  executeLocalPreviewProposalActionV1,
  localPreviewProposalVisibleStateEqualV1,
  rebaseLocalPreviewExactReleaseV1,
  selectLocalPreviewActualStateV1,
  undoLocalPreviewProposalActionV1,
  type LocalPreviewExactReleaseV1,
  type LocalPreviewProposalActionV1,
  type LocalPreviewProposalResolutionStateV1,
  type LocalPreviewProposalSnapshotV1,
  type LocalPreviewResolverPortV1,
} from './proposal';

const PACKAGE_ID = 'dlc:daoyuan.actual';
const DEPENDENCY_ID = 'dlc:daoyuan.dependency';
const ENTRY_A = 'entry_01890d57-02d8-7cc1-98a1-123456789aba';
const ENTRY_B = 'entry_01890d57-02d8-7cc1-98a1-123456789abb';
const ENTRY_C = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);
const PEACH_COMPONENT_ID = 'daoyuan.桃花灼灼';
const PEACH_ENTRY_ID = 'daoyuan.character.桃幽';
const COMPLETE_TAVERN_COVERAGE = Object.freeze({
  primaryWorldbook: true,
  managedWorldbooks: true,
  characterRegexes: true,
  globalRegexes: true,
  presetRegexes: true,
  runtime: true,
  extensions: true,
  regexExecution: true,
  characterScripts: true,
  scriptExecution: true,
});

function actual(options: Readonly<{
  packageVersion?: string;
  includePackage?: boolean;
  entryEnabled?: boolean;
  installationOwnership?: 'manual' | 'automatic';
}> = {}): LocalPreviewActualStateV1 {
  const includePackage = options.includePackage ?? true;
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '5.2.0',
    cardManifestHash: `sha256:${HASH_C}`,
    closureStatus: 'complete',
    availableComponents: [{
      kind: 'component',
      id: 'daoyuan.core',
      version: '5.2.0',
      required: true,
      addressable: true,
      entries: [{
        entryId: 'daoyuan.worldbook.core',
        kind: 'worldbook',
        enabled: true,
        effectiveEnabled: true,
        defaultEnabled: true,
        bindingStatus: 'exact',
        diagnostics: [],
      }],
    }],
    components: [{
      kind: 'component',
      id: 'daoyuan.core',
      version: '5.2.0',
      required: true,
      entries: [{
        entryId: 'daoyuan.worldbook.core',
        kind: 'worldbook',
        enabled: true,
        effectiveEnabled: true,
        defaultEnabled: true,
        bindingStatus: 'exact',
        diagnostics: [],
      }],
      diagnostics: [],
    }],
    packages: includePackage ? [{
      kind: 'package',
      id: PACKAGE_ID,
      packageType: 'dlc',
      selectedRelease: {
        version: options.packageVersion ?? '1.0.0',
        artifactSha256: HASH_A,
        availability: 'available',
      },
      installationOwnership: options.installationOwnership ?? 'manual',
      observedReleases: [{
        version: options.packageVersion ?? '1.0.0',
        artifactSha256: HASH_A,
        availability: 'available',
      }],
      entries: [{
        entryId: ENTRY_A,
        kind: 'regex',
        enabled: options.entryEnabled ?? false,
        effectiveEnabled: options.entryEnabled === true ? null : false,
        defaultEnabled: true,
        bindingStatus: 'recognized',
        diagnostics: [],
      }, {
        entryId: ENTRY_B,
        kind: 'regex',
        enabled: true,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'recognized',
        diagnostics: [],
      }],
      diagnostics: [],
    }] : [],
    diagnostics: [],
  }) as LocalPreviewActualStateV1;
}

function actualWithRegexGate(characterAllowed: boolean): LocalPreviewActualStateV1 {
  const baseline = actual({ entryEnabled: false });
  return deepFreezeLocalPreviewValue({
    ...baseline,
    coverage: COMPLETE_TAVERN_COVERAGE,
    regexExecution: {
      extensionEnabled: true,
      characterAllowed,
      activePreset: null,
    },
    packages: baseline.packages.map((pkg) => ({
      ...pkg,
      entries: pkg.entries.map((entry) => ({
        ...entry,
        effectiveEnabled: entry.enabled === null
          ? null
          : entry.enabled && characterAllowed,
      })),
    })),
  }) as LocalPreviewActualStateV1;
}

function unsupportedActual(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    ...actual(),
    cardContext: 'unsupported-card',
    coreVersion: null,
    cardManifestHash: null,
    components: [],
    diagnostics: [{
      code: 'CARD_MANIFEST_NAME_MISMATCH',
      effect: 'no-verdict',
    }],
  }) as LocalPreviewActualStateV1;
}

function actualWithRegexImplementation(
  options: Readonly<{
    custom?: boolean;
    carrier?: 'source' | 'generated';
  }> = {},
): LocalPreviewActualStateV1 {
  const baseline = actual({ includePackage: false });
  const sourceComponentId = 'daoyuan.regex.legacy_character_injection';
  const generatedComponentId = 'daoyuan.regex.workshop_character_injection';
  const carrierRole = options.carrier ?? 'source';
  const carrierComponentId = carrierRole === 'source'
    ? sourceComponentId
    : generatedComponentId;
  const switches = [false, true, false, true, false, true, false, true];
  const availableComponent = (
    id: string,
    role: 'source' | 'generated',
  ) => ({
    kind: 'component' as const,
    id,
    version: '5.2.0',
    required: false,
    addressable: true,
    implementation: {
      sourceComponentId,
      generatedComponentId,
      role,
      observation: options.custom
        ? { kind: 'custom' as const, componentId: carrierComponentId }
        : { kind: 'reviewed' as const, componentId: carrierComponentId },
    },
    entries: switches.map((_enabled, index) => ({
      entryId: role === 'source'
        ? `daoyuan.regex.pool_${index + 1}`
        : `daoyuan.regex.pool_${index + 1}.workshop`,
      kind: 'regex' as const,
      enabled: switches[index]!,
      effectiveEnabled: switches[index] ? null : false,
      defaultEnabled: false,
      bindingStatus: 'exact' as const,
      implementationPeerEntryId: role === 'source'
        ? `daoyuan.regex.pool_${index + 1}.workshop`
        : `daoyuan.regex.pool_${index + 1}`,
      diagnostics: [],
    })),
  });
  const selectedComponent = {
    ...availableComponent(carrierComponentId, carrierRole),
    entries: switches.map((enabled, index) => ({
      ...availableComponent(carrierComponentId, carrierRole).entries[index]!,
      enabled,
      bindingStatus: options.custom && index === 0
        ? 'modified' as const
        : 'exact' as const,
      diagnostics: options.custom && index === 0
        ? [{ code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' as const, effect: 'warning' as const }]
        : [],
    })),
    diagnostics: [],
  };
  const availableComponents = [
    ...baseline.availableComponents,
    availableComponent(sourceComponentId, 'source'),
    availableComponent(generatedComponentId, 'generated'),
  ];
  return deepFreezeLocalPreviewValue({
    ...baseline,
    availableComponents,
    components: [...baseline.components, selectedComponent],
  }) as LocalPreviewActualStateV1;
}

function actualWithUnlocatedComponent(): LocalPreviewActualStateV1 {
  const baseline = actual();
  return deepFreezeLocalPreviewValue({
    ...baseline,
    availableComponents: [{
      kind: 'component',
      id: 'daoyuan.optional',
      version: '5.2.0',
      required: false,
      addressable: false,
      entries: [{
        entryId: 'daoyuan.worldbook.unlocated',
        kind: 'worldbook',
        enabled: null,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'ambiguous',
        diagnostics: [{
          code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
          effect: 'blocking',
        }],
      }],
    }],
    components: [{
      kind: 'component',
      id: 'daoyuan.optional',
      version: '5.2.0',
      required: false,
      entries: [{
        entryId: 'daoyuan.worldbook.unlocated',
        kind: 'worldbook',
        enabled: null,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'ambiguous',
        diagnostics: [{
          code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
          effect: 'warning',
        }],
      }],
      diagnostics: [{
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
        effect: 'warning',
      }],
    }],
    diagnostics: [{
      code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
      effect: 'warning',
    }],
  }) as LocalPreviewActualStateV1;
}

function actualWithStructuralCore(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    ...actual({ includePackage: false }),
    coverage: COMPLETE_TAVERN_COVERAGE,
    coreVersion: '5.3.0',
    availableComponents: [{
      kind: 'component',
      id: 'daoyuan.core',
      version: '5.3.0',
      required: true,
      addressable: true,
      entries: [],
    }, {
      kind: 'component',
      id: PEACH_COMPONENT_ID,
      version: '5.3.0',
      required: false,
      addressable: true,
      entries: [{
        entryId: PEACH_ENTRY_ID,
        kind: 'character',
        enabled: true,
        effectiveEnabled: true,
        defaultEnabled: true,
        bindingStatus: 'exact',
        diagnostics: [],
      }],
    }],
    components: [{
      kind: 'component',
      id: 'daoyuan.core',
      version: '5.3.0',
      required: true,
      entries: [],
      diagnostics: [],
    }, {
      kind: 'component',
      id: PEACH_COMPONENT_ID,
      version: '5.3.0',
      required: false,
      entries: [{
        entryId: PEACH_ENTRY_ID,
        kind: 'character',
        enabled: true,
        effectiveEnabled: true,
        defaultEnabled: true,
        bindingStatus: 'exact',
        diagnostics: [],
      }],
      diagnostics: [],
    }],
  }) as LocalPreviewActualStateV1;
}

function actualWithUnknownRequiredComponent(): LocalPreviewActualStateV1 {
  const baseline = actualWithStructuralCore();
  return deepFreezeLocalPreviewValue({
    ...baseline,
    availableComponents: [baseline.availableComponents[0]!, {
      kind: 'component',
      id: 'daoyuan.worldbook.core',
      version: '5.3.0',
      required: true,
      addressable: false,
      entries: [{
        entryId: 'daoyuan.worldbook.core',
        kind: 'worldbook',
        enabled: null,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'ambiguous',
        diagnostics: [{
          code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
          effect: 'blocking',
        }],
      }],
    }, baseline.availableComponents[1]!],
    components: [baseline.components[0], {
      kind: 'component',
      id: 'daoyuan.worldbook.core',
      version: '5.3.0',
      required: true,
      entries: [{
        entryId: 'daoyuan.worldbook.core',
        kind: 'worldbook',
        enabled: null,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'ambiguous',
        diagnostics: [{
          code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
          effect: 'warning',
        }],
      }],
      diagnostics: [{
        code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS',
        effect: 'warning',
      }],
    }, baseline.components[1]],
  }) as LocalPreviewActualStateV1;
}

function release(options: Readonly<{
  packageId?: string;
  version?: string;
  artifactSha256?: string;
  entries?: LocalPreviewExactReleaseV1['entries'];
}> = {}): LocalPreviewExactReleaseV1 {
  return {
    packageId: options.packageId ?? PACKAGE_ID,
    packageType: 'dlc',
    version: options.version ?? '2.0.0',
    artifactSha256: options.artifactSha256 ?? HASH_B,
    entries: options.entries ?? [{
      entryId: ENTRY_A,
      kind: 'regex',
      defaultEnabled: true,
    }, {
      entryId: ENTRY_C,
      kind: 'regex',
      defaultEnabled: false,
    }],
  };
}

function selection(releaseValue: LocalPreviewExactReleaseV1) {
  return {
    packageId: releaseValue.packageId,
    packageType: releaseValue.packageType,
    version: releaseValue.version,
    artifactSha256: releaseValue.artifactSha256,
  };
}

function resolvedPorts(
  packages: readonly LocalPreviewExactReleaseV1[],
  components: readonly Readonly<{ componentId: string; version: string }>[] = [
    { componentId: 'daoyuan.core', version: '5.2.0' },
  ],
): Readonly<{
  resolver: LocalPreviewResolverPortV1;
  releaseDefaults: Parameters<typeof executeLocalPreviewProposalActionV1>[1]['releaseDefaults'];
}> {
  return {
    resolver: {
      resolve: vi.fn(async () => ({
        status: 'resolved' as const,
        components: [...components],
        packages: packages.map(selection),
        diagnosticCodes: [],
      })),
    },
    releaseDefaults: {
      hydrate: vi.fn(async () => ({
        status: 'complete' as const,
        releases: [...packages],
      })),
    },
  };
}

describe('local preview proposal state', () => {
  it('retains a non-editable script component through unrelated resolution', async () => {
    const baseline = actualWithStructuralCore();
    const component = { kind: 'component' as const, id: 'daoyuan.mvu', version: '5.3.0', required: true,
      entries: [{ entryId: 'daoyuan.script.mvu', kind: 'script' as const, enabled: null, effectiveEnabled: null,
        defaultEnabled: true, bindingStatus: 'unreadable' as const, diagnostics: [] }], diagnostics: [] };
    const observed = { ...baseline, components: [...baseline.components, component],
      availableComponents: [...baseline.availableComponents, { ...component, addressable: false, preservable: true }] };
    const before = createLocalPreviewProposalStateV1(observed);
    const ports = resolvedPorts([], observed.components.map(item => ({ componentId: item.id, version: item.version })));
    const after = await executeLocalPreviewProposalActionV1(before, { actionId: 'retain-unreadable-script',
      action: { kind: 'repair' }, ...ports });
    expect(after.components.find(item => item.id === component.id)).toMatchObject({
      entries: [{ entryId: 'daoyuan.script.mvu', enabled: null, editable: false }],
    });
    expect(() => applyLocalPreviewDirectSwitchActionV1(after, { actionId: 'change-unreadable-script',
      action: { kind: 'set-entry-enabled', owner: { kind: 'component', id: component.id },
        entryId: component.entries[0]!.entryId, enabled: false } }))
      .toThrow(expect.objectContaining({ code: 'ENTRY_NOT_EDITABLE' }));
  });
  it.each([
    'file-input', 'no-recovery', 'target-blocking-diagnostic', 'unavailable-release',
    'unknown-artifact', 'invalid-entry',
  ] as const)('keeps unknown switches uneditable for %s', (condition) => {
    const baseline = actual();
    const damaged = deepFreezeLocalPreviewValue({
      ...baseline,
      coverage: condition === 'file-input'
        ? LOCAL_FILE_SNAPSHOT_COVERAGE_V1
        : COMPLETE_TAVERN_COVERAGE,
      diagnostics: condition === 'no-recovery' ? [] : [
        { code: 'TAVERN_INSTALLATION_RECOVERY_REQUIRED', effect: 'warning' },
      ],
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        diagnostics: condition === 'target-blocking-diagnostic' ? [{
          code: 'PACKAGE_RELEASE_ENTRY_MISSING' as const, effect: 'blocking' as const,
        }] : pkg.diagnostics,
        selectedRelease: {
          ...pkg.selectedRelease!,
          availability: condition === 'unavailable-release' ? 'yanked' : 'available',
          artifactSha256: condition === 'unknown-artifact' ? null : HASH_A,
        },
        entries: pkg.entries.map((entry) => ({
          ...entry,
          enabled: null,
          effectiveEnabled: null,
          diagnostics: condition === 'invalid-entry' ? [{
            code: 'PACKAGE_RELEASE_ENTRY_ENABLED_INVALID', effect: 'blocking',
          }] : [],
        })),
      })),
    }) as LocalPreviewActualStateV1;
    expect(createLocalPreviewProposalStateV1(damaged).packages[0]?.entries)
      .toEqual(damaged.packages[0]?.entries.map((entry) => expect.objectContaining({
        entryId: entry.entryId, enabled: null, editable: false, source: 'actual',
      })));
  });

  it('restores authenticated defaults despite an unrelated blocking component finding', () => {
    const baseline = actualWithUnlocatedComponent();
    const blocker = { code: 'CARD_COMPONENT_SELECTED_UNAVAILABLE', effect: 'blocking' } as const;
    const damaged = deepFreezeLocalPreviewValue({
      ...baseline,
      coverage: COMPLETE_TAVERN_COVERAGE,
      diagnostics: [
        { code: 'TAVERN_INSTALLATION_RECOVERY_REQUIRED', effect: 'warning' },
        blocker,
      ],
      components: baseline.components.map((component) => ({
        ...component, diagnostics: [...component.diagnostics, blocker],
      })),
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map((entry, index) => ({
          ...entry, enabled: null, effectiveEnabled: null, defaultEnabled: index === 0,
        })),
      })),
    }) as LocalPreviewActualStateV1;

    expect(createLocalPreviewProposalStateV1(damaged).packages[0]?.entries)
      .toMatchObject([
        { entryId: ENTRY_A, enabled: true, editable: true, source: 'release-default' },
        { entryId: ENTRY_B, enabled: false, editable: true, source: 'release-default' },
      ]);
  });

  it('resolves ordinary component close as logical removal and can restore defaults', async () => {
    const before = createLocalPreviewProposalStateV1(actualWithStructuralCore());
    const closed = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'close-peach-component',
      action: {
        kind: 'set-component-selection',
        componentId: PEACH_COMPONENT_ID,
        selected: false,
      },
      ...resolvedPorts([], [
        { componentId: 'daoyuan.core', version: '5.3.0' },
      ]),
    });

    expect(closed.components.map(({ id }) => id)).toEqual(['daoyuan.core']);
    expect(closed.componentExclusions).toEqual([PEACH_COMPONENT_ID]);

    const ports = resolvedPorts([], [
      { componentId: 'daoyuan.core', version: '5.3.0' },
      { componentId: PEACH_COMPONENT_ID, version: '5.3.0' },
    ]);
    const restored = await executeLocalPreviewProposalActionV1(closed, {
      actionId: 'restore-peach-component',
      action: { kind: 'select-component', componentId: PEACH_COMPONENT_ID },
      ...ports,
    });

    expect(ports.resolver.resolve).toHaveBeenCalledWith(expect.objectContaining({
      schemaVersion: 1,
      rootComponents: ['daoyuan.core', PEACH_COMPONENT_ID],
      excludedComponents: [],
    }));
    expect(restored.componentExclusions).toEqual([]);
    expect(restored.components.find(({ id }) => id === PEACH_COMPONENT_ID))
      .toMatchObject({
        entries: [{
          entryId: PEACH_ENTRY_ID,
          enabled: true,
          defaultEnabled: true,
          source: 'release-default',
        }],
      });
  });

  it('resets only editable switches in a component with missing members', () => {
    const baseline = actualWithStructuralCore();
    const partial: LocalPreviewActualStateV1 = { ...baseline,
      components: baseline.components.map((component) => component.id !== PEACH_COMPONENT_ID ? component : {
        ...component, entries: [{ ...component.entries[0]!, enabled: false, effectiveEnabled: false }, {
          ...component.entries[0]!, entryId: 'daoyuan.character.added_after_install',
          enabled: null, effectiveEnabled: null, bindingStatus: 'unmatched',
        }],
      }),
    };
    const before = createLocalPreviewProposalStateV1(partial);
    const reset = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'reset-partial-component',
      action: { kind: 'reset-node-switch-defaults', target: { kind: 'component', id: PEACH_COMPONENT_ID } },
    });
    expect(reset.components.find(({ id }) => id === PEACH_COMPONENT_ID)?.entries).toEqual([
      expect.objectContaining({ entryId: PEACH_ENTRY_ID, enabled: true, editable: true }),
      expect.objectContaining({ entryId: 'daoyuan.character.added_after_install', enabled: null, editable: false }),
    ]);
    expect(reset.components.map(({ id }) => id)).toEqual(before.components.map(({ id }) => id));
    expect(() => applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'reject-reset-empty-root',
      action: { kind: 'reset-node-switch-defaults', target: { kind: 'component', id: 'daoyuan.core' } },
    })).toThrow(expect.objectContaining({ code: 'NODE_NOT_EDITABLE' }));
  });

  it('activates and removes a partial component without inventing a missing member switch', async () => {
    const baseline = actualWithStructuralCore();
    const missingId = 'daoyuan.character.added_after_install';
    const partial: LocalPreviewActualStateV1 = {
      ...baseline,
      components: baseline.components.filter(({ required }) => required),
      availableComponents: baseline.availableComponents.map((component) => component.id !== PEACH_COMPONENT_ID
        ? component : { ...component, entries: [...component.entries, {
          ...component.entries[0]!, entryId: missingId, enabled: null, effectiveEnabled: null,
          bindingStatus: 'unmatched',
        }] }),
    };
    const selected = await executeLocalPreviewProposalActionV1(createLocalPreviewProposalStateV1(partial), {
      actionId: 'select-partial-component',
      action: { kind: 'select-component', componentId: PEACH_COMPONENT_ID },
      ...resolvedPorts([], [
        { componentId: 'daoyuan.core', version: '5.3.0' },
        { componentId: PEACH_COMPONENT_ID, version: '5.3.0' },
      ]),
    });
    expect(selected.resolution.status).toBe('resolved');
    expect(selected.components.find(({ id }) => id === PEACH_COMPONENT_ID)?.entries).toEqual([
      expect.objectContaining({ entryId: PEACH_ENTRY_ID, enabled: true, editable: true }),
      expect.objectContaining({ entryId: missingId, enabled: null, editable: false }),
    ]);
    expect(() => applyLocalPreviewDirectSwitchActionV1(selected, {
      actionId: 'do-not-write-missing-member',
      action: { kind: 'set-entry-enabled', owner: { kind: 'component', id: PEACH_COMPONENT_ID },
        entryId: missingId, enabled: true },
    })).toThrow(expect.objectContaining({ code: 'ENTRY_NOT_EDITABLE' }));
    const removed = await executeLocalPreviewProposalActionV1(selected, {
      actionId: 'remove-partial-component',
      action: { kind: 'set-component-selection', componentId: PEACH_COMPONENT_ID, selected: false },
      ...resolvedPorts([], [{ componentId: 'daoyuan.core', version: '5.3.0' }]),
    });
    expect(removed.resolution.status).toBe('resolved');
    expect(removed.components.map(({ id }) => id)).toEqual(['daoyuan.core']);
  });

  it('changes runtime activation while preserving resolution and undo', () => {
    const before = createLocalPreviewProposalStateV1(actualWithStructuralCore());
    const result = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'disable-peach-entry',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'component', id: PEACH_COMPONENT_ID },
        entryId: PEACH_ENTRY_ID,
        enabled: false,
      },
    });

    expect(result.resolution).toEqual(before.resolution);
    expect(result.components.find(({ id }) => id === 'daoyuan.core'))
      .toMatchObject({ entries: [] });
    expect(result.components.find(({ id }) => id === PEACH_COMPONENT_ID))
      .toMatchObject({
        entries: [expect.objectContaining({ entryId: PEACH_ENTRY_ID, enabled: false })],
      });
    const undone = undoLocalPreviewProposalActionV1(result);
    expect(undone.components.find(({ id }) => id === 'daoyuan.core'))
      .toMatchObject({ entries: [] });
    expect(undone.components.find(({ id }) => id === PEACH_COMPONENT_ID))
      .toMatchObject({
        entries: [expect.objectContaining({ entryId: PEACH_ENTRY_ID, enabled: true })],
      });
  });

  it('keeps a required component with an ambiguous member activation immutable', () => {
    expect(() => applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1(actualWithUnknownRequiredComponent()),
      {
        actionId: 'disable-unknown-required-entry',
        action: {
          kind: 'set-entry-enabled',
          owner: { kind: 'component', id: 'daoyuan.worldbook.core' },
          entryId: 'daoyuan.worldbook.core',
          enabled: false,
        },
      },
    )).toThrowError(expect.objectContaining({ code: 'ENTRY_NOT_EDITABLE' }));
  });

  it('explicitly selects the Workshop implementation without changing its eight switches', async () => {
    const before = createLocalPreviewProposalStateV1(actualWithRegexImplementation());
    const legacyId = 'daoyuan.regex.legacy_character_injection';
    const workshopId = 'daoyuan.regex.workshop_character_injection';
    const ports = resolvedPorts([], [
      { componentId: 'daoyuan.core', version: '5.2.0' },
      { componentId: workshopId, version: '5.2.0' },
    ]);
    const after = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'select-workshop-regex-implementation',
      action: { kind: 'select-component', componentId: workshopId },
      ...ports,
    });

    expect(ports.resolver.resolve).toHaveBeenCalledWith(expect.objectContaining({
      schemaVersion: 1,
      rootComponents: ['daoyuan.core'],
      implementationPreferences: [{
        preferredComponentId: workshopId,
        version: '5.2.0',
        candidateComponentIds: [legacyId, workshopId],
      }],
    }));
    expect(after.components.some(({ id }) => id === legacyId)).toBe(false);
    const selected = after.components.find(({ id }) => id === workshopId);
    expect(selected).toMatchObject({
      implementation: {
        role: 'generated',
        observation: { kind: 'reviewed', componentId: legacyId },
      },
    });
    expect(selected?.entries.map(({ enabled }) => enabled)).toEqual([
      false, true, false, true, false, true, false, true,
    ]);
    expect(selected?.entries.every(({ editable }) => editable)).toBe(true);
    const diff = createLocalPreviewDiffV1(after);
    const replacement = diff.nodes.find(({ id }) => (
      id === 'daoyuan.regex.workshop_character_injection'
    ));
    expect(replacement).toMatchObject({
      replacementFromId: 'daoyuan.regex.legacy_character_injection',
      replacementToId: null,
    });
    expect(replacement?.entries).toHaveLength(8);
    expect(replacement?.entries.every(({ change }) => (
      change === 'content-changed'
    ))).toBe(true);
    expect(diff.nodes.find(({ id }) => (
      id === legacyId
    ))).toMatchObject({
      replacementToId: workshopId,
    });
  });

  it('commits explicit switch changes without invoking or impersonating a resolver', () => {
    const before = createLocalPreviewProposalStateV1(actual());
    const disabled = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'disable-installed-package',
      action: {
        kind: 'set-owner-activation',
        target: { kind: 'package', id: PACKAGE_ID },
        enabled: false,
      },
    });

    expect(disabled.packages[0]).toMatchObject({
      id: PACKAGE_ID,
      entries: [
        expect.objectContaining({ entryId: ENTRY_A, enabled: false }),
        expect.objectContaining({ entryId: ENTRY_B, enabled: false }),
      ],
    });
    expect(disabled.resolution).toEqual(before.resolution);
    expect(disabled.sessionRevision).toBe(1);
    expect(undoLocalPreviewProposalActionV1(disabled).packages).toEqual(before.packages);
  });

  it('recomputes proposed Regex execution from the captured host gate', () => {
    const allowed = createLocalPreviewProposalStateV1(actualWithRegexGate(true));
    const enabled = applyLocalPreviewDirectSwitchActionV1(allowed, {
      actionId: 'enable-allowed-regex',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'package', id: PACKAGE_ID },
        entryId: ENTRY_A,
        enabled: true,
      },
    });
    expect(enabled.packages[0]?.entries.find(({ entryId }) => entryId === ENTRY_A))
      .toMatchObject({ enabled: true, effectiveEnabled: true });
    expect(createLocalPreviewDiffV1(enabled).nodes.find(({ id }) => id === PACKAGE_ID))
      .toMatchObject({ afterRuntimeStatus: 'enabled' });

    const denied = createLocalPreviewProposalStateV1(actualWithRegexGate(false));
    const stillDenied = applyLocalPreviewDirectSwitchActionV1(denied, {
      actionId: 'enable-denied-regex',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'package', id: PACKAGE_ID },
        entryId: ENTRY_A,
        enabled: true,
      },
    });
    expect(stillDenied.packages[0]?.entries.find(({ entryId }) => (
      entryId === ENTRY_A
    ))).toMatchObject({ enabled: true, effectiveEnabled: false });
    expect(createLocalPreviewDiffV1(stillDenied).nodes.find(({ id }) => (
      id === PACKAGE_ID
    ))).toMatchObject({ afterRuntimeStatus: 'disabled' });
  });

  it('keeps switch-default reset separate from owner activation', () => {
    const before = createLocalPreviewProposalStateV1(actual({ entryEnabled: false }));
    const resetEntry = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'reset-entry-switch',
      action: {
        kind: 'reset-entry-switch-default',
        owner: { kind: 'package', id: PACKAGE_ID },
        entryId: ENTRY_A,
      },
    });

    expect(resetEntry.packages[0]?.entries).toEqual([
      expect.objectContaining({ entryId: ENTRY_A, enabled: true }),
      expect.objectContaining({ entryId: ENTRY_B, enabled: true }),
    ]);

    const disabled = applyLocalPreviewDirectSwitchActionV1(resetEntry, {
      actionId: 'disable-before-reset-all',
      action: {
        kind: 'set-owner-activation',
        target: { kind: 'package', id: PACKAGE_ID },
        enabled: false,
      },
    });
    const resetAll = applyLocalPreviewDirectSwitchActionV1(disabled, {
      actionId: 'reset-package-switches',
      action: {
        kind: 'reset-node-switch-defaults',
        target: { kind: 'package', id: PACKAGE_ID },
      },
    });
    expect(resetAll.packages[0]).toMatchObject({
      entries: [
        expect.objectContaining({ entryId: ENTRY_A, enabled: true }),
        expect.objectContaining({ entryId: ENTRY_B, enabled: true }),
      ],
    });
  });

  it('allows exact package switches in unsupported-card history mode', () => {
    const changed = applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1(unsupportedActual()),
      {
        actionId: 'unsupported-history-disable',
        action: {
          kind: 'set-owner-activation',
          target: { kind: 'package', id: PACKAGE_ID },
          enabled: false,
        },
      },
    );

    expect(changed.packages[0]).toMatchObject({
      id: PACKAGE_ID,
      entries: [
        { entryId: ENTRY_A, enabled: false },
        { entryId: ENTRY_B, enabled: false },
      ],
    });
    expect(changed.resolution.status).toBe('incomplete');
  });

  it('does not expose switch controls before exact entry defaults are hydrated', () => {
    const baseline = actual();
    const withoutEntries = deepFreezeLocalPreviewValue({
      ...baseline,
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        entries: [],
      })),
    }) as LocalPreviewActualStateV1;

    expect(() => applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1(withoutEntries),
      {
        actionId: 'unhydrated-disable',
        action: {
          kind: 'set-owner-activation',
          target: { kind: 'package', id: PACKAGE_ID },
          enabled: false,
        },
      },
    )).toThrowError(expect.objectContaining({ code: 'NODE_NOT_EDITABLE' }));
  });

  it('imports actual as-is without upgrading, adding, removing, or changing switches', () => {
    const baseline = actual();
    const state = createLocalPreviewProposalStateV1(baseline);

    expect(state.packages).toEqual([expect.objectContaining({
      id: PACKAGE_ID,
      version: '1.0.0',
      provenance: 'actual',
      entries: [
        expect.objectContaining({ entryId: ENTRY_A, enabled: false }),
        expect.objectContaining({ entryId: ENTRY_B, enabled: true }),
      ],
    })]);
    expect(state.hardPins).toEqual([]);
    expect(state.hardExclusions).toEqual([]);
    expect(state.sessionRevision).toBe(0);
  });

  it('migrates exact versions by entryId and applies defaults only to new entries', () => {
    const current = createLocalPreviewProposalStateV1(actual()).packages[0]!;
    const migrated = rebaseLocalPreviewExactReleaseV1(
      current,
      release(),
      { regexExecution: null, scriptExecution: null },
    );

    expect(migrated.version).toBe('2.0.0');
    expect(migrated.entries).toEqual([
      expect.objectContaining({
        entryId: ENTRY_A,
        enabled: false,
        source: 'actual',
      }),
      expect.objectContaining({
        entryId: ENTRY_C,
        enabled: false,
        source: 'release-default',
      }),
    ]);
    expect(migrated.entries.some(({ entryId }) => entryId === ENTRY_B)).toBe(false);
  });

  it('retains an observed exact-release switch without making it editable', () => {
    const current = createLocalPreviewProposalStateV1(actual({
      packageVersion: '1.0.0',
      entryEnabled: false,
    })).packages[0]!;
    const unhydrated = deepFreezeLocalPreviewValue({
      ...current,
      entries: current.entries.map((entry) => (
        entry.entryId === ENTRY_A
          ? { ...entry, editable: false }
          : entry
      )),
    });
    const migrated = rebaseLocalPreviewExactReleaseV1(
      unhydrated,
      release({
        version: '1.0.0',
        artifactSha256: HASH_A,
        entries: [{
          entryId: ENTRY_A,
          kind: 'regex',
          defaultEnabled: true,
        }],
      }),
      { regexExecution: null, scriptExecution: null },
    );

    expect(migrated.entries).toEqual([expect.objectContaining({
      entryId: ENTRY_A,
      enabled: false,
      editable: false,
      source: 'actual',
    })]);
  });

  it('atomically records user and solver additions and undoes the whole action', async () => {
    const before = createLocalPreviewProposalStateV1(actual({
      installationOwnership: 'automatic',
    }));
    const dependency = release({
      packageId: DEPENDENCY_ID,
      version: '1.0.0',
      artifactSha256: HASH_C,
      entries: [{ entryId: ENTRY_B, kind: 'worldbook', defaultEnabled: true }],
    });
    const after = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'select-v2',
      action: { kind: 'select-exact-release', release: release() },
      ...resolvedPorts([dependency, release()]),
    });

    expect(after.hardPins).toEqual([{ packageId: PACKAGE_ID, version: '2.0.0' }]);
    expect(after.packages).toEqual([
      expect.objectContaining({
        id: DEPENDENCY_ID,
        installationOwnership: 'automatic',
        provenance: 'solver',
        version: '1.0.0',
      }),
      expect.objectContaining({
        id: PACKAGE_ID,
        installationOwnership: 'manual',
        provenance: 'actual',
        version: '2.0.0',
      }),
    ]);
    expect(after.undoStack).toHaveLength(1);
    expect(undoLocalPreviewProposalActionV1(after)).toMatchObject({
      packages: before.packages,
      hardPins: [],
      hardExclusions: [],
      sessionRevision: 2,
      undoStack: [],
    });
  });

  it('does not promote automatic ownership for entry-only changes', () => {
    const before = createLocalPreviewProposalStateV1(actual({
      installationOwnership: 'automatic',
    }));
    const after = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'toggle-automatic-package',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'package', id: PACKAGE_ID },
        entryId: ENTRY_A,
        enabled: true,
      },
    });

    expect(after.packages[0]).toMatchObject({
      id: PACKAGE_ID,
      installationOwnership: 'automatic',
    });
  });

  it('atomically replaces one custom carrier when a package selects Workshop', async () => {
    const before = createLocalPreviewProposalStateV1(actualWithRegexImplementation({
      custom: true,
    }));
    const target = release();
    const workshopId = 'daoyuan.regex.workshop_character_injection';
    const legacyId = 'daoyuan.regex.legacy_character_injection';
    const ports = resolvedPorts([target], [
      { componentId: 'daoyuan.core', version: '5.2.0' },
      { componentId: workshopId, version: '5.2.0' },
    ]);
    const after = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'install-with-workshop-implementation',
      action: { kind: 'select-exact-release', release: target },
      ...ports,
    });

    expect(ports.resolver.resolve).toHaveBeenCalledWith(expect.objectContaining({
      rootComponents: ['daoyuan.core'],
      implementationPreferences: [{
        preferredComponentId: legacyId,
        version: '5.2.0',
        candidateComponentIds: [legacyId, workshopId],
      }],
    }));
    expect(after.undoStack).toHaveLength(1);
    expect(after.components.some(({ id }) => id === legacyId)).toBe(false);
    expect(after.components.filter(({ implementation }) => implementation != null))
      .toHaveLength(1);
    const workshop = after.components.find(({ id }) => id === workshopId);
    expect(workshop).toMatchObject({
      implementation: {
        role: 'generated',
        observation: { kind: 'custom', componentId: legacyId },
      },
    });
    expect(workshop?.entries.map(({ enabled }) => enabled)).toEqual([
      false, true, false, true, false, true, false, true,
    ]);
    expect(after.packages).toEqual([
      expect.objectContaining({ id: PACKAGE_ID, version: '2.0.0', provenance: 'user' }),
    ]);
    const undone = undoLocalPreviewProposalActionV1(after);
    expect(undone.components).toEqual(before.components);
    expect(undone.packages).toEqual(before.packages);
    expect(undone.undoStack).toEqual([]);
  });

  it('retains a custom Workshop carrier as the resolver preference', async () => {
    const workshopId = 'daoyuan.regex.workshop_character_injection';
    const legacyId = 'daoyuan.regex.legacy_character_injection';
    const before = createLocalPreviewProposalStateV1(actualWithRegexImplementation({
      custom: true,
      carrier: 'generated',
    }));
    const ports = resolvedPorts([], [
      { componentId: 'daoyuan.core', version: '5.2.0' },
      { componentId: workshopId, version: '5.2.0' },
    ]);
    const after = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'retain-custom-workshop-implementation',
      action: { kind: 'repair' },
      ...ports,
    });

    expect(ports.resolver.resolve).toHaveBeenCalledWith(expect.objectContaining({
      implementationPreferences: [{
        preferredComponentId: workshopId,
        version: '5.2.0',
        candidateComponentIds: [legacyId, workshopId],
      }],
    }));
    expect(after.components.filter(({ implementation }) => implementation != null))
      .toEqual([expect.objectContaining({
        id: workshopId,
        implementation: expect.objectContaining({
          role: 'generated',
          observation: { kind: 'custom', componentId: workshopId },
        }),
      })]);
  });

  it('rejects a resolver result that selects both implementation peers', async () => {
    const state = createLocalPreviewProposalStateV1(actualWithRegexImplementation());
    await expect(executeLocalPreviewProposalActionV1(state, {
      actionId: 'reject-both-implementations',
      action: { kind: 'repair' },
      resolver: {
        resolve: async () => ({
          status: 'resolved' as const,
          components: [
            { componentId: 'daoyuan.core', version: '5.2.0' },
            {
              componentId: 'daoyuan.regex.legacy_character_injection',
              version: '5.2.0',
            },
            {
              componentId: 'daoyuan.regex.workshop_character_injection',
              version: '5.2.0',
            },
          ],
          packages: [],
          diagnosticCodes: [],
        }),
      },
      releaseDefaults: resolvedPorts([]).releaseDefaults,
    })).rejects.toMatchObject({ code: 'RESOLUTION_RESULT_INVALID' });
    expect(state.undoStack).toEqual([]);
  });

  it('rejects a resolver result that omits the selected implementation group', async () => {
    const state = createLocalPreviewProposalStateV1(actualWithRegexImplementation());
    await expect(executeLocalPreviewProposalActionV1(state, {
      actionId: 'reject-missing-implementation',
      action: { kind: 'repair' },
      ...resolvedPorts([], [
        { componentId: 'daoyuan.core', version: '5.2.0' },
      ]),
    })).rejects.toMatchObject({ code: 'RESOLUTION_RESULT_INVALID' });
    expect(state.undoStack).toEqual([]);
  });

  it('keeps an unsatisfiable direct removal as a hard exclusion with no partial result', async () => {
    const before = createLocalPreviewProposalStateV1(actual());
    const resolver: LocalPreviewResolverPortV1 = {
      resolve: vi.fn(async () => ({
        status: 'unsatisfiable' as const,
        packages: [],
        diagnosticCodes: ['HARD_EXCLUSION_REQUIRED' as const],
        reasons: [{
          schemaVersion: 1 as const,
          kind: 'no-versions' as const,
          nodeId: PACKAGE_ID,
          allowedVersions: [],
        }],
      })),
    };
    const after = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'remove-actual',
      action: { kind: 'remove-package', packageId: PACKAGE_ID },
      resolver,
      releaseDefaults: resolvedPorts([]).releaseDefaults,
    });

    expect(after.packages).toEqual([]);
    expect(after.hardExclusions).toEqual([PACKAGE_ID]);
    expect(after.resolution).toEqual({
      status: 'unsatisfiable',
      diagnosticCodes: ['HARD_EXCLUSION_REQUIRED'],
      incompleteReason: null,
      reasons: [{
        schemaVersion: 1,
        kind: 'no-versions',
        nodeId: PACKAGE_ID,
        allowedVersions: [],
      }],
    });
    const restored = undoLocalPreviewProposalActionV1(after);
    expect(restored.packages[0]?.id).toBe(PACKAGE_ID);
    expect(restored.hardExclusions).toEqual([]);
  });

  it('restores the exact actual package without replacing local switches with release defaults', async () => {
    const before = createLocalPreviewProposalStateV1(actual({
      packageVersion: '1.0.0',
      entryEnabled: false,
    }));
    const removed = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'remove-actual-before-clear',
      action: { kind: 'remove-package', packageId: PACKAGE_ID },
      resolver: {
        resolve: async () => ({
          status: 'unsatisfiable',
          packages: [],
          diagnosticCodes: ['HARD_EXCLUSION_REQUIRED'],
          reasons: [{
            schemaVersion: 1,
            kind: 'no-versions',
            nodeId: PACKAGE_ID,
            allowedVersions: [],
          }],
        }),
      },
      releaseDefaults: resolvedPorts([]).releaseDefaults,
    });
    const exactActualRelease = release({
      version: '1.0.0',
      artifactSha256: HASH_A,
      entries: [{
        entryId: ENTRY_A,
        kind: 'regex',
        defaultEnabled: true,
      }, {
        entryId: ENTRY_B,
        kind: 'regex',
        defaultEnabled: true,
      }],
    });

    const restored = await executeLocalPreviewProposalActionV1(removed, {
      actionId: 'clear-actual-removal',
      action: {
        kind: 'add-package',
        packageId: PACKAGE_ID,
        packageType: 'dlc',
      },
      ...resolvedPorts([exactActualRelease]),
    });

    expect(restored.packages).toEqual(before.packages);
    expect(restored.hardExclusions).toEqual([]);
    expect(createLocalPreviewDiffV1(restored).summary).toEqual({
      addedNodes: 0,
      removedNodes: 0,
      versionChangedNodes: 0,
      runtimeStatusChangedNodes: 0,
      installationOwnershipChangedNodes: 0,
      changedEntries: 0,
    });
  });

  it('keeps interleaved edits in strict action order when an uninstall is cleared', async () => {
    const before = createLocalPreviewProposalStateV1(actual({
      packageVersion: '1.0.0',
      entryEnabled: false,
    }));
    const removed = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'remove-before-interleaved-edit',
      action: { kind: 'remove-package', packageId: PACKAGE_ID },
      resolver: {
        resolve: async () => ({
          status: 'unsatisfiable',
          packages: [],
          diagnosticCodes: ['HARD_EXCLUSION_REQUIRED'],
          reasons: [{
            schemaVersion: 1,
            kind: 'no-versions',
            nodeId: PACKAGE_ID,
            allowedVersions: [],
          }],
        }),
      },
      releaseDefaults: resolvedPorts([]).releaseDefaults,
    });
    const edited = applyLocalPreviewDirectSwitchActionV1(removed, {
      actionId: 'interleaved-component-switch',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'component', id: 'daoyuan.core' },
        entryId: 'daoyuan.worldbook.core',
        enabled: false,
      },
    });
    const restored = await executeLocalPreviewProposalActionV1(edited, {
      actionId: 'clear-after-interleaved-edit',
      action: {
        kind: 'add-package',
        packageId: PACKAGE_ID,
        packageType: 'dlc',
      },
      ...resolvedPorts([release({
        version: '1.0.0',
        artifactSha256: HASH_A,
        entries: [{
          entryId: ENTRY_A,
          kind: 'regex',
          defaultEnabled: true,
        }, {
          entryId: ENTRY_B,
          kind: 'regex',
          defaultEnabled: true,
        }],
      })]),
    });

    expect(restored.packages[0]?.entries[0]).toMatchObject({
      entryId: ENTRY_A,
      enabled: false,
    });
    expect(restored.components[0]?.entries[0]?.enabled).toBe(false);
    const undoClear = undoLocalPreviewProposalActionV1(restored);
    expect(undoClear.packages).toEqual([]);
    expect(undoClear.components[0]?.entries[0]?.enabled).toBe(false);
    const undoEdit = undoLocalPreviewProposalActionV1(undoClear);
    expect(undoEdit.packages).toEqual([]);
    expect(undoEdit.components[0]?.entries[0]?.enabled).toBe(true);
    expect(undoLocalPreviewProposalActionV1(undoEdit).packages)
      .toEqual(before.packages);
  });

  it('rejects duplicate add before the resolver can change an installed version', async () => {
    const resolve = vi.fn();
    await expect(executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'duplicate-add',
        action: { kind: 'add-package', packageId: PACKAGE_ID, packageType: 'dlc' },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      },
    )).rejects.toMatchObject({ code: 'PACKAGE_ALREADY_SELECTED' });
    expect(resolve).not.toHaveBeenCalled();
  });

  it('folds a package batch in order and solves it once', async () => {
    const resolve = vi.fn(async () => ({
      status: 'incomplete' as const,
      packages: [],
      diagnosticCodes: [],
      reason: 'resolution-incomplete' as const,
    }));
    const state = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'batch',
        action: {
          kind: 'package-batch',
          actions: [
            { kind: 'add-package', packageId: DEPENDENCY_ID, packageType: 'dlc' },
            { kind: 'remove-package', packageId: PACKAGE_ID },
          ],
        },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      },
    );

    expect(resolve).toHaveBeenCalledOnce();
    expect(state.packages.map(({ id }) => id)).toEqual([DEPENDENCY_ID]);
    expect(state.hardExclusions).toEqual([PACKAGE_ID]);
    expect(state.undoStack).toHaveLength(1);
    expect(undoLocalPreviewProposalActionV1(state).packages.map(({ id }) => id))
      .toEqual([PACKAGE_ID]);
  });

  it('rejects a package batch that names a package twice', async () => {
    const resolve = vi.fn();
    await expect(executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'duplicate-batch',
        action: {
          kind: 'package-batch',
          actions: [
            { kind: 'add-package', packageId: DEPENDENCY_ID, packageType: 'dlc' },
            { kind: 'remove-package', packageId: DEPENDENCY_ID },
          ],
        },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      },
    )).rejects.toMatchObject({ code: 'ACTION_INVALID' });
    expect(resolve).not.toHaveBeenCalled();
  });

  it('rejects candidate operations for unsupported cards before invoking the resolver', async () => {
    const state = createLocalPreviewProposalStateV1(unsupportedActual());
    const resolve = vi.fn();
    const actions: readonly LocalPreviewProposalActionV1[] = [
      { kind: 'add-package', packageId: DEPENDENCY_ID, packageType: 'dlc' },
      { kind: 'select-exact-release', release: release() },
      { kind: 'remove-package', packageId: PACKAGE_ID },
      { kind: 'unlock-package', packageId: PACKAGE_ID },
      { kind: 'select-component', componentId: 'daoyuan.optional' },
      { kind: 'repair' },
    ];

    for (const [index, action] of actions.entries()) {
      await expect(executeLocalPreviewProposalActionV1(state, {
        actionId: `unsupported-${index}`,
        action,
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      })).rejects.toMatchObject({ code: 'CARD_CONTEXT_UNSUPPORTED' });
    }
    expect(resolve).not.toHaveBeenCalled();
  });

  it('keeps ambiguous component activations immutable', () => {
    const state = createLocalPreviewProposalStateV1(actualWithUnlocatedComponent());

    expect(state.components[0]?.entries[0]).toMatchObject({ editable: false });
    expect(() => applyLocalPreviewDirectSwitchActionV1(state, {
      actionId: 'ambiguous-node',
      action: {
        kind: 'set-owner-activation',
        target: { kind: 'component', id: 'daoyuan.optional' },
        enabled: false,
      },
    })).toThrowError(expect.objectContaining({ code: 'NODE_NOT_EDITABLE' }));
    expect(() => applyLocalPreviewDirectSwitchActionV1(state, {
      actionId: 'ambiguous-entry',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'component', id: 'daoyuan.optional' },
        entryId: 'daoyuan.worldbook.unlocated',
        enabled: false,
      },
    })).toThrowError(expect.objectContaining({ code: 'ENTRY_NOT_EDITABLE' }));
  });

  it('retains only direct intent when authenticated release hydration is incomplete', async () => {
    const target = release();
    const state = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'hydrate-incomplete',
        action: { kind: 'select-exact-release', release: target },
        resolver: {
          resolve: async () => ({
            status: 'resolved',
            components: [{ componentId: 'daoyuan.core', version: '5.2.0' }],
            packages: [selection(target)],
            diagnosticCodes: [],
          }),
        },
        releaseDefaults: {
          hydrate: async () => ({
            status: 'incomplete',
            releases: [],
            reason: 'network-incomplete',
          }),
        },
      },
    );

    expect(state.packages).toHaveLength(1);
    expect(state.packages[0]).toMatchObject({ id: PACKAGE_ID, version: '2.0.0' });
    expect(state.resolution).toEqual({
      status: 'incomplete',
      diagnosticCodes: [],
      incompleteReason: 'network-incomplete',
    });
  });

  it('merges pre-card package intent on first selection and resets it on replacement', async () => {
    const selected = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(),
      {
        actionId: 'preselect',
        action: { kind: 'select-exact-release', release: release() },
        ...resolvedPorts([release()], []),
      },
    );
    const firstCard = selectLocalPreviewActualStateV1(selected, actual());

    expect(firstCard.packages[0]).toMatchObject({
      id: PACKAGE_ID,
      version: '2.0.0',
      provenance: 'actual',
    });
    expect(firstCard.packages[0]?.entries.find(({ entryId }) => entryId === ENTRY_A))
      .toMatchObject({ enabled: false });
    expect(firstCard.hardPins).toEqual([{ packageId: PACKAGE_ID, version: '2.0.0' }]);
    expect(firstCard.undoStack).toEqual([]);

    const replacement = selectLocalPreviewActualStateV1(
      firstCard,
      actual({ includePackage: false }),
    );
    expect(replacement.packages).toEqual([]);
    expect(replacement.hardPins).toEqual([]);
    expect(replacement.hardExclusions).toEqual([]);
    expect(replacement.undoStack).toEqual([]);
  });

  it('recomputes pre-card Regex intent when Tavern execution gates become known', async () => {
    const dependency = release({
      packageId: DEPENDENCY_ID,
      version: '1.0.0',
      artifactSha256: HASH_C,
      entries: [{ entryId: ENTRY_C, kind: 'regex', defaultEnabled: true }],
    });
    const selected = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(),
      {
        actionId: 'preselect-regex',
        action: { kind: 'select-exact-release', release: dependency },
        ...resolvedPorts([dependency], []),
      },
    );
    expect(selected.packages[0]?.entries[0]).toMatchObject({
      enabled: true,
      effectiveEnabled: null,
    });

    const firstCard = selectLocalPreviewActualStateV1(
      selected,
      actualWithRegexGate(true),
    );
    expect(firstCard.packages.find(({ id }) => id === DEPENDENCY_ID)?.entries[0])
      .toMatchObject({ enabled: true, effectiveEnabled: true });
  });

  it('rejects a resolver result that violates a hard exclusion', async () => {
    const state = createLocalPreviewProposalStateV1(actual());
    await expect(executeLocalPreviewProposalActionV1(state, {
      actionId: 'invalid-readd',
      action: { kind: 'remove-package', packageId: PACKAGE_ID },
      ...resolvedPorts([release({ version: '1.0.0', artifactSha256: HASH_A })]),
    })).rejects.toBeInstanceOf(LocalPreviewProposalInvariantError);
  });

  it('hard-excludes a solver-added dependency when the user removes it', async () => {
    const dependency = release({
      packageId: DEPENDENCY_ID,
      version: '1.0.0',
      artifactSha256: HASH_C,
      entries: [{ entryId: ENTRY_B, kind: 'worldbook', defaultEnabled: true }],
    });
    const withDependency = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'add-solver-dependency',
        action: { kind: 'select-exact-release', release: release() },
        ...resolvedPorts([release(), dependency]),
      },
    );

    await expect(executeLocalPreviewProposalActionV1(withDependency, {
      actionId: 'exclude-solver-dependency',
      action: { kind: 'remove-package', packageId: DEPENDENCY_ID },
      ...resolvedPorts([release(), dependency]),
    })).rejects.toMatchObject({ code: 'RESOLUTION_RESULT_INVALID' });
  });

  it('does not reuse action IDs after an atomic undo', async () => {
    const state = createLocalPreviewProposalStateV1(actual());
    const applied = await executeLocalPreviewProposalActionV1(state, {
      actionId: 'once-only',
      action: { kind: 'repair' },
      ...resolvedPorts([release({ version: '1.0.0', artifactSha256: HASH_A })]),
    });
    const undone = undoLocalPreviewProposalActionV1(applied);

    await expect(executeLocalPreviewProposalActionV1(undone, {
      actionId: 'once-only',
      action: { kind: 'repair' },
      ...resolvedPorts([release({ version: '1.0.0', artifactSha256: HASH_A })]),
    })).rejects.toMatchObject({ code: 'ACTION_ID_REUSED' });
  });

  it('sends only stable public facts through the resolver port', async () => {
    const exactRelease = release({ version: '1.0.0', artifactSha256: HASH_A });
    const resolve = vi.fn(async (
      _request: Parameters<LocalPreviewResolverPortV1['resolve']>[0],
    ) => ({
      status: 'resolved' as const,
      components: [{ componentId: 'daoyuan.core', version: '5.2.0' }],
      packages: [selection(exactRelease)],
      diagnosticCodes: [],
    }));
    await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'repair-1',
        action: { kind: 'repair' },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([exactRelease]).releaseDefaults,
      },
    );

    const request = resolve.mock.calls[0]?.[0];
    expect(request).toEqual({
      schemaVersion: 1,
      actionId: 'repair-1',
      sessionRevision: 1,
      operation: 'repair',
      coreVersion: '5.2.0',
      availableComponents: [{ componentId: 'daoyuan.core', version: '5.2.0' }],
      rootComponents: ['daoyuan.core'],
      preferredComponents: [],
      excludedComponents: [],
      implementationPreferences: [],
      packages: [{
        packageId: PACKAGE_ID,
        installedPreference: '1.0.0',
        proposedVersion: '1.0.0',
        hardPin: null,
        provenance: 'actual',
      }],
      hardExclusions: [],
    });
    const serialized = JSON.stringify(request);
    expect(serialized).toContain(PACKAGE_ID);
    expect(serialized).not.toContain('enabled');
    expect(serialized).not.toContain('comment');
    expect(serialized).not.toContain('content');
    expect(serialized).not.toContain('sourceIndex');
  });
});

describe('discardLastLocalPreviewProposalUndoFrameV1', () => {
  it('drops only the newest frame so undo no longer restores a no-op commit', async () => {
    const before = createLocalPreviewProposalStateV1(actual());
    const committed = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'repair-1',
      action: { kind: 'repair' },
      ...resolvedPorts([release({ version: '1.0.0', artifactSha256: HASH_A })]),
    });
    expect(committed.undoStack).toHaveLength(1);

    const withoutNoopFrame = discardLastLocalPreviewProposalUndoFrameV1(committed);
    expect(withoutNoopFrame.undoStack).toHaveLength(0);
    expect(withoutNoopFrame.packages).toEqual(committed.packages);
    // Undo after frame disposal keeps the state unchanged with an empty stack, without restoring mixed state.
    expect(undoLocalPreviewProposalActionV1(withoutNoopFrame).packages)
      .toEqual(committed.packages);
  });
});

describe('localPreviewProposalVisibleStateEqualV1', () => {
  function snapshot(options: Readonly<{
    entryEnabled?: boolean;
    pinned?: boolean;
    excluded?: boolean;
    resolution?: LocalPreviewProposalResolutionStateV1;
  }> = {}): LocalPreviewProposalSnapshotV1 {
    return deepFreezeLocalPreviewValue({
      actual: null,
      components: [{
        kind: 'component',
        id: 'daoyuan.core',
        version: '5.2.0',
        required: true,
        entries: [{
          entryId: ENTRY_A,
          kind: 'regex',
          enabled: true,
          effectiveEnabled: null,
          defaultEnabled: true,
          editable: true,
          source: 'release-default',
        }],
      }],
      packages: [{
        kind: 'package',
        id: PACKAGE_ID,
        packageType: 'dlc',
        version: '1.0.0',
        artifactSha256: HASH_A,
        availability: 'available',
        installationOwnership: 'automatic',
        entries: [{
          entryId: ENTRY_A,
          kind: 'regex',
          enabled: options.entryEnabled ?? true,
          effectiveEnabled: options.entryEnabled === false ? false : null,
          defaultEnabled: true,
          editable: true,
          source: 'release-default',
        }],
        provenance: 'solver',
      }],
      hardPins: options.pinned === true
        ? [{ packageId: PACKAGE_ID, version: '1.0.0' }]
        : [],
      hardExclusions: options.excluded === true ? [PACKAGE_ID] : [],
      componentExclusions: [],
      resolution: options.resolution ?? Object.freeze({
        status: 'resolved',
        diagnosticCodes: [],
        incompleteReason: null,
      }),
    }) as LocalPreviewProposalSnapshotV1;
  }

  function unsatisfiableResult(
    allowedVersions: readonly string[],
  ): LocalPreviewProposalResolutionStateV1 {
    return deepFreezeLocalPreviewValue({
      status: 'unsatisfiable',
      diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
      incompleteReason: null,
      reasons: [{
        schemaVersion: 1 as const,
        kind: 'no-versions' as const,
        nodeId: PACKAGE_ID,
        allowedVersions: [...allowedVersions],
      }],
    });
  }

  it('treats identical visible state as equal', () => {
    expect(localPreviewProposalVisibleStateEqualV1(snapshot(), snapshot())).toBe(true);
  });

  it('detects entry switch, pin, exclusion, and package changes', () => {
    expect(localPreviewProposalVisibleStateEqualV1(
      snapshot(),
      snapshot({ entryEnabled: false }),
    )).toBe(false);
    expect(localPreviewProposalVisibleStateEqualV1(
      snapshot(),
      snapshot({ pinned: true }),
    )).toBe(false);
    expect(localPreviewProposalVisibleStateEqualV1(
      snapshot(),
      snapshot({ excluded: true }),
    )).toBe(false);
    const executionChanged = deepFreezeLocalPreviewValue({
      ...snapshot(),
      packages: snapshot().packages.map((pkg) => ({
        ...pkg,
        entries: pkg.entries.map((entry) => ({
          ...entry,
          effectiveEnabled: false,
        })),
      })),
    }) as LocalPreviewProposalSnapshotV1;
    expect(localPreviewProposalVisibleStateEqualV1(
      snapshot(),
      executionChanged,
    )).toBe(false);
  });

  it('detects resolution changes including unsatisfiable reasons', () => {
    const unsatisfiable = unsatisfiableResult(['1.0.0']);
    expect(localPreviewProposalVisibleStateEqualV1(
      snapshot(),
      snapshot({ resolution: unsatisfiable }),
    )).toBe(false);
    expect(localPreviewProposalVisibleStateEqualV1(
      snapshot({ resolution: unsatisfiable }),
      snapshot({ resolution: unsatisfiable }),
    )).toBe(true);
    expect(localPreviewProposalVisibleStateEqualV1(
      snapshot({ resolution: unsatisfiable }),
      snapshot({ resolution: unsatisfiableResult(['2.0.0']) }),
    )).toBe(false);
  });
});
