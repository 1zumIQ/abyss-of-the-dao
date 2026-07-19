import { describe, expect, it } from '@jest/globals';

import {
  analyzeSelectedDependencyGraph,
  compareSelectedResolutionNodes,
  findSelectedDependencyPathToCore,
  type ResolutionNodeKind,
  type SelectedResolutionNode,
} from './graph';

const CORE_ID = 'daoyuan.core';

function selectedNode(
  id: string,
  kind: ResolutionNodeKind,
  dependencies: Readonly<Record<string, string>> = {},
  conflicts: Readonly<Record<string, string>> = {},
  version = '5.2.0',
): SelectedResolutionNode {
  return { id, kind, version, dependencies, conflicts };
}

describe('selected dependency graph', () => {
  it('orients a dependency line from prerequisite to dependent', () => {
    const dlcId = 'dlc:daoyuan.winter';
    const modId = `mod:pub_v1_${'a'.repeat(32)}.snow`;
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(modId, 'mod', { [dlcId]: '^2.0.0' }),
      selectedNode(CORE_ID, 'component'),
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
    const componentId = 'daoyuan.worldbook.core';
    const dlcId = 'dlc:daoyuan.winter';
    const modId = `mod:pub_v1_${'b'.repeat(32)}.snow`;
    const nodes = [
      selectedNode(modId, 'mod', {
        [componentId]: '^5.2.0',
        [dlcId]: '^1.0.0',
      }),
      selectedNode(dlcId, 'dlc', { [CORE_ID]: '^5.2.0' }),
      selectedNode(componentId, 'component', { [CORE_ID]: '^5.2.0' }),
      selectedNode(CORE_ID, 'component'),
    ];
    const analysis = analyzeSelectedDependencyGraph(nodes);

    expect(analysis.loadOrder).toEqual([CORE_ID, componentId, dlcId, modId]);
    expect(findSelectedDependencyPathToCore(nodes, modId)).toEqual([
      {
        dependentId: modId,
        dependentVersion: '5.2.0',
        dependencyId: componentId,
        range: '^5.2.0',
      },
      {
        dependentId: componentId,
        dependentVersion: '5.2.0',
        dependencyId: CORE_ID,
        range: '^5.2.0',
      },
    ]);
  });

  it('is independent of node and dependency insertion order', () => {
    const componentId = 'daoyuan.桃花灼灼';
    const dlcId = 'dlc:daoyuan.spring';
    const modId = `mod:pub_v1_${'c'.repeat(32)}.peach`;
    const canonicalNodes = [
      selectedNode(CORE_ID, 'component'),
      selectedNode(componentId, 'component', { [CORE_ID]: '^5.2.0' }),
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
      selectedNode(CORE_ID, 'component'),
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
      selectedNode(CORE_ID, 'component'),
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
      selectedNode(CORE_ID, 'component'),
    ]);

    expect(analysis.unreachableFromCore.map(({ id }) => id)).toEqual([
      orphanId,
      orphanDependentId,
    ]);
  });

  it('re-sorts ready nodes when a higher-priority component becomes ready', () => {
    const dlcId = 'dlc:daoyuan.unlocker';
    const componentId = 'daoyuan.桃花灼灼';
    const modId = `mod:pub_v1_${'1'.repeat(32)}.already_ready`;
    const analysis = analyzeSelectedDependencyGraph([
      selectedNode(modId, 'mod', { [CORE_ID]: '^5.2.0' }),
      selectedNode(componentId, 'component', { [dlcId]: '^1.0.0' }),
      selectedNode(dlcId, 'dlc', { [CORE_ID]: '^5.2.0' }),
      selectedNode(CORE_ID, 'component'),
    ]);

    expect(analysis.loadOrder).toEqual([CORE_ID, dlcId, componentId, modId]);
  });

  it('uses UTF-8 binary ID order instead of locale or UTF-16 ordering', () => {
    const privateUseId = 'daoyuan.\ue000';
    const supplementaryId = 'daoyuan.\u{10000}';
    const nodes = [
      selectedNode(supplementaryId, 'component'),
      selectedNode(privateUseId, 'component'),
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
      selectedNode(CORE_ID, 'component'),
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
      selectedNode(CORE_ID, 'component'),
    ]);

    expect(analysis.cycles).toEqual([]);
    expect(analysis.declarations).toHaveLength(2);
    expect(analysis.loadOrder).toEqual([CORE_ID, dlcId, modId]);
  });
});
