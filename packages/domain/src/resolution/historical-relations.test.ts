import { describe, expect, it } from 'vitest';

import {
  cardsAdmittedBy,
  directCardRelations,
  interpretReleaseRelations,
  isActiveRelationTargetId,
  isHistoricalCardComponentId,
  normalizeReleaseRelations,
  relationAcrossCards,
  reservedPackageRecord,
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
  it('retains the range of a complete historical group spanning core and DLCs', () => {
    const result = normalizeReleaseRelations({
      dependencies: {}, conflicts: { 'daoyuan.worldbook.core': '<5.7.0' },
    }, { coreVersion: '5.7.1' });
    expect(result.ineligibleComponentIds).toEqual([]);
    expect(result.conflicts).toContainEqual({ targetId: CORE, range: '<5.7.0' });
    expect(result.conflicts.some(item => item.targetId.startsWith('dlc:'))).toBe(true);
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
    ['5.7.1', [MVU_STATUSBAR, CHIYU_STATUSBAR, QIYUE_STATUSBAR]],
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

describe('signed declarations read against one card', () => {
  it('keeps each declaration with the nodes it constrains', () => {
    expect(interpretReleaseRelations({
      dependencies: { 'daoyuan.character_creator': '^5.2.0', 'daoyuan.regex.core.mvu.statusbar': '>=5.4.0' },
      conflicts: { 'daoyuan.regex.core.mvu.statusbar': '*', 'daoyuan.removed.long_gone': '*', [MOD]: '^1.0.0' },
    }, { coreVersion: '5.6.0' })).toEqual([
      { kind: 'dependency', declaredId: 'daoyuan.character_creator', range: '^5.2.0', targetIds: ['dlc:daoyuan.character_creator'] },
      // A component several DLCs share constrains the core as a dependency, and every owner as a conflict.
      { kind: 'dependency', declaredId: 'daoyuan.regex.core.mvu.statusbar', range: '>=5.4.0', targetIds: [CORE] },
      { kind: 'conflict', declaredId: 'daoyuan.regex.core.mvu.statusbar', range: '*', targetIds: [CHIYU_STATUSBAR, MVU_STATUSBAR] },
      { kind: 'conflict', declaredId: 'daoyuan.removed.long_gone', range: '*', targetIds: [] },
      { kind: 'conflict', declaredId: MOD, range: '^1.0.0', targetIds: [MOD] },
    ]);
  });

  it('is the reading every normalized relation derives from', () => {
    const relations = {
      dependencies: { [WORKSHOP_INJECTION]: '^5.5.0', 'daoyuan.realm.xuantian': '^5.5.0', [CORE]: '^5.5.0' },
      conflicts: { 'daoyuan.regex.core.mvu.statusbar': '*', 'daoyuan.removed.long_gone': '*' },
    };
    const interpreted = interpretReleaseRelations(relations, { coreVersion: '5.7.0' });
    const normalized = normalizeReleaseRelations(relations, { coreVersion: '5.7.0' });
    for (const { kind, range, targetIds } of interpreted) {
      for (const targetId of targetIds) {
        expect(normalized[kind === 'dependency' ? 'dependencies' : 'conflicts']).toContainEqual({ targetId, range });
      }
    }
    expect(normalized.ineligibleComponentIds)
      .toEqual(interpreted.filter(({ targetIds }) => !targetIds.length).map(({ declaredId }) => declaredId));
  });
});

describe('a release\'s own relations on one card', () => {
  const on = (coreVersion: string, relations: Parameters<typeof normalizeReleaseRelations>[0]) => (
    directCardRelations(normalizeReleaseRelations(relations, { coreVersion }), coreVersion)
  );

  it('supports a card whose core every core dependency admits', () => {
    expect(on('5.7.0', { dependencies: { 'daoyuan.realm.xuantian': '^5.5.0' }, conflicts: {} }).coreSupported).toBe(true);
    expect(on('5.4.2', { dependencies: { 'daoyuan.realm.xuantian': '^5.5.0' }, conflicts: {} }).coreSupported).toBe(false);
  });

  it('offers a built-in dependency only where the card offers that DLC at an admitted version', () => {
    expect(on('5.7.0', { dependencies: { [QIYUE_STATUSBAR]: '^5.7.0' }, conflicts: {} }).builtinsOffered).toBe(true);
    expect(on('5.6.0', { dependencies: { [QIYUE_STATUSBAR]: '*' }, conflicts: {} }).builtinsOffered).toBe(false);
    expect(on('5.6.0', { dependencies: { [POOL_DLC]: '^5.7.0' }, conflicts: {} }).builtinsOffered).toBe(false);
  });

  it('blocks a card on a missing component or a matching core conflict, never on a removable built-in', () => {
    expect(on('5.7.0', { dependencies: {}, conflicts: { 'daoyuan.removed.long_gone': '*' } }).blocked).toBe(true);
    expect(on('5.7.0', { dependencies: {}, conflicts: { [CORE]: '>=5.7.0' } }).blocked).toBe(true);
    expect(on('5.6.0', { dependencies: {}, conflicts: { [CORE]: '>=5.7.0' } }).blocked).toBe(false);
    expect(on('5.7.0', { dependencies: {}, conflicts: { 'daoyuan.regex.core.mvu.statusbar': '*' } }).blocked).toBe(false);
  });
});

describe('Registry records under reserved built-in IDs', () => {
  it.each([
    [MOD, false, 'external'],
    [MOD, true, 'external'],
    [POOL_DLC, true, 'retired'],
    [POOL_DLC, false, 'colliding'],
    [MVU_STATUSBAR, true, 'retired'],
    [MVU_STATUSBAR, false, 'colliding'],
  ] as const)('reads %s (withdrawn: %s) as %s', (packageId, withdrawn, reading) => {
    expect(reservedPackageRecord(packageId, withdrawn)).toBe(reading);
  });
});

describe('one declaration read across the cards a release supports', () => {
  it('admits the registered cards a core range admits, or every card without one', () => {
    expect(cardsAdmittedBy('^5.7.0')).toEqual(['5.7.0', '5.7.1']);
    expect(cardsAdmittedBy(undefined)).toEqual(cardsAdmittedBy('>=99.0.0'));
    expect(cardsAdmittedBy(undefined)).toContain('5.2.0');
  });

  it('names the one equivalent target only where every card reads the declaration as it', () => {
    expect(relationAcrossCards('dependency', 'daoyuan.character_creator', '*', cardsAdmittedBy('^5.6.0')))
      .toEqual({ targetId: 'dlc:daoyuan.character_creator', targetIds: ['dlc:daoyuan.character_creator'] });
    expect(relationAcrossCards('dependency', 'daoyuan.character_creator', '*', cardsAdmittedBy(undefined)))
      .toEqual({ targetId: null, targetIds: [CORE, 'dlc:daoyuan.character_creator'] });
    // Outside its range a dependency binds on no card, so earlier cards do not count.
    expect(relationAcrossCards('dependency', 'daoyuan.character_creator', '^5.6.0', cardsAdmittedBy(undefined)).targetId)
      .toBe('dlc:daoyuan.character_creator');
  });

  it('never offers one target for several owners or a card the conflict rules out', () => {
    expect(relationAcrossCards('conflict', 'daoyuan.regex.core.mvu.statusbar', '*', cardsAdmittedBy('^5.7.0')))
      .toEqual({ targetId: null, targetIds: [CHIYU_STATUSBAR, MVU_STATUSBAR, QIYUE_STATUSBAR] });
    expect(relationAcrossCards('conflict', 'daoyuan.removed.long_gone', '*', cardsAdmittedBy('^5.7.0')))
      .toEqual({ targetId: null, targetIds: [] });
  });
});
