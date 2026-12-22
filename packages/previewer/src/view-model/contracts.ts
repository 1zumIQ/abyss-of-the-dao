import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import { workshopEntryKey } from '@daoyuan/content/workshop-identity';
import { z } from 'zod';
import { CARD_SOURCE_TYPES } from '@daoyuan/domain/card-manifest';
import { packageTypeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';

import { workshopTavernInstallationOwnershipSchemaV1, localPreviewRuntimeStatuses, localPreviewActualDiagnosticCodes, localPreviewOwnershipReasonsV1 } from '@daoyuan/previewer/domain/actual-state';
import {
  localPreviewCheckDiagnosticCodes,
  localPreviewNoVerdictReasons,
  localPreviewVerdicts,
  localPreviewVerdictDiagnosticEffectV1,
} from '@daoyuan/previewer/domain/verdict';
import {
  localPreviewClosureBudgetNamesV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { characterPoolIssueReasons } from '@daoyuan/previewer/domain/replacements';
import { activePackageIntentSchema, previewVersionSchema as versionSchema } from '@daoyuan/previewer/domain/package-intent';
import { localPreviewResolutionDiagnosticCodes, packageAvailabilitySchema, packageProvenanceSchema } from '@daoyuan/previewer/domain/proposal';
import {
  workshopTavernApplyPlanFailureReasonsV1,
  workshopTavernApplyEvidenceEntryKindsV1,
  workshopTavernApplyUnavailableInputsV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';

import { availablePackageUpdateVersion } from './package-update';
import {
  LOCAL_PREVIEW_DIRECTORY_ROW_LIMIT,
  LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS,
  LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1,
  localPreviewDiagnosticDetailValueMaxLengthV1,
  localPreviewResolutionExplanationFactMaxLengthV1,
  localPreviewResolutionExplanationListLimitV1,
  localPreviewResolutionExplanationNameMaxLengthV1,
  localPreviewReportableProfileNamesV1,
  localPreviewViewModelProfileV1,
} from './profile';
import { localPreviewNodeLabelSchema, localPreviewViewModelNodeLabelSchemaV1 } from './shared';

const VIEW_MODEL_ID_MAX_LENGTH = 1_536;
const VIEW_MODEL_OWNER_ID_MAX_LENGTH = 512;
const VIEW_MODEL_STATUS_LABELS_MAX = 12;

const viewModelIdSchema = z.string().min(1).max(VIEW_MODEL_ID_MAX_LENGTH);
const ownerIdSchema = z.string().min(1).max(VIEW_MODEL_OWNER_ID_MAX_LENGTH);
const safeCountSchema = z.number().int().nonnegative().safe();
const optionalBooleanSchema = z.boolean().nullable();
const relationRangeSchema = z.string().min(1).max(512);

function boundedArray<ItemSchema extends z.ZodType>(
  itemSchema: ItemSchema,
  maximum: number,
  label: string,
) {
  return z.unknown().superRefine((value, context) => {
    if (Array.isArray(value) && value.length > maximum) {
      context.addIssue({
        code: 'custom',
        message: `${label} cannot exceed ${maximum} items`,
      });
    }
  }).pipe(z.array(itemSchema).max(maximum));
}

function addUniqueTextIssues(
  values: readonly string[],
  context: z.RefinementCtx,
  path: PropertyKey[],
  message: string,
): void {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value)) {
      context.addIssue({ code: 'custom', path: [...path, index], message });
    }
    seen.add(value);
  });
}

function addMatchingFieldIssues(
  context: z.RefinementCtx,
  path: readonly PropertyKey[],
  fields: readonly (readonly [PropertyKey, unknown, unknown])[],
  message: string,
): void {
  fields.forEach(([field, left, right]) => {
    if (!Object.is(left, right)) {
      context.addIssue({
        code: 'custom',
        path: [...path, field],
        message,
      });
    }
  });
}

const verdictDiagnosticCodeSchema = z.union([
  z.enum(localPreviewActualDiagnosticCodes),
  z.enum(localPreviewResolutionDiagnosticCodes),
  z.enum(localPreviewCheckDiagnosticCodes),
]);

const diagnosticCodesSchema = boundedArray(
  verdictDiagnosticCodeSchema,
  localPreviewViewModelProfileV1.diagnostics,
  'Diagnostic codes',
).superRefine((codes, context) => {
  addUniqueTextIssues(codes, context, [], 'Diagnostic codes must be unique');
});

const localPreviewVerdictViewModelSchemaV1 = z.discriminatedUnion(
  'status',
  [
    z.object({
      status: z.literal('no-verdict'),
      verdict: z.null(),
      reason: z.enum(localPreviewNoVerdictReasons),
      diagnosticCodes: diagnosticCodesSchema,
    }),
    z.object({
      status: z.literal('verdict'),
      verdict: z.enum(localPreviewVerdicts),
      reason: z.null(),
      diagnosticCodes: diagnosticCodesSchema,
    }),
  ],
);

/**
 * Locale-free ids for the status labels a node can carry; the UI owns the
 * wording. `update-available` pairs with `availableUpdateVersion`.
 */
export const localPreviewGraphNodeStatusLabelsV1 = [
  'runtime-enabled',
  'runtime-mixed',
  'runtime-disabled',
  'runtime-unknown',
  'will-uninstall',
  'installation-prepared',
  'installed',
  'will-change-version',
  'adjusted',
  'version-locked',
  'conflicting',
  'action-required',
  'warning-entry',
  'warning-relation',
  'warning-content',
  'warning-environment',
  'warning-coverage',
  'warning-version',
  'warning-unconfirmed',
  'update-available',
] as const;

/** Locale-free ids for the status labels a relation edge can carry. */
export const localPreviewGraphEdgeStatusLabelsV1 = [
  'dependency-added',
  'conflict-added',
  'dependency-removed',
  'conflict-removed',
  'relation-changed',
  'core-unverified',
  'dependency-cycle',
  'conflicting',
  'action-required',
  'relation-unconfirmed',
  'dependency',
  'conflict',
] as const;

const graphNodeStatusTokenSchema = z.enum([
  'actual',
  'proposed',
  'added',
  'removed',
  'changed',
  'conflict',
  'blocked',
]);
const graphNodeChangeSchema = z.enum([
  'preserved',
  'added',
  'removed',
  'version-changed',
  'settings-changed',
]);
const graphAttentionSchema = z.enum(['none', 'warning', 'blocked', 'conflict']);
const graphSidePresenceSchema = z.enum(['absent', 'installed', 'unverified']);
export const runtimeStatusSchema = z.enum(localPreviewRuntimeStatuses);
const relationSatisfactionSchema = z.enum([
  'absent',
  'satisfied',
  'unsatisfied',
  'conflicting',
  'unverified',
]);
const graphEdgeChangeSchema = z.enum(['preserved', 'added', 'removed', 'changed']);
export const nodeKindSchema = z.enum(['core', 'package']);
const relationTargetKindSchema = z.enum(['core', 'package', 'component']);

export type LocalPreviewGraphNodeViewModelV1 = LocalPreviewGraphViewModelV1['nodes'][number];

export function canChangeNodeMembership(
  node: Pick<LocalPreviewGraphNodeViewModelV1, 'kind' | 'provenance' | 'hardExcluded'>,
  membership: LocalPreviewGraphNodeViewModelV1['membership'],
): boolean {
  return node.kind === 'package' && membership.proposed && !node.hardExcluded
    && (membership.actual || node.provenance === 'user');
}

