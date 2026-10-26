// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { readEmbedCapabilities } from './capabilities';

type CapabilityWindowFacts = Readonly<Record<string, unknown>>;

function createWindow(facts: CapabilityWindowFacts): Window {
  return facts as unknown as Window;
}

describe('embed browser capabilities', () => {
  it('reports the features the given window provides', () => {
    const capabilities = readEmbedCapabilities(createWindow({
      fetch: () => undefined,
      MessageChannel: class {},
      structuredClone: (value: unknown) => value,
      crypto: { getRandomValues: () => undefined },
    }));

    expect(capabilities).toMatchObject({
      fetch: true,
      messageChannel: true,
      structuredClone: true,
      cryptoRandomValues: true,
    });
  });

  it('does not invent features an absent or bare window lacks', () => {
    const bare = readEmbedCapabilities(createWindow({}));

    expect(bare).toMatchObject({
      moduleScript: false,
      fetch: false,
      abortController: false,
      abortSignalTimeout: false,
      abortSignalReason: false,
      customElements: false,
      shadowRoot: false,
      attachShadow: false,
      mutationObserver: false,
      pointerEvents: false,
      cryptoRandomValues: false,
      messageChannel: false,
      structuredClone: false,
    });
    expect(readEmbedCapabilities(undefined)).toEqual(bare);
    expect(readEmbedCapabilities(createWindow({ document: {} })).moduleScript)
      .toBe(false);
  });

  it('reads module-script support from the given window document', () => {
    const supportsModules = createWindow({
      document: { createElement: () => ({ noModule: false }) },
    });
    const legacyDocument = createWindow({
      document: { createElement: () => ({}) },
    });

    expect(readEmbedCapabilities(supportsModules).moduleScript).toBe(true);
    expect(readEmbedCapabilities(legacyDocument).moduleScript).toBe(false);
  });

  it('detects signal.reason on the AbortSignal prototype', () => {
    function WithoutReason() {}
    function WithReason() {}
    Object.defineProperty(WithReason.prototype, 'reason', { value: undefined });

    expect(readEmbedCapabilities(createWindow({ AbortSignal: WithoutReason }))
      .abortSignalReason).toBe(false);
    expect(readEmbedCapabilities(createWindow({ AbortSignal: WithReason }))
      .abortSignalReason).toBe(true);
  });

  it('reads the real window it is given', () => {
    const capabilities = readEmbedCapabilities(window);

    expect(capabilities).toMatchObject({
      customElements: true,
      mutationObserver: true,
      shadowRoot: true,
      attachShadow: true,
    });
  });
});
