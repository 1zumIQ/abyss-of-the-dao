import { completeTavernCoverage as COMPLETE_TAVERN_COVERAGE } from '../../testing/tavern-snapshot';
import { describe, expect, it, vi } from 'vitest';
import { injectionId } from '@daoyuan/content/workshop-identity';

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
  executeLocalPreviewProposalActionV1,
  localPreviewEntryGroupMembersV1,
  localPreviewProposalVisibleStateEqualV1,
  rebaseLocalPreviewExactReleaseV1,
  prepareLocalPreviewProposalActionV1,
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

type CoreEntryFixture = LocalPreviewActualStateV1['packages'][number]['entries'][number];

function coreEntry(entryId: string, fields: Partial<CoreEntryFixture> = {}): CoreEntryFixture {
  return {
    entryId,
    kind: 'worldbook',
    enabled: true,
    effectiveEnabled: true,
    defaultEnabled: true,
    bindingStatus: 'exact',
    diagnostics: [],
    ...fields,
  };
}

function actual(options: Readonly<{
  packageVersion?: string;
  includePackage?: boolean;
  entryEnabled?: boolean;
  installationOwnership?: 'manual' | 'automatic';
  coreVersion?: string;
  coreEntries?: readonly CoreEntryFixture[];
  entryGroups?: NonNullable<LocalPreviewActualStateV1['core']>['entryGroups'];
}> = {}): LocalPreviewActualStateV1 {
  const includePackage = options.includePackage ?? true;
  const coreVersion = options.coreVersion ?? '5.2.0';
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion,
    cardManifestHash: `sha256:${HASH_C}`,
    closureStatus: 'complete',
    core: {
      kind: 'core',
      id: 'daoyuan.core',
      version: coreVersion,
      entries: options.coreEntries ?? [coreEntry('daoyuan.worldbook.core')],
      entryGroups: options.entryGroups ?? [],
      diagnostics: [],
    },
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
    core: null,
    diagnostics: [{
      code: 'CARD_MANIFEST_NAME_MISMATCH',
      effect: 'no-verdict',
    }],
  }) as LocalPreviewActualStateV1;
}

/** A core with one located and one ambiguous built-in entry. */
function actualWithUnlocatedEntry(): LocalPreviewActualStateV1 {
  return actual({
    coreEntries: [coreEntry('daoyuan.worldbook.core'), coreEntry('daoyuan.worldbook.unlocated', {
      enabled: null,
      effectiveEnabled: null,
      bindingStatus: 'ambiguous',
      diagnostics: [{ code: 'CARD_MANIFEST_ENTRY_LOCATOR_AMBIGUOUS', effect: 'warning' }],
    })],
    entryGroups: [{
      id: 'daoyuan.optional',
      displayName: 'Optional',
      description: '',
      memberEntryIds: ['daoyuan.worldbook.unlocated'],
    }],
  });
}

function actualWithPeachGroup(): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    ...actual({
      includePackage: false,
      coreVersion: '5.3.0',
      coreEntries: [coreEntry(PEACH_ENTRY_ID, { kind: 'character' })],
      entryGroups: [{
        id: PEACH_COMPONENT_ID,
        displayName: '桃花灼灼',
        description: '',
        memberEntryIds: [PEACH_ENTRY_ID],
      }],
    }),
    coverage: COMPLETE_TAVERN_COVERAGE,
  }) as LocalPreviewActualStateV1;
}

/**
 * The Xuantian shape: one default-on controller and nine default-off
 * resources, one of which is also in a second group.
 */
const XUANTIAN_GROUP_ID = 'daoyuan.realm.xuantian';
const XUANTIAN_CONTROLLER_ID = 'daoyuan.script.xuantian_controller';
const XUANTIAN_RESOURCE_IDS = Array.from({ length: 9 }, (_, index) => `daoyuan.worldbook.xuantian_${index + 1}`);

