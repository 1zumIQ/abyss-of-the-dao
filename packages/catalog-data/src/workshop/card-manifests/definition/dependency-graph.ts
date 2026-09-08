import { Graph, alg } from '@dagrejs/graphlib';

export type DependencyGraphNode = Readonly<{
  id: string;
  dependencies: Readonly<Record<string, string>>;
}>;

export function createKnownDependencyGraph(
  nodes: readonly DependencyGraphNode[],
): Graph {
  const graph = new Graph({ directed: true });
  for (const node of nodes) graph.setNode(node.id);
  for (const node of nodes) {
    for (const dependencyId of Object.keys(node.dependencies)) {
      if (graph.hasNode(dependencyId)) graph.setEdge(node.id, dependencyId);
    }
  }
  return graph;
}

export function findDependencyCycle(graph: Graph): readonly string[] | null {
  const [cycle] = alg.findCycles(graph);
  return cycle ? [...cycle, ...cycle.slice(0, 1)] : null;
}

export function hasDependencyPath(
  graph: Graph,
  sourceNodeId: string,
  targetNodeId: string,
): boolean {
  return alg.preorder(graph, sourceNodeId).includes(targetNodeId);
}
