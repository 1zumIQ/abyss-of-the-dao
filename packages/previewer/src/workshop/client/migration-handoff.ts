'use client';

/**
 * A copy migration handed from the Settings dialog to Local Preview. It
 * carries only the source's manually installed packages and the bridge
 * session it was decided in: Local Preview reads the current card again and
 * adds the packages there, so nothing of the old installation is written.
 */
export type WorkshopMigrationHandoff = Readonly<{
  sourceLabel: string;
  packages: readonly Readonly<{ packageId: string; displayName: string }>[];
  bridgeReleaseId: string;
  bridgeGeneration: number;
}>;

let pending: WorkshopMigrationHandoff | null = null;
const listeners = new Set<() => void>();

/** Replaces any handoff not yet taken. */
export function publishWorkshopMigrationHandoff(handoff: WorkshopMigrationHandoff): void {
  pending = Object.freeze({
    ...handoff,
    packages: Object.freeze(handoff.packages.map((item) => Object.freeze({ ...item }))),
  });
  for (const listener of [...listeners]) listener();
}

/** One-shot: the first consumer owns the handoff and later reads see none. */
export function takeWorkshopMigrationHandoff(): WorkshopMigrationHandoff | null {
  const taken = pending;
  pending = null;
  return taken;
}

export function hasWorkshopMigrationHandoff(): boolean {
  return pending !== null;
}

export function subscribeWorkshopMigrationHandoff(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
