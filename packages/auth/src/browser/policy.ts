import type {
  AuthPlanDecision,
  AuthPlanInput,
  AuthSessionTransport,
} from './types';

function cookieNavigation(input: AuthPlanInput): 'popup' | 'redirect' | 'external-browser' {
  switch (input.surface) {
    case 'wiki-top-level':
    case 'workshop-top-level':
      return input.preferredTopLevelNavigation;
    case 'wiki-iframe':
    case 'tauri-wiki-iframe':
    case 'workshop-tavern-iframe':
      return input.capabilities.externalBrowser === 'available'
        ? 'external-browser'
        : 'popup';
  }
}

function cookieTransport(input: AuthPlanInput): Exclude<AuthSessionTransport, 'dpop'> {
  switch (input.surface) {
    case 'wiki-top-level':
    case 'workshop-top-level':
      return 'primary-cookie';
    case 'wiki-iframe':
    case 'tauri-wiki-iframe':
    case 'workshop-tavern-iframe':
      return 'embed-cookie';
  }
}

export function selectAuthPlan(input: AuthPlanInput): AuthPlanDecision {
  const transport = cookieTransport(input);
  if (transport === 'primary-cookie' || (
    input.capabilities.externalBrowser === 'unavailable'
    && (input.surface === 'wiki-iframe' || input.surface === 'workshop-tavern-iframe')
  )) {
    return {
      kind: 'selected',
      plan: {
        kind: 'cookie-session',
        navigation: cookieNavigation(input),
        session: transport,
      },
    };
  }

  if (input.capabilities.embedCookieRoundTrip === 'available') {
    return {
      kind: 'selected',
      plan: {
        kind: 'cookie-session',
        navigation: cookieNavigation(input),
        session: transport,
      },
    };
  }
  if (input.capabilities.embedCookieRoundTrip === 'unknown') {
    return { kind: 'indeterminate', reason: 'capability-unknown' };
  }

  if (
    input.surface === 'tauri-wiki-iframe'
    && input.accessClass === 'consumer'
    && input.consumerPolicyId !== null
    && input.capabilities.dpopKey === 'available'
  ) {
    return {
      kind: 'selected',
      plan: {
        kind: 'dpop-consumer',
        navigation: input.capabilities.externalBrowser === 'available'
          ? 'external-browser'
          : 'popup',
        session: 'dpop',
        consumerPolicyId: input.consumerPolicyId,
      },
    };
  }

  if (
    input.surface === 'tauri-wiki-iframe'
    && input.accessClass === 'consumer'
    && input.consumerPolicyId !== null
    && input.capabilities.dpopKey === 'unknown'
  ) {
    return { kind: 'indeterminate', reason: 'capability-unknown' };
  }

  // Workshop high-risk paths and ordinary Wiki iframe flows stay Cookie-only.
  return { kind: 'unavailable', reason: 'capability-unavailable' };
}
