export const WORKSHOP_ENTRY_INDEX_STATE_EVENT =
  'daoyuan:workshop-entry-index-state' as const;

export function notifyWorkshopEntryIndexStateChanged(
  target: Window = window,
): void {
  const EventConstructor = (target as unknown as { Event: typeof Event }).Event;
  target.dispatchEvent(new EventConstructor(WORKSHOP_ENTRY_INDEX_STATE_EVENT));
}
