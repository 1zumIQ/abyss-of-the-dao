/**
 * Auto-install surface gating.
 *
 * Install is gated on host surface presence (or explicit scanRules), never on
 * the count of currently eligible scan roots. Eligibility is re-evaluated on
 * each scan/refresh/mutation so empty chats and user-only chats still get an
 * observer + Tavern event bridge for later assistant messages.
 */

import type { ScanBoundary } from '../highlighting/scan-rules';

/** Structural SillyTavern chat host surface (`#chat`), not eligibility. */
export function hasTavernChatSurface(root: ScanBoundary): boolean {
  if (root instanceof Element) {
    // Root may be #chat itself or any descendant inside the chat tree.
    if (root.matches('#chat') || root.closest('#chat')) {
      return true;
    }
  }
  return root.querySelector('#chat') !== null;
}

/**
 * Whether default/auto install should proceed for this root.
 *
 * - Explicit `scanRules`: caller owns the surface contract → always install.
 * - Default rules: install only when the Tavern chat surface is present,
 *   even if zero roots are currently eligible.
 */
export function shouldAutoInstallOnSurface(
  root: ScanBoundary,
  options: { hasExplicitScanRules: boolean },
): boolean {
  if (options.hasExplicitScanRules) {
    return true;
  }
  return hasTavernChatSurface(root);
}
