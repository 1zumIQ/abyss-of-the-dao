import { describe, expect, it } from 'vitest';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import { selectAuthPlan } from './policy';
import type {
  AuthAccessClass,
  AuthCapabilities,
  AuthCapabilityState,
  AuthPlanInput,
  AuthSurface,
} from './types';

const TOP_LEVEL_SURFACES = ['wiki-top-level', 'workshop-top-level'] as const satisfies readonly AuthSurface[];
const IFRAME_SURFACES = [
  'wiki-iframe',
  'tauri-wiki-iframe',
  'workshop-tavern-iframe',
] as const satisfies readonly AuthSurface[];
const STATES = ['available', 'unavailable', 'unknown'] as const satisfies readonly AuthCapabilityState[];
const STORAGE_ACCESS = ['granted', 'requestable', 'unavailable', 'unknown'] as const;
const ACCESS_CLASSES = ['full-session', 'consumer'] as const satisfies readonly AuthAccessClass[];
const POLICY_IDS = [
  null,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
] as const satisfies readonly (ConsumerPolicyId | null)[];
const PREFERRED = ['popup', 'redirect'] as const;

/** Every input the plan policy accepts: 5 surfaces x 2 access classes x 108 capability sets x 3 policies x 2 preferences. */
function* everyPlanInput(): Generator<AuthPlanInput> {
  for (const surface of [...TOP_LEVEL_SURFACES, ...IFRAME_SURFACES]) {
    for (const accessClass of ACCESS_CLASSES) {
      for (const embedCookieRoundTrip of STATES) {
        for (const dpopKey of STATES) {
          for (const externalBrowser of STATES) {
            for (const storageAccess of STORAGE_ACCESS) {
              for (const consumerPolicyId of POLICY_IDS) {
                for (const preferredTopLevelNavigation of PREFERRED) {
                  const capabilities: AuthCapabilities = {
                    embedCookieRoundTrip, dpopKey, externalBrowser, storageAccess,
                  };
                  yield { surface, accessClass, capabilities, consumerPolicyId, preferredTopLevelNavigation };
                }
              }
            }
          }
        }
      }
    }
  }
}

const inputs = [...everyPlanInput()];
const isTopLevel = (surface: AuthSurface) => (TOP_LEVEL_SURFACES as readonly AuthSurface[]).includes(surface);

describe('browser auth plan selection', () => {
  it('enumerates the whole input domain', () => {
    expect(inputs).toHaveLength(5 * 2 * 3 * 3 * 3 * 4 * 3 * 2);
  });

  it('for every top-level input, selects the primary Cookie with the preferred navigation', () => {
    for (const input of inputs.filter(({ surface }) => isTopLevel(surface))) {
      expect(selectAuthPlan(input)).toEqual({
        kind: 'selected',
        plan: {
          kind: 'cookie-session',
          navigation: input.preferredTopLevelNavigation,
          session: 'primary-cookie',
        },
      });
    }
  });

  it('for every iframe input, never redirects the frame and never uses the primary Cookie', () => {
    for (const input of inputs.filter(({ surface }) => !isTopLevel(surface))) {
      const decision = selectAuthPlan(input);
      if (decision.kind !== 'selected') continue;
      expect(decision.plan.navigation).not.toBe('redirect');
      expect(decision.plan.session).not.toBe('primary-cookie');
    }
  });

  it('for every iframe input, opens the external browser exactly when the host offers one', () => {
    for (const input of inputs.filter(({ surface }) => !isTopLevel(surface))) {
      const decision = selectAuthPlan(input);
      if (decision.kind !== 'selected') continue;
      expect(decision.plan.navigation === 'external-browser')
        .toBe(input.capabilities.externalBrowser === 'available');
    }
  });

  it('for every input, selects a DPoP consumer plan only for its own registered consumer with a usable key', () => {
    for (const input of inputs) {
      const decision = selectAuthPlan(input);
      if (decision.kind !== 'selected' || decision.plan.kind !== 'dpop-consumer') continue;
      expect(isTopLevel(input.surface)).toBe(false);
      expect(input.accessClass).toBe('consumer');
      expect(input.capabilities.dpopKey).toBe('available');
      expect(decision.plan.consumerPolicyId).toBe(input.consumerPolicyId);
      if (input.surface === 'workshop-tavern-iframe') {
        expect(decision.plan.consumerPolicyId).toBe(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID);
      }
    }
  });

  it('for every iframe input whose embed Cookie works, keeps the Cookie session rather than a DPoP credential', () => {
    for (const input of inputs.filter(({ surface }) => !isTopLevel(surface))) {
      const { embedCookieRoundTrip, storageAccess } = input.capabilities;
      if (embedCookieRoundTrip !== 'available' && storageAccess !== 'granted') continue;
      expect(selectAuthPlan(input)).toMatchObject({
        kind: 'selected',
        plan: { kind: 'cookie-session', session: 'embed-cookie' },
      });
    }
  });

  it('for every input, answers indeterminate only while some capability is still unknown', () => {
    for (const input of inputs) {
      if (selectAuthPlan(input).kind !== 'indeterminate') continue;
      expect(Object.values(input.capabilities)).toContain('unknown');
    }
  });
});
