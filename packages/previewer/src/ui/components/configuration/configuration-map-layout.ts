import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import type {
  ConfigurationOverviewEdgeV1,
  ConfigurationOverviewNodeV1,
} from '@daoyuan/previewer/view-model';

/** Card geometry in map coordinates. */
export const configurationMapNodeSize = Object.freeze({ width: 176, height: 76 });

/** A phone's cards: name and status only, on a 172px column pitch. */
const configurationMapPhoneNodeSize = Object.freeze({ width: 140, height: 48 });

export type ConfigurationMapGeometry = Readonly<{ width: number; height: number; columnGap: number; rowGap: number }>;

const DESKTOP_GEOMETRY: ConfigurationMapGeometry = { ...configurationMapNodeSize, columnGap: 40, rowGap: 14 };

export const configurationMapPhoneGeometry: ConfigurationMapGeometry = Object.freeze({
  ...configurationMapPhoneNodeSize,
  columnGap: 32,
  rowGap: 14,
});

/** The blank edge around the laid-out cards. */
export const CONFIGURATION_MAP_PADDING = 16;
/** Lines turn this far before the card they enter. */
const ELBOW = 22;

type ConfigurationMapPoint = Readonly<{ x: number; y: number }>;

type ConfigurationMapNodePosition = Readonly<{
  id: string;
  column: number;
  row: number;
  x: number;
  y: number;
}>;

export type ConfigurationMapEdgeRoute = Readonly<{
  id: string;
  points: readonly ConfigurationMapPoint[];
  /** Where a conflict or missing marker sits on the line. */
  marker: ConfigurationMapPoint | null;
}>;

type ConfigurationMapLayoutOptions = Readonly<{
  /**
   * The item a focus centres on. What conflicts with it joins its column, directly under it, wherever that keeps
   * what each item builds on to its right.
   */
  anchorId?: string | null;
}>;

type ConfigurationMapLayout = Readonly<{
  nodes: ReadonlyMap<string, ConfigurationMapNodePosition>;
  edges: ReadonlyMap<string, ConfigurationMapEdgeRoute>;
  width: number;
  height: number;
}>;

function pushTo(map: Map<string, string[]>, key: string, value: string): void {
  const values = map.get(key);
  if (values === undefined) map.set(key, [value]);
  else values.push(value);
}

const STATUS_RANK = { action: 0, changed: 1, warning: 2, inactive: 3, ok: 4 } as const;

function rankOf(node: ConfigurationOverviewNodeV1): number {
  if (node.kind === 'item') return STATUS_RANK[node.status];
  return node.kind === 'missing' ? 0 : 5;
}

/**
 * Layered layout, deterministic and synchronous: what an item builds on sits to its right. Core items share the
 * last column, stacked in dependency order, so a chain through the core costs no extra column. Columns order their
 * cards by the rows of what they point to; a missing requirement heads its column and conflicting cards sit
 * together, what conflicts with a focus's anchor directly under it.
 */
