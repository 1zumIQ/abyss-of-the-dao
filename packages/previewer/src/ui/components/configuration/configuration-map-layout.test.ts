import { describe, expect, it } from 'vitest';

import { configurationGraphIndex, focusConfigurationGraph, foldConfigurationGraph } from '@daoyuan/previewer/view-model';

import {
  configurationTestIds as ids,
  heavyConfigurationGraph,
} from '@daoyuan/previewer/testing/configuration-overview-fixture';
import { CONFIGURATION_MAP_PADDING, configurationMapPhoneGeometry, layoutConfigurationMap } from './configuration-map-layout';

describe('layoutConfigurationMap', () => {
  const graph = configurationGraphIndex(heavyConfigurationGraph());
  const overview = foldConfigurationGraph(graph);
  const layout = layoutConfigurationMap(overview.nodes, overview.edges);
  const column = (id: string) => layout.nodes.get(id)!.column;

  it('places every node once, with what an item builds on to its right', () => {
    expect(layout.nodes.size).toBe(overview.nodes.length);
    const drawn = overview.nodes.filter((node) => node.kind !== 'missing');
    expect(column(ids.core)).toBe(Math.max(...drawn.map((node) => column(node.id))));
    for (const edge of overview.edges) {
      if (edge.kind !== 'dependency' && edge.kind !== 'bundle') continue;
      const coreToCore = column(edge.sourceId) === column(ids.core) && column(edge.targetId) === column(ids.core);
      if (coreToCore) expect(layout.nodes.get(edge.sourceId)!.row).toBeLessThan(layout.nodes.get(edge.targetId)!.row);
      else expect(column(edge.sourceId)).toBeLessThan(column(edge.targetId));
    }
  });

  it('puts the core alone in the last column, right of what builds on it', () => {
    expect(column(ids.jingjie)).toBe(column(ids.core) - 1);
    expect(Math.max(...[...layout.nodes.values()].map((node) => node.column))).toBe(column(ids.core));
    expect([...layout.nodes].filter(([, node]) => node.column === column(ids.core)).map(([id]) => id)).toEqual([ids.core]);
  });

  it('centres a lone core without an empty column for the cards it contains', () => {
    const nodes = overview.nodes.filter(({ id }) => id === ids.core);
    const phone = configurationMapPhoneGeometry;
    const map = layoutConfigurationMap(nodes, [], phone);
    expect(map.width).toBe(phone.width + 2 * CONFIGURATION_MAP_PADDING);
    expect(map.nodes.get(ids.core)?.x).toBe(CONFIGURATION_MAP_PADDING);
  });

  it('reserves the full expanded core and centres incoming dependencies on its left edge', () => {
    const nodes = overview.nodes.filter(({ id }) => id === ids.core || id === ids.jingjie);
    const edge = overview.edges.find(({ sourceId, targetId }) => sourceId === ids.jingjie && targetId === ids.core)!;
    const expanded = { id: ids.core, width: 320, height: 410 };
    const phone = configurationMapPhoneGeometry;
    const map = layoutConfigurationMap(nodes, [edge], phone, { expanded });
    const core = map.nodes.get(ids.core)!;
    const dlc = map.nodes.get(ids.jingjie)!;
    expect(core).toMatchObject(expanded);
    expect(map.height).toBe(expanded.height + 2 * CONFIGURATION_MAP_PADDING);
    expect(map.width).toBe(phone.width + phone.columnGap + expanded.width + 2 * CONFIGURATION_MAP_PADDING);
    const middle = CONFIGURATION_MAP_PADDING + expanded.height / 2;
    expect(dlc.y + dlc.height / 2).toBe(middle);
    expect(map.edges.get(edge.id)?.points).toEqual([{ x: dlc.x + phone.width, y: middle }, { x: core.x, y: middle }]);
  });

  it('moves neighbouring rows and columns around a wider, taller card and connects at its boundaries', () => {
    const expanded = { id: ids.qingyun, width: 312, height: 354 };
    const phone = configurationMapPhoneGeometry;
    const map = layoutConfigurationMap(overview.nodes, overview.edges, phone, { expanded, anchorId: expanded.id });
    const card = map.nodes.get(ids.qingyun)!;
    const below = map.nodes.get(ids.leijie)!;
    const right = map.nodes.get(ids.zongmen)!;
    const conflict = overview.edges.find(({ kind }) => kind === 'conflict')!;
    const dependency = overview.edges.find(({ sourceId, targetId }) => sourceId === card.id && targetId === right.id)!;
    expect(below.y).toBe(card.y + expanded.height + phone.rowGap);
    expect(right.x).toBe(card.x + expanded.width + phone.columnGap);
    expect(map.edges.get(conflict.id)?.points).toEqual([
      { x: card.x + expanded.width / 2, y: card.y + expanded.height },
      { x: below.x + below.width / 2, y: below.y },
    ]);
    expect(map.edges.get(dependency.id)?.points[0]).toEqual({ x: card.x + expanded.width, y: card.y + expanded.height / 2 });
  });

  it('puts a missing requirement just right of what requires it', () => {
    const stub = overview.nodes.find((node) => node.kind === 'missing')!;
    expect(column(stub.id)).toBe(column(ids.lingshou) + 1);
  });

  it('positions a built-in’s missing requirement beside the core that represents it', () => {
    const nodes = overview.nodes.filter((node) => node.kind === 'missing' || node.id === ids.core || node.id === ids.jingjie);
    const edge = overview.edges.find(({ kind }) => kind === 'missing')!;
    const expanded = { id: ids.core, width: 320, height: 410 };
    const phone = configurationMapPhoneGeometry;
    const map = layoutConfigurationMap(nodes, [{ ...edge, sourceId: ids.core }], phone, { expanded });
    const core = map.nodes.get(ids.core)!;
    const stub = map.nodes.get(edge.targetId)!;
    expect(stub.x).toBe(core.x + expanded.width + phone.columnGap);
    expect(map.edges.get(edge.id)?.points.at(-1)).toEqual({ x: stub.x, y: stub.y + phone.height / 2 });
  });

  it('heads its column with a missing requirement', () => {
    const stub = overview.nodes.find((node) => node.kind === 'missing')!;
    expect(layout.nodes.get(stub.id)!.row).toBe(0);
  });

  it('puts what conflicts with a focus’s item directly under it, in its column', () => {
    const focus = focusConfigurationGraph(graph, ids.qingyun, 2);
    for (const geometry of [undefined, configurationMapPhoneGeometry]) {
      const focused = layoutConfigurationMap(focus.nodes, focus.edges, geometry, { anchorId: ids.qingyun });
      const qingyun = focused.nodes.get(ids.qingyun)!;
      const leijie = focused.nodes.get(ids.leijie)!;
      expect(leijie.column).toBe(qingyun.column);
      expect(leijie.row).toBe(qingyun.row + 1);
      const stub = focus.nodes.find((node) => node.kind === 'missing');
      if (stub) expect(focused.nodes.get(stub.id)!.row).toBe(0);
      for (const edge of focus.edges) {
        if (edge.kind !== 'dependency' && edge.kind !== 'bundle') continue;
        const source = focused.nodes.get(edge.sourceId)!;
        const target = focused.nodes.get(edge.targetId)!;
        if (source.column !== target.column) expect(source.column).toBeLessThan(target.column);
      }
    }
  });

  it('keeps conflicting items in one column next to each other', () => {
    const qingyun = layout.nodes.get(ids.qingyun)!;
    const leijie = layout.nodes.get(ids.leijie)!;
    expect(qingyun.column).toBe(leijie.column);
    expect(Math.abs(qingyun.row - leijie.row)).toBe(1);
    const conflict = overview.edges.find((edge) => edge.kind === 'conflict')!;
    expect(layout.edges.get(conflict.id)?.marker).not.toBeNull();
  });

  it('routes every edge between drawn nodes and is deterministic', () => {
    expect(layout.edges.size).toBe(overview.edges.length);
    expect(layoutConfigurationMap(overview.nodes, overview.edges)).toEqual(layout);
  });

  it('draws a phone’s smaller cards on a 172px column pitch', () => {
    const phone = layoutConfigurationMap(overview.nodes, overview.edges, configurationMapPhoneGeometry);
    const xs = [...new Set([...phone.nodes.values()].map((node) => node.x))].sort((left, right) => left - right);
    expect(xs.slice(1).map((x, index) => x - xs[index]!)).toEqual(xs.slice(1).map(() => 172));
    expect(phone.width).toBeLessThan(layout.width);
  });
});
