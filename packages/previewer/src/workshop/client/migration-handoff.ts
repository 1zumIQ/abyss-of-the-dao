'use client';

import type { WorkshopTavernMigrationPackages, WorkshopTavernInstallationInspectionV1 } from '@daoyuan/domain/tavern';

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

let pending: WorkshopMigrationHandoff | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of [...listeners]) listener();
}

/** Replaces any handoff not yet taken. */
export function publishWorkshopMigrationHandoff(handoff: WorkshopMigrationHandoff): void {
  pending = handoff;
  notifyListeners();
}

/** One-shot: the first consumer owns the handoff and later reads see none. */
export function takeWorkshopMigrationHandoff(): WorkshopMigrationHandoff | null {
  const taken = pending;
  pending = null;
  if (taken !== null) notifyListeners();
  return taken;
}

export function hasWorkshopMigrationHandoff(): boolean {
  return pending !== null;
}

export function subscribeWorkshopMigrationHandoff(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
