import 'server-only';

import type { AuthoringDraftDataV2 } from '@/modules/content/domain';
import {
  hasWorkshopPackageMutationCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';

export type WorkshopAuthoringCurrentDraftSource = Readonly<{
  draftId: string;
  revision: number;
  packageRecordId: string;
  packageId: string;
  packageType: 'dlc' | 'mod';
  ownerProfileId: string | null;
  baseReleaseId: string | null;
  draft: AuthoringDraftDataV2;
}>;

export interface WorkshopAuthoringCurrentDraftSourcePersistence<Transaction> {
  readCurrentDraftSource(
    transaction: Transaction,
    draftId: string,
  ): Promise<WorkshopAuthoringCurrentDraftSource | null>;
}

export class WorkshopAuthoringCurrentDraftSourceIntegrityError extends Error {
  constructor(options?: ErrorOptions) {
    super('The current Workshop Draft failed storage integrity validation', options);
    this.name = 'WorkshopAuthoringCurrentDraftSourceIntegrityError';
  }
}

export function canReadWorkshopAuthoringCurrentDraft(
  actor: WorkshopActor,
  source: WorkshopAuthoringCurrentDraftSource,
): boolean {
  return hasWorkshopPackageMutationCapability(
    actor,
    source.packageType,
    source.ownerProfileId,
    'edit_owned_mod',
  );
}
