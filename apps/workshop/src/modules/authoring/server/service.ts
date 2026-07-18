import 'server-only';

import {
  createPackageDraftInputSchema,
  saveAuthoringDraftInputSchema,
  workshopDraftIdSchema,
  workshopPackageRecordIdSchema,
  workshopWorkItemIdSchema,
  WorkshopAuthoringError,
  type CreatedPackageDraft,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain';
import { v7 as uuidV7 } from 'uuid';

import { encodeAuthoringDraftForStorage } from './draft-storage';
import type { WorkshopAuthoringPersistence } from './persistence';

export type WorkshopIdGenerator = () => string;

const failureMessages = {
  DRAFT_NOT_FOUND: 'The requested Workshop draft does not exist',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
  MUTABLE_DRAFT_QUOTA_EXCEEDED: 'The publisher mutable draft quota would be exceeded',
  PACKAGE_SLUG_CONFLICT: 'The Workshop package slug is already in use',
  PROFILE_USAGE_NOT_FOUND: 'The Workshop publisher usage record does not exist',
} as const;

function unwrapPersistenceResult<Value>(
  result: { ok: true; value: Value } | { ok: false; code: keyof typeof failureMessages },
): Value {
  if (result.ok) return result.value;
  throw new WorkshopAuthoringError(result.code, failureMessages[result.code]);
}

export function createWorkshopAuthoringService(
  persistence: WorkshopAuthoringPersistence,
  generateId: WorkshopIdGenerator = uuidV7,
) {
  return Object.freeze({
    async createPackageDraft(input: unknown): Promise<CreatedPackageDraft> {
      const parsed = createPackageDraftInputSchema.parse(input);
      const result = await persistence.createPackageDraft({
        input: parsed,
        packageRecordId: workshopPackageRecordIdSchema.parse(generateId()),
        workItemId: workshopWorkItemIdSchema.parse(generateId()),
        draftId: workshopDraftIdSchema.parse(generateId()),
        encodedDraft: encodeAuthoringDraftForStorage(parsed.draft),
      });
      return unwrapPersistenceResult(result);
    },

    async saveDraft(input: unknown): Promise<SavedAuthoringDraft> {
      const parsed = saveAuthoringDraftInputSchema.parse(input);
      const result = await persistence.saveDraft({
        input: parsed,
        encodedDraft: encodeAuthoringDraftForStorage(parsed.draft),
      });
      return unwrapPersistenceResult(result);
    },
  });
}
