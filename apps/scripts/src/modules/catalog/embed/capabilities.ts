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

/**
 * 单点事实:crypto 随机数。随机 ID 这类热路径(每个 widget 实例一次)只需要
 * 这一项,不必物化整份快照;完整快照的 cryptoRandomValues 由它给出,事实仍只有
 * 一处定义。不缓存整份探测结果:能力探测必须如实反映调用时刻的 window(测试与
 * 宿主页面都可能改写全局),用缓存换来的省几个属性读取不值得这个语义代价。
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