const graphNodeSchema = z.object({
  nodeId: viewModelIdSchema,
  kind: nodeKindSchema,
  ownerId: ownerIdSchema,
  packageType: packageTypeSchemaV1.nullable(),
  label: localPreviewViewModelNodeLabelSchemaV1,
  // The Registry publishes this for MODs only. Historical projections can omit it.
  publisherName: z.string().min(1).max(256).nullable().default(null),
  required: z.boolean(),
  canChangeMembership: z.boolean(),
  membership: z.object({ actual: z.boolean(), proposed: z.boolean() }),
  versions: z.object({
    actual: versionSchema.nullable(),
    proposed: versionSchema.nullable(),
  }),
  availableUpdateVersion: versionSchema.nullable().default(null),
  runtimeStatus: z.object({
    actual: runtimeStatusSchema.nullable(),
    proposed: runtimeStatusSchema.nullable(),
  }),
  availability: z.object({
    actual: packageAvailabilitySchema.nullable(),
    proposed: packageAvailabilitySchema.nullable(),
  }),
  change: graphNodeChangeSchema,
  changedEntryCount: safeCountSchema,
  hardPinned: z.boolean(),
  hardExcluded: z.boolean(),
  provenance: packageProvenanceSchema.nullable(),
  attention: graphAttentionSchema,
  blocked: z.boolean(),
  diagnosticCodes: diagnosticCodesSchema,
  statusTokens: boundedArray(graphNodeStatusTokenSchema, 8, 'Node status tokens')
    .superRefine((tokens, context) => {
      addUniqueTextIssues(tokens, context, [], 'Node status tokens must be unique');
    }),
  statusLabels: boundedArray(
    z.enum(localPreviewGraphNodeStatusLabelsV1),
    VIEW_MODEL_STATUS_LABELS_MAX,
    'Node status labels',
  ).superRefine((labels, context) => {
    addUniqueTextIssues(labels, context, [], 'Node status labels must be unique');
  }),
}).superRefine((node, context) => {
  if (node.statusLabels.includes('update-available') !== (node.availableUpdateVersion !== null)) {
    context.addIssue({
      code: 'custom',
      path: ['statusLabels'],
      message: 'The update label must accompany exactly the available update version',
    });
  }
  if (node.availableUpdateVersion !== null && (
    node.kind !== 'package'
    || availablePackageUpdateVersion({
      actualVersion: node.versions.actual,
      proposedVersion: node.versions.proposed,
      latestAvailableVersion: node.availableUpdateVersion,
    }) === null
  )) {
    context.addIssue({
      code: 'custom',
      path: ['availableUpdateVersion'],
      message: 'Updates require a newer release of a retained installed package',
    });
  }
  if (node.nodeId !== `${node.kind}:${node.ownerId}`) {
    context.addIssue({
      code: 'custom',
      path: ['nodeId'],
      message: 'Graph node ID must match its kind and owner ID',
    });
  }
  if ((node.kind === 'core') !== (node.packageType === null)) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Only package nodes can carry a package type',
    });
  }
  if ((node.kind === 'core') !== node.required) {
    context.addIssue({
      code: 'custom',
      path: ['required'],
      message: 'Only the core is required',
    });
  }
  if (node.canChangeMembership && !canChangeNodeMembership(node, node.membership)) {
    context.addIssue({
      code: 'custom',
      path: ['canChangeMembership'],
      message: 'Package membership changes require an effective direct intent',
    });
  }
  if (!node.membership.actual && !node.membership.proposed) {
    context.addIssue({
      code: 'custom',
      path: ['membership'],
      message: 'Graph nodes must belong to at least one side',
    });
  }
  for (const side of ['actual', 'proposed'] as const) {
    if (node.membership[side] !== (node.runtimeStatus[side] !== null)) {
      context.addIssue({
        code: 'custom',
        path: ['runtimeStatus', side],
        message: 'Only present graph nodes can carry runtime status',
      });
    }
  }
});

const relationDeclarationSchema = z.object({
  declaredByNodeId: viewModelIdSchema,
  targetNodeId: viewModelIdSchema,
  range: relationRangeSchema,
  /** The card components the release declared, where the card reads them as the target. */
  declaredAs: boundedArray(ownerIdSchema, localPreviewViewModelProfileV1.graphRelationFactsPerSide, 'Declared card components').optional(),
});

const relationDeclarationsSchema = boundedArray(
  relationDeclarationSchema,
  localPreviewViewModelProfileV1.graphRelationFactsPerSide,
  'Graph relation declarations',
);

const graphEdgeSchema = z.object({
  edgeId: viewModelIdSchema,
  kind: z.enum(['dependency', 'conflict']),
  sourceNodeId: viewModelIdSchema,
  targetNodeId: viewModelIdSchema,
  declarations: z.object({
    actual: relationDeclarationsSchema,
    proposed: relationDeclarationsSchema,
  }),
  change: graphEdgeChangeSchema,
  presence: z.object({
    actual: graphSidePresenceSchema,
    proposed: graphSidePresenceSchema,
  }),
  satisfaction: z.object({
    actual: relationSatisfactionSchema,
    proposed: relationSatisfactionSchema,
  }),
  verification: z.enum(['verified', 'core-unverified']),
  attention: graphAttentionSchema,
  statusLabels: boundedArray(
    z.enum(localPreviewGraphEdgeStatusLabelsV1),
    VIEW_MODEL_STATUS_LABELS_MAX,
    'Edge status labels',
  ),
});

const graphUnresolvedRelationSchema = z.object({
  relationId: viewModelIdSchema,
  kind: z.enum(['dependency', 'conflict']),
  declaredByNodeId: viewModelIdSchema,
  targetOwnerId: ownerIdSchema,
  targetKind: relationTargetKindSchema,
  targetNodeId: viewModelIdSchema,
  /** What the missing target is called without a node, never its raw ID. */
  targetLabel: localPreviewViewModelNodeLabelSchemaV1,
  /** The card components the release declared, where the card reads them as the target. */
  declaredAs: boundedArray(ownerIdSchema, localPreviewViewModelProfileV1.graphRelationFactsPerSide, 'Declared card components').optional(),
  ranges: z.object({
    actual: relationRangeSchema.nullable(),
    proposed: relationRangeSchema.nullable(),
  }),
  change: graphEdgeChangeSchema,
  verification: z.enum(['verified', 'core-unverified']),
  attention: graphAttentionSchema,
}).superRefine((relation, context) => {
  if (relation.targetNodeId !== `${relation.targetKind}:${relation.targetOwnerId}`) {
    context.addIssue({
      code: 'custom',
      path: ['targetNodeId'],
      message: 'Unresolved target node ID must match its kind and owner ID',
    });
  }
  if (relation.ranges.actual === null && relation.ranges.proposed === null) {
    context.addIssue({
      code: 'custom',
      path: ['ranges'],
      message: 'An unresolved relation must exist on at least one side',
    });
  }
});

const graphNodesSchema = boundedArray(
  graphNodeSchema,
  localPreviewViewModelProfileV1.graphNodes,
  'Graph nodes',
);
const graphEdgesSchema = boundedArray(
  graphEdgeSchema,
  localPreviewViewModelProfileV1.graphEdges,
  'Graph edges',
);
const graphUnresolvedRelationsSchema = boundedArray(
  graphUnresolvedRelationSchema,
  localPreviewViewModelProfileV1.graphUnresolvedRelations,
  'Unresolved graph relations',
);
const replacementContributorSchema = z.object({
  packageId: ownerIdSchema,
  version: versionSchema,
  entryId: ownerIdSchema,
});
const replacementPointerSchema = z.string().max(VIEW_MODEL_ID_MAX_LENGTH);
const replacementPointersSchema = boundedArray(
  z.object({
    pointer: replacementPointerSchema,
    line: z.number().int().positive().optional(),
    baseVersion: versionSchema.optional(),
    contributors: boundedArray(
      replacementContributorSchema,
      localPreviewViewModelProfileV1.replacementTargets,
      'Replacement contributors',
    ),
  }),
  LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1,
  'Replacement pointers',
);
export const replacementPatchFailureSchema = z.enum([
  'operation-failed', 'identity-changed', 'content-invalid', 'text-base-mismatch', 'text-alignment-limit', 'text-patch-invalid', 'text-body-changed',
]);
/**
 * Provider order follows the merge. Bodies stay in the Worker. The four
 * pointer lists share a budget, and omittedPointerCount covers all of them.
 */
