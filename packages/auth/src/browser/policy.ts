import {
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';

import type { AuthNavigation, AuthSurface } from './types';

/** Whether the surface runs inside another page, where only an embed Cookie can hold the session. */
export function isEmbeddedAuthSurface(surface: AuthSurface): boolean {
  switch (surface) {
    case 'wiki-iframe':
    case 'workshop-tavern-iframe':
      return true;
    case 'wiki-top-level':
    case 'workshop-top-level':
      return false;
  }
}

/**
 * How a sign-in leaves the page, decided by the document's lifetime: only a
 * top-level page with nothing to lose is replaced. The browser's identity or
 * window size never decides it.
 */
export function selectAuthNavigation(input: Readonly<{
  surface: AuthSurface;
  /** A verified host offers to open the system browser for this frame. */
  externalBrowser: boolean;
  /** The caller's document holds work that a navigation would lose. */
  preserveDocument: boolean;
}>): AuthNavigation {
  if (!isEmbeddedAuthSurface(input.surface)) return input.preserveDocument ? 'new-tab' : 'redirect';
  return input.externalBrowser ? 'external-browser' : 'new-tab';
}

/**
 * Whether an embed whose Cookie cannot return may take a DPoP grant for the
 * consumer instead. Every other pair signs in with a Cookie only.
 */
export function acceptsDpopConsumer(surface: AuthSurface, consumerPolicyId: ConsumerPolicyId): boolean {
  return surface === 'wiki-iframe' || (
    surface === 'workshop-tavern-iframe'
    && consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID
  );
}
