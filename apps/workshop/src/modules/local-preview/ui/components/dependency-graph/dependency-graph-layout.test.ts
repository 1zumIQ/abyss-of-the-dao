import { Position } from '@xyflow/react';
import { describe, expect, it } from 'vitest';

import {
  dependencyGraphNodeSize,
  layoutDependencyGraph,
} from './dependency-graph-layout';
import { dependencyGraphViewFixture } from './dependency-graph-test-fixtures';

function overlaps(
  left: { position: { x: number; y: number } },
  right: { position: { x: number; y: number } },
): boolean {
  const { width, height } = dependencyGraphNodeSize;
  return left.position.x < right.position.x + width
    && right.position.x < left.position.x + width
    && left.position.y < right.position.y + height
    && right.position.y < left.position.y + height;
}

describe('layoutDependencyGraph', () => {
  it('produces identical geometry regardless of input order', async () => {
    const graph = dependencyGraphViewFixture();
    const first = await layoutDependencyGraph(graph);
    const second = await layoutDependencyGraph({
      ...graph,
      nodes: [...graph.nodes].reverse(),
      edges: [...graph.edges].reverse(),
    });

    expect(first.nodes.map(({ id, position }) => ({ id, position }))).toEqual(
      second.nodes.map(({ id, position }) => ({ id, position })),
    );
    expect(first.edges.map(({ id, data }) => ({ id, points: data.points }))).toEqual(
      second.edges.map(({ id, data }) => ({ id, points: data.points })),
    );
  });

  it('keeps one node per real entity and routes every dependency left to right', async () => {
    const graph = dependencyGraphViewFixture();
    const layout = await layoutDependencyGraph(graph);

    expect(layout.nodes).toHaveLength(graph.nodes.length);
    expect(layout.nodes.map(({ id }) => id)).not.toContain('package:dlc:missing');
    expect(layout.edges).toHaveLength(graph.edges.length);

    const positionById = new Map(layout.nodes.map((item) => [item.id, item.position]));
    for (const item of layout.edges) {
      const source = positionById.get(item.source);
      const target = positionById.get(item.target);
      expect(source).toBeDefined();
      expect(target).toBeDefined();
      if (item.data.viewModel.kind === 'dependency') {
        expect(source!.x).toBeLessThan(target!.x);
      }
      const points = item.data.points;
      expect(points.length).toBeGreaterThanOrEqual(2);
      expect(points[0]!.x).toBeGreaterThanOrEqual(source!.x);
      expect(points[points.length - 1]!.x).toBeLessThanOrEqual(
        target!.x + dependencyGraphNodeSize.width,
      );
    }
  });

  it('packs nodes without overlaps', async () => {
    const layout = await layoutDependencyGraph(dependencyGraphViewFixture());

    for (let index = 0; index < layout.nodes.length; index += 1) {
      for (let other = index + 1; other < layout.nodes.length; other += 1) {
        expect(overlaps(layout.nodes[index]!, layout.nodes[other]!)).toBe(false);
      }
    }
  });

  it('keeps geometry while updating the latest node and edge presentation', async () => {
    const graph = dependencyGraphViewFixture();
    const first = await layoutDependencyGraph(graph);
    const updated = {
      ...graph,
      nodes: graph.nodes.map((node) => ({
        ...node, title: `Updated ${node.title}`, accessibleText: `Updated ${node.accessibleText}`,
      })),
      edges: graph.edges.map((edge) => ({
        ...edge, accessibleText: `Updated ${edge.accessibleText}`,
      })),
    };
    const second = await layoutDependencyGraph(updated);

    expect(second.nodes.map(({ id, position }) => ({ id, position }))).toEqual(
      first.nodes.map(({ id, position }) => ({ id, position })),
    );
    for (const node of second.nodes) {
      const latest = updated.nodes.find(({ nodeId }) => nodeId === node.id)!;
      expect(node.data.viewModel.title).toBe(latest.title);
      expect(node.ariaLabel).toBe(latest.accessibleText);
    }
    for (const edge of second.edges) {
      const latest = updated.edges.find(({ edgeId }) => edgeId === edge.id)!;
      expect(edge.data.sourceTitle).toBe(
        updated.nodes.find(({ nodeId }) => nodeId === latest.sourceNodeId)!.title,
      );
      expect(edge.ariaLabel).toBe(latest.accessibleText);
    }
  });

  it('projects complete authoritative geometry for every static node', async () => {
    const layout = await layoutDependencyGraph(dependencyGraphViewFixture());

    for (const node of layout.nodes) {
      expect(node.skipMeasurement).toBe(true);
      expect(node.measured).toEqual({ width: node.width, height: node.height });
      expect(node.handles).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'target', position: Position.Left }),
        expect.objectContaining({ type: 'source', position: Position.Right }),
      ]));
    }
  });

  it('counts unresolved relations on the declaring node without adding nodes', async () => {
    const layout = await layoutDependencyGraph(dependencyGraphViewFixture());

    const declaring = layout.nodes.find(({ id }) => id === 'package:dlc:daoyuan.alpha');
    expect(declaring?.data.unresolvedCount).toBe(1);
    expect(layout.nodes.find(({ id }) => id === 'package:dlc:daoyuan.beta')
      ?.data.unresolvedCount).toBe(0);
  });
});
