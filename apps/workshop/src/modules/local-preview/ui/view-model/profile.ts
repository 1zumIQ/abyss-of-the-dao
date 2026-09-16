import {
  LOCAL_PREVIEW_CLOSURE_BUDGET_V1,
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
  localPreviewActualDiagnosticCodes,
  localPreviewCheckDiagnosticCodes,
  localPreviewResolutionDiagnosticCodes,
} from '@/modules/local-preview/domain';

/**
 * Every diagnostic a projection can carry comes from one closed universe of
 * codes, so the universe size is the only honest bound for the overlay list.
 */
export const localPreviewDiagnosticCodeUniverseV1: readonly string[] = Object.freeze(
  [...new Set([
    ...localPreviewActualDiagnosticCodes,
    ...localPreviewResolutionDiagnosticCodes,
    ...localPreviewCheckDiagnosticCodes,
  ])].sort(),
);

/**
 * One check's view-model budget. Every dimension scales with the single
 * installation closure (`LOCAL_PREVIEW_CLOSURE_BUDGET_V1`) instead of being
 * tuned on its own, so raising the closure capacity raises the whole view model
 * with it. Each multiple below is a structural count, not a preference; where a
 * dimension shares a budget rather than deriving from a proven bound, its own
 * comment says so.
 *
 * `diagnosticExplanations` and `diagnosticDetails` are display limits: overflow
 * is truncated and counted, and they never fail a check.
 */
export const localPreviewViewModelProfileNamesV1 = [
  'graphNodes',
  'graphEdges',
  'graphUnresolvedRelations',
  'graphRelationFactsPerSide',
  'packageSelections',
  'diffNodeItems',
  'diffEntryItems',
  'diagnostics',
  'diagnosticExplanations',
  'diagnosticDetails',
] as const;

export type LocalPreviewViewModelProfileNameV1 =
  typeof localPreviewViewModelProfileNamesV1[number];

export const localPreviewViewModelProfileV1 = Object.freeze({
  // Nodes are packages plus the card's selected components, and the Tavern host
  // bounds the selected components by the same package ceiling. A local card
  // that recognizes more packages than that ceiling trips this bound first, and
  // the reported dimension then names the graph rather than the closure.
  graphNodes: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.releases * 2,
  // Both sides of this graph accumulate independently, so an edge or an
  // unresolved relation can be counted twice over.
  graphEdges: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries * 2,
  graphUnresolvedRelations: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries * 2,
  // Relation declarations are per-node maps with no per-release ceiling, so this
  // shares the closure's record budget instead of deriving from a proven bound.
  graphRelationFactsPerSide: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries,
  // The install list is one verified closure plus the one being checked.
  packageSelections: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.releases * 2,
  // The diff covers both sides of the graph: nodes are packages plus the same
  // component ceiling, twice over.
  diffNodeItems: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.releases * 4,
  // Package entries are bounded by the closure; the card's own worldbook and
  // regex switches are bounded by the local snapshot input budget.
  diffEntryItems: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries
    + LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.localEntries,
  diagnostics: localPreviewDiagnosticCodeUniverseV1.length,
  diagnosticExplanations: 6,
  diagnosticDetails: 12,
} as const satisfies Readonly<Record<LocalPreviewViewModelProfileNameV1, number>>);

export const localPreviewViewModelTextMaxLengthV1 = 2_048;
export const localPreviewResolutionExplanationMaxLengthV1 = 280;
export const localPreviewDiagnosticDetailMaxLengthV1 = 768;

export class LocalPreviewViewModelProfileError extends Error {
  readonly code = 'LOCAL_PREVIEW_VIEW_MODEL_PROFILE_EXCEEDED' as const;

  constructor(
    readonly profile: LocalPreviewViewModelProfileNameV1,
    readonly actual: number,
    readonly limit: number,
  ) {
    super(`Local preview view-model profile exceeded: ${profile}`);
    this.name = 'LocalPreviewViewModelProfileError';
  }
}

export function assertLocalPreviewViewModelProfileV1(
  profile: LocalPreviewViewModelProfileNameV1,
  actual: number,
): void {
  const limit = localPreviewViewModelProfileV1[profile];
  if (!Number.isSafeInteger(actual) || actual < 0 || actual > limit) {
    throw new LocalPreviewViewModelProfileError(profile, actual, limit);
  }
}
