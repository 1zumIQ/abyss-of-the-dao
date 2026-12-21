'use client';

import type { WorkshopTavernMigrationPackages, WorkshopTavernInstallationInspectionV1 } from '@daoyuan/domain/tavern';

import { createOneShotHandoff } from './one-shot-handoff';

/**
 * A copy migration handed from the Settings dialog to Local Preview. It
 * carries manual packages, any requested native switches and the bridge
 * session it was decided in: Local Preview reads the current card again and
 * adds the packages there, so nothing of the old installation is written.
 */
export type WorkshopMigrationHandoff = Readonly<{
  sourceLabel: string;
  switches?: NonNullable<WorkshopTavernInstallationInspectionV1['switchSources']>[number]['switches'];
  packages: WorkshopTavernMigrationPackages;
  bridgeReleaseId: string;
  bridgeGeneration: number;
}>;

/** The page's one pending handoff of this kind; Local Preview consumes it. */
export const workshopMigrationHandoff = createOneShotHandoff<WorkshopMigrationHandoff>();
const handoff = workshopMigrationHandoff;

/** Replaces any handoff not yet taken. */
export const publishWorkshopMigrationHandoff = handoff.publish;

/** One-shot: the first consumer owns the handoff and later reads see none. */
export const takeWorkshopMigrationHandoff = handoff.take;

export const hasWorkshopMigrationHandoff = handoff.has;

export const subscribeWorkshopMigrationHandoff = handoff.subscribe;
