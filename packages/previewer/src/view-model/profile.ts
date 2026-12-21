import {
  LOCAL_PREVIEW_CLOSURE_BUDGET_V1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1 } from '@daoyuan/previewer/domain/limits';
import { localPreviewActualDiagnosticCodes } from '@daoyuan/previewer/domain/actual-state';
import { localPreviewCheckDiagnosticCodes } from '@daoyuan/previewer/domain/verdict';
import { localPreviewResolutionDiagnosticCodes } from '@daoyuan/previewer/domain/proposal';

// The copied report lists more IDs than the overlay.
export const LOCAL_PREVIEW_TAVERN_APPLY_EVIDENCE_OVERLAY_IDS = 4;
/** Directory names listed in one detail line before the rest is only counted. */
export const LOCAL_PREVIEW_DIRECTORY_ROW_LIMIT = 12;
export const LOCAL_PREVIEW_REPLACEMENT_POINTER_LIMIT_V1 = 16;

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
type LocalPreviewViewModelProfileNameV1 =
  | 'graphNodes'
  | 'graphEdges'
  | 'graphUnresolvedRelations'
  | 'graphRelationFactsPerSide'
  | 'packageSelections'
  | 'diffNodeItems'
  | 'diffEntryItems'
  | 'diagnostics'
  | 'diagnosticExplanations'
  | 'diagnosticDetails'
  | 'replacementTargets';

/**
 * The dimensions a check can fail on. Each one owns an assertion that runs
 * before the schema backstop of the same name; every other profile entry bounds
 * a quantity that an earlier assertion already covers (edges and unresolved
 * relations behind the per-side relation facts, the overlay behind the closed
 * diagnostic-code universe, the diff node list behind the graph node list) or
 * only truncates display data. Keeping the reported names separate is what lets
 * the failure copy stay exhaustive without inventing states no input can reach:
 * the assertion and the violation both take this name type, so a dimension that
 * is not on the list cannot be reported. The list itself is fixed by the profile
 * test, so widening what a check may blame is a deliberate, reviewed edit.
 */
export const localPreviewReportableProfileNamesV1 = [
  'graphNodes',
  'graphRelationFactsPerSide',
  'packageSelections',
  'diffEntryItems',
] as const satisfies readonly LocalPreviewViewModelProfileNameV1[];

type LocalPreviewReportableProfileNameV1 =
  typeof localPreviewReportableProfileNamesV1[number];

export const localPreviewViewModelProfileV1 = Object.freeze({
  // Nodes are packages plus the card's one core. A local card that recognizes
  // more packages than the closure's release ceiling trips this bound first,
  // and the reported dimension then names the graph rather than the closure.
  graphNodes: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.releases * 2,
  // Both sides of this graph accumulate independently, so an edge or an
  // unresolved relation can be counted twice over.
  graphEdges: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries * 2,
  graphUnresolvedRelations: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries * 2,
  // Relation declarations are per-node maps with no per-release ceiling, so this
  // shares the closure's record budget instead of deriving from a proven bound.
  graphRelationFactsPerSide: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries,
  // The install list is the graph's package nodes — actual and proposed, which
  // `assertDiffCoversState` proves the graph covers — plus the intent overlay's
  // removal entries, which belong to neither side and so are the one case where
  // this list can outgrow `graphNodes`.
  packageSelections: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.releases * 2,
  // The diff covers both sides of the graph: nodes are packages plus the
  // core, twice over.
  diffNodeItems: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.releases * 4,
  // Package entries are bounded by the closure; the card's own worldbook and
  // regex switches are bounded by the local snapshot input budget.
  diffEntryItems: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries
    + LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.localEntries,
  diagnostics: localPreviewDiagnosticCodeUniverseV1.length,
  diagnosticExplanations: 6,
  diagnosticDetails: 12,
  // Each target is named by a replacement entry of a release in the closure,
  // on the installed or the proposed side.
  replacementTargets: LOCAL_PREVIEW_CLOSURE_BUDGET_V1.entries * 2,
} as const satisfies Readonly<Record<LocalPreviewViewModelProfileNameV1, number>>);

/** Bounds each Registry name, version and range quoted in a resolution explanation. */
export const localPreviewResolutionExplanationNameMaxLengthV1 = 56;
export const localPreviewResolutionExplanationFactMaxLengthV1 = 40;
/** Facts listed in one explanation line before the rest is only counted. */
export const localPreviewResolutionExplanationListLimitV1 = 3;
/** Bounds each host value quoted in a diagnostic detail line. */
export const localPreviewDiagnosticDetailValueMaxLengthV1 = 160;

export class LocalPreviewViewModelProfileError extends Error {
  readonly code = 'LOCAL_PREVIEW_VIEW_MODEL_PROFILE_EXCEEDED' as const;

  constructor(
    readonly profile: LocalPreviewReportableProfileNameV1,
    readonly actual: number,
    readonly limit: number,
    options?: ErrorOptions,
  ) {
    super(`Local preview view-model profile exceeded: ${profile}`, options);
    this.name = 'LocalPreviewViewModelProfileError';
  }
}

/**
 * Only a dimension this check can be the first to exceed may fail it: the
 * parameter type is the reported set, so a dimension that has no schema-backed
 * name to report does not compile. It cannot tell whether a listed dimension is
 * shadowed by an earlier assertion — the profile test pins the list, and
 * `unified-diff.ts` carries the comment where such a shadow was removed. The
 * remaining profile entries stay as schema backstops behind these assertions and
 * as display truncation limits.
 */
export function assertLocalPreviewViewModelProfileV1(
  profile: LocalPreviewReportableProfileNameV1,
  actual: number,
): void {
  const limit = localPreviewViewModelProfileV1[profile];
  if (!Number.isSafeInteger(actual) || actual < 0 || actual > limit) {
    throw new LocalPreviewViewModelProfileError(profile, actual, limit);
  }
}
