import 'server-only';

import type { AuthoringDraftDataV1 } from '@/modules/content/domain';
import {
  hasWorkshopCapability,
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
  draft: AuthoringDraftDataV1;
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
  if (actor.status !== 'active') return false;
  if (source.packageType === 'dlc') {
    return hasWorkshopCapability(actor, 'manage_dlc');
  }
  return source.ownerProfileId === actor.profileId
    && hasWorkshopCapability(actor, 'edit_owned_mod');
}
