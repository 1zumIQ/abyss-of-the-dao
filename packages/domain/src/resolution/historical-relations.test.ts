import { describe, expect, it } from 'vitest';

import {
  isInjectionHistory,
  isActiveRelationTargetId,
  isHistoricalCardComponentId,
  normalizeReleaseRelations,
} from './historical-relations';

const CORE = 'daoyuan.core';
// Shipped identities: the two character-injection components and the official DLC.
const WORKSHOP_INJECTION = 'daoyuan.regex.workshop_character_injection';
const LEGACY_INJECTION = 'daoyuan.regex.legacy_character_injection';
const POOL_DLC = 'dlc:daoyuan.workshop_character_pool';
const MOD = `mod:pub_v1_${'a'.repeat(32)}.snow`;
// Shipped built-in status bar DLC identities.
const MVU_STATUSBAR = 'dlc:daoyuan.mvu_statusbar';
const CHIYU_STATUSBAR = 'dlc:daoyuan.chiyu_statusbar';
const QIYUE_STATUSBAR = 'dlc:daoyuan.qiyue_statusbar';

describe('historical relation interpretation', () => {
  it('checks every historical injection identity in its signed environment', () => {
    const release = { version: '5.7.0', artifact: { sha256: '0b434fb1b94a83e1e87620cd607c606a4e4311e6ebe2a1f68d96777401704acd' } };
    const pkg = { packageId: POOL_DLC, packageRecordId: '01a28eb7-31c5-7101-b5e6-cda5a5801f7e', releases: [release] };
    expect(isInjectionHistory(pkg, 'preview')).toBe(true);
    expect(isInjectionHistory(pkg, 'production')).toBe(true);
    expect(() => isInjectionHistory({ ...pkg, releases: [release, { ...release, version: '5.5.4' }] }, 'preview')).toThrow();
    expect(isInjectionHistory({ ...pkg, releases: [{ ...release, version: '5.5.5', artifact: { sha256: 'a'.repeat(64) } }] }, 'preview')).toBe(true);
    expect(() => isInjectionHistory({ ...pkg, releases: [{ ...release, version: '5.4.0' }] }, 'preview')).toThrow();
    expect(() => isInjectionHistory({ ...pkg, packageRecordId: 'wrong-record' }, 'preview')).toThrow();
  });

  it('maps a creator to its optional owner on every card that offers it', () => {
    for (const coreVersion of ['5.4.2', '5.6.0', '5.7.0']) {
      expect(normalizeReleaseRelations({
        dependencies: { 'daoyuan.character_creator': '^5.2.0' },
        conflicts: { [WORKSHOP_INJECTION]: '^5.5.0' },
      }, { coreVersion })).toEqual({
        dependencies: [{ targetId: 'dlc:daoyuan.character_creator', range: '^5.2.0' }],
        conflicts: [{ targetId: POOL_DLC, range: '^5.5.0' }],
        ineligibleComponentIds: [],
      });
    }
    expect(() => normalizeReleaseRelations({ dependencies: { 'daoyuan.character_creator': '*' }, conflicts: {} },
      { coreVersion: '5.7.0', cardManifestHash: 'sha256:' + '0'.repeat(64) })).toThrow();
  });

  it.each([
    ['5.4.2', [MVU_STATUSBAR, CHIYU_STATUSBAR]],
    ['5.6.0', [MVU_STATUSBAR, CHIYU_STATUSBAR]],
    ['5.7.0', [MVU_STATUSBAR, CHIYU_STATUSBAR, QIYUE_STATUSBAR]],
  ])('conflicts with every status bar of %s and depends on its core', (coreVersion, statusbars) => {
    const projected = normalizeReleaseRelations({
      dependencies: { 'daoyuan.regex.core.mvu.statusbar': '>=5.4.0' },
      conflicts: { 'daoyuan.regex.core.mvu.statusbar': '*' },
    }, { coreVersion });

    expect(projected.dependencies).toEqual([{ targetId: CORE, range: '>=5.4.0' }]);
    expect(projected.conflicts.map(({ targetId }) => targetId).sort()).toEqual([...statusbars].sort());
    expect(projected.ineligibleComponentIds).toEqual([]);
  });

  it('keeps a conflict with a component the card does not carry ineligible', () => {
    expect(normalizeReleaseRelations({ dependencies: {}, conflicts: { 'daoyuan.removed.long_gone': '*' } }, { coreVersion: '5.6.0' }))
      .toMatchObject({ conflicts: [], ineligibleComponentIds: ['daoyuan.removed.long_gone'] });
  });

  it('substitutes the character-pool DLC for the Workshop injection component with the original range', () => {
    expect(normalizeReleaseRelations({
      dependencies: { [WORKSHOP_INJECTION]: '^5.5.0' },
      conflicts: {},
    })).toEqual({
      dependencies: [{ targetId: POOL_DLC, range: '^5.5.0' }],
      conflicts: [],
      ineligibleComponentIds: [],
    });
  });

  it.each([
    'daoyuan.realm.xuantian',
    'daoyuan.worldbook.core.mvu',
    LEGACY_INJECTION,
    // A component the current card no longer lists keeps its meaning.
    'daoyuan.removed.long_gone',
  ])('requires the core to satisfy the range of a dependency on %s', (componentId) => {
    expect(normalizeReleaseRelations({
      dependencies: { [componentId]: '>=5.4.0' },
      conflicts: {},
    }).dependencies).toEqual([{ targetId: CORE, range: '>=5.4.0' }]);
  });

  it('keeps every constraint that resolves to one node, including explicit core and DLC dependencies', () => {
    expect(normalizeReleaseRelations({
      dependencies: {
        'daoyuan.realm.xuantian': '^5.5.0',
        'daoyuan.worldbook.core.mvu': '>=5.6.0',
        [CORE]: '<6.0.0',
        [WORKSHOP_INJECTION]: '^5.5.0',
        [POOL_DLC]: '>=5.6.0',
      },
      conflicts: {},
    }).dependencies).toEqual([
      { targetId: CORE, range: '<6.0.0' },
      { targetId: CORE, range: '>=5.6.0' },
      { targetId: CORE, range: '^5.5.0' },
      { targetId: POOL_DLC, range: '>=5.6.0' },
      { targetId: POOL_DLC, range: '^5.5.0' },
    ]);
  });

  it('counts identical constraints once', () => {
    expect(normalizeReleaseRelations({
      dependencies: { 'daoyuan.realm.xuantian': '^5.5.0', 'daoyuan.realm.immortal': '^5.5.0', [CORE]: '^5.5.0' },
      conflicts: {},
    }).dependencies).toEqual([{ targetId: CORE, range: '^5.5.0' }]);
  });

  it.each(['*', '<5.4.0', '>=99.0.0'])(
    'makes a release with a card component conflict at %s ineligible instead of conflicting with the core',
    (range) => {
      expect(normalizeReleaseRelations({
        dependencies: { [CORE]: '^5.2.0' },
        conflicts: { 'daoyuan.realm.immortal': range, [LEGACY_INJECTION]: range },
      })).toEqual({
        dependencies: [{ targetId: CORE, range: '^5.2.0' }],
        conflicts: [],
        ineligibleComponentIds: ['daoyuan.realm.immortal', LEGACY_INJECTION],
      });
    },
  );

  it('preserves relations that name the core or a package', () => {
    expect(normalizeReleaseRelations({
      dependencies: { [CORE]: '^5.2.0', [MOD]: '^1.0.0', [POOL_DLC]: '5.6.0' },
      conflicts: { [CORE]: '<5.0.0', 'dlc:daoyuan.winter': '^2.0.0' },
    })).toEqual({
      dependencies: [
        { targetId: CORE, range: '^5.2.0' },
        { targetId: POOL_DLC, range: '5.6.0' },
        { targetId: MOD, range: '^1.0.0' },
      ],
      conflicts: [
        { targetId: CORE, range: '<5.0.0' },
        { targetId: 'dlc:daoyuan.winter', range: '^2.0.0' },
      ],
      ineligibleComponentIds: [],
    });
  });

  it('never rewrites the relations it reads', () => {
    const relations = {
      dependencies: { [WORKSHOP_INJECTION]: '^5.5.0' },
      conflicts: { 'daoyuan.realm.immortal': '*' },
    };
    const before = structuredClone(relations);

    normalizeReleaseRelations(relations);

    expect(relations).toEqual(before);
  });
});

describe('relation target identities', () => {
  it.each([
    [CORE, false, true],
    ['daoyuan.realm.xuantian', true, false],
    [WORKSHOP_INJECTION, true, false],
    ['daoyuan.removed.long_gone', true, false],
    [POOL_DLC, false, true],
    [MOD, false, true],
  ] as const)('classifies %s', (targetId, historical, active) => {
    expect(isHistoricalCardComponentId(targetId)).toBe(historical);
    expect(isActiveRelationTargetId(targetId)).toBe(active);
  });
});