export const graphReplacementTargetSchema = z.object({
  target: z.object({ packageId: ownerIdSchema, entryId: ownerIdSchema }),
  ownerNodeId: viewModelIdSchema,
  ownerLabel: localPreviewViewModelNodeLabelSchemaV1,
  kind: z.string().min(1).max(64),
  ownerVersion: versionSchema,
  rebasedFrom: boundedArray(versionSchema, localPreviewViewModelProfileV1.replacementTargets, 'Text bases').readonly().optional(),
  // Original means the last provider leaves and the published original is restored.
  status: z.enum(['merged', 'original-unavailable', 'invalid-patch', 'conflict', 'invalid-result', 'original']),
  change: z.enum(['added', 'changed', 'preserved', 'removed']),
  declarations: boundedArray(
    z.object({
      packageId: ownerIdSchema,
      nodeId: viewModelIdSchema,
      version: versionSchema,
      entryId: ownerIdSchema,
      label: localPreviewViewModelNodeLabelSchemaV1,
    }),
    localPreviewViewModelProfileV1.replacementTargets,
    'Replacement declarations',
  ),
  changes: replacementPointersSchema,
  conflicts: replacementPointersSchema,
  invalidPatches: boundedArray(
    replacementContributorSchema.extend({
      reason: replacementPatchFailureSchema,
      /** The authoring version a text failure concerns. */
      baseVersion: versionSchema.optional(),
      pointer: replacementPointerSchema.nullable(),
    }),
    LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1,
    'Invalid replacement patches',
  ),
  invalidPointers: boundedArray(replacementPointerSchema, LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1, 'Invalid replacement pointers'),
  omittedPointerCount: safeCountSchema,
  // A null observation means the target was not observed.
  observation: z.enum(['expected', 'differs', 'unverified', 'owner-changed']).nullable(),
  restorePending: z.boolean(),
  canRestore: z.boolean(),
}).superRefine((target, context) => {
  if ((target.change === 'removed') !== (target.status === 'original')) {
    context.addIssue({
      code: 'custom',
      path: ['status'],
      message: 'Only a target without providers returns to its original',
    });
  }
  // A script can match the installed behavior and still have runtime data to reset.
  const resettableScript = target.kind === 'script' && target.observation === 'expected';
  if (target.canRestore && (target.restorePending || (target.observation !== 'differs' && !resettableScript))) {
    context.addIssue({
      code: 'custom',
      path: ['canRestore'],
      message: 'Restoring requires a local edit or script state and no pending restore',
    });
  }
});
const graphReplacementTargetsSchema = boundedArray(
  graphReplacementTargetSchema,
  localPreviewViewModelProfileV1.replacementTargets,
  'Replacement targets',
);

export const localPreviewGraphViewModelSchemaV1 = z.object({
  nodes: graphNodesSchema,
  edges: graphEdgesSchema,
  unresolvedRelations: graphUnresolvedRelationsSchema,
  // Includes installed targets losing their last provider while their owner stays.
  replacements: graphReplacementTargetsSchema,
  verdict: localPreviewVerdictViewModelSchemaV1,
  summary: z.object({
    nodeCount: safeCountSchema,
    edgeCount: safeCountSchema,
    addedNodes: safeCountSchema,
    removedNodes: safeCountSchema,
    changedNodes: safeCountSchema,
    conflictNodes: safeCountSchema,
    blockedNodes: safeCountSchema,
    unresolvedRelations: safeCountSchema,
    // Not derivable from the nodes alone, and absent from earlier projections.
    packagesToInstall: safeCountSchema.default(0),
    packagesToUninstall: safeCountSchema.default(0),
  }),
}).superRefine((graph, context) => {
  const nodeIds = new Set(graph.nodes.map(({ nodeId }) => nodeId));
  addUniqueTextIssues(
    graph.nodes.map(({ nodeId }) => nodeId),
    context,
    ['nodes'],
    'Graph node IDs must be unique',
  );
  addUniqueTextIssues(
    graph.nodes.map(({ ownerId }) => ownerId),
    context,
    ['nodes'],
    'Graph owner IDs must be unique',
  );
  addUniqueTextIssues(
    graph.edges.map(({ edgeId }) => edgeId),
    context,
    ['edges'],
    'Graph edge IDs must be unique',
  );
  addUniqueTextIssues(
    graph.unresolvedRelations.map(({ relationId }) => relationId),
    context,
    ['unresolvedRelations'],
    'Unresolved relation IDs must be unique',
  );
  addUniqueTextIssues(
    graph.replacements.map(({ target }) => workshopEntryKey(target)),
    context,
    ['replacements'],
    'Replacement targets must be unique',
  );
  graph.replacements.forEach((replacement, replacementIndex) => {
    if (!nodeIds.has(replacement.ownerNodeId)) {
      context.addIssue({
        code: 'custom',
        path: ['replacements', replacementIndex, 'ownerNodeId'],
        message: 'A replacement target must belong to a visible node',
      });
    }
  });

  let actualRelationFacts = 0;
  let proposedRelationFacts = 0;
  graph.edges.forEach((edge, edgeIndex) => {
    for (const [path, nodeId] of [
      ['sourceNodeId', edge.sourceNodeId],
      ['targetNodeId', edge.targetNodeId],
    ] as const) {
      if (!nodeIds.has(nodeId)) {
        context.addIssue({
          code: 'custom',
          path: ['edges', edgeIndex, path],
          message: 'Graph edge endpoints must reference visible nodes',
        });
      }
    }
    actualRelationFacts += edge.declarations.actual.length;
    proposedRelationFacts += edge.declarations.proposed.length;
    for (const [side, declarations] of Object.entries(edge.declarations)) {
      declarations.forEach((declaration, declarationIndex) => {
        const endpoints = new Set([edge.sourceNodeId, edge.targetNodeId]);
        if (
          !endpoints.has(declaration.declaredByNodeId)
          || !endpoints.has(declaration.targetNodeId)
          || declaration.declaredByNodeId === declaration.targetNodeId
        ) {
          context.addIssue({
            code: 'custom',
            path: ['edges', edgeIndex, 'declarations', side, declarationIndex],
            message: 'Relation declarations must reference both edge endpoints',
          });
        }
      });
    }
  });
  graph.unresolvedRelations.forEach((relation, relationIndex) => {
    if (!nodeIds.has(relation.declaredByNodeId)) {
      context.addIssue({
        code: 'custom',
        path: ['unresolvedRelations', relationIndex, 'declaredByNodeId'],
        message: 'Unresolved relations must reference a visible declaring node',
      });
    }
    if (nodeIds.has(relation.targetNodeId)) {
      context.addIssue({
        code: 'custom',
        path: ['unresolvedRelations', relationIndex, 'targetNodeId'],
        message: 'Unresolved relation targets cannot already be visible nodes',
      });
    }
    if (relation.ranges.actual !== null) actualRelationFacts += 1;
    if (relation.ranges.proposed !== null) proposedRelationFacts += 1;
  });
  for (const [side, count] of [
    ['actual', actualRelationFacts],
    ['proposed', proposedRelationFacts],
  ] as const) {
    if (count > localPreviewViewModelProfileV1.graphRelationFactsPerSide) {
      context.addIssue({
        code: 'custom',
        path: ['edges'],
        message: `${side} relation facts exceed the local preview profile`,
      });
    }
  }

  const expectedSummary = {
    nodeCount: graph.nodes.length,
    edgeCount: graph.edges.length,
    changedNodes: graph.nodes.filter(({ change }) => (
      change === 'version-changed' || change === 'settings-changed'
    )).length,
    conflictNodes: graph.nodes.filter(({ attention }) => attention === 'conflict').length,
    blockedNodes: graph.nodes.filter(({ blocked }) => blocked).length,
    unresolvedRelations: graph.unresolvedRelations.length,
  } as const;
  for (const [key, value] of Object.entries(expectedSummary)) {
    if (graph.summary[key as keyof typeof expectedSummary] !== value) {
      context.addIssue({
        code: 'custom',
        path: ['summary', key],
        message: 'Graph summary must match the projected items',
      });
    }
  }
});

