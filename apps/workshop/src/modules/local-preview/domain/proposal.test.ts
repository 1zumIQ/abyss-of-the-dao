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
  acceptCurrentLocalPreviewProposalStateV1,
  createLocalPreviewProposalStateV1,
  discardLastLocalPreviewProposalUndoFrameV1,
  executeLocalPreviewProposalActionV1,
  localPreviewProposalVisibleStateEqualV1,
  migrateLocalPreviewExactReleaseV1,
  selectLocalPreviewActualStateV1,
  undoLocalPreviewProposalActionV1,
  type LocalPreviewExactReleaseV1,
  type LocalPreviewProposalActionV1,
  type LocalPreviewProposalResolutionStateV1,
  type LocalPreviewProposalSnapshotV1,
  type LocalPreviewResolverPortV2,
} from './proposal';
import { evaluateLocalPreviewVerdictV1 } from './verdict';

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
});

function actual(options: Readonly<{
  packageVersion?: string;
  includePackage?: boolean;
  entryEnabled?: boolean;
}> = {}): LocalPreviewActualStateV1 {
  const includePackage = options.includePackage ?? true;
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    cardContext: 'exact',
    coreVersion: '5.2.0',
    cardManifestHash: `sha256:${HASH_C}`,
    closureStatus: 'complete',
    components: [{
      kind: 'component',
      id: 'daoyuan.core',
      version: '5.2.0',
      required: true,
      enabled: true,
      entries: [{
        entryId: 'daoyuan.worldbook.core',
        kind: 'worldbook',
        enabled: true,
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
      observedReleases: [{
        version: options.packageVersion ?? '1.0.0',
        artifactSha256: HASH_A,
        availability: 'available',
      }],
      enabled: true,
      entries: [{
        entryId: ENTRY_A,
        kind: 'regex',
        enabled: options.entryEnabled ?? false,
        defaultEnabled: true,
        bindingStatus: 'recognized',
        diagnostics: [],
      }, {
        entryId: ENTRY_B,
        kind: 'regex',
        enabled: true,
        defaultEnabled: true,
        bindingStatus: 'recognized',
        diagnostics: [],
      }],
      diagnostics: [],
    }] : [],
    diagnostics: [],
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

function actualWithRegexImplementation(): LocalPreviewActualStateV1 {
  const baseline = actual({ includePackage: false });
  const sourceComponentId = 'daoyuan.regex.legacy_character_injection';
  const generatedComponentId = 'daoyuan.regex.workshop_character_injection';
  const switches = [false, true, false, true, false, true, false, true];
  const component = (
    id: string,
    role: 'source' | 'generated',
    selected: boolean,
  ) => ({
    kind: 'component' as const,
    id,
    version: '5.2.0',
    required: false,
    enabled: selected,
    implementation: {
      sourceComponentId,
      generatedComponentId,
      role,
      observation: {
        kind: 'reviewed' as const,
        componentId: sourceComponentId,
      },
    },
    entries: switches.map((enabled, index) => ({
      entryId: role === 'source'
        ? `daoyuan.regex.pool_${index + 1}`
        : `daoyuan.regex.pool_${index + 1}.workshop`,
      kind: 'regex' as const,
      enabled,
      defaultEnabled: false,
      bindingStatus: selected ? 'exact' as const : 'alternative' as const,
      implementationPeerEntryId: role === 'source'
        ? `daoyuan.regex.pool_${index + 1}.workshop`
        : `daoyuan.regex.pool_${index + 1}`,
      diagnostics: [],
    })),
    diagnostics: [],
  });
  return deepFreezeLocalPreviewValue({
    ...baseline,
    components: [
      ...baseline.components,
      component(sourceComponentId, 'source', true),
      component(generatedComponentId, 'generated', false),
    ],
  }) as LocalPreviewActualStateV1;
}

function actualWithCustomRegexImplementation(): LocalPreviewActualStateV1 {
  const baseline = actualWithRegexImplementation();
  const diagnostic = {
    code: 'CARD_MANIFEST_ENTRY_CONTENT_MODIFIED' as const,
    effect: 'warning' as const,
  };
  return deepFreezeLocalPreviewValue({
    ...baseline,
    components: baseline.components.map((component) => (
      component.implementation == null
        ? component
        : {
            ...component,
            enabled: null,
            implementation: {
              ...component.implementation,
              observation: { kind: 'custom' as const },
            },
            entries: component.entries.map((entry, index) => index === 0
              ? {
                  ...entry,
                  bindingStatus: 'modified' as const,
                  diagnostics: [diagnostic],
                }
              : entry),
            diagnostics: [diagnostic],
          }
    )),
    diagnostics: [diagnostic],
  }) as LocalPreviewActualStateV1;
}

function actualWithUnavailableRegexImplementation(): LocalPreviewActualStateV1 {
  const baseline = actualWithCustomRegexImplementation();
  const diagnostic = {
    code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS' as const,
    effect: 'warning' as const,
  };
  return deepFreezeLocalPreviewValue({
    ...baseline,
    components: baseline.components.map((component) => (
      component.implementation == null
        ? component
        : {
            ...component,
            implementation: {
              ...component.implementation,
              observation: { kind: 'unavailable' as const },
            },
            entries: component.entries.map((entry) => ({
              ...entry,
              enabled: null,
              bindingStatus: 'ambiguous' as const,
              diagnostics: [diagnostic],
            })),
            diagnostics: [diagnostic],
          }
    )),
    diagnostics: [diagnostic],
  }) as LocalPreviewActualStateV1;
}

function actualWithUnlocatedComponent(): LocalPreviewActualStateV1 {
  const baseline = actual();
  return deepFreezeLocalPreviewValue({
    ...baseline,
    components: [{
      kind: 'component',
      id: 'daoyuan.optional',
      version: '5.2.0',
      required: false,
      enabled: true,
      entries: [{
        entryId: 'daoyuan.worldbook.unlocated',
        kind: 'worldbook',
        enabled: null,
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
    components: [{
      kind: 'component',
      id: 'daoyuan.core',
      version: '5.3.0',
      required: true,
      enabled: null,
      entries: [],
      diagnostics: [],
    }, {
      kind: 'component',
      id: PEACH_COMPONENT_ID,
      version: '5.3.0',
      required: false,
      enabled: true,
      entries: [{
        entryId: PEACH_ENTRY_ID,
        kind: 'character',
        enabled: true,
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
    components: [baseline.components[0], {
      kind: 'component',
      id: 'daoyuan.worldbook.core',
      version: '5.3.0',
      required: true,
      enabled: null,
      entries: [{
        entryId: 'daoyuan.worldbook.core',
        kind: 'worldbook',
        enabled: null,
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
  resolver: LocalPreviewResolverPortV2;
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
  it('resolves a v5.3 entry change with a required zero-member structural core', async () => {
    const resolve = vi.fn(async (
      request: Parameters<LocalPreviewResolverPortV2['resolve']>[0],
    ) => ({
      status: 'resolved' as const,
      components: request.components
        .filter((component) => component.mode === 'fixed' && component.enabled === true)
        .map(({ componentId, version }) => ({ componentId, version })),
      packages: [],
      diagnosticCodes: [],
    }));
    const result = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actualWithStructuralCore()),
      {
        actionId: 'disable-peach-entry',
        action: {
          kind: 'set-entry-enabled',
          owner: { kind: 'component', id: PEACH_COMPONENT_ID },
          entryId: PEACH_ENTRY_ID,
          enabled: false,
        },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      },
    );

    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      components: [{
        componentId: 'daoyuan.core',
        version: '5.3.0',
        mode: 'fixed',
        enabled: true,
      }, {
        componentId: PEACH_COMPONENT_ID,
        version: '5.3.0',
        mode: 'fixed',
        enabled: true,
      }],
    }));
    expect(result.resolution.status).toBe('resolved');
    expect(evaluateLocalPreviewVerdictV1({
      state: result,
      phase: 'complete',
      closureComplete: true,
    })).toMatchObject({ status: 'verdict', verdict: 'valid' });
    expect(result.components.find(({ id }) => id === 'daoyuan.core'))
      .toMatchObject({ enabled: null, entries: [] });
    expect(result.components.find(({ id }) => id === PEACH_COMPONENT_ID))
      .toMatchObject({
        enabled: true,
        entries: [expect.objectContaining({ entryId: PEACH_ENTRY_ID, enabled: false })],
      });
    const undone = undoLocalPreviewProposalActionV1(result);
    expect(undone.components.find(({ id }) => id === 'daoyuan.core'))
      .toMatchObject({ enabled: null, entries: [] });
    expect(undone.components.find(({ id }) => id === PEACH_COMPONENT_ID))
      .toMatchObject({
        enabled: true,
        entries: [expect.objectContaining({ entryId: PEACH_ENTRY_ID, enabled: true })],
      });
  });

  it('keeps a required component with an unknown member fail-closed', async () => {
    const resolve = vi.fn(async () => ({
      status: 'incomplete' as const,
      packages: [],
      diagnosticCodes: [],
      reason: 'resolution-incomplete' as const,
    }));
    const result = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actualWithUnknownRequiredComponent()),
      {
        actionId: 'disable-peach-with-unknown-required-component',
        action: {
          kind: 'set-entry-enabled',
          owner: { kind: 'component', id: PEACH_COMPONENT_ID },
          entryId: PEACH_ENTRY_ID,
          enabled: false,
        },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      },
    );

    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      components: expect.arrayContaining([expect.objectContaining({
        componentId: 'daoyuan.worldbook.core',
        mode: 'unavailable',
      })]),
    }));
    expect(result.resolution).toMatchObject({
      status: 'incomplete',
      incompleteReason: 'resolution-incomplete',
    });
  });

  it('switches a Regex implementation component without changing its eight runtime switches', () => {
    const before = createLocalPreviewProposalStateV1(actualWithRegexImplementation());
    const after = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'select-workshop-regex-implementation',
      action: {
        kind: 'set-node-enabled',
        target: {
          kind: 'component',
          id: 'daoyuan.regex.workshop_character_injection',
        },
        enabled: true,
      },
    });

    expect(after.components.find(({ id }) => (
      id === 'daoyuan.regex.legacy_character_injection'
    ))).toMatchObject({
      enabled: false,
      implementation: {
        targetComponentId: 'daoyuan.regex.workshop_character_injection',
      },
    });
    const selected = after.components.find(({ id }) => (
      id === 'daoyuan.regex.workshop_character_injection'
    ));
    expect(selected).toMatchObject({
      enabled: true,
      implementation: {
        targetComponentId: 'daoyuan.regex.workshop_character_injection',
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
      id === 'daoyuan.regex.legacy_character_injection'
    ))).toMatchObject({
      replacementToId: 'daoyuan.regex.workshop_character_injection',
    });
    expect(() => applyLocalPreviewDirectSwitchActionV1(after, {
      actionId: 'disable-selected-regex-implementation',
      action: {
        kind: 'set-node-enabled',
        target: {
          kind: 'component',
          id: 'daoyuan.regex.workshop_character_injection',
        },
        enabled: false,
      },
    })).toThrowError(expect.objectContaining({ code: 'NODE_REQUIRED' }));
  });

  it('preserves an addressable custom Regex group when resolution does not require it', async () => {
    const resolve = vi.fn(async () => ({
      status: 'resolved' as const,
      components: [{ componentId: 'daoyuan.core', version: '5.2.0' }],
      packages: [],
      diagnosticCodes: [],
    }));
    const after = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actualWithCustomRegexImplementation()),
      {
        actionId: 'preserve-custom-regex-implementation',
        action: { kind: 'repair' },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      },
    );

    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      components: expect.arrayContaining([
        expect.objectContaining({
          componentId: 'daoyuan.regex.legacy_character_injection',
          mode: 'implementation-choice',
          selected: false,
        }),
        expect.objectContaining({
          componentId: 'daoyuan.regex.workshop_character_injection',
          mode: 'implementation-choice',
          selected: false,
        }),
      ]),
    }));
    expect(after.components.filter(({ implementation }) => implementation != null))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({
          implementation: expect.objectContaining({ targetComponentId: null }),
        }),
        expect.objectContaining({
          implementation: expect.objectContaining({ targetComponentId: null }),
        }),
      ]));
  });

  it('lets a resolved Package dependency target the reviewed Workshop implementation', async () => {
    const workshopId = 'daoyuan.regex.workshop_character_injection';
    const resolve = vi.fn(async () => ({
      status: 'resolved' as const,
      components: [
        { componentId: 'daoyuan.core', version: '5.2.0' },
        { componentId: workshopId, version: '5.2.0' },
      ],
      packages: [],
      diagnosticCodes: [],
    }));
    const after = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actualWithCustomRegexImplementation()),
      {
        actionId: 'resolve-custom-to-workshop-implementation',
        action: { kind: 'repair' },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      },
    );

    expect(after.components.find(({ id }) => id === workshopId)).toMatchObject({
      enabled: true,
      implementation: { targetComponentId: workshopId },
    });
  });

  it('pins an explicitly selected reviewed implementation into dependency resolution', async () => {
    const sourceId = 'daoyuan.regex.legacy_character_injection';
    const workshopId = 'daoyuan.regex.workshop_character_injection';
    const resolve = vi.fn(async () => ({
      status: 'resolved' as const,
      components: [
        { componentId: 'daoyuan.core', version: '5.2.0' },
        { componentId: sourceId, version: '5.2.0' },
      ],
      packages: [],
      diagnosticCodes: [],
    }));
    const after = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actualWithCustomRegexImplementation()),
      {
        actionId: 'select-source-regex-implementation',
        action: {
          kind: 'set-node-enabled',
          target: { kind: 'component', id: sourceId },
          enabled: true,
        },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      },
    );

    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      components: expect.arrayContaining([
        expect.objectContaining({
          componentId: sourceId,
          mode: 'implementation-choice',
          selected: true,
        }),
        expect.objectContaining({
          componentId: workshopId,
          mode: 'implementation-choice',
          selected: false,
        }),
      ]),
    }));
    expect(after.components.find(({ id }) => id === sourceId)).toMatchObject({
      enabled: true,
      implementation: { targetComponentId: sourceId },
    });
  });

  it('keeps an unavailable implementation out of unrelated resolution candidates', async () => {
    const resolve = vi.fn(async () => ({
      status: 'resolved' as const,
      components: [{ componentId: 'daoyuan.core', version: '5.2.0' }],
      packages: [],
      diagnosticCodes: [],
    }));
    const after = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actualWithUnavailableRegexImplementation()),
      {
        actionId: 'ignore-unavailable-regex-implementation',
        action: { kind: 'repair' },
        resolver: { resolve },
        releaseDefaults: resolvedPorts([]).releaseDefaults,
      },
    );

    expect(resolve).toHaveBeenCalledWith(expect.objectContaining({
      components: expect.arrayContaining([
        expect.objectContaining({
          componentId: 'daoyuan.regex.legacy_character_injection',
          mode: 'unavailable',
        }),
        expect.objectContaining({
          componentId: 'daoyuan.regex.workshop_character_injection',
          mode: 'unavailable',
        }),
      ]),
    }));
    expect(after.resolution.status).toBe('resolved');
  });

  it('synchronizes a custom member switch across both logical implementation peers', () => {
    const before = createLocalPreviewProposalStateV1(
      actualWithCustomRegexImplementation(),
    );
    const sourceId = 'daoyuan.regex.legacy_character_injection';
    const source = before.components.find(({ id }) => id === sourceId)!;
    const sourceEntry = source.entries[0]!;
    const targetEnabled = sourceEntry.enabled !== true;
    const after = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'toggle-custom-regex-member',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'component', id: sourceId },
        entryId: sourceEntry.entryId,
        enabled: targetEnabled,
      },
    });

    const physicalEntries = after.components
      .filter(({ implementation }) => implementation != null)
      .flatMap(({ entries }) => entries.filter(({ entryId }) => (
        entryId === sourceEntry.entryId
        || entryId === sourceEntry.implementationPeerEntryId
      )));
    expect(physicalEntries).toHaveLength(2);
    expect(physicalEntries.every(({ enabled }) => enabled === targetEnabled)).toBe(true);
    expect(after.components.filter(({ implementation }) => implementation != null)
      .every(({ implementation }) => implementation?.targetComponentId === null))
      .toBe(true);
    const diff = createLocalPreviewDiffV1(after);
    expect(diff.summary.changedEntries).toBe(1);
    expect(diff.nodes.find(({ id }) => id === sourceId)?.entries).toContainEqual(
      expect.objectContaining({
        entryId: sourceEntry.entryId,
        change: 'enabled-changed',
      }),
    );
    expect(diff.nodes.find(({ id }) => (
      id === 'daoyuan.regex.workshop_character_injection'
    ))?.entries.every(({ change }) => change === 'unchanged')).toBe(true);
  });

  it('commits explicit switch changes without invoking or impersonating a resolver', () => {
    const before = createLocalPreviewProposalStateV1(actual());
    const disabled = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'disable-installed-package',
      action: {
        kind: 'set-node-enabled',
        target: { kind: 'package', id: PACKAGE_ID },
        enabled: false,
      },
    });

    expect(disabled.packages[0]).toMatchObject({
      id: PACKAGE_ID,
      enabled: false,
      entries: [
        expect.objectContaining({ entryId: ENTRY_A, enabled: false }),
        expect.objectContaining({ entryId: ENTRY_B, enabled: false }),
      ],
    });
    expect(disabled.resolution).toEqual({
      status: 'incomplete',
      diagnosticCodes: [],
      incompleteReason: 'resolution-incomplete',
    });
    expect(disabled.sessionRevision).toBe(1);
    expect(undoLocalPreviewProposalActionV1(disabled).packages).toEqual(before.packages);
  });

  it('keeps switch-default reset separate from node enablement', () => {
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
        kind: 'set-node-enabled',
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
      enabled: false,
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
          kind: 'set-node-enabled',
          target: { kind: 'package', id: PACKAGE_ID },
          enabled: false,
        },
      },
    );

    expect(changed.packages[0]).toMatchObject({ enabled: false });
    expect(changed.resolution.status).toBe('incomplete');
  });

  it('does not expose switch controls before exact entry defaults are hydrated', () => {
    const baseline = actual();
    const withoutEntries = deepFreezeLocalPreviewValue({
      ...baseline,
      packages: baseline.packages.map((pkg) => ({
        ...pkg,
        entries: [],
        enabled: null,
      })),
    }) as LocalPreviewActualStateV1;

    expect(() => applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1(withoutEntries),
      {
        actionId: 'unhydrated-disable',
        action: {
          kind: 'set-node-enabled',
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
    const migrated = migrateLocalPreviewExactReleaseV1(current, release());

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

  it('atomically records user and solver additions and undoes the whole action', async () => {
    const before = createLocalPreviewProposalStateV1(actual());
    const dependency = release({
      packageId: DEPENDENCY_ID,
      version: '1.0.0',
      artifactSha256: HASH_C,
      entries: [{ entryId: ENTRY_B, kind: 'worldbook', defaultEnabled: true }],
    });
    const after = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'select-v2',
      action: { kind: 'select-exact-release', release: release() },
      ...resolvedPorts([release(), dependency]),
    });

    expect(after.hardPins).toEqual([{ packageId: PACKAGE_ID, version: '2.0.0' }]);
    expect(after.packages).toEqual([
      expect.objectContaining({ id: PACKAGE_ID, provenance: 'actual', version: '2.0.0' }),
      expect.objectContaining({ id: DEPENDENCY_ID, provenance: 'solver', version: '1.0.0' }),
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

  it('atomically commits a resolver-selected implementation with its package', async () => {
    const before = createLocalPreviewProposalStateV1(actualWithRegexImplementation());
    const target = release();
    const workshopId = 'daoyuan.regex.workshop_character_injection';
    const legacyId = 'daoyuan.regex.legacy_character_injection';
    const after = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'install-with-workshop-implementation',
      action: { kind: 'select-exact-release', release: target },
      ...resolvedPorts([target], [
        { componentId: 'daoyuan.core', version: '5.2.0' },
        { componentId: workshopId, version: '5.2.0' },
      ]),
    });

    expect(after.components.find(({ id }) => id === legacyId)).toMatchObject({
      enabled: false,
      implementation: { targetComponentId: workshopId },
    });
    const workshop = after.components.find(({ id }) => id === workshopId);
    expect(workshop).toMatchObject({
      enabled: true,
      implementation: { targetComponentId: workshopId },
    });
    expect(workshop?.entries.map(({ enabled }) => enabled)).toEqual([
      false, true, false, true, false, true, false, true,
    ]);
    expect(after.packages).toEqual([
      expect.objectContaining({ id: PACKAGE_ID, version: '2.0.0', provenance: 'user' }),
    ]);
    expect(after.undoStack).toHaveLength(1);

    const undone = undoLocalPreviewProposalActionV1(after);
    expect(undone.components).toEqual(before.components);
    expect(undone.packages).toEqual(before.packages);
    expect(undone.undoStack).toEqual([]);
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

  it('keeps an unsatisfiable direct removal as a hard exclusion with no partial result', async () => {
    const before = createLocalPreviewProposalStateV1(actual());
    const resolver: LocalPreviewResolverPortV2 = {
      resolve: vi.fn(async () => ({
        status: 'unsatisfiable' as const,
        packages: [],
        diagnosticCodes: ['HARD_EXCLUSION_REQUIRED' as const],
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
    });
    const restored = undoLocalPreviewProposalActionV1(after);
    expect(restored.packages[0]?.id).toBe(PACKAGE_ID);
    expect(restored.hardExclusions).toEqual([]);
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

  it('rejects candidate operations for unsupported cards before invoking the resolver', async () => {
    const state = createLocalPreviewProposalStateV1(unsupportedActual());
    const resolve = vi.fn();
    const actions: readonly LocalPreviewProposalActionV1[] = [
      { kind: 'add-package', packageId: DEPENDENCY_ID, packageType: 'dlc' },
      { kind: 'select-exact-release', release: release() },
      { kind: 'remove-package', packageId: PACKAGE_ID },
      { kind: 'unlock-package', packageId: PACKAGE_ID },
      {
        kind: 'set-node-enabled',
        target: { kind: 'package', id: PACKAGE_ID },
        enabled: false,
      },
      {
        kind: 'set-entry-enabled',
        owner: { kind: 'package', id: PACKAGE_ID },
        entryId: ENTRY_A,
        enabled: true,
      },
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

  it('keeps ambiguous component bindings immutable without invoking the resolver', async () => {
    const state = createLocalPreviewProposalStateV1(actualWithUnlocatedComponent());
    const resolve = vi.fn();

    expect(state.components[0]?.entries[0]).toMatchObject({ editable: false });
    await expect(executeLocalPreviewProposalActionV1(state, {
      actionId: 'ambiguous-node',
      action: {
        kind: 'set-node-enabled',
        target: { kind: 'component', id: 'daoyuan.optional' },
        enabled: false,
      },
      resolver: { resolve },
      releaseDefaults: resolvedPorts([]).releaseDefaults,
    })).rejects.toMatchObject({ code: 'NODE_NOT_EDITABLE' });
    await expect(executeLocalPreviewProposalActionV1(state, {
      actionId: 'ambiguous-entry',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'component', id: 'daoyuan.optional' },
        entryId: 'daoyuan.worldbook.unlocated',
        enabled: false,
      },
      resolver: { resolve },
      releaseDefaults: resolvedPorts([]).releaseDefaults,
    })).rejects.toMatchObject({ code: 'ENTRY_NOT_EDITABLE' });
    expect(resolve).not.toHaveBeenCalled();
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
      _request: Parameters<LocalPreviewResolverPortV2['resolve']>[0],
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

    const serialized = JSON.stringify(resolve.mock.calls[0]?.[0]);
    expect(serialized).toContain(PACKAGE_ID);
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
    // 帧已丢弃后再次撤销保持状态原样(栈空),而不是恢复混合状态。
    expect(undoLocalPreviewProposalActionV1(withoutNoopFrame).packages)
      .toEqual(committed.packages);
  });
});

describe('acceptCurrentLocalPreviewProposalStateV1', () => {
  it('keeps applied entries while establishing their participation baseline', async () => {
    const committed = await executeLocalPreviewProposalActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'repair-1',
        action: { kind: 'repair' },
        ...resolvedPorts([release({ version: '1.0.0', artifactSha256: HASH_A })]),
      },
    );

    const accepted = acceptCurrentLocalPreviewProposalStateV1(committed);

    expect(accepted.undoStack).toHaveLength(0);
    expect(accepted.packages[0]).toMatchObject({
      enabled: false,
      entries: committed.packages[0]?.entries,
    });
    expect(accepted.resolution).toEqual(committed.resolution);
    expect(undoLocalPreviewProposalActionV1(accepted)).toBe(accepted);
  });

  it('commits all-disabled entries as the applied owner participation state', () => {
    const edited = applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1(actual()),
      {
        actionId: 'disable-last-package-entry',
        action: {
          kind: 'set-entry-enabled',
          owner: { kind: 'package', id: PACKAGE_ID },
          entryId: ENTRY_B,
          enabled: false,
        },
      },
    );

    expect(edited.packages[0]).toMatchObject({
      enabled: true,
      entries: [
        expect.objectContaining({ entryId: ENTRY_A, enabled: false }),
        expect.objectContaining({ entryId: ENTRY_B, enabled: false }),
      ],
    });

    const accepted = acceptCurrentLocalPreviewProposalStateV1(edited);

    expect(accepted.packages[0]).toMatchObject({ enabled: false });
    expect(accepted.undoStack).toHaveLength(0);
  });

  it('uses the same applied participation rule for implementation components', () => {
    const initial = createLocalPreviewProposalStateV1(actualWithRegexImplementation());
    const selectedId = 'daoyuan.regex.legacy_character_injection';
    const edited = initial.components
      .find(({ id }) => id === selectedId)!
      .entries.filter(({ enabled }) => enabled === true)
      .reduce((state, entry, index) => applyLocalPreviewDirectSwitchActionV1(state, {
        actionId: `disable-implementation-entry-${index}`,
        action: {
          kind: 'set-entry-enabled',
          owner: { kind: 'component', id: selectedId },
          entryId: entry.entryId,
          enabled: false,
        },
      }), initial);

    expect(edited.components.find(({ id }) => id === selectedId)).toMatchObject({
      enabled: true,
      implementation: { targetComponentId: selectedId },
    });

    expect(acceptCurrentLocalPreviewProposalStateV1(edited).components.find(
      ({ id }) => id === selectedId,
    )).toMatchObject({
      enabled: false,
      implementation: { targetComponentId: selectedId },
    });
  });

  it('keeps only the selected implementation participating after acceptance', () => {
    const switched = applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1(actualWithRegexImplementation()),
      {
        actionId: 'select-workshop-before-acceptance',
        action: {
          kind: 'set-node-enabled',
          target: {
            kind: 'component',
            id: 'daoyuan.regex.workshop_character_injection',
          },
          enabled: true,
        },
      },
    );

    const accepted = acceptCurrentLocalPreviewProposalStateV1(switched);

    expect(accepted.components.filter(({ implementation }) => implementation != null))
      .toEqual([
        expect.objectContaining({
          id: 'daoyuan.regex.legacy_character_injection',
          enabled: false,
          implementation: expect.objectContaining({
            targetComponentId: 'daoyuan.regex.workshop_character_injection',
          }),
        }),
        expect.objectContaining({
          id: 'daoyuan.regex.workshop_character_injection',
          enabled: true,
          implementation: expect.objectContaining({
            targetComponentId: 'daoyuan.regex.workshop_character_injection',
          }),
        }),
      ]);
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
        enabled: true,
        entries: [{
          entryId: ENTRY_A,
          kind: 'regex',
          enabled: true,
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
        enabled: true,
        entries: [{
          entryId: ENTRY_A,
          kind: 'regex',
          enabled: options.entryEnabled ?? true,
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
