import { z } from 'zod';

import { resolutionNodeIdSchemaV1 } from '@/modules/resolution/domain';

export const LocalPreviewSolverWireSchemaVersion = 1 as const;
export const LOCAL_PREVIEW_SOLVER_MAX_NODES_V1 = 10_128;
export const LOCAL_PREVIEW_SOLVER_MAX_VERSIONS_V1 = 10_128;
export const LOCAL_PREVIEW_SOLVER_MAX_RELATIONS_V1 = 100_000;
export const LOCAL_PREVIEW_SOLVER_MAX_REASONS_V1 = 4_096;
export const LOCAL_PREVIEW_SOLVER_MAX_ITERATIONS_V1 = 10_000_000;
export const LOCAL_PREVIEW_SOLVER_MAX_DURATION_MS_V1 = 60_000;

const versionIdSchemaV1 = z.number().int().positive().safe()
  .max(LOCAL_PREVIEW_SOLVER_MAX_VERSIONS_V1);
const versionIdsSchemaV1 = z.array(versionIdSchemaV1).max(256);

const solverConstraintSchemaV1 = z.strictObject({
  nodeId: resolutionNodeIdSchemaV1,
  allowedVersionIds: versionIdsSchemaV1,
});

const solverVersionSchemaV1 = z.strictObject({
  versionId: versionIdSchemaV1,
  dependencies: z.array(solverConstraintSchemaV1)
    .max(LOCAL_PREVIEW_SOLVER_MAX_RELATIONS_V1),
  conflicts: z.array(solverConstraintSchemaV1)
    .max(LOCAL_PREVIEW_SOLVER_MAX_RELATIONS_V1),
});

const solverNodeSchemaV1 = z.strictObject({
  nodeId: resolutionNodeIdSchemaV1,
  versions: z.array(solverVersionSchemaV1)
    .max(LOCAL_PREVIEW_SOLVER_MAX_VERSIONS_V1),
  preferredVersionIds: versionIdsSchemaV1,
});

export const localPreviewSolverInputSchemaV1 = z.strictObject({
  schemaVersion: z.literal(LocalPreviewSolverWireSchemaVersion),
  rootRequirements: z.array(solverConstraintSchemaV1)
    .max(LOCAL_PREVIEW_SOLVER_MAX_NODES_V1),
  nodes: z.array(solverNodeSchemaV1).max(LOCAL_PREVIEW_SOLVER_MAX_NODES_V1),
  limits: z.strictObject({
    maxSolverIterations: z.number().int().positive().safe()
      .max(LOCAL_PREVIEW_SOLVER_MAX_ITERATIONS_V1),
    maxDurationMs: z.number().int().positive().safe()
      .max(LOCAL_PREVIEW_SOLVER_MAX_DURATION_MS_V1),
    cancelRequested: z.boolean(),
  }),
}).superRefine((input, context) => {
  const nodes = new Map<string, Map<number, true>>();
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
    const versions = new Map<number, true>();
    node.versions.forEach((version, versionIndex) => {
      if (versions.has(version.versionId)) {
        context.addIssue({
          code: 'custom',
          path: ['nodes', nodeIndex, 'versions', versionIndex, 'versionId'],
          message: 'Solver version IDs must be unique per node',
        });
      }
      versions.set(version.versionId, true);
      relationCount += version.dependencies.length + version.conflicts.length;
      for (const [kind, constraints] of [
        ['dependencies', version.dependencies],
        ['conflicts', version.conflicts],
      ] as const) {
        const targets = new Set<string>();
        constraints.forEach((constraint, constraintIndex) => {
          if (constraint.nodeId === node.nodeId || targets.has(constraint.nodeId)) {
            context.addIssue({
              code: 'custom',
              path: ['nodes', nodeIndex, 'versions', versionIndex, kind, constraintIndex],
              message: 'Solver relations must have unique non-self targets',
            });
          }
          targets.add(constraint.nodeId);
          if (new Set(constraint.allowedVersionIds).size
            !== constraint.allowedVersionIds.length) {
            context.addIssue({
              code: 'custom',
              path: [
                'nodes', nodeIndex, 'versions', versionIndex, kind,
                constraintIndex, 'allowedVersionIds',
              ],
              message: 'Allowed solver version IDs must be unique',
            });
          }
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

  if (versionCount > LOCAL_PREVIEW_SOLVER_MAX_VERSIONS_V1) {
    context.addIssue({ code: 'custom', path: ['nodes'], message: 'Too many solver versions' });
  }
  if (relationCount > LOCAL_PREVIEW_SOLVER_MAX_RELATIONS_V1) {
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
      for (const [kind, constraints] of [
        ['dependencies', version.dependencies],
        ['conflicts', version.conflicts],
      ] as const) {
        constraints.forEach((constraint, constraintIndex) => validateConstraint(
          constraint,
          ['nodes', nodeIndex, 'versions', versionIndex, kind, constraintIndex],
        ));
      }
    });
  });
});

const solverMetricsSchemaV1 = z.strictObject({
  solverIterations: z.number().int().nonnegative().safe(),
  decisions: z.number().int().nonnegative().safe(),
  dependencyLookups: z.number().int().nonnegative().safe(),
  prioritizations: z.number().int().nonnegative().safe(),
  maxConflictCount: z.number().int().nonnegative().safe(),
  elapsedMs: z.number().int().nonnegative().safe(),
});

const solverReasonSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('presence'),
    nodeId: resolutionNodeIdSchemaV1,
    allowedVersionIds: versionIdsSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('dependency'),
    sourceNodeId: resolutionNodeIdSchemaV1,
    sourceVersionIds: versionIdsSchemaV1,
    targetNodeId: resolutionNodeIdSchemaV1,
    allowedVersionIds: versionIdsSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('conflict'),
    sourceNodeId: resolutionNodeIdSchemaV1,
    sourceVersionId: versionIdSchemaV1,
    targetNodeId: resolutionNodeIdSchemaV1,
    targetVersionIds: versionIdsSchemaV1,
  }),
  z.strictObject({
    kind: z.literal('no-versions'),
    nodeId: resolutionNodeIdSchemaV1,
    allowedVersionIds: versionIdsSchemaV1,
  }),
]);

export const localPreviewSolverOutputSchemaV1 = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('resolved'),
    schemaVersion: z.literal(LocalPreviewSolverWireSchemaVersion),
    selections: z.array(z.strictObject({
      nodeId: resolutionNodeIdSchemaV1,
      versionId: versionIdSchemaV1,
    })).max(LOCAL_PREVIEW_SOLVER_MAX_NODES_V1),
    metrics: solverMetricsSchemaV1,
  }),
  z.strictObject({
    status: z.literal('unsatisfiable'),
    schemaVersion: z.literal(LocalPreviewSolverWireSchemaVersion),
    reasons: z.array(solverReasonSchemaV1).max(LOCAL_PREVIEW_SOLVER_MAX_REASONS_V1),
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

/** V1 is the first solver-wire lineage, so migration is intentionally identity-only. */
export function migrateLocalPreviewSolverOutputV1ToCurrent(
  input: LocalPreviewSolverOutputV1,
): LocalPreviewSolverOutputV1 {
  return localPreviewSolverOutputSchemaV1.parse(input);
}