export type LocalPreviewGraphViewModelV1 = ReadonlyData<z.output<typeof localPreviewGraphViewModelSchemaV1>>;

const entryChangeSchema = z.enum(['added', 'removed', 'enabled-changed', 'content-changed']);
const nodeChangeSchema = z.enum(['added', 'version-changed', 'removed', 'settings-changed']);
const diffEntryItemSchema = z.object({
  entryId: ownerIdSchema,
  kind: z.string().min(1).max(64),
  change: entryChangeSchema,
  beforeEnabled: optionalBooleanSchema,
  afterEnabled: optionalBooleanSchema,
  beforeDefaultEnabled: optionalBooleanSchema,
  afterDefaultEnabled: optionalBooleanSchema,
  contentChangedFromInstalled: z.boolean().default(false),
});
const diffEntryGroupSchema = z.object({
  groupId: entryChangeSchema,
  items: boundedArray(
    diffEntryItemSchema,
    localPreviewViewModelProfileV1.diffEntryItems,
    'Entry diff items',
  ),
}).superRefine((group, context) => {
  group.items.forEach((item, itemIndex) => {
    if (item.change !== group.groupId) {
      context.addIssue({
        code: 'custom',
        path: ['items', itemIndex, 'change'],
        message: 'Entry diff items must match their containing group',
      });
    }
  });
});
const diffNodeItemSchema = z.object({
  nodeId: viewModelIdSchema,
  kind: nodeKindSchema,
  ownerId: ownerIdSchema,
  label: localPreviewViewModelNodeLabelSchemaV1,
  groupId: nodeChangeSchema,
  beforeVersion: versionSchema.nullable(),
  afterVersion: versionSchema.nullable(),
  beforeRuntimeStatus: runtimeStatusSchema.nullable(),
  afterRuntimeStatus: runtimeStatusSchema.nullable(),
  beforeInstallationOwnership: workshopTavernInstallationOwnershipSchemaV1.nullable(),
  afterInstallationOwnership: workshopTavernInstallationOwnershipSchemaV1.nullable(),
  hardPinned: z.boolean(),
  hardExcluded: z.boolean(),
  provenance: packageProvenanceSchema.nullable(),
  entryGroups: boundedArray(diffEntryGroupSchema, 4, 'Entry diff groups'),
  status: z.object({
    kind: z.enum([
      'added',
      'removed',
      'version-changed',
      'runtime-changed',
      'ownership-changed',
      'entries-adjusted',
    ]),
  }),
}).superRefine((item, context) => {
  if (item.nodeId !== `${item.kind}:${item.ownerId}`) {
    context.addIssue({
      code: 'custom',
      path: ['nodeId'],
      message: 'Diff node ID must match its kind and owner ID',
    });
  }
  if (item.groupId === 'added' && item.beforeVersion !== null) {
    context.addIssue({ code: 'custom', path: ['beforeVersion'], message: 'Added nodes have no prior version' });
  }
  if (item.groupId === 'removed' && item.afterVersion !== null) {
    context.addIssue({ code: 'custom', path: ['afterVersion'], message: 'Removed nodes have no next version' });
  }
});
const diffNodeGroupSchema = z.object({
  groupId: nodeChangeSchema,
  items: boundedArray(
    diffNodeItemSchema,
    localPreviewViewModelProfileV1.diffNodeItems,
    'Node diff items',
  ),
}).superRefine((group, context) => {
  group.items.forEach((item, itemIndex) => {
    if (item.groupId !== group.groupId) {
      context.addIssue({
        code: 'custom',
        path: ['items', itemIndex, 'groupId'],
        message: 'Node diff items must match their containing group',
      });
    }
  });
});

const localPreviewUnifiedDiffViewModelSchemaV1 = z.object({
  groups: boundedArray(diffNodeGroupSchema, 4, 'Node diff groups'),
  summary: z.object({
    hasChanges: z.boolean(),
    changedNodes: safeCountSchema,
    changedEntries: safeCountSchema,
    unchangedNodes: safeCountSchema,
  }),
}).superRefine((diff, context) => {
  const nodeItems = diff.groups.flatMap(({ items }) => items);
  const entryItems = nodeItems.flatMap(({ entryGroups }) => (
    entryGroups.flatMap(({ items }) => items)
  ));
  if (nodeItems.length > localPreviewViewModelProfileV1.diffNodeItems) {
    context.addIssue({ code: 'custom', path: ['groups'], message: 'Node diff profile exceeded' });
  }
  if (entryItems.length > localPreviewViewModelProfileV1.diffEntryItems) {
    context.addIssue({ code: 'custom', path: ['groups'], message: 'Entry diff profile exceeded' });
  }
  addUniqueTextIssues(
    nodeItems.map(({ nodeId }) => nodeId),
    context,
    ['groups'],
    'Diff node IDs must be unique',
  );
  nodeItems.forEach((item, itemIndex) => {
    addUniqueTextIssues(
      item.entryGroups.flatMap(({ items }) => items.map(({ entryId }) => entryId)),
      context,
      ['groups', itemIndex, 'entryGroups'],
      'Entry diff IDs must be unique per node',
    );
  });
  if (
    diff.summary.hasChanges !== (nodeItems.length > 0)
    || diff.summary.changedNodes !== nodeItems.length
    || diff.summary.changedEntries !== entryItems.length
  ) {
    context.addIssue({
      code: 'custom',
      path: ['summary'],
      message: 'Diff summary must match the projected items',
    });
  }
});

export type LocalPreviewUnifiedDiffViewModelV1 = ReadonlyData<z.output<typeof localPreviewUnifiedDiffViewModelSchemaV1>>;

// Every emitted reference is filtered to the graph it belongs to, so each
// reference list is bounded by the matching graph dimension.
const referencedNodeIdsSchema = boundedArray(
  viewModelIdSchema,
  localPreviewViewModelProfileV1.graphNodes,
  'Referenced node IDs',
);
const referencedEdgeIdsSchema = boundedArray(
  viewModelIdSchema,
  localPreviewViewModelProfileV1.graphEdges,
  'Referenced edge IDs',
);
const referencedUnresolvedIdsSchema = boundedArray(
  viewModelIdSchema,
  localPreviewViewModelProfileV1.graphUnresolvedRelations,
  'Referenced unresolved relation IDs',
);

/**
 * Why one in-place replacement blocks the plan: a target issue, a merge
 * status other than merged, or an entry injection cannot use.
 */
const localPreviewReplacementDetailReasonsV1 = [
  'owner-dependency-missing',
  'target-missing',
  'target-kind-mismatch',
  'target-is-replacement',
  'original-unavailable',
  'invalid-patch',
  'conflict',
  'invalid-result',
  ...characterPoolIssueReasons,
] as const;

