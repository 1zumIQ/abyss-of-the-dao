import { alg, Graph } from '@dagrejs/graphlib';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

const CORE_COMPONENT_ID = 'daoyuan.core';

export type ResolutionNodeKind = 'component' | WorkshopPackageType;

/**
 * A node whose exact version has already been selected by the resolver.
 * Conflicts stay on the node for diagnostics, but never become graph edges.
 */
export type SelectedResolutionNode = Readonly<{
  id: string;
  kind: ResolutionNodeKind;
  version: string;
  dependencies: Readonly<Record<string, string>>;
  conflicts: Readonly<Record<string, string>>;
}>;

/** The author-facing `dependent depends on dependency` declaration. */
export type SelectedDependencyDeclaration = Readonly<{
  dependentId: string;
  dependentVersion: string;
  dependencyId: string;
  range: string;
}>;

type MissingSelectedDependency = Readonly<{
  declaration: SelectedDependencyDeclaration;
}>;

type CyclicDependencyComponent = Readonly<{
  nodes: readonly SelectedResolutionNode[];
  declarations: readonly SelectedDependencyDeclaration[];
}>;

type SelectedDependencyGraphAnalysis = Readonly<{
  declarations: readonly SelectedDependencyDeclaration[];
  missingDependencies: readonly MissingSelectedDependency[];
  cycles: readonly CyclicDependencyComponent[];
  unreachableFromCore: readonly SelectedResolutionNode[];
  /** Cyclic graphs have no valid load order. */
  loadOrder: readonly string[] | null;
}>;

type DependencyGraph = Graph<undefined, SelectedResolutionNode, SelectedDependencyDeclaration>;

const NODE_KIND_ORDER: Readonly<Record<ResolutionNodeKind, number>> = {
  component: 0,
  dlc: 1,
  mod: 2,
};

const UTF8_ENCODER = new TextEncoder();

/** Compare strings by their UTF-8 bytes, independent of process locale. */
export function compareBinaryText(left: string, right: string): number {
  if (left === right) {
    return 0;
  }

  const leftBytes = UTF8_ENCODER.encode(left);
  const rightBytes = UTF8_ENCODER.encode(right);
  const sharedLength = Math.min(leftBytes.length, rightBytes.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const difference = leftBytes[index] - rightBytes[index];
    if (difference !== 0) {
      return difference;
    }
  }
  return leftBytes.length - rightBytes.length;
}

/** Stable ready-node policy: CardComponent, DLC, MOD, then binary full ID. */
export function compareSelectedResolutionNodes(
  left: SelectedResolutionNode,
  right: SelectedResolutionNode,
): number {
  const kindDifference = NODE_KIND_ORDER[left.kind] - NODE_KIND_ORDER[right.kind];
  return kindDifference || compareBinaryText(left.id, right.id);
}

function compareDeclarations(
  left: SelectedDependencyDeclaration,
  right: SelectedDependencyDeclaration,
): number {
  return compareBinaryText(left.dependentId, right.dependentId)
    || compareBinaryText(left.dependencyId, right.dependencyId)
    || compareBinaryText(left.range, right.range)
    || compareBinaryText(left.dependentVersion, right.dependentVersion);
}

