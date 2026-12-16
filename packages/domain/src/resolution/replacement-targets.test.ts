import { describe, expect, it } from 'vitest';

import {
  analyzeReplacementTargets,
  isCoreReplacementTarget,
  type ReplacementTargetNode,
} from './replacement-targets';

const CORE = 'daoyuan.core';
const POOL_DLC = 'dlc:daoyuan.workshop_character_pool';
const ART_MOD = `mod:pub_v1_${'a'.repeat(32)}.art`;
const STORY_MOD = `mod:pub_v1_${'b'.repeat(32)}.story`;
const CHARACTERS_MOD = `mod:pub_v1_${'c'.repeat(32)}.characters`;
const SLOT = 'daoyuan.regex.玄天界低阶随机npc注入';
const LOOKUP = 'daoyuan.worldbook.境界';
const entryId = (suffix: string) => `entry_019ac375-2a81-7c02-9019-7ed13a4592${suffix}`;

function core(): ReplacementTargetNode {
  return {
    id: CORE,
    version: '5.6.0',
    loadOrder: 0,
    dependencyIds: [],
    entries: [
      { entryId: SLOT, kind: 'regex', operation: 'add' },
      { entryId: LOOKUP, kind: 'worldbook', operation: 'add' },
    ],
    replacements: [],
  };
}

function node(
  id: string,
  loadOrder: number,
  options: Partial<Omit<ReplacementTargetNode, 'id' | 'loadOrder'>> = {},
): ReplacementTargetNode {
  return {
    id,
    version: '1.0.0',
    loadOrder,
    dependencyIds: [CORE],
    entries: [],
    replacements: [],
    ...options,
  };
}

describe('replacement target analysis', () => {
  it.each([
    ['the owner is not selected', node(ART_MOD, 1, {
      dependencyIds: [CORE, CHARACTERS_MOD],
      replacements: [{ entryId: entryId('51'), kind: 'character', target: { packageId: CHARACTERS_MOD, entryId: entryId('52') } }],
    }), 'owner-dependency-missing', null],
    ['the declaring release does not depend on the owner directly', node(ART_MOD, 2, {
      dependencyIds: [POOL_DLC],
      replacements: [{ entryId: entryId('51'), kind: 'regex', target: { packageId: CORE, entryId: SLOT } }],
    }), 'owner-dependency-missing', '5.6.0'],
    ['the owner has no such entry', node(ART_MOD, 1, {
      replacements: [{ entryId: entryId('51'), kind: 'worldbook', target: { packageId: CORE, entryId: 'daoyuan.worldbook.不存在' } }],
    }), 'target-missing', '5.6.0'],
    ['the target is of another kind', node(ART_MOD, 1, {
      replacements: [{ entryId: entryId('51'), kind: 'worldbook', target: { packageId: CORE, entryId: SLOT } }],
    }), 'target-kind-mismatch', '5.6.0'],
  ] as const)('blocks a replacement when %s', (_name, declaring, reason, ownerVersion) => {
    const { groups, issues } = analyzeReplacementTargets([core(), declaring]);

    expect(groups).toEqual([]);
    expect(issues).toEqual([{
      reason,
      declaration: { packageId: ART_MOD, version: '1.0.0', entryId: entryId('51') },
      target: declaring.replacements[0]!.target,
      ownerVersion,
    }]);
  });

  it('blocks a replacement whose target is another package\'s replacement', () => {
    const patched = { packageId: CORE, entryId: SLOT } as const;
    const { groups, issues } = analyzeReplacementTargets([
      core(),
      node(POOL_DLC, 1, {
        version: '5.6.0',
        entries: [{ entryId: entryId('60'), kind: 'regex', operation: 'replace' }],
        replacements: [{ entryId: entryId('60'), kind: 'regex', target: patched }],
      }),
      node(ART_MOD, 2, {
        dependencyIds: [POOL_DLC],
        replacements: [{ entryId: entryId('51'), kind: 'regex', target: { packageId: POOL_DLC, entryId: entryId('60') } }],
      }),
    ]);

    expect(issues).toEqual([expect.objectContaining({
      reason: 'target-is-replacement',
      declaration: { packageId: ART_MOD, version: '1.0.0', entryId: entryId('51') },
      ownerVersion: '5.6.0',
    })]);
    // The DLC's own patch of the core entry is unaffected.
    expect(groups).toEqual([expect.objectContaining({ target: patched })]);
  });

  it('groups declarations across packages by target, in load order then entry ID', () => {
    const target = { packageId: CHARACTERS_MOD, entryId: entryId('52') };
    const { groups, issues } = analyzeReplacementTargets([
      core(),
      node(CHARACTERS_MOD, 1, {
        entries: [{ entryId: entryId('52'), kind: 'character', operation: 'add' }],
      }),
      node(STORY_MOD, 3, {
        dependencyIds: [CHARACTERS_MOD],
        replacements: [{ entryId: entryId('70'), kind: 'character', target }],
      }),
      node(ART_MOD, 2, {
        dependencyIds: [CHARACTERS_MOD],
        replacements: [
          { entryId: entryId('59'), kind: 'character', target },
          { entryId: entryId('51'), kind: 'character', target },
        ],
      }),
    ]);

    expect(issues).toEqual([]);
    expect(groups).toEqual([{
      target,
      kind: 'character',
      ownerVersion: '1.0.0',
      declarations: [
        { packageId: ART_MOD, version: '1.0.0', entryId: entryId('51'), loadOrder: 2 },
        { packageId: ART_MOD, version: '1.0.0', entryId: entryId('59'), loadOrder: 2 },
        { packageId: STORY_MOD, version: '1.0.0', entryId: entryId('70'), loadOrder: 3 },
      ],
    }]);
  });

  it('keeps one group per target and treats a shared target as no issue', () => {
    const { groups, issues } = analyzeReplacementTargets([
      core(),
      node(POOL_DLC, 1, {
        version: '5.6.0',
        replacements: [{ entryId: entryId('60'), kind: 'regex', target: { packageId: CORE, entryId: SLOT } }],
      }),
      node(ART_MOD, 2, {
        replacements: [
          { entryId: entryId('51'), kind: 'regex', target: { packageId: CORE, entryId: SLOT } },
          { entryId: entryId('53'), kind: 'worldbook', target: { packageId: CORE, entryId: LOOKUP } },
        ],
      }),
    ]);

    expect(issues).toEqual([]);
    expect(groups.map(({ target, ownerVersion, declarations }) => ({
      target,
      ownerVersion,
      declaredBy: declarations.map(({ packageId }) => packageId),
    }))).toEqual([
      { target: { packageId: CORE, entryId: SLOT }, ownerVersion: '5.6.0', declaredBy: [POOL_DLC, ART_MOD] },
      { target: { packageId: CORE, entryId: LOOKUP }, ownerVersion: '5.6.0', declaredBy: [ART_MOD] },
    ]);
  });

  it('tells a core target from a package target', () => {
    expect(isCoreReplacementTarget({ packageId: CORE, entryId: SLOT })).toBe(true);
    expect(isCoreReplacementTarget({ packageId: CHARACTERS_MOD, entryId: entryId('52') })).toBe(false);
  });
});
