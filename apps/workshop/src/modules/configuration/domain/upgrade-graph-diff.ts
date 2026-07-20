import {
  cardComponentIdSchemaV1,
  compareBinaryText,
  packageIdSchemaV1,
  type ResolvedResponseDataV1,
  type SelectedNodeRefV1,
  type TrustedCatalogSnapshotDataV1,
} from '@/modules/resolution/domain';

import {
  configurationUpgradeGraphDiffSchemaV1,
  type ConfigurationUpgradeGraphDiffV1,
  type ConfigurationUpgradeGraphRelationV1,
} from './contracts';
import { WorkshopConfigurationError } from './errors';

type RelationMap = Readonly<Record<string, string>>;
type ExactNodeRelations = Readonly<{
  dependencies: RelationMap;
  conflicts: RelationMap;
}>;

function invalidGraph(cause?: unknown): WorkshopConfigurationError {
  return new WorkshopConfigurationError(
    'CONFIGURATION_DATA_INVALID',
    'The exact Workshop configuration graph is unavailable',
    [],
    cause === undefined ? undefined : { cause },
  );
}

function nodeRef(id: string): SelectedNodeRefV1 {
  return cardComponentIdSchemaV1.safeParse(id).success
    ? { kind: 'component', id: cardComponentIdSchemaV1.parse(id) }
    : { kind: 'package', id: packageIdSchemaV1.parse(id) };
}

function relationKey(relation: ConfigurationUpgradeGraphRelationV1): string {
  return [
    relation.declaredBy.kind,
    relation.declaredBy.id,
    relation.target.kind,
    relation.target.id,
    relation.range,
  ].join('\u0000');
}

function compareRelations(
  left: ConfigurationUpgradeGraphRelationV1,
  right: ConfigurationUpgradeGraphRelationV1,
): number {
  return compareBinaryText(relationKey(left), relationKey(right));
}

function exactNodeRelations(
  closure: ResolvedResponseDataV1,
  catalog: TrustedCatalogSnapshotDataV1,
): ReadonlyMap<string, ExactNodeRelations> {
  const manifest = catalog.cardManifests.find((candidate) => (
    candidate.coreVersion === closure.core.version
    && candidate.cardManifestHash === closure.core.cardManifestHash
  ));
  if (!manifest) throw invalidGraph();

  const componentDefinitions = new Map(
    manifest.components.map((component) => [component.id, component] as const),
  );
  const resolvedComponents = new Map(
    closure.components.map((component) => [component.id, component] as const),
  );
  const resolvedPackages = new Map(
    closure.packages.map((workshopPackage) => [workshopPackage.id, workshopPackage] as const),
  );
  const catalogPackages = new Map(
    catalog.packages.map((workshopPackage) => [workshopPackage.id, workshopPackage] as const),
  );
  const relations = new Map<string, ExactNodeRelations>();
  const selectedNodeKeys = [
    ...closure.components
      .filter(({ enabled }) => enabled)
      .map(({ id }) => `component:${id}`),
    ...closure.packages.map(({ id }) => `package:${id}`),
  ];
  const loadOrderKeys = closure.loadOrder.map(({ kind, id }) => `${kind}:${id}`);
  const loadOrderKeySet = new Set(loadOrderKeys);
  if (
    selectedNodeKeys.length !== loadOrderKeys.length
    || selectedNodeKeys.some((key) => !loadOrderKeySet.has(key))
  ) throw invalidGraph();

  for (const node of closure.loadOrder) {
    if (node.kind === 'component') {
      const resolved = resolvedComponents.get(node.id);
      const definition = componentDefinitions.get(node.id);
      if (!resolved?.enabled || !definition) throw invalidGraph();
      relations.set(node.id, {
        dependencies: definition.dependencies,
        conflicts: definition.conflicts,
      });
      continue;
    }

    const selected = resolvedPackages.get(node.id);
    const catalogPackage = catalogPackages.get(node.id);
    const release = catalogPackage?.releases.find((candidate) => (
      selected !== undefined
      && candidate.version === selected.version
      && candidate.artifactSha256 === selected.artifactSha256
    ));
    if (!selected || !release) throw invalidGraph();
    relations.set(node.id, {
      dependencies: release.dependencies,
      conflicts: release.conflicts,
    });
  }

  if (relations.size !== closure.loadOrder.length) throw invalidGraph();
  return relations;
}

function projectClosureRelations(
  closure: ResolvedResponseDataV1,
  catalog: TrustedCatalogSnapshotDataV1,
): Readonly<{
  dependencies: readonly ConfigurationUpgradeGraphRelationV1[];
  conflicts: readonly ConfigurationUpgradeGraphRelationV1[];
}> {
  const definitions = exactNodeRelations(closure, catalog);
  const dependencies: ConfigurationUpgradeGraphRelationV1[] = [];
  const conflicts: ConfigurationUpgradeGraphRelationV1[] = [];
  for (const declaredBy of closure.loadOrder) {
    const relations = definitions.get(declaredBy.id);
    if (!relations) throw invalidGraph();
    for (const [targetId, range] of Object.entries(relations.dependencies)) {
      dependencies.push({ declaredBy, target: nodeRef(targetId), range });
    }
    for (const [targetId, range] of Object.entries(relations.conflicts)) {
      conflicts.push({ declaredBy, target: nodeRef(targetId), range });
    }
  }
  return Object.freeze({
    dependencies: dependencies.sort(compareRelations),
    conflicts: conflicts.sort(compareRelations),
  });
}

function relationDiff(
  before: readonly ConfigurationUpgradeGraphRelationV1[],
  after: readonly ConfigurationUpgradeGraphRelationV1[],
) {
  const beforeKeys = new Set(before.map(relationKey));
  const afterKeys = new Set(after.map(relationKey));
  return Object.freeze({
    added: after.filter((relation) => !beforeKeys.has(relationKey(relation))),
    removed: before.filter((relation) => !afterKeys.has(relationKey(relation))),
  });
}

function sameLoadOrder(
  before: readonly SelectedNodeRefV1[],
  after: readonly SelectedNodeRefV1[],
): boolean {
  return before.length === after.length && before.every((node, index) => {
    const next = after[index];
    return next?.kind === node.kind && next.id === node.id;
  });
}

/**
 * Projects the reviewable graph change from two exact resolver closures.
 * Catalog declarations are selected by immutable release identity; the browser
 * receives this projection and never re-solves or reconstructs the graph.
 */
export function createConfigurationUpgradeGraphDiff(
  before: ResolvedResponseDataV1,
  after: ResolvedResponseDataV1,
  catalog: TrustedCatalogSnapshotDataV1,
): ConfigurationUpgradeGraphDiffV1 {
  try {
    const beforeRelations = projectClosureRelations(before, catalog);
    const afterRelations = projectClosureRelations(after, catalog);

    return configurationUpgradeGraphDiffSchemaV1.parse({
      loadOrder: {
        before: before.loadOrder,
        after: after.loadOrder,
        changed: !sameLoadOrder(before.loadOrder, after.loadOrder),
      },
      dependencies: relationDiff(
        beforeRelations.dependencies,
        afterRelations.dependencies,
      ),
      conflicts: relationDiff(beforeRelations.conflicts, afterRelations.conflicts),
    });
  } catch (error) {
    if (error instanceof WorkshopConfigurationError) throw error;
    throw invalidGraph(error);
  }
}