function compareDeclarationLists(
  left: readonly SelectedDependencyDeclaration[],
  right: readonly SelectedDependencyDeclaration[],
): number {
  const sharedLength = Math.min(left.length, right.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const difference = compareDeclarations(left[index], right[index]);
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}

function compareNodeIdLists(left: readonly string[], right: readonly string[]): number {
  const sharedLength = Math.min(left.length, right.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const difference = compareBinaryText(left[index], right[index]);
    if (difference !== 0) {
      return difference;
    }
  }
  return left.length - right.length;
}

function createDependencyDeclaration(
  dependent: SelectedResolutionNode,
  dependencyId: string,
  range: string,
): SelectedDependencyDeclaration {
  return {
    dependentId: dependent.id,
    dependentVersion: dependent.version,
    dependencyId,
    range,
  };
}

function createDependencyGraph(nodes: readonly SelectedResolutionNode[]): {
  graph: DependencyGraph;
  declarations: readonly SelectedDependencyDeclaration[];
  missingDependencies: readonly MissingSelectedDependency[];
} {
  const graph = new Graph<undefined, SelectedResolutionNode, SelectedDependencyDeclaration>({
    directed: true,
    multigraph: false,
  });

  for (const node of nodes) {
    if (graph.hasNode(node.id)) {
      throw new Error(`Selected dependency graph contains duplicate node: ${node.id}`);
    }
    graph.setNode(node.id, node);
  }

  const declarations: SelectedDependencyDeclaration[] = [];
  const missingDependencies: MissingSelectedDependency[] = [];
  for (const node of nodes) {
    for (const [dependencyId, range] of Object.entries(node.dependencies)) {
      const declaration = createDependencyDeclaration(node, dependencyId, range);
      declarations.push(declaration);

      if (!graph.hasNode(dependencyId)) {
        missingDependencies.push({ declaration });
        continue;
      }

      // A depends on B is represented as B -> A so prerequisites load first.
      graph.setEdge(dependencyId, node.id, declaration);
    }
  }

  declarations.sort(compareDeclarations);
  missingDependencies.sort((left, right) => (
    compareDeclarations(left.declaration, right.declaration)
  ));

  return { graph, declarations, missingDependencies };
}

function findCyclicComponents(graph: DependencyGraph): readonly CyclicDependencyComponent[] {
  const components = alg.findCycles(graph).map((componentNodeIds) => {
    const sortedNodeIds = [...componentNodeIds].sort(compareBinaryText);
    const componentNodeIdSet = new Set(sortedNodeIds);
    const declarations = graph.edges()
      .filter(({ v, w }) => componentNodeIdSet.has(v) && componentNodeIdSet.has(w))
      .map((edge) => graph.edge(edge))
      .sort(compareDeclarations);

    return {
      nodes: sortedNodeIds.map((nodeId) => graph.node(nodeId)),
      declarations,
    };
  });

  components.sort((left, right) => compareNodeIdLists(
    left.nodes.map(({ id }) => id),
    right.nodes.map(({ id }) => id),
  ));
  return components;
}

function findUnreachableNodes(
  graph: DependencyGraph,
  coreId: string,
): readonly SelectedResolutionNode[] {
  const reachable = new Set<string>();
  const pending = graph.hasNode(coreId) ? [coreId] : [];

  while (pending.length > 0) {
    const nodeId = pending.pop();
    if (nodeId === undefined || reachable.has(nodeId)) {
      continue;
    }
    reachable.add(nodeId);
    pending.push(...(graph.successors(nodeId) ?? []));
  }

  return graph.nodes()
    .filter((nodeId) => !reachable.has(nodeId))
    .map((nodeId) => graph.node(nodeId))
    .sort(compareSelectedResolutionNodes);
}

function createStableLoadOrder(graph: DependencyGraph): readonly string[] {
  // Graphlib owns the DAG guard. Its returned order is intentionally ignored
  // because sibling ordering reflects graph insertion order rather than policy.
  const graphlibOrder = alg.topsort(graph);
  if (graphlibOrder.length !== graph.nodeCount()) {
    throw new Error('Graphlib returned an incomplete topological order');
  }

  const remainingPredecessors = new Map(
    graph.nodes().map((nodeId) => [nodeId, graph.predecessors(nodeId)?.length ?? 0]),
  );
  const ready = graph.nodes()
    .filter((nodeId) => remainingPredecessors.get(nodeId) === 0)
    .sort((left, right) => compareSelectedResolutionNodes(graph.node(left), graph.node(right)));
  const loadOrder: string[] = [];

  while (ready.length > 0) {
    const nodeId = ready.shift();
    if (nodeId === undefined) {
      break;
    }
    loadOrder.push(nodeId);

    for (const dependentId of graph.successors(nodeId) ?? []) {
      const remaining = (remainingPredecessors.get(dependentId) ?? 0) - 1;
      remainingPredecessors.set(dependentId, remaining);
      if (remaining === 0) {
        ready.push(dependentId);
      }
    }

    // Re-sort after every node: processing a prerequisite may make a
    // higher-priority CardComponent ready ahead of an already-ready package.
    ready.sort((left, right) => (
      compareSelectedResolutionNodes(graph.node(left), graph.node(right))
    ));
  }

  if (loadOrder.length !== graph.nodeCount()) {
    throw new Error('Stable topological scheduler returned an incomplete load order');
  }
  return loadOrder;
}

/**
 * Analyze one completed exact-version selection. Version search and conflict
 * matching happen before this boundary; this function owns only the final
 * dependency graph, its closure diagnostics, and canonical load order.
 */
export function analyzeSelectedDependencyGraph(
  nodes: readonly SelectedResolutionNode[],
  coreId = CORE_COMPONENT_ID,
): SelectedDependencyGraphAnalysis {
  const { graph, declarations, missingDependencies } = createDependencyGraph(nodes);
  const cycles = findCyclicComponents(graph);

  return {
    declarations,
    missingDependencies,
    cycles,
    unreachableFromCore: findUnreachableNodes(graph, coreId),
    loadOrder: cycles.length === 0 ? createStableLoadOrder(graph) : null,
  };
}

/**
 * Finds the shortest selected dependency path from a dependent to the core.
 * Equal-length paths use the same binary declaration ordering as graph
 * diagnostics, so callers never depend on object or graph insertion order.
 */
export function findSelectedDependencyPathToCore(
  nodes: readonly SelectedResolutionNode[],
  dependentId: string,
  coreId = CORE_COMPONENT_ID,
): readonly SelectedDependencyDeclaration[] | null {
  const { graph, missingDependencies } = createDependencyGraph(nodes);
  if (
    missingDependencies.length > 0
    || !graph.hasNode(dependentId)
    || !graph.hasNode(coreId)
  ) {
    return null;
  }

  const initialPath: readonly SelectedDependencyDeclaration[] = [];
  const bestPaths = new Map<string, readonly SelectedDependencyDeclaration[]>([
    [dependentId, initialPath],
  ]);
  const pending: Array<Readonly<{
    nodeId: string;
    path: readonly SelectedDependencyDeclaration[];
  }>> = [{ nodeId: dependentId, path: initialPath }];

  while (pending.length > 0) {
    pending.sort((left, right) => (
      left.path.length - right.path.length
      || compareDeclarationLists(left.path, right.path)
      || compareBinaryText(left.nodeId, right.nodeId)
    ));
    const current = pending.shift();
    if (!current) break;
    if (bestPaths.get(current.nodeId) !== current.path) continue;
    if (current.nodeId === coreId) return current.path;

    const dependencies = (graph.predecessors(current.nodeId) ?? [])
      .map((dependencyId) => ({
        dependencyId,
        declaration: graph.edge(dependencyId, current.nodeId),
      }))
      .sort((left, right) => compareDeclarations(
        left.declaration,
        right.declaration,
      ));
    for (const { dependencyId, declaration } of dependencies) {
      const nextPath = [...current.path, declaration];
      const existing = bestPaths.get(dependencyId);
      if (
        existing === undefined
        || nextPath.length < existing.length
        || (
          nextPath.length === existing.length
          && compareDeclarationLists(nextPath, existing) < 0
        )
      ) {
        bestPaths.set(dependencyId, nextPath);
        pending.push({ nodeId: dependencyId, path: nextPath });
      }
    }
  }

  return null;
}
