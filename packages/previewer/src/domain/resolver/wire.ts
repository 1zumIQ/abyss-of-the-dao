import * as z from 'zod';
import { resolverNodeIdSchema } from '@daoyuan/domain/card-manifest/node-ids';

import { REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE } from '@daoyuan/domain/registry/snapshot-limits';
import { localPreviewSolverProfile } from '@daoyuan/previewer/resolver-profile';

export const LocalPreviewSolverWireSchemaVersion = 1 as const;

const versionIdSchemaV1 = z.number().int().positive().safe()
  .max(localPreviewSolverProfile.maxVersions);
const versionIdsSchemaV1 = z.array(versionIdSchemaV1).max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE);

const solverConstraintSchemaV1 = z.strictObject({
  nodeId: resolverNodeIdSchema,
  allowedVersionIds: versionIdsSchemaV1.refine((ids) => new Set(ids).size === ids.length, {
    message: 'Allowed solver version IDs must be unique',
  }),
});

const relationKinds = ['dependencies', 'conflicts'] as const;
const solverVersionSchemaV1 = z.strictObject({
  versionId: versionIdSchemaV1,
  dependencies: z.array(solverConstraintSchemaV1)
    .max(localPreviewSolverProfile.maxRelations),
  conflicts: z.array(solverConstraintSchemaV1)
    .max(localPreviewSolverProfile.maxRelations),
});

const solverNodeSchemaV1 = z.strictObject({
  nodeId: resolverNodeIdSchema,
  versions: z.array(solverVersionSchemaV1)
    .max(localPreviewSolverProfile.maxVersions),
  preferredVersionIds: versionIdsSchemaV1,
});

export const localPreviewSolverInputSchemaV1 = z.strictObject({
  schemaVersion: z.literal(LocalPreviewSolverWireSchemaVersion),
  rootRequirements: z.array(solverConstraintSchemaV1)
    .max(localPreviewSolverProfile.maxNodes),
  nodes: z.array(solverNodeSchemaV1).max(localPreviewSolverProfile.maxNodes),
  limits: z.strictObject({
    maxSolverIterations: z.number().int().positive().safe()
      .max(localPreviewSolverProfile.maxSolverIterations),
    maxDurationMs: z.number().int().positive().safe()
      .max(localPreviewSolverProfile.maxDurationMs),
    cancelRequested: z.boolean(),
  }),
}).superRefine((input, context) => {
  const nodes = new Map<string, Set<number>>();
  let versionCount = 0;
  let relationCount = input.rootRequirements.length;
  input.nodes.forEach((node, nodeIndex) => {
    if (nodes.has(node.nodeId)) {
      context.addIssue({
        code: 'custom',
        path: ['nodes', nodeIndex, 'nodeId'],
        message: 'Solver node IDs must be unique',
      });
      return;
    }
    const versions = new Set<number>();
    node.versions.forEach((version, versionIndex) => {
      if (versions.has(version.versionId)) {
        context.addIssue({
          code: 'custom',
          path: ['nodes', nodeIndex, 'versions', versionIndex, 'versionId'],
          message: 'Solver version IDs must be unique per node',
        });
      }
      versions.add(version.versionId);
      relationCount += version.dependencies.length + version.conflicts.length;
      for (const kind of relationKinds) {
        const targets = new Set<string>();
        version[kind].forEach((constraint, constraintIndex) => {
          if (constraint.nodeId === node.nodeId || targets.has(constraint.nodeId)) {
            context.addIssue({
              code: 'custom',
              path: ['nodes', nodeIndex, 'versions', versionIndex, kind, constraintIndex],
              message: 'Solver relations must have unique non-self targets',
            });
          }
          targets.add(constraint.nodeId);
        });
      }
    });
    versionCount += versions.size;
    nodes.set(node.nodeId, versions);
    if (
      node.preferredVersionIds.length !== versions.size
      || new Set(node.preferredVersionIds).size !== versions.size
      || node.preferredVersionIds.some((versionId) => !versions.has(versionId))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['nodes', nodeIndex, 'preferredVersionIds'],
        message: 'Solver preferences must contain every candidate exactly once',
      });
    }
  });

  if (versionCount > localPreviewSolverProfile.maxVersions) {
    context.addIssue({ code: 'custom', path: ['nodes'], message: 'Too many solver versions' });
  }
  if (relationCount > localPreviewSolverProfile.maxRelations) {
    context.addIssue({ code: 'custom', path: ['nodes'], message: 'Too many solver relations' });
  }

  const validateConstraint = (
    constraint: z.infer<typeof solverConstraintSchemaV1>,
    path: PropertyKey[],
  ) => {
    const versions = nodes.get(constraint.nodeId);
    if (!versions) {
      context.addIssue({ code: 'custom', path, message: 'Unknown solver relation target' });
      return;
    }
    if (constraint.allowedVersionIds.some((versionId) => !versions.has(versionId))) {
      context.addIssue({
        code: 'custom',
        path: [...path, 'allowedVersionIds'],
        message: 'Solver relation references an unknown version',
      });
    }
  };
  const rootTargets = new Set<string>();
  input.rootRequirements.forEach((constraint, index) => {
    if (rootTargets.has(constraint.nodeId)) {
      context.addIssue({
        code: 'custom',
        path: ['rootRequirements', index, 'nodeId'],
        message: 'Root requirements must have unique targets',
      });
    }
    rootTargets.add(constraint.nodeId);
    validateConstraint(constraint, ['rootRequirements', index]);
  });
  input.nodes.forEach((node, nodeIndex) => {
    node.versions.forEach((version, versionIndex) => {
      for (const kind of relationKinds) {
        version[kind].forEach((constraint, constraintIndex) => validateConstraint(
          constraint,
          ['nodes', nodeIndex, 'versions', versionIndex, kind, constraintIndex],
        ));
      }
    });
  });
});

