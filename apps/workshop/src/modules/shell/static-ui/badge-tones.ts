/**
 * Badge variants for facts that recur across Workshop pages, so the same fact looks the same
 * in the Creation Center, editor, review and administration. Status tones follow
 * docs/architecture/design-system.md: success for completed, info for waiting or in progress,
 * warning for attention, destructive for failed or blocked, and outline for neutral metadata.
 */
export function packageTypeBadgeVariant(packageType: 'mod' | 'dlc'): 'default' | 'secondary' {
  return packageType === 'dlc' ? 'default' : 'secondary';
}

export function availabilityBadgeVariant(availability: string): 'success' | 'destructive' {
  return availability === 'available' ? 'success' : 'destructive';
}

export function severityBadgeVariant(severity: 'error' | 'warning' | 'info'): 'destructive' | 'warning' | 'info' {
  return severity === 'error' ? 'destructive' : severity;
}
