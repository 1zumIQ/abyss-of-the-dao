/**
 * Browser capability facts shared by scripts. This module reports engine features;
 * each script owns its requirements and behavior when a feature is missing.
 */

export type EmbedCapabilities = Readonly<{
  moduleScript: boolean;
  fetch: boolean;
  abortController: boolean;
  abortSignalTimeout: boolean;
  abortSignalReason: boolean;
  customElements: boolean;
  shadowRoot: boolean;
  attachShadow: boolean;
  mutationObserver: boolean;
  pointerEvents: boolean;
  cryptoRandomValues: boolean;
  messageChannel: boolean;
  structuredClone: boolean;
}>;

type AbortSignalConstructor = {
  prototype?: object;
  timeout?: (milliseconds: number) => AbortSignal;
};

type CapabilityWindow = Window & {
  AbortController?: typeof AbortController;
  AbortSignal?: AbortSignalConstructor;
  HTMLElement?: typeof HTMLElement;
  MutationObserver?: typeof MutationObserver;
  PointerEvent?: typeof PointerEvent;
  ShadowRoot?: typeof ShadowRoot;
  MessageChannel?: typeof MessageChannel;
  structuredClone?: typeof structuredClone;
};

/**
 * Single source for cryptographic randomness. Random IDs need only this fact,
 * without constructing a full snapshot. Capability probes reflect the current
 * window because tests and hosts can replace globals; results are not cached.
 */
export function embedHasRandomValues(targetWindow: Window | undefined): boolean {
  const source = targetWindow as (Window & { crypto?: Crypto }) | undefined;
  return typeof source?.crypto?.getRandomValues === 'function';
}

/** Reads only global lookups and `targetWindow.document`; never throws. */
export function readEmbedCapabilities(targetWindow: Window | undefined): EmbedCapabilities {
  const surface = targetWindow as CapabilityWindow | undefined;
  const document = surface?.document;
  const AbortSignalConstructor = surface?.AbortSignal;
  return Object.freeze({
    moduleScript: typeof document?.createElement === 'function'
      && 'noModule' in document.createElement('script'),
    fetch: typeof surface?.fetch === 'function',
    abortController: typeof surface?.AbortController === 'function',
    abortSignalTimeout: typeof AbortSignalConstructor?.timeout === 'function',
    abortSignalReason: 'reason' in (AbortSignalConstructor?.prototype ?? {}),
    customElements: typeof surface?.customElements !== 'undefined',
    shadowRoot: typeof surface?.ShadowRoot !== 'undefined',
    attachShadow: typeof surface?.HTMLElement?.prototype?.attachShadow === 'function',
    mutationObserver: typeof surface?.MutationObserver !== 'undefined',
    pointerEvents: typeof surface?.PointerEvent === 'function',
    cryptoRandomValues: embedHasRandomValues(targetWindow),
    messageChannel: typeof surface?.MessageChannel === 'function',
    structuredClone: typeof surface?.structuredClone === 'function',
  });
}
