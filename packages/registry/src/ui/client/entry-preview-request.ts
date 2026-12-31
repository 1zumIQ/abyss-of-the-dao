'use client';

import type * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { workshopModalAssetCodecV4, type WorkshopModalAssetEnvelopeV4 } from '@daoyuan/domain/modal-asset';
import { requestWorkshopData, WorkshopDataError } from '@daoyuan/workshop-client/data';
import { workshopEntryPreviewApiPath, type WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';

// A same-origin Referer could otherwise include the local directory query.
export const fetchPublicPreview: typeof fetch = (input, init) => fetch(input, {
  ...init, credentials: 'omit', cache: 'default', referrerPolicy: 'no-referrer', redirect: 'error',
});

/** Reads one entry's published preview asset, refusing one that names another entry. */
export function readEntryPreview(
  request: typeof fetch,
  entry: WorkshopModalEntryRouteParams,
  documentSha256?: string,
): Effect.Effect<WorkshopModalAssetEnvelopeV4, WorkshopDataError> {
  return portStep((signal) => requestWorkshopData(
    workshopEntryPreviewApiPath(entry),
    workshopModalAssetCodecV4.currentSchema.refine(({ data }) => (
      data.packageId === entry.packageId && data.version === entry.version && data.entryId === entry.entryId
      && (documentSha256 === undefined || data.source?.documentSha256 === documentSha256)
    ), 'Preview names another entry'),
    { subsystem: 'registry', operation: 'read_entry_preview' },
    { fetch: request, signal, bodilessRefusals: true },
  ), (error) => error instanceof WorkshopDataError ? error : undefined);
}