function actualWithXuantian(
  switches: Readonly<{ controller?: boolean; resources?: readonly boolean[] }> = {},
): LocalPreviewActualStateV1 {
  return actual({
    includePackage: false,
    coreEntries: [
      coreEntry(XUANTIAN_CONTROLLER_ID, { enabled: switches.controller ?? true, effectiveEnabled: null }),
      ...XUANTIAN_RESOURCE_IDS.map((entryId, index) => coreEntry(entryId, {
        enabled: switches.resources?.[index] ?? false,
        effectiveEnabled: switches.resources?.[index] ?? false,
        defaultEnabled: false,
      })),
    ].sort((left, right) => left.entryId.localeCompare(right.entryId)),
    entryGroups: [{
      id: XUANTIAN_GROUP_ID,
      displayName: '玄天',
      description: '',
      memberEntryIds: [XUANTIAN_CONTROLLER_ID, ...XUANTIAN_RESOURCE_IDS],
    }, {
      id: 'daoyuan.realm.shared',
      displayName: 'Shared',
      description: '',
      memberEntryIds: [XUANTIAN_RESOURCE_IDS[0]!],
    }],
  });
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
  coreDefaults: readonly Readonly<{ entryId: string; defaultEnabled: boolean }>[] = [],
): Readonly<{
  resolver: LocalPreviewResolverPortV1;
  releaseDefaults: Parameters<typeof executeLocalPreviewProposalActionV1>[1]['releaseDefaults'];
}> {
  return {
    resolver: {
      resolve: vi.fn(async () => ({
        status: 'resolved' as const,
        packages: packages.map(selection),
        diagnosticCodes: [],
      })),
    },
    releaseDefaults: {
      hydrate: vi.fn(async () => ({
        status: 'complete' as const,
        releases: [...packages],
        coreDefaults: [...coreDefaults],
      })),
    },
  };
}

