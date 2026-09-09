export const localPreviewViewModelProfileV1 = Object.freeze({
  graphNodes: 128,
  graphEdges: 1_024,
  graphUnresolvedRelations: 256,
  graphRelationFactsPerSide: 1_280,
  packageSelections: 128,
  diffNodeItems: 128,
  diffEntryItems: 4_096,
  diagnostics: 64,
  diagnosticExplanations: 6,
  diagnosticDetails: 12,
  minimumConflictNodeIds: 128,
  minimumConflictEdgeIds: 256,
  minimumConflictUnresolvedRelationIds: 128,
} as const);

export const localPreviewViewModelTextMaxLengthV1 = 2_048;
export const localPreviewResolutionExplanationMaxLengthV1 = 280;
export const localPreviewDiagnosticDetailMaxLengthV1 = 768;

export type LocalPreviewViewModelProfileNameV1 =
  keyof typeof localPreviewViewModelProfileV1;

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
