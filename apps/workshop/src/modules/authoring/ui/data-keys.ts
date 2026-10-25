/**
 * Authoring SWR keys describe resource identity only. Authentication
 * state is isolated by the Workshop data provider's cache scope and must
 * never be added to these tuples.
 */
export const authoringDataKeys = Object.freeze({
  dashboard: () => (
    ['workshop-data', 'authoring', 'dashboard'] as const
  ),
  validationRun: (draftId: string, validationRunId: string) => (
    [
      'workshop-data',
      'authoring',
      'validation-run',
      draftId,
      validationRunId,
    ] as const
  ),
  validationFindings: (
    draftId: string,
    validationRunId: string,
    offset: number,
  ) => (
    [
      'workshop-data',
      'authoring',
      'validation-findings',
      draftId,
      validationRunId,
      offset,
    ] as const
  ),
  draftDiff: (draftId: string, revision: number) => (
    ['workshop-data', 'authoring', 'draft-diff', draftId, revision] as const
  ),
  draftRelations: (draftId: string, revision: number) => (
    ['workshop-data', 'authoring', 'draft-relations', draftId, revision] as const
  ),
  draftResolutionPreview: (draftId: string, revision: number) => (
    [
      'workshop-data',
      'authoring',
      'resolution-preview',
      draftId,
      revision,
    ] as const
  ),
  registryTargetSearch: (query: string) => (
    ['workshop-data', 'registry', 'target-search', query] as const
  ),
});

/**
 * Successful Authoring command handlers revalidate only these exact
 * resources, keeping each operation's invalidations beside its keys.
 */
export const authoringDataInvalidations = Object.freeze({
  packageChanged: () => (
    [authoringDataKeys.dashboard()] as const
  ),
});
