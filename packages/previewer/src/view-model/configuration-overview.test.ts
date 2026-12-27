import { describe, expect, it } from 'vitest';

import {
  configurationCategories,
  configurationEntryTitlesFromDiff,
  configurationNeighbourhood,
  createConfigurationSearchIndex,
  focusConfigurationGraph,
  foldConfigurationGraph,
  searchConfiguration,
  type ConfigurationOverviewGroupNodeV1,
} from './configuration-overview';
import { heavyConfigurationGraph, configurationTestIds as ids } from '@daoyuan/previewer/testing/configuration-overview-fixture';
import type { LocalPreviewGraphNodeViewModelV1 } from './projection-schema';

const title = (node: LocalPreviewGraphNodeViewModelV1) => (node.label.kind === 'named' ? node.label.name : node.ownerId);
const groupTitle = (group: ConfigurationOverviewGroupNodeV1) => `${group.memberNodeIds.length} ${group.type} ${group.anchorNodeIds.join(' ')}`;

describe('foldConfigurationGraph', () => {
  const graph = heavyConfigurationGraph();
  const overview = foldConfigurationGraph(graph);

  it('folds a heavy configuration into about sixteen nodes', () => {
    expect(graph.nodes).toHaveLength(312);
    expect(overview.folded).toBe(true);
    expect(overview.itemCount).toBe(312);
    expect(overview.nodes.length).toBeGreaterThanOrEqual(12);
    expect(overview.nodes.length).toBeLessThanOrEqual(20);
    // Every graph item is drawn or stands in exactly one group.
    expect(overview.representativeByNodeId.size).toBe(312);
  });

  it('keeps conflicts, missing requirements, adjustments and what they build on', () => {
    const drawn = new Map(overview.nodes.filter((node) => node.kind === 'item').map((node) => [node.id, node.reason] as const));
    expect(drawn.get(ids.qingyun)).toBe('action');
    expect(drawn.get(ids.leijie)).toBe('action');
    expect(drawn.get(ids.lingshou)).toBe('action');
    expect(drawn.get(ids.youfang)).toBe('changed');
    expect(drawn.get(ids.fanchen)).toBe('changed');
    expect(drawn.get(ids.hanshan)).toBe('changed');
    // Touched: what the kept items build on, down to the core.
    expect(drawn.get(ids.zongmen)).toBe('requirement');
    expect(drawn.get(ids.jingjie)).toBe('requirement');
    expect(drawn.get(ids.lianchi)).toBe('requirement');
    expect(drawn.get(ids.core)).toBe('core');
    expect(overview.actionCount).toBe(3);
  });

  it('groups the rest by what they build on, with counts by status', () => {
    const groups = overview.nodes.filter((node): node is ConfigurationOverviewGroupNodeV1 => node.kind === 'group');
    const coreMods = groups.find((group) => group.type === 'mod' && group.anchorNodeIds.join() === ids.core);
    expect(coreMods?.memberNodeIds).toHaveLength(182);
    expect(coreMods?.direct).toBe(true);
    expect(coreMods?.counts.mixed).toBe(6);
    expect(coreMods?.counts.updates).toBe(9);
    expect(coreMods?.counts.enabled).toBe(176);
    const qingyunMods = groups.find((group) => group.anchorNodeIds.join() === ids.qingyun);
    expect(qingyunMods?.memberNodeIds).toHaveLength(36);
    const dlc = groups.find((group) => group.type === 'dlc' && group.anchorNodeIds.join() === ids.core);
    expect(dlc?.memberNodeIds).toHaveLength(39);
    const realms = groups.find((group) => group.type === 'dlc' && group.anchorNodeIds.join() === ids.jingjie);
    expect(realms?.memberNodeIds).toHaveLength(21);
    // The card is one core: it is never folded into a group.
    expect(groups.some((group) => group.type === 'core')).toBe(false);
    // One bundled edge per group anchor, carrying the member count.
    const bundle = overview.edges.find((edge) => edge.sourceId === coreMods?.id);
    expect(bundle).toMatchObject({ kind: 'bundle', targetId: ids.core, memberCount: 182 });
    expect(overview.representativeByNodeId.get(ids.mod(0))).toBe(coreMods?.id);
  });

  it('draws a stub for a requirement that is not selected', () => {
    const stub = overview.nodes.find((node) => node.kind === 'missing');
    expect(stub).toMatchObject({ targetOwnerId: 'mod:pub_v1_00000000000000000000000000000009.archive', requiredByNodeIds: [ids.lingshou] });
    expect(overview.edges.find((edge) => edge.kind === 'missing')).toMatchObject({ sourceId: ids.lingshou, range: '>=0.3.0' });
    expect(overview.edges.find((edge) => edge.kind === 'conflict')).toBeDefined();
  });

  it('draws nothing missing for a requirement that only the installed version declared', () => {
    const installedOnly = foldConfigurationGraph({
      ...graph,
      unresolvedRelations: graph.unresolvedRelations.map((relation) => ({ ...relation, ranges: { actual: '>=0.3.0', proposed: null } })),
    });
    expect(installedOnly.nodes.filter((node) => node.kind === 'missing')).toEqual([]);
    expect(installedOnly.edges.filter((edge) => edge.kind === 'missing')).toEqual([]);
  });

  it('draws small graphs whole', () => {
    const small = foldConfigurationGraph({ ...graph, nodes: graph.nodes.slice(0, 10), edges: [], unresolvedRelations: [] });
    expect(small.folded).toBe(false);
    expect(small.nodes.every((node) => node.kind === 'item' && node.reason === 'all')).toBe(true);
  });
});

