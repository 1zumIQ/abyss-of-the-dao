import 'server-only';

import type {
  CreatePackageDraftInput,
  CreatedPackageDraft,
  SavedAuthoringDraft,
  SaveAuthoringDraftInput,
  WorkshopAuthoringErrorCode,
} from '@/modules/authoring/domain';

import type { EncodedAuthoringDraft } from './draft-storage';

export type PersistenceFailure = Readonly<{
  ok: false;
  code: WorkshopAuthoringErrorCode;
}>;

export type CreatePackageDraftRecord = Readonly<{
  input: CreatePackageDraftInput;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  encodedDraft: EncodedAuthoringDraft;
}>;

export type SaveAuthoringDraftRecord = Readonly<{
  input: SaveAuthoringDraftInput;
  encodedDraft: EncodedAuthoringDraft;
}>;

export interface WorkshopAuthoringPersistence {
  createPackageDraft(
    record: CreatePackageDraftRecord,
  ): Promise<{ ok: true; value: CreatedPackageDraft } | PersistenceFailure>;
  saveDraft(
    record: SaveAuthoringDraftRecord,
  ): Promise<{ ok: true; value: SavedAuthoringDraft } | PersistenceFailure>;
}
