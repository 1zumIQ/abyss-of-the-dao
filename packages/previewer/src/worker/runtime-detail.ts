import { isWorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import { workshopTextBody, type WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import {
  localPreviewReplacementTargetKey,
  type LocalPreviewReplacementPreview,
  type LocalPreviewReplacementTarget,
} from '@daoyuan/previewer/domain/replacements';
import type { LocalPreviewClosureBudgetNameV1 } from '@daoyuan/previewer/domain/release-document-closure';
import {
  projectLocalPreviewPackageContentEntryDetailV1,
  LocalPreviewPackageContentInvariantError,
  type LocalPreviewPackageContentStateV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  LocalPreviewViewModelProfileError,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewRestoreChanges,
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
  replacements: LocalPreviewReplacementPreview | null;
  reportFailure: WorkshopPreviewWorkerFailureReporter;
  /** The exact published original a proposed target's patches were merged onto, or null when unavailable. */
  replacementOriginal(target: LocalPreviewReplacementTarget): WorkshopEntryPatchJson | null;
  /** What writing `content`, or the published original without it, over a built-in entry changes. */
  restoreChanges(entryId: string, content?: WorkshopEntryPatchJson): LocalPreviewRestoreChanges['changes'] | null;
  interactionNode(
    request: Readonly<{
      nodeKind: LocalPreviewInteractionNodeV1['kind'];
      ownerId: string;
    }>,
  ): LocalPreviewInteractionNodeV1 | null;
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
      const node = state.interactionNode(request);
      if (!node) return fail('PREVIEW_NOT_READY');
      return {
        channel: 'local-preview-detail',
        requestId: request.requestId,
        sessionRevision: request.sessionRevision,
        status: 'success',
        result: { kind: 'node', node },
      };
    }

    if (request.kind === 'replacement-body') {
      const { target } = request;
      const proposed = state.replacements?.comparisons.get(localPreviewReplacementTargetKey(target))?.after;
      const merged = proposed?.status === 'merged' && isWorkshopEntityEntryKind(proposed.kind) ? proposed : undefined;
      const body = merged && workshopTextBody(merged.content);
      const original = merged && workshopTextBody(state.replacementOriginal(merged));
      if (body === undefined || original === undefined) return fail('ENTRY_NOT_FOUND');
      return {
        channel: 'local-preview-detail',
        requestId: request.requestId,
        sessionRevision: request.sessionRevision,
        status: 'success',
        result: { kind: request.kind, detail: { target, original, body } },
      };
    }

    if (request.kind === 'restore-changes') {
      const { target } = request;
      const key = localPreviewReplacementTargetKey(target);
      const patched = state.replacements?.comparisons.get(key)?.after;
      const changes = state.replacements?.restores.has(key) && (!patched || patched.status === 'merged')
        ? state.restoreChanges(target.entryId, patched?.content) : null;
      if (!changes) return fail('ENTRY_NOT_FOUND');
      return {
        channel: 'local-preview-detail',
        requestId: request.requestId,
        sessionRevision: request.sessionRevision,
        status: 'success',
        result: { kind: request.kind, detail: { target, changes } },
      };
    }

    const content = state.readPackageContent(request.packageId, request.version);
    if (!content) return fail('PACKAGE_NOT_FOUND');
    const detail = projectLocalPreviewPackageContentEntryDetailV1(content, request.entryId);
    if (detail.entry.actualContentStatus === 'unverified') return fail('CONTENT_UNVERIFIED');
    return {
      channel: 'local-preview-detail',
      requestId: request.requestId,
      sessionRevision: request.sessionRevision,
      status: 'success',
      result: {
        kind: 'package-entry-content',
        detail,
      },
    };
  } catch (error) {
    if (error instanceof LocalPreviewPackageContentInvariantError && error.code === 'ENTRY_UNKNOWN') {
      return fail('ENTRY_NOT_FOUND');
    }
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