describe('focusConfigurationGraph', () => {
  const graph = heavyConfigurationGraph();

  it('draws dependencies on built-ins at the core boundary, keeping external DLC and excluding absent offers', () => {
    const builtinNodeIds = new Set([ids.jingjie, 'package:dlc:daoyuan.absent']);
    const focus = focusConfigurationGraph(graph, ids.core, 1, { builtinNodeIds });
    expect(focus.representativeByNodeId.get(ids.jingjie)).toBe(ids.core);
    expect(focus.representativeByNodeId.has('package:dlc:daoyuan.absent')).toBe(false);
    expect(focus.nodes.some(node => node.id === ids.jingjie)).toBe(false);
    expect(focus.edges.some(edge => edge.sourceId === edge.targetId)).toBe(false);
    const external = focus.representativeByNodeId.get(ids.zongmen);
    expect(focus.edges).toContainEqual(expect.objectContaining({ sourceId: external, targetId: ids.core }));
  });

  it('keeps a built-in visible when the focused neighbourhood does not reach its core', () => {
    const focus = focusConfigurationGraph(graph, ids.zongmen, 1, { builtinNodeIds: new Set([ids.jingjie]) });
    expect(focus.representativeByNodeId.get(ids.jingjie)).toBe(ids.jingjie);
    expect(focus.nodes.some(node => node.id === ids.jingjie)).toBe(true);
  });

  it('follows requirements and dependents in their own direction', () => {
    const depthOne = configurationNeighbourhood(graph, ids.qingyun, 1);
    const one = new Set(depthOne.nodes.map(({ nodeId }) => nodeId));
    expect(one.has(ids.zongmen)).toBe(true);
    expect(one.has(ids.hanshan)).toBe(true);
    expect(one.has(ids.leijie)).toBe(true);
    expect(one.has(ids.lingshou)).toBe(true);
    expect(one.has(ids.core)).toBe(false);
    const depthTwo = new Set(configurationNeighbourhood(graph, ids.qingyun, 2).nodes.map(({ nodeId }) => nodeId));
    expect(depthTwo.has(ids.core)).toBe(true);
    expect(depthTwo.has(ids.jingjie)).toBe(true);
    // Dependents of a requirement are not the focused item's neighbourhood.
    expect(depthTwo.has(ids.hanshanMod(0))).toBe(false);
  });

  it('folds the focused neighbourhood with the item pinned', () => {
    const focus = focusConfigurationGraph(graph, ids.qingyun, 2);
    const pinned = focus.nodes.find((node) => node.id === ids.qingyun);
    expect(pinned?.kind === 'item' && pinned.reason).toBe('pinned');
    const group = focus.nodes.find((node) => node.kind === 'group');
    expect(group?.kind === 'group' && group.memberNodeIds).toHaveLength(36);
    expect(focus.itemCount).toBeLessThan(graph.nodes.length);
  });

  it('returns nothing for an unknown item', () => {
    expect(configurationNeighbourhood(graph, 'package:mod:unknown', 'all').nodes).toEqual([]);
  });
});

