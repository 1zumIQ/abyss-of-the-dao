import {
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';

import type { AuthPlan, AuthSurface } from './types';

/** Whether the surface runs inside another page, where only an embed Cookie can hold the session. */
export function isEmbeddedAuthSurface(surface: AuthSurface): boolean {
  switch (surface) {
    case 'wiki-iframe':
    case 'tauri-wiki-iframe':
    case 'workshop-tavern-iframe':
      return true;
    case 'wiki-top-level':
    case 'workshop-top-level':
      return false;
  }
}

/** The Cookie sign-in plan of a surface. A top-level surface never uses a host's external browser. */
export function selectCookieAuthPlan(input: Readonly<{
  surface: AuthSurface;
  externalBrowser: boolean;
  prefersRedirect: boolean;
}>): Extract<AuthPlan, { kind: 'cookie-session' }> {
  return isEmbeddedAuthSurface(input.surface)
    ? { kind: 'cookie-session', navigation: input.externalBrowser ? 'external-browser' : 'popup', session: 'embed-cookie' }
    : { kind: 'cookie-session', navigation: input.prefersRedirect ? 'redirect' : 'popup', session: 'primary-cookie' };
}

/**
 * The plan of an embed whose Cookie cannot return: a DPoP grant for a
 * registered surface and consumer, or null. Every other pair stays Cookie-only.
 */
export function selectDpopAuthPlan(input: Readonly<{
  surface: AuthSurface;
  consumerPolicyId: ConsumerPolicyId;
  dpopSupported: boolean;
  externalBrowser: boolean;
}>): Extract<AuthPlan, { kind: 'dpop-consumer' }> | null {
  const registered = input.surface === 'wiki-iframe'
    || input.surface === 'tauri-wiki-iframe'
    || (
      input.surface === 'workshop-tavern-iframe'
      && input.consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID
    );
  return registered && input.dpopSupported
    ? {
        kind: 'dpop-consumer',
        navigation: input.externalBrowser ? 'external-browser' : 'popup',
        session: 'dpop',
        consumerPolicyId: input.consumerPolicyId,
      }
    : null;
}
