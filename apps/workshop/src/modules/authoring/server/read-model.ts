import 'server-only';

import type { SanitizedWorkshopError } from '@/platform/observability';

import type {
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEditorBasicV1,
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringEditorRelationsV1,
  WorkshopAuthoringEntryListV1,
  WorkshopAuthoringEntryReadModelV1,
  WorkshopAuthoringReadmeReadModelV1,
  WorkshopAuthoringOpeningPresetsReadModelV1,
  WorkshopAuthoringStyleListV1,
  WorkshopAuthoringStyleReadModelV1,
} from '@/modules/authoring/domain/editor-read-model';
import { MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES } from '@/platform/browser-json';

// Every authoring read projection shares the browser/RSC response ceiling.
export const WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES =
  MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES;

export type WorkshopAuthoringReadModelErrorCode =
  | 'AUTHORING_READ_MODEL_INTEGRITY_FAILED'
  | 'AUTHORING_SECTION_TOO_LARGE';

const workshopAuthoringReadModelErrorIdentities = new WeakSet<object>();

export class WorkshopAuthoringReadModelError extends Error {
  constructor(
    readonly code: WorkshopAuthoringReadModelErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopAuthoringReadModelError';
    workshopAuthoringReadModelErrorIdentities.add(this);
  }
}

function isAuthenticWorkshopAuthoringReadModelError(
  error: unknown,
): error is WorkshopAuthoringReadModelError {
  return typeof error === 'object'
    && error !== null
    && workshopAuthoringReadModelErrorIdentities.has(error);
}

/** Project only the read owner's stable classification, never draft content. */
export function projectWorkshopAuthoringReadModelError(
  error: unknown,
): SanitizedWorkshopError {
  if (!isAuthenticWorkshopAuthoringReadModelError(error)) {
    return { kind: 'UnknownFailure' };
  }
  return { kind: 'WorkshopAuthoringReadModelError', code: error.code };
}

/**
 * Request-local source shared by the editor layout and its active leaf page.
 * Asset metadata is resolved while the database transaction is open; section
 * projections stay lazy so an oversized sibling section cannot break the
 * section the author is currently opening.
 */
export type WorkshopAuthoringEditorPageBundle = Readonly<{
  authoringMode?: 'full' | 'single_character';
  editor: WorkshopAuthoringEditorReadModelV1;
  assets: WorkshopAuthoringAssetsReadModelV1;
  getBasic: () => WorkshopAuthoringEditorBasicV1;
  getRelations: () => WorkshopAuthoringEditorRelationsV1;
  getEntryList: () => WorkshopAuthoringEntryListV1;
  getEntry: (entryId: string) => WorkshopAuthoringEntryReadModelV1 | null;
  getReadme: () => WorkshopAuthoringReadmeReadModelV1;
  getOpeningPresets: () => WorkshopAuthoringOpeningPresetsReadModelV1;
  getStyleList: () => WorkshopAuthoringStyleListV1;
  getStyle: (path: string) => WorkshopAuthoringStyleReadModelV1 | null;
}>;
