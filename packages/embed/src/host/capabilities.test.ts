// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { listMissingEmbedCapabilities, readEmbedCapabilities } from './capabilities';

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
      abortSignalAny: false,
      abortSignalReason: false,
      abortSignalThrowIfAborted: false,
      customElements: false,
      shadowRoot: false,
      attachShadow: false,
      mutationObserver: false,
      pointerEvents: false,
      cryptoRandomValues: false,
      cryptoRandomUUID: false,
      messageChannel: false,
      structuredClone: false,
      worker: false,
      webAssembly: false,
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

  it('detects AbortSignal.any and signal.throwIfAborted on the given constructor', () => {
    function Legacy() {}
    function Current() {}
    Object.assign(Current, { any: () => undefined });
    Object.defineProperty(Current.prototype, 'throwIfAborted', { value: () => undefined });

    expect(readEmbedCapabilities(createWindow({ AbortSignal: Legacy })))
      .toMatchObject({ abortSignalAny: false, abortSignalThrowIfAborted: false });
    expect(readEmbedCapabilities(createWindow({ AbortSignal: Current })))
      .toMatchObject({ abortSignalAny: true, abortSignalThrowIfAborted: true });
  });

  it('reports a secure-context crypto.randomUUID separately from getRandomValues', () => {
    const insecure = readEmbedCapabilities(createWindow({
      crypto: { getRandomValues: () => undefined },
    }));

    expect(insecure).toMatchObject({ cryptoRandomValues: true, cryptoRandomUUID: false });
  });

  it('detects Worker and WebAssembly instantiation', () => {
    expect(readEmbedCapabilities(createWindow({
      Worker: class {},
      WebAssembly: { instantiate: () => undefined },
    }))).toMatchObject({ worker: true, webAssembly: true });
    expect(readEmbedCapabilities(createWindow({ WebAssembly: {} })).webAssembly).toBe(false);
  });

  it('names only the missing requirements, in requirement order', () => {
    const capabilities = readEmbedCapabilities(createWindow({
      fetch: () => undefined,
      structuredClone: (value: unknown) => value,
    }));

    expect(listMissingEmbedCapabilities(
      capabilities,
      ['worker', 'fetch', 'abortSignalReason', 'structuredClone', 'cryptoRandomValues'],
    )).toEqual(['Worker', 'signal.reason', 'crypto.getRandomValues']);
    expect(listMissingEmbedCapabilities(capabilities, ['fetch', 'structuredClone'])).toEqual([]);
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
