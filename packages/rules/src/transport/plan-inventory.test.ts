import { builtinDlcs } from '@daoyuan/content/workshop-identity';
import { runRuleset } from '@daoyuan/rule-engine/engine';
import type { WorkshopReleaseDocument } from '@daoyuan/domain/dymod/contracts';
import { describe, expect, it } from 'vitest';

import { planInventoryRuleset } from './rules';
import { createVerifiedReleaseInventory, selectRegistryMemberships, type WorkshopTavernVerifiedPlanSelection } from './support';

const release = {
  packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
  version: '1.0.0',
  artifactSha256: 'a'.repeat(64),
  releaseDocumentSha256: 'b'.repeat(64),
};
const firstAddition = 'entry_01890d57-02d8-7cc1-98a1-000000000001';
const secondAddition = 'entry_01890d57-02d8-7cc1-98a1-000000000002';
const lowPatch = 'entry_01890d57-02d8-7cc1-98a1-000000000003';
const highPatch = 'entry_01890d57-02d8-7cc1-98a1-000000000004';
const snowTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' };
const poolTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.pool' };

/** The fields the inventory rule reads from a verified ReleaseDocument. */
function document(
  contentVersion: 3 | 4,
  replacements: boolean,
  // Signed ordering deliberately differs from entry-key order.
  worldbookOrder: readonly string[] = [secondAddition, firstAddition],
): WorkshopReleaseDocument {
  const addition = { type: 'worldbook', operation: 'add', defaultEnabled: true, content: {} };
  return {
    contentVersion,
    entries: {
      ...Object.fromEntries([firstAddition, secondAddition]
        .filter((entryId) => worldbookOrder.includes(entryId))
        .map((entryId) => [entryId, addition])),
      ...(replacements ? {
        // Key order differs from binary entry ID order.
        [highPatch]: { type: 'regex', operation: 'replace', target: poolTarget, patch: [] },
        [lowPatch]: { type: 'worldbook', operation: 'replace', target: snowTarget, patch: [] },
      } : {}),
    },
    ordering: { worldbookOrder, regexOrder: [], scriptOrder: [], styleOrder: [], openingPresetOrder: [] },
  } as unknown as WorkshopReleaseDocument;
}

const entries = [
  { entryId: secondAddition, kind: 'worldbook' as const, enabled: true, body: { mode: 'restore-signed' as const } },
  { entryId: firstAddition, kind: 'worldbook' as const, enabled: true, body: { mode: 'restore-signed' as const } },
];
const patches = [
  { entryId: lowPatch, kind: 'worldbook' as const, target: snowTarget },
  { entryId: highPatch, kind: 'regex' as const, target: poolTarget },
];

function target(changes: Readonly<Record<string, unknown>> = {}): NonNullable<WorkshopTavernVerifiedPlanSelection['target']> {
  return {
    release,
    installationOwnership: 'manual',
    contentVersion: 4,
    entries,
    declarations: patches,
    ...changes,
  } as NonNullable<WorkshopTavernVerifiedPlanSelection['target']>;
}

function judge(
  selection: Partial<WorkshopTavernVerifiedPlanSelection>,
  signed: WorkshopReleaseDocument = document(4, true),
): Promise<boolean> {
  return Promise.resolve(runRuleset(planInventoryRuleset, {
    selection: { source: null, target: null, ...selection },
    contentVersion: signed.contentVersion,
    ...createVerifiedReleaseInventory(signed),
  }, { stopOnError: true })).then((result) => result.summary.gate !== 'blocked');
}

describe('installation plan inventory of plan V3 packages', () => {
  it('accepts additions in signed order and patches by binary entry ID', async () => {
    expect(await judge({ target: target() })).toBe(true);
  });

  it('accepts a patch-only release with an empty addition inventory', async () => {
    expect(await judge({ target: target({ entries: [] }) }, document(4, true, []))).toBe(true);
  });

  it.each([
    ['additions out of signed order', { entries: [...entries].reverse() }],
    ['a missing addition', { entries: entries.slice(1) }],
    ['a repeated declaration', { declarations: [patches[0]!, patches[0]!] }],
    ['a missing patch', { declarations: patches.slice(1) }],
    ['a patch with another kind', { declarations: [{ ...patches[0]!, kind: 'character' as const }, patches[1]!] }],
    ['a patch with another target', { declarations: [{ ...patches[0]!, target: poolTarget }, patches[1]!] }],
    ['a replacement named as an addition', {
      entries: [...entries, { entryId: lowPatch, kind: 'worldbook' as const, enabled: true, body: { mode: 'restore-signed' as const } }],
    }],
  ] as const)('rejects a target package with %s', async (_case, changes) => {
    expect(await judge({ target: target(changes) })).toBe(false);
  });

  it('accepts a partial source inventory of additions and patches in signed order', async () => {
    const source: NonNullable<WorkshopTavernVerifiedPlanSelection['source']> = {
      release,
      contentVersion: 4,
      entries: [{ entryId: firstAddition, kind: 'worldbook', enabled: true }],
      declarations: [patches[1]!],
    } as NonNullable<WorkshopTavernVerifiedPlanSelection['source']>;
    expect(await judge({ source })).toBe(true);
    expect(await judge({ source: { ...source, declarations: [patches[1]!, patches[1]!] } })).toBe(false);
  });

  it('gives a release signed below entry-content 4 no patches', async () => {
    const signed = document(3, false);
    expect(await judge({ target: target({ contentVersion: 3, declarations: [] }) }, signed)).toBe(true);
    expect(await judge({ target: target({ contentVersion: 3 }) }, signed)).toBe(false);
  });


});


