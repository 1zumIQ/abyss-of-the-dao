/**
 * Browser capability facts shared by scripts and Workshop surfaces. This module
 * reports engine features and names them; each surface declares the features it
 * requires without a fallback, checks them when it starts, and owns its
 * behavior when one is missing.
 */

export type EmbedCapabilities = Readonly<{
  moduleScript: boolean;
  fetch: boolean;
  abortController: boolean;
  abortSignalTimeout: boolean;
  abortSignalAny: boolean;
  abortSignalReason: boolean;
  abortSignalThrowIfAborted: boolean;
  customElements: boolean;
  shadowRoot: boolean;
  attachShadow: boolean;
  mutationObserver: boolean;
  pointerEvents: boolean;
  cryptoRandomValues: boolean;
  cryptoRandomUUID: boolean;
  messageChannel: boolean;
  structuredClone: boolean;
  worker: boolean;
  webAssembly: boolean;
}>;

export type EmbedCapability = keyof EmbedCapabilities;

/**
 * Public API names shown in diagnostics and unsupported-browser notices. They
 * are copyable compatibility facts, so they are not localized, and each stays a
 * diagnostic label: letters, digits and `_.:-` only.
 */
const EMBED_CAPABILITY_LABELS = Object.freeze({
  moduleScript: 'HTMLScriptElement.noModule',
  fetch: 'fetch',
  abortController: 'AbortController',
  abortSignalTimeout: 'AbortSignal.timeout',
  abortSignalAny: 'AbortSignal.any',
  abortSignalReason: 'signal.reason',
  abortSignalThrowIfAborted: 'signal.throwIfAborted',
  customElements: 'customElements',
  shadowRoot: 'ShadowRoot',
  attachShadow: 'attachShadow',
  mutationObserver: 'MutationObserver',
  pointerEvents: 'PointerEvent',
  cryptoRandomValues: 'crypto.getRandomValues',
  cryptoRandomUUID: 'crypto.randomUUID',
  messageChannel: 'MessageChannel',
  structuredClone: 'structuredClone',
  worker: 'Worker',
  webAssembly: 'WebAssembly',
} satisfies Record<EmbedCapability, string>);

type AbortSignalConstructor = {
  prototype?: { throwIfAborted?: unknown };
  timeout?: (milliseconds: number) => AbortSignal;
  any?: (signals: AbortSignal[]) => AbortSignal;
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
  Worker?: typeof Worker;
  WebAssembly?: { instantiate?: unknown };
  crypto?: { randomUUID?: unknown };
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

/**
 * Reads only global lookups and `targetWindow.document`; never throws.
 * `crypto.randomUUID` exists only in secure contexts, so an HTTPS frame beneath
 * an HTTP host reports it as missing.
 */
export function readEmbedCapabilities(targetWindow: Window | undefined): EmbedCapabilities {
  const surface = targetWindow as CapabilityWindow | undefined;
  const document = surface?.document;
  const AbortSignalConstructor = surface?.AbortSignal;
  return Object.freeze({
    moduleScript: typeof document?.createElement === 'function'
      && 'noModule' in Object(document.createElement('script')),
    fetch: typeof surface?.fetch === 'function',
    abortController: typeof surface?.AbortController === 'function',
    abortSignalTimeout: typeof AbortSignalConstructor?.timeout === 'function',
    abortSignalAny: typeof AbortSignalConstructor?.any === 'function',
    // `Object` keeps `in` from throwing on a replaced global's primitive prototype.
    abortSignalReason: 'reason' in Object(AbortSignalConstructor?.prototype),
    abortSignalThrowIfAborted:
      typeof AbortSignalConstructor?.prototype?.throwIfAborted === 'function',
    customElements: typeof surface?.customElements !== 'undefined',
    shadowRoot: typeof surface?.ShadowRoot !== 'undefined',
    attachShadow: typeof surface?.HTMLElement?.prototype?.attachShadow === 'function',
    mutationObserver: typeof surface?.MutationObserver !== 'undefined',
    pointerEvents: typeof surface?.PointerEvent === 'function',
    cryptoRandomValues: embedHasRandomValues(targetWindow),
    cryptoRandomUUID: typeof surface?.crypto?.randomUUID === 'function',
    messageChannel: typeof surface?.MessageChannel === 'function',
    structuredClone: typeof surface?.structuredClone === 'function',
    worker: typeof surface?.Worker === 'function',
    webAssembly: typeof surface?.WebAssembly?.instantiate === 'function',
  });
}

/**
 * The labels of required capabilities the snapshot lacks, in requirement order.
 * An empty result means the surface can start.
 */
export function listMissingEmbedCapabilities(
  capabilities: EmbedCapabilities,
  required: readonly EmbedCapability[],
): readonly string[] {
  return Object.freeze(
    required
      .filter((capability) => !capabilities[capability])
      .map((capability) => EMBED_CAPABILITY_LABELS[capability]),
  );
}
