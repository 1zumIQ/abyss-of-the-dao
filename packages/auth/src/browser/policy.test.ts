import { describe, expect, it } from 'vitest';

import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { isEmbeddedAuthSurface, selectCookieAuthPlan, selectDpopAuthPlan } from './policy';

const TOP_LEVEL_SURFACES = ['wiki-top-level', 'workshop-top-level'] as const;
const EMBEDDED_SURFACES = ['wiki-iframe', 'tauri-wiki-iframe', 'workshop-tavern-iframe'] as const;
const CONSUMERS = [WIKI_APPLAUSE_CONSUMER_POLICY_ID, WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID] as const;
const BOOLEANS = [true, false];

describe('Cookie sign-in plan', () => {
  it.each(TOP_LEVEL_SURFACES)('gives %s the primary Cookie and its preferred navigation', (surface) => {
    expect(isEmbeddedAuthSurface(surface)).toBe(false);
    for (const externalBrowser of BOOLEANS) {
      for (const prefersRedirect of BOOLEANS) {
        expect(selectCookieAuthPlan({ surface, externalBrowser, prefersRedirect })).toEqual({
          kind: 'cookie-session',
          navigation: prefersRedirect ? 'redirect' : 'popup',
          session: 'primary-cookie',
        });
      }
    }
  });

  it.each(EMBEDDED_SURFACES)('never redirects %s and opens the external browser only when the host offers one', (surface) => {
    expect(isEmbeddedAuthSurface(surface)).toBe(true);
    for (const externalBrowser of BOOLEANS) {
      for (const prefersRedirect of BOOLEANS) {
        expect(selectCookieAuthPlan({ surface, externalBrowser, prefersRedirect })).toEqual({
          kind: 'cookie-session',
          navigation: externalBrowser ? 'external-browser' : 'popup',
          session: 'embed-cookie',
        });
      }
    }
  });
});

/** Every registered surface and consumer; any other pair signs in with a Cookie only. */
const DPOP_PAIRS = new Set([
  'wiki-iframe wiki.applause.v1',
  'wiki-iframe workshop.artifact-download.v1',
  'tauri-wiki-iframe wiki.applause.v1',
  'tauri-wiki-iframe workshop.artifact-download.v1',
  'workshop-tavern-iframe workshop.artifact-download.v1',
]);

describe('DPoP sign-in plan', () => {
  it('selects DPoP exactly for a registered surface and consumer with a usable key', () => {
    for (const surface of [...TOP_LEVEL_SURFACES, ...EMBEDDED_SURFACES]) {
      for (const consumerPolicyId of CONSUMERS) {
        for (const dpopSupported of BOOLEANS) {
          for (const externalBrowser of BOOLEANS) {
            expect(selectDpopAuthPlan({ surface, consumerPolicyId, dpopSupported, externalBrowser })).toEqual(
              DPOP_PAIRS.has(`${surface} ${consumerPolicyId}`) && dpopSupported
                ? {
                    kind: 'dpop-consumer',
                    navigation: externalBrowser ? 'external-browser' : 'popup',
                    session: 'dpop',
                    consumerPolicyId,
                  }
                : null,
            );
          }
        }
      }
    }
  });
});