describe('configurationCategories', () => {
  const graph = heavyConfigurationGraph();
  const categories = configurationCategories(graph, foldConfigurationGraph(graph));
  const byId = new Map([...categories.needsYou, ...categories.byType, ...categories.groupedBy].map((category) => [category.id, category] as const));

  it('counts by type, status and publisher', () => {
    expect(byId.get('action')?.count).toBe(3);
    expect(byId.get('changed')?.count).toBe(4);
    expect(byId.get('inactive')?.count).toBe(1);
    expect(byId.get('core')?.count).toBe(1);
    expect(byId.get('dlc')?.count).toBe(64);
    expect(byId.get('mod')?.count).toBe(247);
    expect(categories.byType.map(({ id }) => id)).toEqual(['core', 'dlc', 'mod']);
    expect(byId.get('mod')?.bar).toMatchObject({ action: 3, changed: 2 });
    expect(byId.get('publisher')?.count).toBe(categories.publishers.size);
    expect(categories.publishers.get('official')).toHaveLength(64);
    expect(byId.get('requirement')?.count).toBeGreaterThan(2);
  });
});

describe('configuration search', () => {
  const graph = heavyConfigurationGraph();
  const overview = foldConfigurationGraph(graph);
  const entries = new Map([[ids.qingyun, [
    { entryId: 'qingyun.worldbook.山门', kind: 'worldbook', title: '青云宗·山门' },
    { entryId: 'qingyun.regex.status', kind: 'regex', title: '青云状态栏美化' },
  ]]]);
  const index = createConfigurationSearchIndex({ graph, overview, itemTitle: title, groupTitle, entries });

  it('finds items, groups and entries, grouped by scope', () => {
    const result = searchConfiguration(index, '青云');
    expect(result.totals.item).toBe(2);
    expect(result.hits.item[0]).toMatchObject({ targetId: ids.qingyun, match: { start: 0, end: 2 } });
    expect(result.totals.entry).toBe(2);
    expect(result.hits.entry[0]?.targetId).toBe(ids.qingyun);
    const groups = searchConfiguration(index, ids.qingyun);
    expect(groups.totals.group).toBe(1);
  });

  it('matches owner IDs without a title highlight and ignores empty queries', () => {
    const result = searchConfiguration(index, 'azure_cloud');
    expect(result.hits.item[0]).toMatchObject({ targetId: ids.qingyun, match: null });
    expect(searchConfiguration(index, '   ').totals).toEqual({ item: 0, group: 0, entry: 0 });
  });

  it('limits each scope but keeps the totals', () => {
    const result = searchConfiguration(index, '凡人', 5);
    expect(result.hits.item).toHaveLength(5);
    expect(result.totals.item).toBeGreaterThan(5);
  });

  it('indexes the entry titles the adjustments carry', () => {
    const titles = configurationEntryTitlesFromDiff({
      groups: [{
        groupId: 'settings-changed',
        items: [{
          nodeId: ids.hanshan,
          entryGroups: [{ groupId: 'enabled-changed', items: [{ entryId: 'dlc:daoyuan.snow.worldbook.雪狐', kind: 'worldbook' }] }],
        }],
      }],
    } as unknown as Parameters<typeof configurationEntryTitlesFromDiff>[0]);
    expect(titles.get(ids.hanshan)).toEqual([{ entryId: 'dlc:daoyuan.snow.worldbook.雪狐', kind: 'worldbook', title: '雪狐' }]);
  });
});
