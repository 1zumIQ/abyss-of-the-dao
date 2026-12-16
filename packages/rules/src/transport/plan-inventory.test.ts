import { runRuleset } from '@daoyuan/rule-engine/engine';
import type { WorkshopReleaseDocument } from '@daoyuan/domain/dymod/contracts';
import type {
  WorkshopTavernPlanSourcePackageV3,
  WorkshopTavernPlanTargetPackageV3,
} from '@daoyuan/domain/tavern';
import { describe, expect, it } from 'vitest';

import { planInventoryRuleset } from './rules';
import { verifyReplacementOrder, type WorkshopTavernVerifiedPlanDeclaration, type WorkshopTavernVerifiedPlanSelection } from './support';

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

function target(changes: Readonly<Record<string, unknown>> = {}): WorkshopTavernPlanTargetPackageV3 {
  return {
    release,
    installationOwnership: 'manual',
    contentVersion: 4,
    entries,
    patches,
    ...changes,
  } as WorkshopTavernPlanTargetPackageV3;
}

function judge(
  selection: Partial<WorkshopTavernVerifiedPlanSelection>,
  signed: WorkshopReleaseDocument = document(4, true),
): Promise<boolean> {
  return Promise.resolve(runRuleset(planInventoryRuleset, {
    selection: { source: null, target: null, declarations: [], ...selection },
    document: signed,
  }, { stopOnError: true })).then((result) => result.summary.gate !== 'blocked');
}

const declarations: readonly WorkshopTavernVerifiedPlanDeclaration[] = [
  { entryId: lowPatch, kind: 'worldbook', target: snowTarget },
  { entryId: highPatch, kind: 'regex', target: poolTarget },
];

describe('installation plan inventory of plan V3 packages', () => {
  it('accepts additions in signed order and patches by binary entry ID', async () => {
    expect(await judge({ target: target(), declarations })).toBe(true);
  });

  it('accepts a patch-only release with an empty addition inventory', async () => {
    expect(await judge({ target: target({ entries: [] }), declarations }, document(4, true, []))).toBe(true);
  });

  it.each([
    ['additions out of signed order', { entries: [...entries].reverse() }],
    ['a missing addition', { entries: entries.slice(1) }],
    ['patches out of binary entry ID order', { patches: [...patches].reverse() }],
    ['a missing patch', { patches: patches.slice(1) }],
    ['a patch with another kind', { patches: [{ ...patches[0]!, kind: 'character' as const }, patches[1]!] }],
    ['a patch with another target', { patches: [{ ...patches[0]!, target: poolTarget }, patches[1]!] }],
    ['a replacement named as an addition', {
      entries: [...entries, { entryId: lowPatch, kind: 'worldbook' as const, enabled: true, body: { mode: 'restore-signed' as const } }],
    }],
  ] as const)('rejects a target package with %s', async (_case, changes) => {
    expect(await judge({ target: target(changes), declarations })).toBe(false);
  });

  it('accepts a partial source inventory of additions and patches in signed order', async () => {
    const source: WorkshopTavernPlanSourcePackageV3 = {
      release,
      contentVersion: 4,
      entries: [{ entryId: firstAddition, kind: 'worldbook', enabled: true }],
      patches: [patches[1]!],
    } as WorkshopTavernPlanSourcePackageV3;
    expect(await judge({ source })).toBe(true);
    expect(await judge({ source: { ...source, patches: [...patches].reverse() } })).toBe(false);
  });

  it('gives a release signed below entry-content 4 no patches', async () => {
    const signed = document(3, false);
    expect(await judge({ target: target({ contentVersion: 3, patches: [] }) }, signed)).toBe(true);
    expect(await judge({ target: target({ contentVersion: 3 }) }, signed)).toBe(false);
  });

  it('requires every target declaration to be a replacement this exact release declares for that target', async () => {
    expect(await judge({ target: target(), declarations: [declarations[0]!] })).toBe(true);
    for (const declaration of [
      { ...declarations[0]!, target: poolTarget },
      { ...declarations[0]!, kind: 'regex' },
      { entryId: firstAddition, kind: 'worldbook', target: snowTarget },
      { entryId: 'entry_01890d57-02d8-7cc1-98a1-000000000009', kind: 'worldbook', target: snowTarget },
    ]) {
      expect(await judge({ target: target(), declarations: [declaration] })).toBe(false);
    }
  });

  it('rejects a signed ordering that lists a replacement or omits an addition', async () => {
    expect(await judge(
      { target: target({ entries: [...entries, { ...entries[0]!, entryId: lowPatch }] }) },
      document(4, true, [secondAddition, firstAddition, lowPatch]),
    )).toBe(false);
    const omitted = document(4, true, [secondAddition]);
    (omitted.entries as Record<string, unknown>)[firstAddition] = omitted.entries[secondAddition];
    expect(await judge({ target: target({ entries: entries.slice(0, 1) }) }, omitted)).toBe(false);
  });
});


it('verifies append order from signed dependencies and binary patch IDs, independent of plan package order', () => {
  const dependency = { ...release, packageId: `mod:pub_v1_${'b'.repeat(32)}.winter` };
  const catalog = [
    { packageId: release.packageId, releases: [{ version: release.version, dependencies: { [dependency.packageId]: '*' }, membership: null }] },
    { packageId: dependency.packageId, releases: [{ version: dependency.version, dependencies: { 'daoyuan.core': '*' }, membership: null }] },
  ];
  const first = { packageId: dependency.packageId, version: dependency.version, entryId: highPatch };
  const second = { packageId: release.packageId, version: release.version, entryId: lowPatch };
  const third = { ...second, entryId: highPatch };
  const check = (...declarations: typeof first[]) => verifyReplacementOrder({
    packages: [target(), target({ release: dependency })],
    replacements: [{ target: snowTarget, kind: 'worldbook', ownerVersion: '5.6.0',
      declarations, contentSha256: 'a'.repeat(64), write: 'reconcile' }],
  }, catalog);
  expect(() => check(first, second, third)).not.toThrow();
  expect(() => check(second, first, third)).toThrow();
  expect(() => check(first, third, second)).toThrow();
});
