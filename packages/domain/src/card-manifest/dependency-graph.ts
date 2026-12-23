import { Graph, alg } from '@dagrejs/graphlib';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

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
  const [component] = alg.findCycles(graph)
    .map((ids) => ids.sort())
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right));
  if (!component) return null;

  // Every vertex of a cyclic SCC has a successor in that SCC. Following
  // actual edges until the first repeat yields a simple closed path.
  const members = new Set(component);
  const positions = new Map<string, number>();
  const path: string[] = [];
  let node = component[0];
  while (!positions.has(node)) {
    positions.set(node, path.length);
    path.push(node);
    node = graph.successors(node)!.sort().find((id) => members.has(id))!;
  }
  return [...path.slice(positions.get(node)), node];
}

export function hasDependencyPath(
  graph: Graph,
  sourceNodeId: string,
  targetNodeId: string,
): boolean {
  return alg.preorder(graph, sourceNodeId).includes(targetNodeId);
}
