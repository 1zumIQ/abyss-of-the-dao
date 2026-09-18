/**
 * 脚本侧共享的浏览器能力事实。只回答"这个引擎有什么"，不决定任何策略：
 * 各脚本自己的需求集与缺失后的行为（通知、静默降级或回退）留在各自模块内。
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

/** Reads only global lookups and `targetWindow.document`; never throws. */
export function readEmbedCapabilities(targetWindow: Window | undefined): EmbedCapabilities {
  const surface = targetWindow as CapabilityWindow | undefined;
  const document = surface?.document;
  const AbortSignalConstructor = surface?.AbortSignal;
  const cryptoSource = surface?.crypto;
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
    cryptoRandomValues: typeof cryptoSource?.getRandomValues === 'function',
    messageChannel: typeof surface?.MessageChannel === 'function',
    structuredClone: typeof surface?.structuredClone === 'function',
  });
}
