import 'server-only';

import type {
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringDashboardV1,
  WorkshopAuthoringEditorBasicV1,
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringEditorRelationsV1,
  WorkshopAuthoringEntryListV1,
  WorkshopAuthoringEntryReadModelV1,
  WorkshopAuthoringReadmeReadModelV1,
  WorkshopAuthoringStyleListV1,
  WorkshopAuthoringStyleReadModelV1,
  WorkshopAuthoringValidationFindingsPageV1,
} from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import { MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES } from '@/platform/browser-json';

// Every authoring read projection shares the browser/RSC response ceiling.
export const WORKSHOP_AUTHORING_READ_RESPONSE_MAX_BYTES =
  MAX_WORKSHOP_BROWSER_JSON_RESPONSE_BYTES;

export type WorkshopAuthoringReadModelErrorCode =
  | 'AUTHORING_READ_MODEL_INTEGRITY_FAILED'
  | 'AUTHORING_SECTION_TOO_LARGE';

export class WorkshopAuthoringReadModelError extends Error {
  constructor(
    readonly code: WorkshopAuthoringReadModelErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopAuthoringReadModelError';
  }
}

export type WorkshopAuthoringEntryAddress = Readonly<{
  draftId: string;
  entryId: string;
}>;

export type WorkshopAuthoringStyleAddress = Readonly<{
  draftId: string;
  path: string;
}>;

export type WorkshopAuthoringValidationFindingsAddress = Readonly<{
  draftId: string;
  offset: number;
}>;

/**
 * Request-local source shared by the editor layout and its active leaf page.
 * Asset metadata is resolved while the database transaction is open; section
 * projections stay lazy so an oversized sibling section cannot break the
 * section the author is currently opening.
 */
export type WorkshopAuthoringEditorPageBundle = Readonly<{
  editor: WorkshopAuthoringEditorReadModelV1;
  assets: WorkshopAuthoringAssetsReadModelV1;
  getBasic: () => WorkshopAuthoringEditorBasicV1;
  getRelations: () => WorkshopAuthoringEditorRelationsV1;
  getEntryList: () => WorkshopAuthoringEntryListV1;
  getEntry: (entryId: string) => WorkshopAuthoringEntryReadModelV1 | null;
  getReadme: () => WorkshopAuthoringReadmeReadModelV1;
  getStyleList: () => WorkshopAuthoringStyleListV1;
  getStyle: (path: string) => WorkshopAuthoringStyleReadModelV1 | null;
}>;

export interface WorkshopAuthoringReadModel<Transaction> {
  readDashboard(
    transaction: Transaction,
    actor: WorkshopActor,
  ): Promise<WorkshopAuthoringDashboardV1>;
  readEditorShell(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopAuthoringEditorReadModelV1 | null>;
  readEditorPageBundle(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopAuthoringEditorPageBundle | null>;
  readEditorBasic(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopAuthoringEditorBasicV1 | null>;
  readEditorRelations(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopAuthoringEditorRelationsV1 | null>;
  readEntryList(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopAuthoringEntryListV1 | null>;
  readEntry(
    transaction: Transaction,
    actor: WorkshopActor,
    address: WorkshopAuthoringEntryAddress,
  ): Promise<WorkshopAuthoringEntryReadModelV1 | null>;
  readReadme(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopAuthoringReadmeReadModelV1 | null>;
  readStyleList(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopAuthoringStyleListV1 | null>;
  readStyle(
    transaction: Transaction,
    actor: WorkshopActor,
    address: WorkshopAuthoringStyleAddress,
  ): Promise<WorkshopAuthoringStyleReadModelV1 | null>;
  readAssets(
    transaction: Transaction,
    actor: WorkshopActor,
    draftId: string,
  ): Promise<WorkshopAuthoringAssetsReadModelV1 | null>;
  readValidationFindings(
    transaction: Transaction,
    actor: WorkshopActor,
    address: WorkshopAuthoringValidationFindingsAddress,
  ): Promise<WorkshopAuthoringValidationFindingsPageV1 | null>;
}
