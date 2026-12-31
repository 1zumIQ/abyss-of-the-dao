'use client';
import type { WorkshopDraftAssetPreviewTargetV1, WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import { readFailureIdHeader, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import {
  parseRetryAfterMilliseconds,
  recordWorkshopRequestFailure,
  WorkshopDataError,
} from '@daoyuan/workshop-client/data';
import * as Effect from 'effect/Effect';

import { draftPath, encoded } from './request';

export function draftAssetPreviewPath(
  target: WorkshopDraftAssetPreviewTargetV1,
): string {
  return draftPath(
    target.draftId,
    `/assets/${encoded(target.assetId)}/preview/${encoded(target.contentVersion)}`,
  );
}

/**
 * The bytes of a Draft image, read through its private preview, as a file an
 * upload accepts. The one Workshop read whose answer is not JSON, it fails and
 * is filed as the others are.
 */
export const readDraftImage = promiseFunction(Effect.fn('editor.authoring.read-draft-image')(function* (
  asset: Pick<WorkshopAuthoringAssetDescriptorV1, 'mimeType' | 'path' | 'previewTarget'>,
) {
  const endpoint = draftAssetPreviewPath(asset.previewTarget);
  const failed = (reason: WorkshopDataError['reason'], response: Response | null, cause?: unknown) => {
    const error = new WorkshopDataError(
      reason,
      'The Draft image could not be read',
      response?.status ?? null,
      null,
      response === null ? null : parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
      response === null ? null : readFailureIdHeader(response.headers),
      { cause },
    );
    recordWorkshopRequestFailure(error, { subsystem: 'assets', operation: 'get_draft_asset_preview' }, {
      endpoint,
      status: error.status,
      failureId: error.failureId,
      requestId: response === null ? null : readRayIdHeader(response.headers),
    });
    return error;
  };
  const read = (cache: RequestCache) => portStep(() => fetch(endpoint, { credentials: 'same-origin', cache })).pipe(
    Effect.mapError((cause) => failed('request-failed', null, cause)),
  );
  let response = yield* read('default');
  // Older immutable previews can survive a sign-out without a Cookie variant.
  // Refresh those bytes under the current session before using them for an upload.
  if (response.ok && response.headers.get('cache-control')?.includes('immutable')
    && !response.headers.get('vary')?.split(',').some((field) => field.trim().toLowerCase() === 'cookie')) {
    // Only the fresh response matters, even when discarding the old body fails.
    yield* portStep(() => response.body?.cancel()).pipe(Effect.ignore);
    response = yield* read('reload');
  }
  if (!response.ok) return yield* Effect.fail(failed('http-status', response));
  const blob = yield* portStep(() => response.blob()).pipe(
    Effect.mapError((cause) => failed('response-interrupted', response, cause)),
  );
  return new File([blob], asset.path.split('/').at(-1)!, { type: blob.type || asset.mimeType });
}));
