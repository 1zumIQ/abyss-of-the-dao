import { z } from 'zod';

import {
  DAOYUAN_CORE_COMPONENT_ID,
  cardManifestDataSchemaV1,
  externalResolverNodeIdSchema,
  resolverRelationMapSchemaV1,
  type CardManifestDataV1,
} from './contracts';
import {
  createKnownDependencyGraph,
  findDependencyCycle,
  hasDependencyPath,
  type DependencyGraphNode,
} from './dependency-graph';

const externalResolverNodeBaseSchemaV1 = z.strictObject({
  id: externalResolverNodeIdSchema,
  dependencies: resolverRelationMapSchemaV1,
  conflicts: resolverRelationMapSchemaV1,
});

export const cardManifestExternalNodeSchemaV1 = externalResolverNodeBaseSchemaV1
  .superRefine((node, context) => {
    for (const dependencyId of Object.keys(node.dependencies)) {
      if (dependencyId === node.id) {
        context.addIssue({
          code: 'custom',
          path: ['dependencies', dependencyId],
          message: 'An external resolver node cannot depend on itself',
        });
      }
      if (Object.hasOwn(node.conflicts, dependencyId)) {
        context.addIssue({
          code: 'custom',
          path: ['conflicts', dependencyId],
          message: 'A node cannot be both a dependency and a conflict',
        });
      }
    }

    if (Object.hasOwn(node.conflicts, node.id)) {
      context.addIssue({
        code: 'custom',
        path: ['conflicts', node.id],
        message: 'An external resolver node cannot conflict with itself',
      });
    }
  });

export const cardManifestExternalNodeInventorySchemaV1 = z.array(
  cardManifestExternalNodeSchemaV1,
).superRefine((nodes, context) => {
  const seen = new Set<string>();
  nodes.forEach((node, index) => {
    if (seen.has(node.id)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'id'],
        message: `Duplicate external resolver node: ${node.id}`,
      });
      return;
    }
    seen.add(node.id);
  });
});

export class CardManifestCatalogIntegrityError extends Error {
  readonly code = 'INVALID_CARD_MANIFEST_CATALOG' as const;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CardManifestCatalogIntegrityError';
  }
}

export type CardManifestExternalNodeV1 = z.infer<
  typeof cardManifestExternalNodeSchemaV1
>;

type CatalogNode = DependencyGraphNode & Readonly<{
  conflicts: Readonly<Record<string, string>>;
}>;

function parseManifest(manifestInput: unknown): CardManifestDataV1 {
  const parsed = cardManifestDataSchemaV1.safeParse(manifestInput);
  if (parsed.success) return parsed.data;
  throw new CardManifestCatalogIntegrityError(
    'CardManifest is structurally invalid',
    { cause: parsed.error },
  );
}

function parseExternalNodes(
  externalNodeInventoryInput: unknown,
): readonly CardManifestExternalNodeV1[] {
  const parsed = cardManifestExternalNodeInventorySchemaV1.safeParse(
    externalNodeInventoryInput,
  );
  if (parsed.success) return parsed.data;
  throw new CardManifestCatalogIntegrityError(
    'External resolver node inventory is invalid',
    { cause: parsed.error },
  );
}

/**
 * Validates a complete, frozen resolver-node catalog for one CardManifest.
 *
 * The manifest schema deliberately cannot prove package edges because package
 * releases live outside the manifest. Callers must provide the exact external
 * DLC/MOD release nodes used by the frozen catalog; an omitted inventory is an
 * empty inventory and therefore fails closed when the manifest has package
 * relations.
 */
export function validateCardManifestCatalogIntegrity(
  manifestInput: unknown,
  externalNodeInventoryInput: unknown = [],
): CardManifestDataV1 {
  const manifest = parseManifest(manifestInput);
  const externalNodes = parseExternalNodes(externalNodeInventoryInput);
  const nodes: readonly CatalogNode[] = [
    ...manifest.components,
    ...externalNodes,
  ];
  const knownNodeIds = new Set(nodes.map((node) => node.id));

  for (const node of nodes) {
    for (const dependencyId of Object.keys(node.dependencies)) {
      if (!knownNodeIds.has(dependencyId)) {
        throw new CardManifestCatalogIntegrityError(
          `Unknown dependency target ${dependencyId} declared by ${node.id}`,
        );
      }
    }
    for (const conflictId of Object.keys(node.conflicts)) {
      if (!knownNodeIds.has(conflictId)) {
        throw new CardManifestCatalogIntegrityError(
          `Unknown conflict target ${conflictId} declared by ${node.id}`,
        );
      }
    }
  }

  const dependencyGraph = createKnownDependencyGraph(nodes);
  const cycle = findDependencyCycle(dependencyGraph);
  if (cycle) {
    throw new CardManifestCatalogIntegrityError(
      `Resolver dependency cycle: ${cycle.join(' -> ')}`,
    );
  }

  for (const component of manifest.components) {
    if (component.id === DAOYUAN_CORE_COMPONENT_ID) continue;
    if (!hasDependencyPath(
      dependencyGraph,
      component.id,
      DAOYUAN_CORE_COMPONENT_ID,
    )) {
      throw new CardManifestCatalogIntegrityError(
        `CardComponent ${component.id} does not reach ${DAOYUAN_CORE_COMPONENT_ID}`,
      );
    }
  }

  return manifest;
}