describe('local preview proposal state', () => {
  it('keeps captured switches when cancelling a removal and uses defaults for previously absent owners', async () => {
    const card = actual({ includePackage: false, coreVersion: '5.7.0', coreEntries: [
      coreEntry(PEACH_ENTRY_ID, { enabled: false, effectiveEnabled: false }),
      coreEntry('daoyuan.worldbook.faction'),
    ] });
    const packageId = 'dlc:daoyuan.example';
    // Without a recorded choice, the actual state derives the card's initial membership.
    const core = { ...card.core!, installedBuiltinDlcs: [packageId], bundleOwners: {
      [PEACH_ENTRY_ID]: { packageId, entryId: PEACH_ENTRY_ID },
      'daoyuan.worldbook.faction': { packageId, entryId: 'daoyuan.worldbook.faction' },
    } };
    const first = createLocalPreviewProposalStateV1({ ...card, core });
    expect(first.core?.installedBuiltinDlcs).toEqual([packageId]);
    expect(first.core?.entries.map(entry => entry.enabled)).toEqual([false, true]);
    const edited = applyLocalPreviewDirectSwitchActionV1(first, {
      actionId: 'customize', action: { kind: 'set-entry-enabled', owner: { kind: 'core', id: 'daoyuan.core' },
        entryId: 'daoyuan.worldbook.faction', enabled: false },
    });
    const off = await executeLocalPreviewProposalActionV1(edited, {
      actionId: 'remove', action: { kind: 'remove-package', packageId }, ...resolvedPorts([]),
    });
    expect(off.core?.entries.every(entry => !entry.enabled && !entry.editable)).toBe(true);
    const empty = createLocalPreviewProposalStateV1({ ...card, core: { ...core, installedBuiltinDlcs: [] } });
    expect(empty.packages).toEqual([]);
    expect(empty.core?.entries.every(entry => !entry.enabled && !entry.editable)).toBe(true);
    const on = await executeLocalPreviewProposalActionV1(off, {
      actionId: 'install', action: { kind: 'add-package', packageType: 'dlc', packageId },
      ...resolvedPorts([]),
    });
    expect(on.core?.entries).toEqual(edited.core?.entries);
    const installed = await executeLocalPreviewProposalActionV1(empty, {
      actionId: 'install', action: { kind: 'add-package', packageType: 'dlc', packageId }, ...resolvedPorts([]),
    });
    expect(installed.core?.entries.every(entry => entry.enabled && entry.editable)).toBe(true);
  });

  it('copies independent switches by bundle entry identity and skips a removed owner', () => {
    const card = actual({ includePackage: false, coreVersion: '5.7.0', coreEntries: [
      coreEntry(PEACH_ENTRY_ID, { enabled: false, effectiveEnabled: false }),
      coreEntry('daoyuan.worldbook.faction'),
    ] });
    const packageId = 'dlc:daoyuan.taohuazhuozhuo';
    const core = { ...card.core!, bundleOwners: {
      [PEACH_ENTRY_ID]: { packageId, entryId: PEACH_ENTRY_ID },
      'daoyuan.worldbook.faction': { packageId, entryId: 'daoyuan.worldbook.faction' },
    } };
    const migrate = (removed: boolean) => applyLocalPreviewDirectSwitchActionV1(
      createLocalPreviewProposalStateV1({ ...card, core: { ...core, installedBuiltinDlcs: removed ? [] : [packageId] } }),
      { actionId: 'copy', action: { kind: 'migrate-switches', switches: [
        { entryId: 'daoyuan.worldbook.faction', enabled: false },
        { entryId: PEACH_ENTRY_ID, enabled: true },
      ] } },
    );
    expect(migrate(false).core?.entries.map(entry => entry.enabled)).toEqual([true, false]);
    expect(migrate(true).core?.entries.map(entry => entry.enabled)).toEqual([false, false]);
  });

  it('retains a non-editable built-in script through unrelated resolution', async () => {
    const observed = actual({
      includePackage: false,
      coreEntries: [coreEntry('daoyuan.script.mvu', {
        kind: 'script', enabled: null, effectiveEnabled: null, bindingStatus: 'unreadable',
      })],
    });
    const before = createLocalPreviewProposalStateV1(observed);
    const after = await executeLocalPreviewProposalActionV1(before, { actionId: 'retain-unreadable-script',
      action: { kind: 'repair' }, ...resolvedPorts([]) });
    expect(after.core).toMatchObject({
      entries: [{ entryId: 'daoyuan.script.mvu', enabled: null, editable: false }],
    });
    expect(() => applyLocalPreviewDirectSwitchActionV1(after, { actionId: 'change-unreadable-script',
      action: { kind: 'set-entry-enabled', owner: { kind: 'core', id: 'daoyuan.core' },
        entryId: 'daoyuan.script.mvu', enabled: false } }))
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

  it('restores authenticated defaults despite an unrelated blocking core finding', () => {
    const baseline = actualWithUnlocatedEntry();
    const blocker = { code: 'TAVERN_OWNERSHIP_AMBIGUOUS', effect: 'blocking' } as const;
    const damaged = deepFreezeLocalPreviewValue({
      ...baseline,
      coverage: COMPLETE_TAVERN_COVERAGE,
      diagnostics: [
        { code: 'TAVERN_INSTALLATION_RECOVERY_REQUIRED', effect: 'warning' },
        blocker,
      ],
      core: { ...baseline.core!, diagnostics: [...baseline.core!.diagnostics, blocker] },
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

  it('resets only editable core switches when a member is missing', () => {
    const baseline = actualWithPeachGroup();
    const partial = actual({
      includePackage: false,
      coreVersion: '5.3.0',
      coreEntries: [
        { ...baseline.core!.entries[0]!, enabled: false, effectiveEnabled: false },
        coreEntry('daoyuan.character.added_after_install', {
          kind: 'character', enabled: null, effectiveEnabled: null, bindingStatus: 'unmatched',
        }),
      ],
    });
    const before = createLocalPreviewProposalStateV1(partial);
    const reset = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'reset-partial-core',
      action: { kind: 'reset-node-switch-defaults', target: { kind: 'core', id: 'daoyuan.core' } },
    });
    expect(reset.core?.entries).toEqual([
      expect.objectContaining({ entryId: PEACH_ENTRY_ID, enabled: true, editable: true }),
      expect.objectContaining({ entryId: 'daoyuan.character.added_after_install', enabled: null, editable: false }),
    ]);
    expect(() => applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'do-not-write-missing-member',
      action: { kind: 'set-entry-enabled', owner: { kind: 'core', id: 'daoyuan.core' },
        entryId: 'daoyuan.character.added_after_install', enabled: true },
    })).toThrow(expect.objectContaining({ code: 'ENTRY_NOT_EDITABLE' }));
    expect(() => applyLocalPreviewDirectSwitchActionV1(createLocalPreviewProposalStateV1(actual({
      includePackage: false, coreEntries: [],
    })), {
      actionId: 'reject-reset-empty-core',
      action: { kind: 'reset-node-switch-defaults', target: { kind: 'core', id: 'daoyuan.core' } },
    })).toThrow(expect.objectContaining({ code: 'NODE_NOT_EDITABLE' }));
  });

  it('preserves a missing bundled switch as null when its DLC is unselected', () => {
    const builtin = 'dlc:daoyuan.mvu_statusbar';
    const baseline = actual({
      includePackage: false,
      coreVersion: '5.6.0',
      coreEntries: [coreEntry(ENTRY_A, {
        enabled: null,
        effectiveEnabled: null,
        bindingStatus: 'unmatched',
      })],
    });
    const state = createLocalPreviewProposalStateV1({
      ...baseline,
      core: {
        ...baseline.core!,
        bundleOwners: { [ENTRY_A]: { packageId: builtin, entryId: ENTRY_A } },
        installedBuiltinDlcs: [],
      },
    });

    expect(state.core?.entries[0]).toMatchObject({ enabled: null, effectiveEnabled: null, editable: false });
  });

  it('never activates or removes the core as a whole', () => {
    const before = createLocalPreviewProposalStateV1(actualWithPeachGroup());
    for (const action of [
      { kind: 'set-owner-activation', target: { kind: 'core', id: 'daoyuan.core' }, enabled: false },
      { kind: 'select-component', componentId: PEACH_COMPONENT_ID },
      { kind: 'set-component-selection', componentId: PEACH_COMPONENT_ID, selected: false },
    ]) {
      expect(() => applyLocalPreviewDirectSwitchActionV1(before, {
        actionId: 'component-action',
        action: action as never,
      })).toThrow(expect.objectContaining({ code: 'ACTION_INVALID' }));
    }
  });

  it('changes a built-in switch while preserving resolution and undo', () => {
    const before = createLocalPreviewProposalStateV1(actualWithPeachGroup());
    const result = applyLocalPreviewDirectSwitchActionV1(before, {
      actionId: 'disable-peach-entry',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'core', id: 'daoyuan.core' },
        entryId: PEACH_ENTRY_ID,
        enabled: false,
      },
    });

    expect(result.resolution).toEqual(before.resolution);
    expect(result.core).toMatchObject({
      entries: [expect.objectContaining({ entryId: PEACH_ENTRY_ID, enabled: false })],
    });
    const undone = undoLocalPreviewProposalActionV1(result);
    expect(undone.core).toMatchObject({
      entries: [expect.objectContaining({ entryId: PEACH_ENTRY_ID, enabled: true })],
    });
  });

  it('keeps a built-in entry with ambiguous evidence immutable', () => {
    const state = createLocalPreviewProposalStateV1(actualWithUnlocatedEntry());
    expect(state.core?.entries.find(({ entryId }) => entryId === 'daoyuan.worldbook.unlocated'))
      .toMatchObject({ editable: false, enabled: null });
    expect(() => applyLocalPreviewDirectSwitchActionV1(state, {
      actionId: 'ambiguous-entry',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'core', id: 'daoyuan.core' },
        entryId: 'daoyuan.worldbook.unlocated',
        enabled: false,
      },
    })).toThrowError(expect.objectContaining({ code: 'ENTRY_NOT_EDITABLE' }));
    // A group whose only member is unavailable has nothing to batch.
    expect(() => applyLocalPreviewDirectSwitchActionV1(state, {
      actionId: 'ambiguous-group',
      action: { kind: 'apply-entry-group', groupId: 'daoyuan.optional', action: 'enable-all' },
    })).toThrowError(expect.objectContaining({ code: 'NODE_NOT_EDITABLE' }));
  });

  describe('Entry Group actions', () => {
    const groupSwitches = (state: LocalPreviewProposalSnapshotV1) => (
      localPreviewEntryGroupMembersV1(state, XUANTIAN_GROUP_ID)!.map(({ enabled }) => enabled)
    );
    const group = (action: 'enable-all' | 'disable-all' | 'restore-defaults') => ({
      kind: 'apply-entry-group' as const, groupId: XUANTIAN_GROUP_ID, action,
    });

    it('summarizes a group without storing anything about it', () => {
      const state = createLocalPreviewProposalStateV1(actualWithXuantian());
      const members = localPreviewEntryGroupMembersV1(state, XUANTIAN_GROUP_ID)!;
      expect(members).toHaveLength(10);
      expect(members[0]).toEqual({
        entryId: XUANTIAN_CONTROLLER_ID, enabled: true, editable: true, effectiveDefault: true,
      });
      expect(members.slice(1).every(({ effectiveDefault, enabled }) => !effectiveDefault && enabled === false))
        .toBe(true);
      expect(localPreviewEntryGroupMembersV1(state, 'daoyuan.unknown')).toBeNull();
      expect(JSON.stringify(state)).not.toContain('entryGroupSelection');
    });

    it('turns every member on, then off, as ordinary switch edits with one undo frame each', () => {
      const before = createLocalPreviewProposalStateV1(actualWithXuantian());
      const on = applyLocalPreviewDirectSwitchActionV1(before, { actionId: 'group-on', action: group('enable-all') });
      expect(groupSwitches(on)).toEqual(Array.from({ length: 10 }, () => true));
      expect(on.undoStack).toHaveLength(1);
      expect(on.resolution).toEqual(before.resolution);

      const off = applyLocalPreviewDirectSwitchActionV1(on, { actionId: 'group-off', action: group('disable-all') });
      expect(groupSwitches(off)).toEqual(Array.from({ length: 10 }, () => false));
      expect(off.undoStack).toHaveLength(2);
      expect(undoLocalPreviewProposalActionV1(off).core).toEqual(on.core);
      expect(undoLocalPreviewProposalActionV1(undoLocalPreviewProposalActionV1(off)).core).toEqual(before.core);
      // The same edits through single switches give the same proposal.
      const single = XUANTIAN_RESOURCE_IDS.reduce((state, entryId, index) => applyLocalPreviewDirectSwitchActionV1(state, {
        actionId: `single-${index}`,
        action: { kind: 'set-entry-enabled', owner: { kind: 'core', id: 'daoyuan.core' }, entryId, enabled: true },
      }), before);
      expect(single.core).toEqual(on.core);
    });

    it('restores each member to its own default, keeping default-off resources off', () => {
      const edited = createLocalPreviewProposalStateV1(actualWithXuantian({
        controller: false,
        resources: [true, false, true, false, false, false, false, false, true],
      }));
      const restored = applyLocalPreviewDirectSwitchActionV1(edited, {
        actionId: 'group-defaults', action: group('restore-defaults'),
      });
      expect(groupSwitches(restored)).toEqual([true, ...Array.from({ length: 9 }, () => false)]);
    });

    it('restores the effective default an installed patch gives a member', async () => {
      const before = createLocalPreviewProposalStateV1(actualWithXuantian());
      // A selected patch turns the first resource's author default on.
      const patched = await executeLocalPreviewProposalActionV1(before, {
        actionId: 'reconcile-with-patch',
        action: { kind: 'repair' },
        ...resolvedPorts([], [{ entryId: XUANTIAN_RESOURCE_IDS[0]!, defaultEnabled: true }]),
      });
      expect(localPreviewEntryGroupMembersV1(patched, XUANTIAN_GROUP_ID)![1])
        .toMatchObject({ entryId: XUANTIAN_RESOURCE_IDS[0], enabled: false, effectiveDefault: true });
      const restored = applyLocalPreviewDirectSwitchActionV1(patched, {
        actionId: 'group-defaults', action: group('restore-defaults'),
      });
      expect(groupSwitches(restored)).toEqual([true, true, ...Array.from({ length: 8 }, () => false)]);
      // Removing the patch brings the published default back.
      const unpatched = await executeLocalPreviewProposalActionV1(restored, {
        actionId: 'reconcile-without-patch', action: { kind: 'repair' }, ...resolvedPorts([]),
      });
      expect(localPreviewEntryGroupMembersV1(unpatched, XUANTIAN_GROUP_ID)![1])
        .toMatchObject({ enabled: true, effectiveDefault: false });
    });

    it('shows one switch for an entry in two groups and edits single members afterwards', () => {
      const on = applyLocalPreviewDirectSwitchActionV1(createLocalPreviewProposalStateV1(actualWithXuantian()), {
        actionId: 'shared-on',
        action: { kind: 'apply-entry-group', groupId: 'daoyuan.realm.shared', action: 'enable-all' },
      });
      expect(on.core?.entries.filter(({ entryId }) => entryId === XUANTIAN_RESOURCE_IDS[0])).toEqual([
        expect.objectContaining({ enabled: true }),
      ]);
      expect(groupSwitches(on)).toEqual([true, true, ...Array.from({ length: 8 }, () => false)]);
      const single = applyLocalPreviewDirectSwitchActionV1(on, {
        actionId: 'single-off',
        action: {
          kind: 'set-entry-enabled', owner: { kind: 'core', id: 'daoyuan.core' },
          entryId: XUANTIAN_CONTROLLER_ID, enabled: false,
        },
      });
      expect(groupSwitches(single)).toEqual([false, true, ...Array.from({ length: 8 }, () => false)]);
    });

    it('rejects an unknown group, and any group of an unsupported card, which has no core', () => {
      expect(() => applyLocalPreviewDirectSwitchActionV1(createLocalPreviewProposalStateV1(actualWithXuantian()), {
        actionId: 'unknown-group',
        action: { kind: 'apply-entry-group', groupId: 'daoyuan.unknown', action: 'enable-all' },
      })).toThrow(expect.objectContaining({ code: 'NODE_UNKNOWN' }));
      expect(() => applyLocalPreviewDirectSwitchActionV1(createLocalPreviewProposalStateV1(unsupportedActual()), {
        actionId: 'unsupported-group',
        action: group('enable-all'),
      })).toThrow(expect.objectContaining({ code: 'NODE_UNKNOWN' }));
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

  it('keeps an unsatisfiable direct removal as a hard exclusion with no partial result', async () => {
    const before = createLocalPreviewProposalStateV1(actual());
    const resolver: LocalPreviewResolverPortV1 = {
      resolve: vi.fn(async () => ({
        status: 'unsatisfiable' as const,
        packages: [],
        diagnosticCodes: ['HARD_EXCLUSION_REQUIRED' as const],
        reasons: [{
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
        kind: 'no-versions',
        nodeId: PACKAGE_ID,
        allowedVersions: [],
      }],
    });
    const restored = undoLocalPreviewProposalActionV1(after);
    expect(restored.packages[0]?.id).toBe(PACKAGE_ID);
    expect(restored.hardExclusions).toEqual([]);
  });

  it('keeps an explicitly added conflicting built-in unsatisfiable', async () => {
    const builtin = 'dlc:daoyuan.mvu_statusbar';
    const baseline = actual({ includePackage: false, coreVersion: '5.7.0' });
    const before = createLocalPreviewProposalStateV1({
      ...baseline,
      core: {
        ...baseline.core!,
        bundleOwners: { [ENTRY_A]: { packageId: builtin, entryId: ENTRY_A } },
        installedBuiltinDlcs: [builtin],
      },
    });
    const resolver: LocalPreviewResolverPortV1 = {
      resolve: vi.fn(async () => ({
        status: 'unsatisfiable' as const,
        packages: [],
        diagnosticCodes: ['DEPENDENCY_CONFLICT' as const],
        reasons: [{
          kind: 'conflict' as const,
          sourceNodeId: 'mod:example',
          sourceVersion: '1.0.0',
          targetNodeId: builtin,
          range: '*',
          targetVersions: ['5.7.0'],
        }],
      })),
    };
    const after = await executeLocalPreviewProposalActionV1(before, {
      actionId: 'add-conflicting-builtin',
      action: { kind: 'add-package', packageId: builtin, packageType: 'dlc' },
      resolver,
      releaseDefaults: resolvedPorts([]).releaseDefaults,
    });

    expect(resolver.resolve).toHaveBeenCalledOnce();
    expect(after.resolution).toMatchObject({ status: 'unsatisfiable', diagnosticCodes: ['DEPENDENCY_CONFLICT'] });
    expect(after.core?.installedBuiltinDlcs).toEqual([builtin]);
  });

  it('retries a temporary pool action after excluding inherited conflicting built-ins', async () => {
    const builtin = 'dlc:daoyuan.mvu_statusbar';
    const baseline = actual({ includePackage: false, coreVersion: '5.7.0' });
    const before = createLocalPreviewProposalStateV1({
      ...baseline,
      core: {
        ...baseline.core!,
        bundleOwners: { [ENTRY_A]: { packageId: builtin, entryId: ENTRY_A } },
        installedBuiltinDlcs: [builtin],
      },
    });
    const resolver: LocalPreviewResolverPortV1 = {
      resolve: vi.fn()
        .mockResolvedValueOnce({
          status: 'unsatisfiable' as const,
          packages: [],
          diagnosticCodes: ['DEPENDENCY_CONFLICT' as const],
          reasons: [{
            kind: 'conflict' as const,
            sourceNodeId: 'mod:example',
            sourceVersion: '1.0.0',
            targetNodeId: builtin,
            range: '*',
            targetVersions: ['5.7.0'],
          }],
        })
        .mockResolvedValueOnce({
          status: 'resolved' as const,
          packages: [],
          loadOrder: ['daoyuan.core', injectionId],
          diagnosticCodes: [],
        }),
    };
    const action = { kind: 'add-package' as const, packageId: injectionId, packageType: 'dlc' as const };
    const direct = { ...before, poolPlan: 'suggested' as const };
    const prepared = await prepareLocalPreviewProposalActionV1(before, {
      actionId: 'temporary-pool-retry', direct, action, resolver,
    });

    expect(resolver.resolve).toHaveBeenCalledTimes(2);
    expect(prepared.result.status).toBe('resolved');
    expect(prepared.direct.core?.installedBuiltinDlcs).toEqual([injectionId]);
    expect(prepared.direct.core?.selectedBuiltinDlcs).toEqual([builtin]);
  });

  it.each(['automatic', 'manual'] as const)('restores the captured %s ownership and switches when an uninstall is cleared', async (installationOwnership) => {
    const before = createLocalPreviewProposalStateV1(actual({
      packageVersion: '1.0.0',
      installationOwnership,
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
            kind: 'no-versions',
            nodeId: PACKAGE_ID,
            allowedVersions: [],
          }],
        }),
      },
      releaseDefaults: resolvedPorts([]).releaseDefaults,
    });
    const edited = applyLocalPreviewDirectSwitchActionV1(removed, {
      actionId: 'interleaved-core-switch',
      action: {
        kind: 'set-entry-enabled',
        owner: { kind: 'core', id: 'daoyuan.core' },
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
    expect(restored.core?.entries[0]?.enabled).toBe(false);
    const undoClear = undoLocalPreviewProposalActionV1(restored);
    expect(undoClear.packages).toEqual([]);
    expect(undoClear.core?.entries[0]?.enabled).toBe(false);
    const undoEdit = undoLocalPreviewProposalActionV1(undoClear);
    expect(undoEdit.packages).toEqual([]);
    expect(undoEdit.core?.entries[0]?.enabled).toBe(true);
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
        ...resolvedPorts([release()]),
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
        ...resolvedPorts([dependency]),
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
      actionId: 'repair-1',
      sessionRevision: 1,
      operation: 'repair',
      coreVersion: '5.2.0',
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
    expect(serialized).not.toContain('enabled');
    expect(serialized).not.toContain('comment');
    expect(serialized).not.toContain('content');
    expect(serialized).not.toContain('sourceIndex');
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
      core: {
        kind: 'core',
        id: 'daoyuan.core',
        version: '5.2.0',
        entries: [{
          entryId: ENTRY_A,
          kind: 'regex',
          enabled: true,
          effectiveEnabled: null,
          defaultEnabled: true,
          editable: true,
          source: 'release-default',
        }],
      },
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
