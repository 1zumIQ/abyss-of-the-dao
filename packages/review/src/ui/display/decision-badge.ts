/**
 * One tone for the review decision on every review surface, following
 * docs/architecture/design-system.md: awaiting review is waiting, approval is completed and
 * rejection is rejected.
 */
export function reviewDecisionBadgeVariant(
  outcome: 'approved' | 'rejected' | null,
): 'info' | 'success' | 'destructive' {
  if (outcome === null) return 'info';
  return outcome === 'approved' ? 'success' : 'destructive';
}
