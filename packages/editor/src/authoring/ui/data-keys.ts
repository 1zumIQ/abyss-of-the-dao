import {
  AUTHORING_DASHBOARD_QUERY_FIELDS,
  type WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';

/**
 * Authoring SWR keys describe resource identity only. Authentication
 * state is isolated by the Workshop data provider's cache scope and must
 * never be added to these tuples.
 */
export const authoringDataKeys = Object.freeze({
  dashboardPage: (query: WorkshopAuthoringDashboardQueryV1) => (
    [
      'workshop-data',
      'authoring',
      'dashboard-page',
      ...AUTHORING_DASHBOARD_QUERY_FIELDS.map((field) => query[field]),
    ] as const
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
  /** The entry names the release change list shows; the draft diff carries entry IDs only. */
  releaseEntryLabels: (draftId: string, revision: number) => (
    ['workshop-data', 'authoring', 'release-entry-labels', draftId, revision] as const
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
  /** Published originals never change for an exact owner version. */
  replacementOriginal: (ownerId: string, entryId: string, ownerVersion: string) => (
    ['workshop-data', 'authoring', 'replacement-original', ownerId, entryId, ownerVersion] as const
  ),
  replacementTargets: (ownerId: string, ownerVersion: string) => (
    ['workshop-data', 'authoring', 'replacement-targets', ownerId, ownerVersion] as const
  ),
});

/**
 * Successful Authoring commands revalidate the affected resources, including
 * every cached Dashboard page. Keep invalidations beside their resource keys.
 */
export const authoringDataInvalidations = Object.freeze({
  packageChanged: () => (
    [((key: unknown) => Array.isArray(key)
      && key[0] === 'workshop-data'
      && key[1] === 'authoring'
      && key[2] === 'dashboard-page')] as const
  ),
});
