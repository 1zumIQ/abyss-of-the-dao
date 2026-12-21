'use client';

import type { WorkshopTavernInstallationInspectionV1 } from '@daoyuan/domain/tavern';

import type { WorkshopMigrationHandoff } from './migration-handoff';
import { createOneShotHandoff } from './one-shot-handoff';

/**
 * Deletion of the current card's own installation, handed from the Settings
 * dialog to Local Preview with the bridge session it was decided in. Local
 * Preview reads the card again, removes every extension and built-in DLC from
 * the preview, and the user saves: a save that then installs nothing also
 * deletes the named Workshop worldbook.
 */
export type WorkshopInstallationDeletionHandoff = Pick<WorkshopMigrationHandoff, 'bridgeReleaseId' | 'bridgeGeneration'>
  & Pick<WorkshopTavernInstallationInspectionV1['records'][number], 'worldbookName'>;

/** The page's one pending handoff of this kind; Local Preview consumes it. */
export const workshopInstallationDeletionHandoff = createOneShotHandoff<WorkshopInstallationDeletionHandoff>();
const handoff = workshopInstallationDeletionHandoff;

/** Replaces any deletion not yet taken. */
export const publishWorkshopInstallationDeletionHandoff = handoff.publish;

/** One-shot: the first consumer owns the deletion and later reads see none. */
export const takeWorkshopInstallationDeletionHandoff = handoff.take;

export const hasWorkshopInstallationDeletionHandoff = handoff.has;

export const subscribeWorkshopInstallationDeletionHandoff = handoff.subscribe;
