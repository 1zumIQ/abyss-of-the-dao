import { describe, expect, it } from 'vitest';

import {
  analyzeSelectedDependencyGraph,
  compareBinaryText,
  compareSelectedResolutionNodes,
  findSelectedDependencyPathToCore,
  type ResolutionNodeKind,
  type SelectedResolutionNode,
  type SelectedResolutionRelation,
} from './graph';

const CORE_ID = 'daoyuan.core';

type Relations = Readonly<Record<string, string>> | readonly SelectedResolutionRelation[];

function relationList(relations: Relations): readonly SelectedResolutionRelation[] {
  return Array.isArray(relations)
    ? relations
    : Object.entries(relations).map(([targetId, range]) => ({ targetId, range }));
}

function selectedNode(
  id: string,
  kind: ResolutionNodeKind,
  dependencies: Relations = {},
  conflicts: Relations = {},
  version = '5.2.0',
): SelectedResolutionNode {
  return { id, kind, version, dependencies: relationList(dependencies), conflicts: relationList(conflicts) };
}

describe('selected dependency graph', () => {
  it('agrees with encoded UTF-8 ordering at every class of code-unit boundary', () => {
    const parts = ['', 'abc', '道', '\u007f', '\u0080', '\u07ff', '\u0800', '\ud7ff',
      '\ud800', '\udbff', '\udc00', '\udfff', '\ue000', '\ufffd', '\uffff', '𐀀', '😀'];
    const strings = parts.flatMap((a) => parts.map((b) => a + b));
    const encoder = new TextEncoder();
    const encoded = strings.map((s) => Buffer.from(encoder.encode(s)));
    for (const [i, left] of strings.entries()) {
      for (const [j, right] of strings.entries()) {
        const expected = encoded[i].compare(encoded[j]);
        if (Math.sign(compareBinaryText(left, right)) !== expected) {
          throw new Error(`UTF-8 ordering mismatch for ${JSON.stringify([left, right])}`);
        }
      }
    }
  });

  it('matches the stable sorted ready list as prerequisites unlock tied IDs', () => {
    const nodes = [
      selectedNode('z', 'mod'), selectedNode('\ud800', 'dlc'),
      selectedNode('unlock', 'core'), selectedNode('\udfff', 'dlc', { unlock: '*' }),
      selectedNode('a', 'dlc', { '\udfff': '*' }), selectedNode('\ufffd', 'dlc'),
      selectedNode('b', 'mod', { a: '*', z: '*' }),
    ];
    for (const ordered of [nodes, [...nodes].reverse()]) {
      const pending = ordered.filter((node) => node.dependencies.length === 0);
      const done = new Set<string>();
      while (pending.length) {
        const first = pending.sort(compareSelectedResolutionNodes).shift()!;
        done.add(first.id);
        pending.push(...ordered.filter(({ dependencies }) => dependencies.some(({ targetId }) => targetId === first.id)
          && dependencies.every(({ targetId }) => done.has(targetId))));
      }
      expect(analyzeSelectedDependencyGraph(ordered).loadOrder).toEqual([...done]);
    }
  });

  it('orients a dependency line from prerequisite to dependent', () => {
    const dlcId = 'dlc:daoyuan.winter';
    const modId = `mod:pub_v1_${'a'.repeat(32)}.snow`;
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(modId, 'mod', { [dlcId]: '^2.0.0' }),
      selectedNode(CORE_ID, 'core'),
      selectedNode(dlcId, 'dlc', { [CORE_ID]: '>=5.0.0 <6.0.0' }, {}, '2.1.0'),
    ]);

    expect(analysis.loadOrder).toEqual([CORE_ID, dlcId, modId]);
    expect(analysis.declarations).toEqual([
      {
        dependentId: dlcId,
        dependentVersion: '2.1.0',
        dependencyId: CORE_ID,
        range: '>=5.0.0 <6.0.0',
      },
      {
        dependentId: modId,
        dependentVersion: '5.2.0',
        dependencyId: dlcId,
        range: '^2.0.0',
      },
    ]);
    expect(analysis.cycles).toEqual([]);
    expect(analysis.unreachableFromCore).toEqual([]);
  });

  it('preserves dependency precedence across a diamond', () => {
    const firstDlcId = 'dlc:daoyuan.autumn';
    const dlcId = 'dlc:daoyuan.winter';
    const modId = `mod:pub_v1_${'b'.repeat(32)}.snow`;
    const nodes = [
      selectedNode(modId, 'mod', {
        [firstDlcId]: '^5.2.0',
        [dlcId]: '^1.0.0',
      }),
      selectedNode(dlcId, 'dlc', { [CORE_ID]: '^5.2.0' }),
      selectedNode(firstDlcId, 'dlc', { [CORE_ID]: '^5.2.0' }),
      selectedNode(CORE_ID, 'core'),
    ];
    const analysis = analyzeSelectedDependencyGraph(nodes);

    expect(analysis.loadOrder).toEqual([CORE_ID, firstDlcId, dlcId, modId]);
    expect(findSelectedDependencyPathToCore(nodes, modId)).toEqual([
      {
        dependentId: modId,
        dependentVersion: '5.2.0',
        dependencyId: firstDlcId,
        range: '^5.2.0',
      },
      {
        dependentId: firstDlcId,
        dependentVersion: '5.2.0',
        dependencyId: CORE_ID,
        range: '^5.2.0',
      },
    ]);
  });

  it('is independent of node and dependency insertion order', () => {
    const componentId = 'dlc:daoyuan.桃花灼灼';
    const dlcId = 'dlc:daoyuan.spring';
    const modId = `mod:pub_v1_${'c'.repeat(32)}.peach`;
    const canonicalNodes = [
      selectedNode(CORE_ID, 'core'),
      selectedNode(componentId, 'dlc', { [CORE_ID]: '^5.2.0' }),
      selectedNode(dlcId, 'dlc', { [CORE_ID]: '^5.2.0' }),
      selectedNode(modId, 'mod', {
        [componentId]: '^5.2.0',
        [dlcId]: '^1.0.0',
      }),
    ];
    const permutedNodes = [
      selectedNode(modId, 'mod', {
        [dlcId]: '^1.0.0',
        [componentId]: '^5.2.0',
      }),
      canonicalNodes[2],
      canonicalNodes[1],
      canonicalNodes[0],
    ];

    expect(analyzeSelectedDependencyGraph(permutedNodes)).toEqual(
      analyzeSelectedDependencyGraph(canonicalNodes),
    );
  });

  it('reports a self-loop with its declaration', () => {
    const modId = `mod:pub_v1_${'d'.repeat(32)}.recursive`;
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(CORE_ID, 'core'),
      selectedNode(modId, 'mod', {
        [CORE_ID]: '^5.2.0',
        [modId]: '^1.0.0',
      }, {}, '1.0.0'),
    ]);

    expect(analysis.loadOrder).toBeNull();
    expect(analysis.cycles).toEqual([{
      nodes: [expect.objectContaining({ id: modId, version: '1.0.0' })],
      declarations: [{
        dependentId: modId,
        dependentVersion: '1.0.0',
        dependencyId: modId,
        range: '^1.0.0',
      }],
    }]);
  });

  it('reports every cyclic SCC and every declaration internal to each SCC', () => {
    const firstA = 'dlc:daoyuan.alpha';
    const firstB = 'dlc:daoyuan.beta';
    const secondA = `mod:pub_v1_${'e'.repeat(32)}.alpha`;
    const secondB = `mod:pub_v1_${'e'.repeat(32)}.beta`;
    const secondC = `mod:pub_v1_${'e'.repeat(32)}.gamma`;
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(secondC, 'mod', { [secondB]: '*' }),
      selectedNode(firstB, 'dlc', { [firstA]: '*', [CORE_ID]: '^5.2.0' }),
      selectedNode(secondA, 'mod', { [secondB]: '*', [secondC]: '*' }),
      selectedNode(CORE_ID, 'core'),
      selectedNode(firstA, 'dlc', { [firstB]: '*' }),
      selectedNode(secondB, 'mod', { [secondA]: '*', [CORE_ID]: '^5.2.0' }),
    ]);

    expect(analysis.cycles.map(({ nodes }) => nodes.map(({ id }) => id))).toEqual([
      [firstA, firstB],
      [secondA, secondB, secondC],
    ]);
    expect(analysis.cycles[0].declarations).toHaveLength(2);
    expect(analysis.cycles[1].declarations).toEqual([
      expect.objectContaining({ dependentId: secondA, dependencyId: secondB }),
      expect.objectContaining({ dependentId: secondA, dependencyId: secondC }),
      expect.objectContaining({ dependentId: secondB, dependencyId: secondA }),
      expect.objectContaining({ dependentId: secondC, dependencyId: secondB }),
    ]);
  });

  it('reports every node without a dependency path to the core', () => {
    const reachableId = 'dlc:daoyuan.reachable';
    const orphanId = 'dlc:daoyuan.orphan';
    const orphanDependentId = `mod:pub_v1_${'f'.repeat(32)}.orphan_child`;
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(orphanDependentId, 'mod', { [orphanId]: '^1.0.0' }),
      selectedNode(reachableId, 'dlc', { [CORE_ID]: '^5.2.0' }),
      selectedNode(orphanId, 'dlc'),
      selectedNode(CORE_ID, 'core'),
    ]);

    expect(analysis.unreachableFromCore.map(({ id }) => id)).toEqual([
      orphanId,
      orphanDependentId,
    ]);
  });

  it('re-sorts ready nodes when a higher-priority DLC becomes ready', () => {
    const dlcId = 'dlc:daoyuan.unlocker';
    const unlockedDlcId = 'dlc:daoyuan.桃花灼灼';
    const modId = `mod:pub_v1_${'1'.repeat(32)}.already_ready`;
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(modId, 'mod', { [CORE_ID]: '^5.2.0' }),
      selectedNode(unlockedDlcId, 'dlc', { [dlcId]: '^1.0.0' }),
      selectedNode(dlcId, 'dlc', { [CORE_ID]: '^5.2.0' }),
      selectedNode(CORE_ID, 'core'),
    ]);

    expect(analysis.loadOrder).toEqual([CORE_ID, dlcId, unlockedDlcId, modId]);
  });

  it('uses UTF-8 binary ID order instead of locale or UTF-16 ordering', () => {
    const privateUseId = 'dlc:daoyuan.\ue000';
    const supplementaryId = 'dlc:daoyuan.\u{10000}';
    const nodes = [
      selectedNode(supplementaryId, 'dlc'),
      selectedNode(privateUseId, 'dlc'),
    ];

    expect(nodes.sort(compareSelectedResolutionNodes).map(({ id }) => id)).toEqual([
      privateUseId,
      supplementaryId,
    ]);
  });

  it('keeps missing targets structured without inventing graph nodes', () => {
    const modId = `mod:pub_v1_${'2'.repeat(32)}.missing`;
    const missingId = 'dlc:daoyuan.deleted';
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(modId, 'mod', { [missingId]: '^3.0.0' }, {}, '1.2.0'),
      selectedNode(CORE_ID, 'core'),
    ]);

    expect(analysis.missingDependencies).toEqual([{
      declaration: {
        dependentId: modId,
        dependentVersion: '1.2.0',
        dependencyId: missingId,
        range: '^3.0.0',
      },
    }]);
    expect(analysis.unreachableFromCore.map(({ id }) => id)).toEqual([modId]);
    expect(analysis.loadOrder).toEqual([CORE_ID, modId]);
  });

  it('does not turn conflict declarations into graph edges', () => {
    const dlcId = 'dlc:daoyuan.winter';
    const modId = `mod:pub_v1_${'3'.repeat(32)}.snow`;
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(modId, 'mod', { [CORE_ID]: '^5.2.0' }, { [dlcId]: '*' }),
      selectedNode(dlcId, 'dlc', { [CORE_ID]: '^5.2.0' }, { [modId]: '*' }),
      selectedNode(CORE_ID, 'core'),
    ]);

    expect(analysis.cycles).toEqual([]);
    expect(analysis.declarations).toHaveLength(2);
    expect(analysis.loadOrder).toEqual([CORE_ID, dlcId, modId]);
  });

  it('lists every constraint on one target while they share one dependency edge', () => {
    const dlcId = 'dlc:daoyuan.workshop_character_pool';
    const modId = `mod:pub_v1_${'4'.repeat(32)}.historical`;
    const nodes = [
      selectedNode(modId, 'mod', [
        { targetId: CORE_ID, range: '^5.5.0' },
        { targetId: dlcId, range: '^5.5.0' },
        { targetId: CORE_ID, range: '>=5.6.0' },
      ], {}, '1.0.0'),
      selectedNode(dlcId, 'dlc', { [CORE_ID]: '5.6.0' }, {}, '5.6.0'),
      selectedNode(CORE_ID, 'core', {}, {}, '5.6.0'),
    ];
    const analysis = analyzeSelectedDependencyGraph(nodes);

    expect(analysis.declarations.filter(({ dependentId }) => dependentId === modId)).toEqual([
      { dependentId: modId, dependentVersion: '1.0.0', dependencyId: CORE_ID, range: '>=5.6.0' },
      { dependentId: modId, dependentVersion: '1.0.0', dependencyId: CORE_ID, range: '^5.5.0' },
      { dependentId: modId, dependentVersion: '1.0.0', dependencyId: dlcId, range: '^5.5.0' },
    ]);
    expect(analysis.cycles).toEqual([]);
    expect(analysis.loadOrder).toEqual([CORE_ID, dlcId, modId]);
    // The shared edge carries the first constraint in declaration order.
    expect(findSelectedDependencyPathToCore(nodes, modId)).toEqual([
      { dependentId: modId, dependentVersion: '1.0.0', dependencyId: CORE_ID, range: '>=5.6.0' },
    ]);
  });

  it('reports a self-loop as one cycle however many constraints close it', () => {
    const modId = `mod:pub_v1_${'5'.repeat(32)}.recursive`;
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(CORE_ID, 'core'),
      selectedNode(modId, 'mod', [
        { targetId: CORE_ID, range: '^5.2.0' },
        { targetId: modId, range: '^1.0.0' },
        { targetId: modId, range: '>=1.0.0' },
      ], {}, '1.0.0'),
    ]);

    expect(analysis.loadOrder).toBeNull();
    expect(analysis.cycles).toHaveLength(1);
    expect(analysis.cycles[0]?.nodes.map(({ id }) => id)).toEqual([modId]);
  });
});
