import { describe, expect, it } from 'vitest';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { selectAuthPlan } from './policy';
import type { AuthCapabilities, AuthPlanInput, AuthSurface } from './types';

const AVAILABLE: AuthCapabilities = {
  embedCookieRoundTrip: 'available',
  dpopKey: 'unavailable',
  storageAccess: 'unknown',
  externalBrowser: 'unavailable',
};

function input(
  surface: AuthSurface,
  capabilities: AuthCapabilities = AVAILABLE,
): AuthPlanInput {
  return {
    surface,
    accessClass: 'full-session',
    capabilities,
    consumerPolicyId: null,
    preferredTopLevelNavigation: 'popup',
  };
}

describe('AuthPlanPolicy', () => {
  it.each([
    ['wiki-top-level', 'primary-cookie', 'popup'],
    ['wiki-iframe', 'embed-cookie', 'popup'],
    ['workshop-top-level', 'primary-cookie', 'popup'],
    ['workshop-tavern-iframe', 'embed-cookie', 'popup'],
  ] as const)('selects the stable Cookie plan for %s', (surface, session, navigation) => {
    expect(selectAuthPlan(input(surface))).toEqual({
      kind: 'selected',
      plan: { kind: 'cookie-session', navigation, session },
    });
  });

  it.each([
    'wiki-top-level',
    'workshop-top-level',
  ] as const)('honors the preferred navigation for %s', (surface) => {
    expect(selectAuthPlan({
      ...input(surface),
      preferredTopLevelNavigation: 'redirect',
    })).toMatchObject({ plan: { navigation: 'redirect', session: 'primary-cookie' } });
  });

  it.each([
    'wiki-iframe',
    'workshop-tavern-iframe',
  ] as const)('keeps the verified external navigation choice pure for %s', (surface) => {
    expect(selectAuthPlan(input(surface, {
      ...AVAILABLE,
      externalBrowser: 'available',
    }))).toMatchObject({ plan: { navigation: 'external-browser', session: 'embed-cookie' } });
  });

  it('distinguishes unknown from unavailable Cookies for verified external hosts', () => {
    expect(selectAuthPlan(input('workshop-tavern-iframe', {
      ...AVAILABLE,
      externalBrowser: 'available',
      embedCookieRoundTrip: 'unknown',
    }))).toEqual({ kind: 'indeterminate', reason: 'capability-unknown' });
    expect(selectAuthPlan(input('workshop-tavern-iframe', {
      ...AVAILABLE,
      externalBrowser: 'available',
      embedCookieRoundTrip: 'unavailable',
      dpopKey: 'available',
    }))).toEqual({ kind: 'unavailable', reason: 'capability-unavailable' });
  });

  it.each(['unknown', 'unavailable'] as const)('allows browser Cookie authorization with %s initial storage', (capability) => {
    expect(selectAuthPlan(input('wiki-iframe', {
      ...AVAILABLE, embedCookieRoundTrip: capability,
    }))).toMatchObject({ kind: 'selected', plan: { kind: 'cookie-session', session: 'embed-cookie' } });
  });

  it('never adds a consumer policy to a Cookie plan', () => {
    const decision = selectAuthPlan(input('wiki-iframe'));
    expect(decision.kind).toBe('selected');
    if (decision.kind !== 'selected') return;
    expect(decision.plan.kind).toBe('cookie-session');
    expect('consumerPolicyId' in decision.plan).toBe(false);
  });

  it.each([
    ['tauri-wiki-iframe', WIKI_APPLAUSE_CONSUMER_POLICY_ID],
    ['tauri-wiki-iframe', WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID],
    ['workshop-tavern-iframe', WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID],
  ] as const)('selects and resolves key capability for %s %s', (surface, consumerPolicyId) => {
    const request: AuthPlanInput = {
      ...input(surface, {
        ...AVAILABLE,
        embedCookieRoundTrip: 'unavailable',
        dpopKey: 'available',
        externalBrowser: 'available',
      }),
      accessClass: 'consumer',
      consumerPolicyId,
    };
    expect(selectAuthPlan(request)).toEqual({
      kind: 'selected',
      plan: {
        kind: 'dpop-consumer',
        navigation: 'external-browser',
        session: 'dpop',
        consumerPolicyId,
      },
    });
    expect(selectAuthPlan({
      ...request,
      capabilities: { ...request.capabilities, dpopKey: 'unknown' },
    })).toEqual({ kind: 'indeterminate', reason: 'capability-unknown' });
    expect(selectAuthPlan({
      ...request,
      capabilities: { ...request.capabilities, dpopKey: 'unavailable' },
    })).toEqual({ kind: 'unavailable', reason: 'capability-unavailable' });
    expect(selectAuthPlan({
      ...request,
      capabilities: { ...request.capabilities, embedCookieRoundTrip: 'available' },
    })).toEqual({
      kind: 'selected',
      plan: { kind: 'cookie-session', navigation: 'external-browser', session: 'embed-cookie' },
    });
    expect(selectAuthPlan({ ...request, accessClass: 'full-session' }))
      .toEqual({ kind: 'unavailable', reason: 'capability-unavailable' });
    expect(selectAuthPlan({ ...request, consumerPolicyId: null }))
      .toEqual({ kind: 'unavailable', reason: 'capability-unavailable' });
  });

  it.each([
    ['wiki-iframe', WIKI_APPLAUSE_CONSUMER_POLICY_ID, 'popup'],
    ['workshop-tavern-iframe', WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, 'popup'],
  ] as const)('selects registered %s consumer %s without a native host', (surface, consumerPolicyId, navigation) => {
    const request: AuthPlanInput = {
      ...input(surface, { ...AVAILABLE, embedCookieRoundTrip: 'unavailable', dpopKey: 'available' }),
      accessClass: 'consumer',
      consumerPolicyId,
    };
    expect(selectAuthPlan(request)).toEqual({
      kind: 'selected',
      plan: { kind: 'dpop-consumer', navigation, session: 'dpop', consumerPolicyId },
    });
    expect(selectAuthPlan({
      ...request, capabilities: { ...request.capabilities, embedCookieRoundTrip: 'unknown' },
    })).toEqual({ kind: 'indeterminate', reason: 'capability-unknown' });
    expect(selectAuthPlan({
      ...request, capabilities: { ...request.capabilities, embedCookieRoundTrip: 'available' },
    })).toMatchObject({ plan: { kind: 'cookie-session' } });
  });

  it.each([
    ['workshop-tavern-iframe', 'full-session'],
    ['workshop-tavern-iframe', 'consumer'],
  ] as const)('does not grant DPoP to %s %s access', (surface, accessClass) => {
    expect(selectAuthPlan({
      ...input(surface, {
        ...AVAILABLE,
        externalBrowser: 'available',
        embedCookieRoundTrip: 'unavailable',
        dpopKey: 'available',
      }),
      accessClass,
      consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    })).toEqual({ kind: 'unavailable', reason: 'capability-unavailable' });
  });
});
