import type { LocalPreviewClosureBudgetNameV1 } from '@daoyuan/previewer/domain/release-document-closure';
import {
  projectLocalPreviewPackageContentEntryDetailV1,
  projectLocalPreviewPackageContentInventoryV1,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  LocalPreviewViewModelProfileError,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewProfileViolationV1,
} from '@daoyuan/previewer/view-model';
import { RegistryClientProfileLimitExceededError } from '@daoyuan/domain/registry/snapshot';
import type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';

import type {
  WorkshopLocalPreviewDetailErrorCode,
  WorkshopLocalPreviewDetailRequest,
  WorkshopLocalPreviewDetailResponse,
} from './detail-protocol';
import { projectWorkshopWorkerException } from './worker-exception';

/** The closure error speaks the registry protocol's budget names. */
const closureBudgetNameByRegistryName = Object.freeze({
  previewReleases: 'releases',
  previewEntries: 'entries',
  previewReleaseDocumentBytes: 'releaseDocumentBytes',
} as const satisfies Readonly<Record<
  RegistryClientProfileLimitExceededError['budget'],
  LocalPreviewClosureBudgetNameV1
>>);

/**
 * The one place a thrown limit becomes the reported dimension: the action
 * failure carries it as a diagnostic, and the node-detail channel uses it to
 * answer with the same failure code. Null means the error is not a profile
 * limit at all.
 */
export function profileViolationForError(
  error: unknown,
): LocalPreviewProfileViolationV1 | null {
  if (error instanceof RegistryClientProfileLimitExceededError) {
    return Object.freeze({
      budget: closureBudgetNameByRegistryName[error.budget],
      actual: error.actual,
      limit: error.limit,
    });
  }
  if (error instanceof LocalPreviewViewModelProfileError) {
    return Object.freeze({
      budget: error.profile,
      actual: error.actual,
      limit: error.limit,
    });
  }
  return null;
}

/** The Worker state a selected-detail request reads, at request time. */
type WorkshopLocalPreviewDetailRequestState = Readonly<{
  latestRevision: number;
  reportFailure: WorkshopPreviewWorkerFailureReporter;
  /** Interaction nodes that include the requested one when the graph has it. */
  createInteractionProjection(
    request: Readonly<{
      nodeKind: LocalPreviewInteractionNodeV1['kind'];
      ownerId: string;
    }>,
  ): Readonly<{ nodes: readonly LocalPreviewInteractionNodeV1[] }>;
  readPackageContent(
    packageId: string,
    version: string,
  ): LocalPreviewPackageContentStateV1 | undefined;
}>;

/** Answers one selected node or package-entry detail request. */
export function respondToLocalPreviewDetailRequest(
  request: WorkshopLocalPreviewDetailRequest,
  state: WorkshopLocalPreviewDetailRequestState,
): WorkshopLocalPreviewDetailResponse {
  const fail = (
    code: WorkshopLocalPreviewDetailErrorCode,
    exception?: unknown,
    failureId?: string | null,
  ): WorkshopLocalPreviewDetailResponse => ({
    channel: 'local-preview-detail',
    requestId: request.requestId,
    sessionRevision: request.sessionRevision,
    status: 'error',
    code,
    ...(failureId ? { failureId } : {}),
    ...(exception instanceof Error ? { exception: projectWorkshopWorkerException(exception) } : {}),
  });
  if (request.sessionRevision !== state.latestRevision) {
    return {
      channel: 'local-preview-detail',
      requestId: request.requestId,
      sessionRevision: request.sessionRevision,
      status: 'stale',
    };
  }

  try {
    if (request.kind === 'node') {
      const node = state.createInteractionProjection(request).nodes.find((candidate) => (
        candidate.kind === request.nodeKind
        && candidate.ownerId === request.ownerId
      ));
      if (!node) return fail('PREVIEW_NOT_READY');
      return {
        channel: 'local-preview-detail',
        requestId: request.requestId,
        sessionRevision: request.sessionRevision,
        status: 'success',
        result: { kind: 'node', node },
      };
    }

    const content = state.readPackageContent(request.packageId, request.version);
    if (!content) return fail('PACKAGE_NOT_FOUND');
    const entry = projectLocalPreviewPackageContentInventoryV1(content).entries.find(
      (candidate) => candidate.entryId === request.entryId,
    );
    if (!entry) return fail('ENTRY_NOT_FOUND');
    if (entry.actualContentStatus === 'unverified') return fail('CONTENT_UNVERIFIED');
    return {
      channel: 'local-preview-detail',
      requestId: request.requestId,
      sessionRevision: request.sessionRevision,
      status: 'success',
      result: {
        kind: 'package-entry-content',
        detail: projectLocalPreviewPackageContentEntryDetailV1(
          content,
          request.entryId,
        ),
      },
    };
  } catch (error) {
    const profileViolation = profileViolationForError(error);
    if (profileViolation !== null) return fail('CLIENT_PROFILE_LIMIT_EXCEEDED', error);
    // The page reports this failure under the Worker record's ID.
    const failureId = state.reportFailure(error, {
      subsystem: 'local-preview',
      operation: 'worker detail projection',
    });
    return fail('INTERNAL', error, failureId);
  }
}
