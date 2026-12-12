'use client';

/**
 * Badge variants for entry flags, so an entry reads the same in the public release views and in
 * review. Enabled entries take the category tone and disabled ones the neutral outline; recursive
 * activation stands out against the neutral recursion-safe flag.
 */
export function entryEnabledBadgeVariant(enabled: boolean): 'secondary' | 'outline' {
  return enabled ? 'secondary' : 'outline';
}

export function entryRecursionBadgeVariant(recursionSafe: boolean): 'outline' | 'default' {
  return recursionSafe ? 'outline' : 'default';
}
