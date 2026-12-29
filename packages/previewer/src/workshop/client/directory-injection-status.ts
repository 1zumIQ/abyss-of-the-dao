'use client';

import type { WorkshopPreviewWorkerViewState } from '@daoyuan/previewer/worker/protocol';

type CapturedInjection = NonNullable<NonNullable<WorkshopPreviewWorkerViewState['card']>['injection']>['live'];

/**
 * What Local Preview's current Tavern capture says about the card's directories, for the Settings dialog: it stands
 * outside the Preview session, and an installation inspection does not read the primary worldbook. Null while no
 * capture is current, as after any write to Tavern.
 */
let current: CapturedInjection = null;
const listeners = new Set<() => void>();

export function publishCapturedDirectoryInjection(status: CapturedInjection): void {
  if (status === current) return;
  current = status;
  for (const listener of [...listeners]) listener();
}

export function getCapturedDirectoryInjection(): CapturedInjection {
  return current;
}

export function subscribeCapturedDirectoryInjection(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
