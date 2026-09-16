import {
  LOCAL_PREVIEW_CLOSURE_BUDGET_V1,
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
 * One check's view-model budget. These are structural multiples of the single
 * installation closure (`LOCAL_PREVIEW_CLOSURE_BUDGET_V1`) rather than
 * independent limits, so raising the closure capacity raises the whole view
 * model with it and a dimension can never contradict the closure that produced
 * it.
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
  // Nodes are packages plus the card's selected components; the Tavern host
  // bounds the selected components by the same package ceiling.
  graphNodes: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.releases * 2,
  // An edge merges facts and every unresolved relation is a fact, so one entry
  // budget covers the whole per-side relation payload.
  graphEdges: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries,
  graphUnresolvedRelations: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries,
  graphRelationFactsPerSide: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries,
  // The install list is one verified closure plus the one being checked.
  packageSelections: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.releases * 2,
  // The diff covers both sides of the graph and every entry they carry.
  diffNodeItems: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.releases * 4,
  diffEntryItems: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries * 2,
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