const diagnosticDetailValueSchema = z.string().max(localPreviewDiagnosticDetailValueMaxLengthV1);
const diagnosticDetailSourceTypeSchema = z.enum(CARD_SOURCE_TYPES);
// Bounded evidence only. A null value means the host field was unreadable.
const diagnosticDetailSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('ownership'),
    worldbookName: diagnosticDetailValueSchema,
    nameTruncated: z.boolean(),
    bound: z.boolean(),
    bindingCount: safeCountSchema,
    validBindingCount: safeCountSchema,
    ledgerCount: safeCountSchema,
    validLedgerCount: safeCountSchema,
    reasons: boundedArray(
      z.enum(localPreviewOwnershipReasonsV1),
      localPreviewOwnershipReasonsV1.length,
      'Ownership reasons',
    ),
  }),
  z.object({
    kind: z.literal('third-party-entry'),
    name: diagnosticDetailValueSchema.nullable(),
    uid: safeCountSchema.nullable(),
  }),
  z.object({
    kind: z.literal('locator'),
    sourceType: diagnosticDetailSourceTypeSchema,
    name: diagnosticDetailValueSchema.nullable(),
    position: safeCountSchema,
    id: diagnosticDetailValueSchema.nullable(),
  }),
  z.object({
    kind: z.literal('locator-expected'),
    sourceType: diagnosticDetailSourceTypeSchema,
    name: diagnosticDetailValueSchema,
    id: diagnosticDetailValueSchema,
    candidateCount: safeCountSchema,
  }),
  z.object({
    kind: z.literal('locator-candidate'),
    expectedName: diagnosticDetailValueSchema,
    position: safeCountSchema,
    name: diagnosticDetailValueSchema.nullable(),
    id: diagnosticDetailValueSchema.nullable(),
    idMatches: z.boolean(),
    nameMatches: z.boolean(),
  }),
  z.object({
    kind: z.literal('extension'),
    id: diagnosticDetailValueSchema,
    version: diagnosticDetailValueSchema.nullable(),
    versionRange: diagnosticDetailValueSchema,
  }),
  z.object({
    kind: z.literal('regex-conflict'),
    characterName: diagnosticDetailValueSchema.nullable(),
    scope: z.enum(['global', 'preset']),
    externalName: diagnosticDetailValueSchema.nullable(),
    id: diagnosticDetailValueSchema,
  }),
  z.object({
    kind: z.literal('runtime'),
    version: diagnosticDetailValueSchema,
    versionRange: diagnosticDetailValueSchema,
  }),
  z.object({
    kind: z.literal('release-ineligible'),
    packageId: diagnosticDetailValueSchema,
    version: diagnosticDetailValueSchema,
    componentIds: z.array(diagnosticDetailValueSchema).max(LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS),
    omittedComponentCount: safeCountSchema,
  }),
  z.object({
    kind: z.literal('replacement'),
    reason: z.enum(localPreviewReplacementDetailReasonsV1),
    packageId: diagnosticDetailValueSchema,
    entryId: diagnosticDetailValueSchema,
    ownerVersion: diagnosticDetailValueSchema.nullable(),
    pointer: diagnosticDetailValueSchema.nullable(),
    line: z.number().int().positive().optional(),
    /** Why an invalid patch fails. */
    failure: replacementPatchFailureSchema.optional(),
    /** The authoring version of an owner conflict or a text failure. */
    baseVersion: versionSchema.optional(),
    /** How the card names an entry injection cannot use, with its Worldbook UID. */
    source: z.object({ title: diagnosticDetailValueSchema, uid: safeCountSchema.optional() }).optional(),
    /** The title a directory's entry has instead of the card's. */
    observedTitle: diagnosticDetailValueSchema.optional(),
    /** Directory names without exactly one row; a repeated one carries its lines. */
    rows: z.array(z.object({
      name: diagnosticDetailValueSchema,
      lines: z.array(z.number().int().positive()).max(LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS),
      omittedLineCount: safeCountSchema,
    })).max(LOCAL_PREVIEW_DIRECTORY_ROW_LIMIT).optional(),
    omittedRowCount: safeCountSchema.optional(),
    contributors: z.array(z.object({
      packageId: diagnosticDetailValueSchema,
      version: diagnosticDetailValueSchema,
      entryId: diagnosticDetailValueSchema,
    })).max(LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS),
    omittedContributorCount: safeCountSchema,
  }),
  z.object({
    kind: z.literal('tavern-apply-rejection'),
    reason: z.enum(workshopTavernApplyPlanFailureReasonsV1),
    code: diagnosticDetailValueSchema,
    packageId: diagnosticDetailValueSchema.nullable(),
    entryId: diagnosticDetailValueSchema.nullable(),
  }),
  z.object({
    kind: z.literal('tavern-apply-evidence'),
    fact: z.discriminatedUnion('type', [
      z.object({
        type: z.literal('ledger-regex'),
        recordedId: diagnosticDetailValueSchema.nullable(),
        signedId: diagnosticDetailValueSchema.nullable(),
      }),
      z.object({
        type: z.literal('observed-regex'),
        ids: z.array(diagnosticDetailValueSchema.nullable()).max(LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS),
        omittedCount: safeCountSchema,
      }),
      z.object({ type: z.literal('entry-count'), expected: safeCountSchema, observed: safeCountSchema }),
      z.object({
        type: z.literal('entries'),
        difference: z.enum(['missing', 'unexpected', 'duplicated']),
        ids: z.array(diagnosticDetailValueSchema).max(LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS),
        omittedCount: safeCountSchema,
      }),
      z.object({
        type: z.literal('kind'),
        entries: z.array(z.object({
          entryId: diagnosticDetailValueSchema,
          expectedKind: z.enum(workshopTavernApplyEvidenceEntryKindsV1),
          observedKind: z.enum(workshopTavernApplyEvidenceEntryKindsV1),
        })).max(LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS),
        omittedCount: safeCountSchema,
      }),
      z.object({ type: z.literal('order') }),
      z.object({
        type: z.literal('unavailable'),
        inputs: z.array(z.enum(workshopTavernApplyUnavailableInputsV1)).max(workshopTavernApplyUnavailableInputsV1.length),
      }),
    ]),
  }),
]);

const explanationNameSchema = z.string()
  .min(1)
  .max(localPreviewResolutionExplanationNameMaxLengthV1);
const explanationFactSchema = z.string()
  .min(1)
  .max(localPreviewResolutionExplanationFactMaxLengthV1);
// The node ID lets the page open the item an explanation names; the label is what it says.
const explanationNodeSchema = z.object({
  nodeId: viewModelIdSchema,
  label: localPreviewNodeLabelSchema(explanationNameSchema),
});
// Total counts every fact, including those not listed.
const explanationListSchema = z.object({
  items: boundedArray(
    explanationFactSchema,
    localPreviewResolutionExplanationListLimitV1,
    'Explanation facts',
  ),
  total: safeCountSchema,
}).superRefine((list, context) => {
  if (list.total < list.items.length) {
    context.addIssue({
      code: 'custom',
      path: ['total'],
      message: 'An explanation list cannot count fewer facts than it shows',
    });
  }
});
const diagnosticExplanationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('locked'),
    node: explanationNodeSchema,
    version: explanationFactSchema.nullable(),
  }),
  z.object({
    kind: z.literal('required'),
    node: explanationNodeSchema,
    versions: explanationListSchema,
  }),
  z.object({
    kind: z.literal('dependency'),
    source: explanationNodeSchema,
    sourceVersions: explanationListSchema,
    target: explanationNodeSchema,
    ranges: explanationListSchema,
    targetRemoved: z.boolean(),
    matchingVersions: explanationListSchema,
  }),
  z.object({
    kind: z.literal('conflict'),
    source: explanationNodeSchema,
    sourceVersion: explanationFactSchema,
    target: explanationNodeSchema,
    targetVersions: explanationListSchema,
    range: explanationFactSchema,
  }),
  z.object({
    kind: z.literal('no-versions'),
    node: explanationNodeSchema,
    lockedVersion: explanationFactSchema.nullable(),
    removed: z.boolean(),
  }),
  z.object({
    kind: z.literal('cycle'),
    nodes: boundedArray(
      explanationNodeSchema,
      localPreviewResolutionExplanationListLimitV1,
      'Explanation cycle nodes',
    ),
    total: safeCountSchema,
  }),
  z.object({
    kind: z.literal('ineligible'),
    node: explanationNodeSchema,
    version: explanationFactSchema,
    // Component IDs name the conflict exactly, so they are listed whole.
    components: z.object({
      items: boundedArray(
        z.string().min(1).max(160),
        localPreviewResolutionExplanationListLimitV1,
        'Explanation component IDs',
      ),
      total: safeCountSchema,
    }),
  }),
  z.object({ kind: z.literal('hidden'), count: safeCountSchema }),
]);

