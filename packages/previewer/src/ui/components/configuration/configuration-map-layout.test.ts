import { describe, expect, it } from 'vitest';

import { focusConfigurationGraph, foldConfigurationGraph } from '@daoyuan/previewer/view-model';

import {
  configurationTestIds as ids,
  heavyConfigurationGraph,
} from '@daoyuan/previewer/testing/configuration-overview-fixture';
import { configurationMapPhoneGeometry, layoutConfigurationMap } from './configuration-map-layout';

describe('layoutConfigurationMap', () => {
  const overview = foldConfigurationGraph(heavyConfigurationGraph());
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

  it('puts a missing requirement just right of what requires it', () => {
    const stub = overview.nodes.find((node) => node.kind === 'missing')!;
    expect(column(stub.id)).toBe(column(ids.lingshou) + 1);
  });

  it('heads its column with a missing requirement', () => {
    const stub = overview.nodes.find((node) => node.kind === 'missing')!;
    expect(layout.nodes.get(stub.id)!.row).toBe(0);
  });

  it('puts what conflicts with a focus’s item directly under it, in its column', () => {
    const focus = focusConfigurationGraph(heavyConfigurationGraph(), ids.qingyun, 2);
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