const metricSchema = z.number().int().nonnegative().safe();
const solverMetricsSchemaV1 = z.strictObject({
  solverIterations: metricSchema,
  decisions: metricSchema,
  dependencyLookups: metricSchema,
  prioritizations: metricSchema,
  maxConflictCount: metricSchema,
  elapsedMs: metricSchema,
});

const nodeReason = {
  nodeId: resolverNodeIdSchema,
  allowedVersionIds: versionIdsSchemaV1,
};
const solverReasonSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('presence'),
    ...nodeReason,
  }),
  z.strictObject({
    kind: z.literal('dependency'),
    sourceNodeId: resolverNodeIdSchema,
    sourceVersionIds: versionIdsSchemaV1,
    targetNodeId: resolverNodeIdSchema,
    allowedVersionIds: versionIdsSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('conflict'),
    sourceNodeId: resolverNodeIdSchema,
    sourceVersionId: versionIdSchemaV1,
    targetNodeId: resolverNodeIdSchema,
    targetVersionIds: versionIdsSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('no-versions'),
    ...nodeReason,
  }),
]);

const localPreviewSolverOutputSchemaV1 = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('resolved'),
    schemaVersion: z.literal(LocalPreviewSolverWireSchemaVersion),
    selections: z.array(z.strictObject({
      nodeId: resolverNodeIdSchema,
      versionId: versionIdSchemaV1,
    })).max(localPreviewSolverProfile.maxNodes),
    metrics: solverMetricsSchemaV1,
  }),
  z.strictObject({
    status: z.literal('unsatisfiable'),
    schemaVersion: z.literal(LocalPreviewSolverWireSchemaVersion),
    reasons: z.array(solverReasonSchemaV1)
      .min(1)
      .max(localPreviewSolverProfile.maxReasons),
    metrics: solverMetricsSchemaV1,
  }),
  z.strictObject({
    status: z.literal('incomplete'),
    schemaVersion: z.literal(LocalPreviewSolverWireSchemaVersion),
    reason: z.enum(['cancelled', 'deadline-exceeded', 'resource-exhausted']),
    metrics: solverMetricsSchemaV1,
  }),
  z.strictObject({
    status: z.literal('rejected'),
    schemaVersion: z.literal(LocalPreviewSolverWireSchemaVersion),
    reason: z.enum(['invalid-input', 'unsupported-schema']),
  }),
]);

export type LocalPreviewSolverInputV1 = z.infer<typeof localPreviewSolverInputSchemaV1>;
export type LocalPreviewSolverOutputV1 = z.infer<typeof localPreviewSolverOutputSchemaV1>;
export type LocalPreviewSolverReasonV1 = z.infer<typeof solverReasonSchemaV1>;
export type LocalPreviewSolverMetricsV1 = z.infer<typeof solverMetricsSchemaV1>;

export function decodeLocalPreviewSolverOutputV1(input: unknown): LocalPreviewSolverOutputV1 {
  return localPreviewSolverOutputSchemaV1.parse(input);
}