const diagnosticOverlayItemSchema = z.object({
  code: verdictDiagnosticCodeSchema,
  severity: z.enum(['warning', 'blocked']),
  titleVariant: z.enum(['id-name-mismatch', 'multiple-candidates']).optional(),
  details: boundedArray(
    diagnosticDetailSchema,
    localPreviewViewModelProfileV1.diagnosticDetails,
    'Diagnostic details',
  ).default([]),
  omittedDetailCount: safeCountSchema.default(0),
  nodeIds: referencedNodeIdsSchema,
  edgeIds: referencedEdgeIdsSchema,
  unresolvedRelationIds: referencedUnresolvedIdsSchema,
  explanations: boundedArray(
    diagnosticExplanationSchema,
    localPreviewViewModelProfileV1.diagnosticExplanations,
    'Diagnostic explanations',
  ).superRefine((explanations, context) => {
    addUniqueTextIssues(
      explanations.map((explanation) => JSON.stringify(explanation)),
      context,
      [],
      'Diagnostic explanations must be unique',
    );
  }),
}).superRefine((item, context) => {
  const expectsExplanations = item.code === 'DEPENDENCY_UNSATISFIABLE';
  if (expectsExplanations !== (item.explanations.length > 0)) {
    context.addIssue({
      code: 'custom',
      path: ['explanations'],
      message: 'Only an unsatisfiable dependency item must carry explanations',
    });
  }
});

export const localPreviewDiagnosticOverlayViewModelSchemaV1 = z.object({
  state: z.enum(['clear', 'checking', 'no-verdict', 'warning', 'blocked', 'conflict']),
  ariaLive: z.literal('polite'),
  items: boundedArray(
    diagnosticOverlayItemSchema,
    localPreviewViewModelProfileV1.diagnostics,
    'Diagnostic overlay items',
  ),
  minimumConflict: z.object({
    explicit: z.boolean(),
    nodeIds: referencedNodeIdsSchema,
    edgeIds: referencedEdgeIdsSchema,
    unresolvedRelationIds: referencedUnresolvedIdsSchema,
  }).nullable(),
  highlightedNodeIds: referencedNodeIdsSchema,
  highlightedEdgeIds: referencedEdgeIdsSchema,
  highlightedUnresolvedRelationIds: referencedUnresolvedIdsSchema,
}).superRefine((overlay, context) => {
  addUniqueTextIssues(
    overlay.items.map(({ code }) => code),
    context,
    ['items'],
    'Diagnostic overlay codes must be unique',
  );
});

export type LocalPreviewDiagnosticOverlayViewModelV1 = ReadonlyData<z.output<typeof localPreviewDiagnosticOverlayViewModelSchemaV1>>;

const localPreviewPackageSelectionViewModelSchemaV1 = z.object({
  packageId: ownerIdSchema,
  actualVersion: versionSchema.nullable(),
  proposedVersion: versionSchema.nullable(),
  actual: z.boolean(),
  proposed: z.boolean(),
  hardPinned: z.boolean(),
  intent: activePackageIntentSchema.nullable(),
}).superRefine((selection, context) => {
  if (!selection.actual && selection.actualVersion !== null) {
    context.addIssue({
      code: 'custom',
      path: ['actualVersion'],
      message: 'Only an installed package can carry an actual version',
    });
  }
  if (!selection.proposed && selection.proposedVersion !== null) {
    context.addIssue({
      code: 'custom',
      path: ['proposedVersion'],
      message: 'Only a proposed package can carry a proposed version',
    });
  }
  if (
    selection.hardPinned
    && (!selection.proposed || selection.proposedVersion === null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['hardPinned'],
      message: 'A hard-pinned package must have an exact proposed version',
    });
  }
  if (!selection.actual && !selection.proposed && selection.intent === null) {
    context.addIssue({
      code: 'custom',
      path: ['intent'],
      message: 'A package selection must represent membership or a direct intent',
    });
  }
  if (
    selection.intent?.operation === 'pin'
    && (
      !selection.proposed
      || !selection.hardPinned
      || selection.proposedVersion !== selection.intent.version
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['intent'],
      message: 'A pin intent must match the exact hard-pinned proposal',
    });
  }
  if (
    selection.intent?.operation === 'add-unlocked'
    && (!selection.proposed || selection.hardPinned)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['intent'],
      message: 'An unlocked add intent must remain proposed without a hard pin',
    });
  }
  if (
    selection.intent?.operation === 'remove'
    && (selection.proposed || selection.hardPinned)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['intent'],
      message: 'A remove intent must exclude the package from the proposal',
    });
  }
});

const localPreviewPackageSelectionsSchemaV1 = boundedArray(
  localPreviewPackageSelectionViewModelSchemaV1,
  localPreviewViewModelProfileV1.packageSelections,
  'Package selections',
).superRefine((selections, context) => {
  addUniqueTextIssues(
    selections.map(({ packageId }) => packageId),
    context,
    [],
    'Package selection IDs must be unique',
  );
  selections.forEach((selection, index) => {
    if (
      index > 0
      && selections[index - 1]!.packageId >= selection.packageId
    ) {
      context.addIssue({
        code: 'custom',
        path: [index, 'packageId'],
        message: 'Package selections must use stable binary order',
      });
    }
  });
});

const localPreviewRemovalPackageIdsSchemaV1 = boundedArray(
  ownerIdSchema,
  localPreviewViewModelProfileV1.packageSelections,
  'Removal package IDs',
).superRefine((packageIds, context) => {
  if (packageIds.length === 0) {
    context.addIssue({
      code: 'custom',
      message: 'Removal package IDs must not be empty',
    });
  }
  addUniqueTextIssues(
    packageIds,
    context,
    [],
    'Removal package IDs must be unique',
  );
  packageIds.forEach((packageId, index) => {
    if (index > 0 && packageIds[index - 1]! >= packageId) {
      context.addIssue({
        code: 'custom',
        path: [index],
        message: 'Removal package IDs must use stable binary order',
      });
    }
  });
});

const localPreviewTavernApplyCapabilitySchemaV1 = z.union([
  z.strictObject({ mode: z.literal('source-target') }),
  z.strictObject({
    mode: z.literal('package-removal'),
    removePackageIds: localPreviewRemovalPackageIdsSchemaV1,
  }),
]).nullable();

/**
 * A client profile limit that a check actually reached: the closed dimension
 * name plus the numbers, so the UI can name the budget it exceeded. Only
 * dimensions that own a live assertion appear here; the remaining profile
 * entries are schema backstops and truncation limits behind them.
 */
export const localPreviewProfileViolationSchemaV1 = z.strictObject({
  budget: z.enum([
    ...localPreviewClosureBudgetNamesV1,
    ...localPreviewReportableProfileNamesV1,
  ]),
  actual: safeCountSchema,
  limit: safeCountSchema,
});

export type LocalPreviewProfileViolationV1 = z.infer<
  typeof localPreviewProfileViolationSchemaV1
>;

/**
 * Counters of the release closure this projection was built from. Additive
 * observability: a client derives its water level from these numbers without
 * carrying its own copy of the closure budget or its dimension names.
 *
 * The counters are optional observability facts. Projections built without a
 * hydrated release closure decode absence as null, while constructed output
 * always includes the field. The dedicated preview channel accepts only its
 * current protocol version.
 */
const localPreviewClosureUsageSchemaV1 = z.strictObject({
  releases: safeCountSchema,
  entries: safeCountSchema,
  releaseDocumentBytes: safeCountSchema,
}).nullable().default(null);