export function layoutConfigurationMap(
  nodes: readonly ConfigurationOverviewNodeV1[],
  edges: readonly ConfigurationOverviewEdgeV1[],
  geometry: ConfigurationMapGeometry = DESKTOP_GEOMETRY,
  options: ConfigurationMapLayoutOptions = {},
): ConfigurationMapLayout {
  const anchorId = options.anchorId ?? null;
  const { columnGap: COLUMN_GAP, rowGap: ROW_GAP } = geometry;
  const byId = new Map(nodes.map((node) => [node.id, node] as const));
  const isCore = (id: string) => {
    const node = byId.get(id);
    return node?.kind === 'item' && node.type === 'core';
  };
  const targets = new Map<string, string[]>();
  const sources = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.kind === 'conflict' || edge.kind === 'missing') continue;
    if (!byId.has(edge.sourceId) || !byId.has(edge.targetId)) continue;
    pushTo(targets, edge.sourceId, edge.targetId);
    pushTo(sources, edge.targetId, edge.sourceId);
  }

  // Height: the longest path to the core or to something that builds on nothing drawn. Cycles count once.
  const height = new Map<string, number>();
  const coreDepth = new Map<string, number>();
  const visiting = new Set<string>();
  const heightOf = (id: string): number => {
    const known = height.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    let value = 0;
    // A core item has height -1, so whatever builds directly on the core sits one column left of it.
    if (isCore(id)) value = -1;
    else for (const target of targets.get(id) ?? []) value = Math.max(value, heightOf(target) + 1);
    visiting.delete(id);
    height.set(id, value);
    return value;
  };
  // Within the core column, what builds on another core item sits above it.
  const coreDepthOf = (id: string, seen = new Set<string>()): number => {
    const known = coreDepth.get(id);
    if (known !== undefined) return known;
    if (seen.has(id)) return 0;
    seen.add(id);
    let value = 0;
    for (const target of targets.get(id) ?? []) if (isCore(target)) value = Math.max(value, coreDepthOf(target, seen) + 1);
    coreDepth.set(id, value);
    return value;
  };
  const placed = nodes.filter((node) => node.kind !== 'missing');
  for (const node of placed) heightOf(node.id);
  const anyCore = placed.some((node) => isCore(node.id));
  const maxHeight = Math.max(0, ...placed.map((node) => height.get(node.id) ?? 0));
  const lastColumn = anyCore ? maxHeight + 1 : maxHeight;
  const column = new Map<string, number>(placed.map((node) => [
    node.id,
    isCore(node.id) ? lastColumn : maxHeight - Math.max(0, height.get(node.id) ?? 0),
  ] as const));
  const conflicts = edges.filter((edge) => edge.kind === 'conflict');
  // A focus's anchor keeps what conflicts with it in its own column, when what that item builds on and what builds
  // on it still sit to either side.
  const fitsColumn = (id: string, index: number) => !isCore(id)
    && (targets.get(id) ?? []).every((target) => (column.get(target) ?? 0) > index)
    && (sources.get(id) ?? []).every((source) => (column.get(source) ?? 0) < index);
  if (anchorId !== null && column.has(anchorId)) {
    const anchorColumn = column.get(anchorId)!;
    for (const conflict of conflicts) {
      const partner = conflict.sourceId === anchorId ? conflict.targetId : conflict.targetId === anchorId ? conflict.sourceId : null;
      if (partner === null || !column.has(partner) || column.get(partner) === anchorColumn) continue;
      if (fitsColumn(partner, anchorColumn)) column.set(partner, anchorColumn);
    }
  }
  for (const node of nodes) {
    if (node.kind !== 'missing') continue;
    const declarers = node.requiredByNodeIds.map((id) => column.get(id) ?? 0);
    column.set(node.id, Math.min(lastColumn + 1, Math.max(0, ...declarers) + 1));
  }

  const columns: string[][] = [];
  for (const node of nodes) {
    const index = column.get(node.id) ?? 0;
    (columns[index] ??= []).push(node.id);
  }
  const rowOf = new Map<string, number>();
  const isMissing = (id: string) => byId.get(id)?.kind === 'missing';
  for (let index = columns.length - 1; index >= 0; index -= 1) {
    const ids = columns[index] ?? [];
    const barycenter = (id: string) => {
      const rows = (targets.get(id) ?? []).map((target) => rowOf.get(target)).filter((row): row is number => row !== undefined);
      return rows.length === 0 ? Number.POSITIVE_INFINITY : rows.reduce((sum, row) => sum + row, 0) / rows.length;
    };
    ids.sort((left, right) => {
      const leftCenter = barycenter(left);
      const rightCenter = barycenter(right);
      if (isCore(left) && isCore(right)) return coreDepthOf(right) - coreDepthOf(left) || compareUtf16CodeUnits(left, right);
      // A missing requirement heads its column.
      if (isMissing(left) !== isMissing(right)) return isMissing(left) ? -1 : 1;
      if (leftCenter !== rightCenter) return leftCenter < rightCenter ? -1 : 1;
      return rankOf(byId.get(left)!) - rankOf(byId.get(right)!) || compareUtf16CodeUnits(left, right);
    });
    // Conflicting cards in one column sit next to each other; what conflicts with the anchor sits directly under it.
    for (const conflict of conflicts) {
      const first = ids.indexOf(conflict.sourceId);
      const second = ids.indexOf(conflict.targetId);
      if (first < 0 || second < 0) continue;
      const [anchor, moving] = conflict.sourceId === anchorId
        ? [conflict.sourceId, conflict.targetId]
        : conflict.targetId === anchorId || first > second
          ? [conflict.targetId, conflict.sourceId]
          : [conflict.sourceId, conflict.targetId];
      if (anchor !== anchorId && Math.abs(first - second) === 1) continue;
      if (ids.indexOf(moving) === ids.indexOf(anchor) + 1) continue;
      ids.splice(ids.indexOf(moving), 1);
      ids.splice(ids.indexOf(anchor) + 1, 0, moving);
    }
    columns[index] = ids;
    ids.forEach((id, row) => rowOf.set(id, row));
  }

  const { width: nodeWidth, height: nodeHeight } = geometry;
  const tallest = Math.max(1, ...columns.map((ids) => ids?.length ?? 0));
  const contentHeight = tallest * nodeHeight + (tallest - 1) * ROW_GAP;
  const positions = new Map<string, ConfigurationMapNodePosition>();
  columns.forEach((ids, columnIndex) => {
    if (!ids) return;
    const columnHeight = ids.length * nodeHeight + (ids.length - 1) * ROW_GAP;
    const top = CONFIGURATION_MAP_PADDING + (contentHeight - columnHeight) / 2;
    ids.forEach((id, row) => {
      positions.set(id, {
        id,
        column: columnIndex,
        row,
        x: CONFIGURATION_MAP_PADDING + columnIndex * (nodeWidth + COLUMN_GAP),
        y: top + row * (nodeHeight + ROW_GAP),
      });
    });
  });

  const routes = new Map<string, ConfigurationMapEdgeRoute>();
  for (const edge of edges) {
    const source = positions.get(edge.sourceId);
    const target = positions.get(edge.targetId);
    if (!source || !target) continue;
    if (source.column === target.column) {
      // Conflicts in one column, and a core item building on another, join vertically.
      const conflict = edge.kind === 'conflict';
      const [upper, lower] = conflict && source.y > target.y ? [target, source] : [source, target];
      const x = upper.x + nodeWidth / 2;
      const down = upper.y <= lower.y;
      const points = [{ x, y: down ? upper.y + nodeHeight : upper.y }, { x, y: down ? lower.y : lower.y + nodeHeight }];
      routes.set(edge.id, { id: edge.id, points, marker: conflict ? { x, y: (points[0]!.y + points[1]!.y) / 2 } : null });
      continue;
    }
    const [from, to] = edge.kind === 'conflict' && source.x > target.x ? [target, source] : [source, target];
    const sx = from.x + nodeWidth;
    const sy = from.y + nodeHeight / 2;
    const tx = to.x;
    const ty = to.y + nodeHeight / 2;
    const mx = Math.max(sx + ELBOW / 2, tx - ELBOW);
    const points = sy === ty
      ? [{ x: sx, y: sy }, { x: tx, y: ty }]
      : [{ x: sx, y: sy }, { x: mx, y: sy }, { x: mx, y: ty }, { x: tx, y: ty }];
    const marker = edge.kind === 'conflict' || edge.kind === 'missing'
      ? { x: mx, y: (sy + ty) / 2 }
      : null;
    routes.set(edge.id, { id: edge.id, points, marker });
  }

  return {
    nodes: positions,
    edges: routes,
    width: CONFIGURATION_MAP_PADDING * 2 + columns.length * nodeWidth + Math.max(0, columns.length - 1) * COLUMN_GAP,
    height: CONFIGURATION_MAP_PADDING * 2 + contentHeight,
  };
}