it('verifies append order from signed dependencies and binary patch IDs, independent of plan package order', () => {
  const dependency = { ...release, packageId: `mod:pub_v1_${'b'.repeat(32)}.winter` };
  // Neither retained provider requests an artifact. The signed index must
  // still supply both dependencies for the replacement order check.
  const catalog = {
    schemaVersion: 7 as const, cardManifests: [], openingDirectory: {},
    packages: [release, dependency].map(({ packageId, version }) => ({
      packageId,
      releases: [{
        version,
        dependencies: { [packageId === release.packageId ? dependency.packageId : 'daoyuan.core']: '*' },
        artifact: { sha256: 'a'.repeat(64), byteLength: 512 },
        releaseDocument: { sha256: 'b'.repeat(64), byteLength: 256 },
      }],
    })),
  };
  const first = { packageId: dependency.packageId, version: dependency.version, entryId: highPatch };
  const second = { packageId: release.packageId, version: release.version, entryId: lowPatch };
  const third = { ...second, entryId: highPatch };
  const check = (...declarations: typeof first[]) => selectRegistryMemberships(catalog, new Set(), {
    packages: [target(), target({ release: dependency })],
    replacements: [{ target: snowTarget, kind: 'worldbook',
      declarations, contentSha256: 'a'.repeat(64), write: 'reconcile' }],
  });
  expect(check(first, second, third).memberships.size).toBe(0);
  expect(() => check(second, first, third)).toThrow();
  expect(() => check(first, third, second)).toThrow();
});

it('checks retained dependencies and conflicts on card DLCs without transfers or replacements', () => {
  const { packageId, version } = builtinDlcs[0]!;
  function check(installedBuiltinDlcs: string[], dependencies: Record<string, string>, conflicts = {}) {
    return selectRegistryMemberships({
      schemaVersion: 7, cardManifests: [], openingDirectory: {},
      packages: [{
        packageId: release.packageId,
        availability: 'withdrawn',
        releases: [{ version: release.version, dependencies, conflicts }],
      }],
    }, new Set(), {
      coreVersion: version, installedBuiltinDlcs, packages: [target({ declarations: [] })], replacements: [],
    });
  }
  expect(check([packageId], { [packageId]: version }).memberships.size).toBe(0);
  expect(() => check([], { [packageId]: version })).toThrow();
  expect(() => check([packageId], { [packageId]: '1.0.0' })).toThrow();
  expect(() => check([packageId], {}, { [packageId]: '*' })).toThrow();
  expect(check([], {}, { [packageId]: '*' }).memberships.size).toBe(0);
});

it.each([
  // Shipped historical injection component and its built-in successor.
  'daoyuan.regex.workshop_character_injection',
  'dlc:daoyuan.workshop_character_pool',
])('lets a renamed card remove packages when a retained release depends on %s', (dependency) => {
  const index = (dependencies: Record<string, string>) => ({
    schemaVersion: 7 as const, cardManifests: [], openingDirectory: {},
    packages: [{ packageId: release.packageId, availability: 'withdrawn' as const, releases: [{ version: release.version, dependencies }] }],
  });
  const retained = { packages: [target({ declarations: [] })], replacements: [] };
  expect(selectRegistryMemberships(index({ [dependency]: '^5.4.2' }), new Set(), retained).memberships.size).toBe(0);
  // A named card still requires the built-in it recorded.
  expect(() => selectRegistryMemberships(index({ [dependency]: '^5.4.2' }), new Set(), {
    ...retained, coreVersion: '5.6.0', installedBuiltinDlcs: [],
  })).toThrow();
});

it('checks dependencies and conflicts between external releases on a named card', () => {
  const peer = { ...release, packageId: 'dlc:daoyuan.peer' };
  const check = (dependencies: Record<string, string>, conflicts = {}) => selectRegistryMemberships({
    schemaVersion: 7, cardManifests: [], openingDirectory: {},
    packages: [release, peer].map(({ packageId, version }) => ({
      packageId, availability: 'withdrawn' as const,
      releases: [{ version, ...(packageId === release.packageId && { dependencies, conflicts }) }],
    })),
  }, new Set(), { coreVersion: '5.7.1', installedBuiltinDlcs: [], packages: [target(), target({ release: peer })], replacements: [] });
  expect(check({ [peer.packageId]: '^1.0.0' }).memberships.size).toBe(0);
  expect(() => check({ [peer.packageId]: '^2.0.0' })).toThrow();
  expect(() => check({}, { [peer.packageId]: '*' })).toThrow();
});

it('orders retained providers through the selected card DLC node', () => {
  const builtin = builtinDlcs[0]!;
  const providers = ['dlc:daoyuan.a_first', 'dlc:daoyuan.b_second'].map(packageId => ({ ...release, packageId }));
  const declarations = providers.map(({ packageId, version }) => ({ packageId, version, entryId: lowPatch }));
  const check = (order: typeof declarations) => selectRegistryMemberships({
    schemaVersion: 7, cardManifests: [], openingDirectory: {},
    packages: providers.map(({ packageId, version }, index) => ({
      packageId,
      availability: 'withdrawn',
      releases: [{ version, dependencies: { [index ? 'daoyuan.core' : builtin.packageId]: '*' } }],
    })),
  }, new Set(), {
    coreVersion: builtin.version, installedBuiltinDlcs: [builtin.packageId],
    packages: providers.map(provider => target({ release: provider })),
    replacements: [{ target: snowTarget, kind: 'worldbook',
      declarations: order, contentSha256: 'a'.repeat(64), write: 'reconcile' }],
  });
  expect(() => check(declarations)).toThrow();
  expect(check([...declarations].reverse()).memberships.size).toBe(0);
});