const localPreviewProjectionShapeV1 = {
  closure: localPreviewClosureUsageSchemaV1,
  packages: localPreviewPackageSelectionsSchemaV1,
  capabilities: z.strictObject({
    repair: z.boolean(),
    tavernApply: localPreviewTavernApplyCapabilitySchemaV1,
  }),
  graph: localPreviewGraphViewModelSchemaV1,
  diff: localPreviewUnifiedDiffViewModelSchemaV1,
  overlay: localPreviewDiagnosticOverlayViewModelSchemaV1,
} as const;

export const localPreviewProjectionSchemaV1 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('empty'), ...localPreviewProjectionShapeV1 }),
  z.object({ kind: z.literal('actual-only'), ...localPreviewProjectionShapeV1 }),
  z.object({ kind: z.literal('intent-overlay'), ...localPreviewProjectionShapeV1 }),
  z.object({ kind: z.literal('resolved'), ...localPreviewProjectionShapeV1 }),
]).superRefine((projection, context) => {
  if (
    projection.kind !== 'resolved'
    && projection.graph.verdict.status !== 'no-verdict'
  ) {
    context.addIssue({
      code: 'custom',
      path: ['graph', 'verdict'],
      message: 'Only a resolved projection can carry a final verdict',
    });
  }
  if (projection.kind === 'empty' && (
    projection.graph.nodes.length > 0
    || projection.graph.edges.length > 0
    || projection.graph.unresolvedRelations.length > 0
    || projection.graph.replacements.length > 0
    || projection.diff.summary.hasChanges
    || projection.packages.length > 0
    || projection.capabilities.repair
    || projection.capabilities.tavernApply !== null
  )) {
    context.addIssue({
      code: 'custom',
      path: ['kind'],
      message: 'An empty projection cannot contain graph or diff items',
    });
  }
  if (projection.kind === 'actual-only' && projection.diff.summary.hasChanges) {
    context.addIssue({
      code: 'custom',
      path: ['diff'],
      message: 'An actual-only projection cannot contain proposed changes',
    });
  }

  const graphNodesById = new Map(projection.graph.nodes.map((node) => (
    [node.nodeId, node] as const
  )));
  const packageSelectionsById = new Map(projection.packages.map((selection) => (
    [selection.packageId, selection] as const
  )));
  const tavernApply = projection.capabilities.tavernApply;
  if (tavernApply?.mode === 'source-target' && (
    projection.graph.verdict.status !== 'verdict'
    || projection.graph.verdict.verdict === 'invalid'
  )) {
    context.addIssue({
      code: 'custom',
      path: ['capabilities', 'tavernApply'],
      message: 'Resolved-target apply requires an applicable verdict',
    });
  }
  if (tavernApply?.mode === 'package-removal') {
    if (
      projection.graph.verdict.status !== 'no-verdict'
      || projection.graph.verdict.reason !== 'unsupported-card'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['capabilities', 'tavernApply'],
        message: 'Removal apply requires an unsupported card',
      });
    }
    for (const [index, packageId] of tavernApply.removePackageIds.entries()) {
      const selection = packageSelectionsById.get(packageId);
      if (
        !selection
        || !selection.actual
        || selection.proposed
        || selection.intent?.operation !== 'remove'
      ) {
        context.addIssue({
          code: 'custom',
          path: ['capabilities', 'tavernApply', 'removePackageIds', index],
          message: 'Removal capability must match an actual-only remove intent',
        });
      }
    }
    const selectedRemovalIds = projection.packages
      .filter((selection) => (
        selection.actual
        && !selection.proposed
        && selection.intent?.operation === 'remove'
      ))
      .map(({ packageId }) => packageId)
      .sort();
    if (
      selectedRemovalIds.length !== tavernApply.removePackageIds.length
      || selectedRemovalIds.some((packageId, index) => (
        packageId !== tavernApply.removePackageIds[index]
      ))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['capabilities', 'tavernApply', 'removePackageIds'],
        message: 'Removal capability must include every actual-only remove',
      });
    }
  }
  const diffNodeItems = projection.diff.groups.flatMap(({ items }) => items);
  const packageDiffItemsById = new Map(diffNodeItems
    .filter((item) => item.kind === 'package')
    .map((item) => [item.ownerId, item] as const));
  const changedGraphNodeIds = new Set(projection.graph.nodes
    .filter(({ change }) => change !== 'preserved')
    .map(({ nodeId }) => nodeId));
  const diffNodeIds = new Set(diffNodeItems.map(({ nodeId }) => nodeId));
  if (
    [...changedGraphNodeIds].some((nodeId) => !diffNodeIds.has(nodeId))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['diff', 'groups'],
      message: 'Every changed graph node must have a diff item',
    });
  }
  projection.diff.groups.forEach((group, groupIndex) => {
    group.items.forEach((item, itemIndex) => {
      if (item.kind === 'package') {
        const selection = packageSelectionsById.get(item.ownerId);
        const itemPath = ['diff', 'groups', groupIndex, 'items', itemIndex] as const;
        if (!selection) {
          context.addIssue({
            code: 'custom',
            path: [...itemPath, 'ownerId'],
            message: 'Package diff items must have a canonical package selection',
          });
        } else {
          const expectedActual = item.groupId !== 'added';
          const expectedProposed = item.groupId !== 'removed';
          if (
            selection.actual !== expectedActual
            || selection.proposed !== expectedProposed
          ) {
            context.addIssue({
              code: 'custom',
              path: [...itemPath, 'groupId'],
              message: 'Package diff membership must match its canonical selection',
            });
          }
          addMatchingFieldIssues(context, itemPath, [
            ['beforeVersion', item.beforeVersion, selection.actualVersion],
            ['afterVersion', item.afterVersion, selection.proposedVersion],
            ['hardPinned', item.hardPinned, selection.hardPinned],
            [
              'hardExcluded',
              item.hardExcluded,
              selection.intent?.operation === 'remove',
            ],
          ], 'Package diff fields must match their canonical selection');
        }
      }
      const graphNode = graphNodesById.get(item.nodeId);
      if (!graphNode) return;
      const expectedChange = item.groupId === 'settings-changed'
        ? 'settings-changed'
        : item.groupId;
      if (graphNode.change !== expectedChange) {
        context.addIssue({
          code: 'custom',
          path: ['diff', 'groups', groupIndex, 'items', itemIndex, 'groupId'],
          message: 'Diff groups must match graph node changes',
        });
      }
      const matchingFields: readonly (readonly [PropertyKey, unknown, unknown])[] = [
        ['kind', item.kind, graphNode.kind],
        ['ownerId', item.ownerId, graphNode.ownerId],
        ['beforeVersion', item.beforeVersion, graphNode.versions.actual],
        ['afterVersion', item.afterVersion, graphNode.versions.proposed],
        ['beforeRuntimeStatus', item.beforeRuntimeStatus, graphNode.runtimeStatus.actual],
        ['afterRuntimeStatus', item.afterRuntimeStatus, graphNode.runtimeStatus.proposed],
        ['hardPinned', item.hardPinned, graphNode.hardPinned],
        ['hardExcluded', item.hardExcluded, graphNode.hardExcluded],
        ['provenance', item.provenance, graphNode.provenance],
      ];
      addMatchingFieldIssues(
        context,
        ['diff', 'groups', groupIndex, 'items', itemIndex],
        matchingFields,
        'Diff item fields must match their graph node',
      );
      const changedEntryCount = item.entryGroups.reduce(
        (count, entryGroup) => count + entryGroup.items.length,
        0,
      );
      if (graphNode.changedEntryCount !== changedEntryCount) {
        context.addIssue({
          code: 'custom',
          path: ['diff', 'groups', groupIndex, 'items', itemIndex, 'entryGroups'],
          message: 'Diff entries must match the graph node change count',
        });
      }
    });
  });

  projection.graph.nodes.forEach((node, nodeIndex) => {
    if (node.kind !== 'package') return;
    const selection = packageSelectionsById.get(node.ownerId);
    if (!selection) {
      context.addIssue({
        code: 'custom',
        path: ['graph', 'nodes', nodeIndex, 'ownerId'],
        message: 'Package graph nodes must have a canonical package selection',
      });
      return;
    }
    const matchingFields: readonly (readonly [
      PropertyKey,
      unknown,
      unknown,
    ])[] = [
      ['actual', selection.actual, node.membership.actual],
      ['proposed', selection.proposed, node.membership.proposed],
      ['actualVersion', selection.actualVersion, node.versions.actual],
      ['proposedVersion', selection.proposedVersion, node.versions.proposed],
      ['hardPinned', selection.hardPinned, node.hardPinned],
    ];
    addMatchingFieldIssues(
      context,
      ['graph', 'nodes', nodeIndex],
      matchingFields,
      'Package graph nodes must match their canonical selection',
    );
  });

  projection.packages.forEach((selection, selectionIndex) => {
    const graphNode = graphNodesById.get(`package:${selection.packageId}`);
    if (
      selection.proposed
      && (graphNode === undefined || graphNode.kind !== 'package')
    ) {
      context.addIssue({
        code: 'custom',
        path: ['packages', selectionIndex, 'proposed'],
        message: 'Every proposed package selection must have a graph node',
      });
    }
    const actionStateChanged = selection.actual !== selection.proposed
      || (
        selection.actual
        && selection.proposed
        && selection.actualVersion !== selection.proposedVersion
      );
    if (actionStateChanged && !packageDiffItemsById.has(selection.packageId)) {
      context.addIssue({
        code: 'custom',
        path: ['packages', selectionIndex],
        message: 'Every package membership or version change must have a diff item',
      });
    }
  });

  const verdictDiagnosticCodes = new Set(
    projection.graph.verdict.diagnosticCodes,
  );
  const overlayItemCodes = new Set(projection.overlay.items.map(({ code }) => code));
  if (
    verdictDiagnosticCodes.size !== overlayItemCodes.size
    || [...verdictDiagnosticCodes].some((code) => !overlayItemCodes.has(code))
  ) {
    context.addIssue({
      code: 'custom',
      path: ['overlay', 'items'],
      message: 'Overlay items must exactly cover the verdict diagnostics',
    });
  }
  projection.overlay.items.forEach((item, itemIndex) => {
    const expectedSeverity = localPreviewVerdictDiagnosticEffectV1(item.code)
      === 'blocking' ? 'blocked' : 'warning';
    if (item.severity !== expectedSeverity) {
      context.addIssue({
        code: 'custom',
        path: ['overlay', 'items', itemIndex, 'severity'],
        message: 'Overlay diagnostic severity must match its domain effect',
      });
    }
  });

  const verdictEffects = projection.graph.verdict.diagnosticCodes.map(
    localPreviewVerdictDiagnosticEffectV1,
  );
  const hasBlockingDiagnostic = verdictEffects.includes('blocking');
  const hasNoVerdictDiagnostic = verdictEffects.includes('no-verdict');
  if (projection.graph.verdict.status === 'verdict') {
    const { verdict } = projection.graph.verdict;
    if (
      (verdict === 'valid' && verdictEffects.length > 0)
      || (
        verdict === 'valid-with-warnings'
        && (
          verdictEffects.length === 0
          || hasBlockingDiagnostic
          || hasNoVerdictDiagnostic
        )
      )
      || (
        verdict === 'invalid'
        && (!hasBlockingDiagnostic || hasNoVerdictDiagnostic)
      )
    ) {
      context.addIssue({
        code: 'custom',
        path: ['graph', 'verdict'],
        message: 'Final verdict must match its fixed diagnostic effects',
      });
    }
  }

  const hasConflictDiagnostic = verdictDiagnosticCodes.has('DEPENDENCY_CONFLICT')
    || verdictDiagnosticCodes.has('DECLARED_CONFLICT');
  const hasConflictEdge = projection.graph.edges.some(
    ({ attention }) => attention === 'conflict',
  );
  if (
    (projection.overlay.minimumConflict !== null || hasConflictEdge)
    && !hasConflictDiagnostic
  ) {
    context.addIssue({
      code: 'custom',
      path: ['overlay', 'minimumConflict'],
      message: 'Conflict evidence requires a conflict diagnostic',
    });
  }
  if (hasConflictEdge && projection.overlay.minimumConflict === null) {
    context.addIssue({
      code: 'custom',
      path: ['overlay', 'minimumConflict'],
      message: 'Visible conflict edges require bounded conflict evidence',
    });
  }

  const expectedOverlayState = projection.graph.verdict.status === 'no-verdict'
    ? projection.graph.verdict.reason === 'checking'
      ? 'checking' as const
      : 'no-verdict' as const
    : projection.overlay.minimumConflict !== null
      ? 'conflict' as const
      : projection.graph.verdict.verdict === 'invalid'
        ? 'blocked' as const
        : projection.graph.verdict.verdict === 'valid-with-warnings'
          ? 'warning' as const
          : 'clear' as const;
  if (projection.overlay.state !== expectedOverlayState) {
    context.addIssue({
      code: 'custom',
      path: ['overlay', 'state'],
      message: 'Overlay state must match the verdict and conflict evidence',
    });
  }

  const nodeIds = new Set(projection.graph.nodes.map(({ nodeId }) => nodeId));
  const edgeIds = new Set(projection.graph.edges.map(({ edgeId }) => edgeId));
  const unresolvedIds = new Set(projection.graph.unresolvedRelations.map(
    ({ relationId }) => relationId,
  ));
  const addDanglingIssues = (
    values: readonly string[],
    valid: ReadonlySet<string>,
    path: PropertyKey[],
  ) => values.forEach((value, index) => {
    if (!valid.has(value)) {
      context.addIssue({
        code: 'custom',
        path: [...path, index],
        message: 'Projection references must resolve inside the same graph',
      });
    }
  });
  projection.overlay.items.forEach((item, itemIndex) => {
    addDanglingIssues(item.nodeIds, nodeIds, ['overlay', 'items', itemIndex, 'nodeIds']);
    addDanglingIssues(item.edgeIds, edgeIds, ['overlay', 'items', itemIndex, 'edgeIds']);
    addDanglingIssues(
      item.unresolvedRelationIds,
      unresolvedIds,
      ['overlay', 'items', itemIndex, 'unresolvedRelationIds'],
    );
  });
  if (projection.overlay.minimumConflict) {
    addDanglingIssues(
      projection.overlay.minimumConflict.nodeIds,
      nodeIds,
      ['overlay', 'minimumConflict', 'nodeIds'],
    );
    addDanglingIssues(
      projection.overlay.minimumConflict.edgeIds,
      edgeIds,
      ['overlay', 'minimumConflict', 'edgeIds'],
    );
    addDanglingIssues(
      projection.overlay.minimumConflict.unresolvedRelationIds,
      unresolvedIds,
      ['overlay', 'minimumConflict', 'unresolvedRelationIds'],
    );
  }
  addDanglingIssues(
    projection.overlay.highlightedNodeIds,
    nodeIds,
    ['overlay', 'highlightedNodeIds'],
  );
  addDanglingIssues(
    projection.overlay.highlightedEdgeIds,
    edgeIds,
    ['overlay', 'highlightedEdgeIds'],
  );
  addDanglingIssues(
    projection.overlay.highlightedUnresolvedRelationIds,
    unresolvedIds,
    ['overlay', 'highlightedUnresolvedRelationIds'],
  );
});

export type LocalPreviewProjectionV1 = Readonly<z.infer<
  typeof localPreviewProjectionSchemaV1
>>;

export type LocalPreviewPackageSelectionViewModelV1 = Readonly<z.infer<
  typeof localPreviewPackageSelectionViewModelSchemaV1
>>;

export type LocalPreviewTavernApplyCapabilityV1 = Readonly<z.infer<
  typeof localPreviewTavernApplyCapabilitySchemaV1
>>;
