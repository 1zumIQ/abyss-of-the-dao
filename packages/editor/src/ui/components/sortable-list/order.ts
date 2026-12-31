'use client';
/**
 * Reorders a collection using domain identities. Missing or unchanged targets
 * intentionally produce no mutation so callers do not issue a redundant CAS.
 */
export function reorderByIdentity(
  order: readonly string[],
  activeId: string,
  overId: string,
): readonly string[] | null {
  const activeIndex = order.indexOf(activeId);
  const overIndex = order.indexOf(overId);
  if (activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) return null;
  const next = order.filter((_, index) => index !== activeIndex);
  next.splice(overIndex, 0, activeId);
  return next;
}

export function moveByOffset(
  order: readonly string[],
  activeId: string,
  offset: -1 | 1,
): readonly string[] | null {
  const activeIndex = order.indexOf(activeId);
  const overId = order[activeIndex + offset];
  if (activeIndex < 0 || overId === undefined) return null;
  return reorderByIdentity(order, activeId, overId);
}
