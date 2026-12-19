import 'server-only';

import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';


import type {
  WorkshopAuthoringMode,
  WorkshopDraftEditorSection,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEditorBasicV1,
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringEditorRelationsV1,
  WorkshopAuthoringEntryList,
  WorkshopAuthoringEntryReadModel,
  WorkshopAuthoringReadmeReadModelV1,
  WorkshopAuthoringOpeningPresetsReadModelV1,
  WorkshopAuthoringStyleListV1,
  WorkshopAuthoringStyleReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import {
  encodeValidatedWorkshopBrowserJson,
  MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES,
  WorkshopBrowserJsonResponseTooLargeError,
  type EncodedWorkshopBrowserJson,
} from '@daoyuan/workshop-client/server/browser-json';

// Every authoring read projection shares the browser/RSC response ceiling.
export const WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES =
  MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES;

type WorkshopAuthoringReadModelErrorCode =
  | 'AUTHORING_READ_MODEL_INTEGRITY_FAILED'
  | 'AUTHORING_SECTION_TOO_LARGE';

const workshopAuthoringReadModelErrorIdentities = new WeakSet<object>();

export class WorkshopAuthoringReadModelError extends Error {
  readonly releasePublicationId: string | undefined;

  constructor(
    readonly code: WorkshopAuthoringReadModelErrorCode,
    message: string,
    options?: ErrorOptions & Readonly<{ releasePublicationId?: string }>,
  ) {
    super(message, options);
    this.name = 'WorkshopAuthoringReadModelError';
    this.releasePublicationId = options?.releasePublicationId;
    workshopAuthoringReadModelErrorIdentities.add(this);
  }
}

/**
 * Serializes one validated authoring read once and bounds those exact bytes.
 * Read projections are not measured separately: each transport bounds the
 * bytes it emits, HTTP here and RSC pages at their props.
 */
export function encodeAuthoringReadResponse<Envelope>(
  section: string,
  envelope: Envelope,
): EncodedWorkshopBrowserJson<Envelope> {
  try {
    return encodeValidatedWorkshopBrowserJson(envelope, WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES);
  } catch (error) {
    if (!(error instanceof WorkshopBrowserJsonResponseTooLargeError)) throw error;
    throw new WorkshopAuthoringReadModelError(
      'AUTHORING_SECTION_TOO_LARGE',
      `Workshop editor ${section} response exceeds its safe response limit`,
      { cause: error },
    );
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

export type WorkshopAuthoringEditorPageSection = keyof EditorPageContent;

export type WorkshopAuthoringEditorPageRequest<
  Section extends WorkshopAuthoringEditorPageSection = WorkshopAuthoringEditorPageSection,
> = Section extends 'entries' ? Readonly<{ section: Section; entryId?: string }>
  : Section extends 'assets' ? Readonly<{ section: Section; path?: string }>
  : Readonly<{ section: Section }>;

/** The request for `section`, selecting the entry (`entries`) or style path (`assets`) `selection` names. */
export function workshopAuthoringEditorPageRequest(
  section: WorkshopAuthoringEditorPageSection,
  selection?: string,
): WorkshopAuthoringEditorPageRequest {
  if (section === 'entries') return { section, entryId: selection };
  if (section === 'assets') return { section, path: selection };
  return { section };
}

type EditorLeafContext = Readonly<{
  packageId: string;
  editable: boolean;
  redirectSection: null;
}>;

/** Only a resource replacement defers its private read until after the database snapshot. */
export type DraftEntryRead = WorkshopAuthoringEntryReadModel | (() => Promise<WorkshopAuthoringEntryReadModel>);

type EditorPageContent<Entry = WorkshopAuthoringEntryReadModel> = {
  shell: Readonly<{ editor: WorkshopAuthoringEditorReadModelV1; canManageRelations: boolean }>;
  basic: Readonly<{
    basic: WorkshopAuthoringEditorBasicV1;
    /** Every image, except that a read-only full-mode page carries only the cover. */
    assets: WorkshopAuthoringAssetsReadModelV1;
    entry: Entry | null;
  }> & EditorLeafContext;
  relations: Readonly<{ relations: WorkshopAuthoringEditorRelationsV1 }> & EditorLeafContext;
  entries: Readonly<{
    entryList: WorkshopAuthoringEntryList;
    selectedEntry: Entry | null;
    assets: WorkshopAuthoringAssetsReadModelV1;
  }> & EditorLeafContext;
  readme: Readonly<{
    readme: WorkshopAuthoringReadmeReadModelV1;
    assets: WorkshopAuthoringAssetsReadModelV1;
  }> & EditorLeafContext;
  assets: Readonly<{
    styleList: WorkshopAuthoringStyleListV1;
    selectedStyle: WorkshopAuthoringStyleReadModelV1 | null;
    assets: WorkshopAuthoringAssetsReadModelV1;
  }> & EditorLeafContext;
  'opening-presets': Readonly<{
    basic: WorkshopAuthoringEditorBasicV1;
    openingPresets: WorkshopAuthoringOpeningPresetsReadModelV1;
  }> & EditorLeafContext;
};

/** Only the active leaf's content is loaded, within one database snapshot. */
export type WorkshopAuthoringEditorPageBundle<
  Section extends WorkshopAuthoringEditorPageSection = WorkshopAuthoringEditorPageSection,
  Entry = WorkshopAuthoringEntryReadModel,
> = {
  [Key in Section]: Readonly<{
    section: Key;
    authoringMode: WorkshopAuthoringMode;
  }> & EditorPageContent<Entry>[Key];
}[Section];

/**
 * A leaf the draft's authoring mode does not show: `redirectSection` names the
 * section it shows instead, and none of the leaf's content was read.
 */
export type WorkshopAuthoringEditorPageRedirect<
  Section extends WorkshopAuthoringEditorPageSection = WorkshopAuthoringEditorPageSection,
> = {
  [Key in Exclude<Section, 'shell'>]: Readonly<{
    section: Key;
    authoringMode: WorkshopAuthoringMode;
    redirectSection: WorkshopDraftEditorSection;
  }> & Readonly<Partial<Record<Exclude<keyof EditorPageContent[Key], 'redirectSection'>, undefined>>>;
}[Exclude<Section, 'shell'>];

export type WorkshopAuthoringEditorPageResult<
  Section extends WorkshopAuthoringEditorPageSection = WorkshopAuthoringEditorPageSection,
> = WorkshopAuthoringEditorPageBundle<Section, DraftEntryRead> | WorkshopAuthoringEditorPageRedirect<Section>;
