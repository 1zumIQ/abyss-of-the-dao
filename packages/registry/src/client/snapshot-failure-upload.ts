import {
  workshopClientFailureHandle,
  type WorkshopClientFailureContext,
} from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureUpload } from '@daoyuan/workshop-observability/support';

/** Recent snapshot failures by diagnostic ID; a page shows at most the latest. */
const uploads = new Map<string, WorkshopFailureUpload>();
const RETAINED_UPLOADS = 8;

/**
 * Keeps the per-failure send of a snapshot failure the session reported, so the
 * failure panel, which receives only the diagnostic ID, can offer it. Returns
 * the ID the upload carries: the one the session's report used.
 */
export function rememberSnapshotFailureUpload(error: unknown, context: WorkshopClientFailureContext): string | null {
  const handle = workshopClientFailureHandle(error, context);
  if (handle.failureId === null || handle.upload === null) return handle.failureId;
  uploads.delete(handle.failureId);
  uploads.set(handle.failureId, handle.upload);
  if (uploads.size > RETAINED_UPLOADS) uploads.delete(uploads.keys().next().value!);
  return handle.failureId;
}

/** The send for the snapshot failure shown under `failureId`, or null once it is no longer known. */
export function snapshotFailureUpload(failureId: string | null | undefined): WorkshopFailureUpload | null {
  return failureId === null || failureId === undefined ? null : uploads.get(failureId) ?? null;
}
