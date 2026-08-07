import { isDomEligibleTavernMessage } from '../../adapters/silly-tavern/scan-eligibility';
import type {
  TermWidgetLoaderEvent,
  TermWidgetLoaderTarget,
  TermWidgetRuntimeLoadMode,
} from '../loader-core';
import {
  inspectAbortTimeoutCapabilities,
  type AbortTimeoutStrategy,
} from '../abort-timeout';

export type PreviewDiagnosticSeverity = 'loading' | 'success' | 'warning' | 'error';

export type PreviewDiagnosticIndexState =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; httpStatus: number; recordCount: number; appOrigin: string }
  | { status: 'error'; message: string };

export type PreviewDiagnosticError = {
  stage: string;
  message: string;
};

export type PreviewDiagnosticsState = {
  startedAt: string;
  loaderStatus: 'idle' | 'loading' | 'complete' | 'error';
  target?: TermWidgetLoaderTarget;
  bridgeKeys: string[];
  runtimeMode?: TermWidgetRuntimeLoadMode;
  runtimeReady: boolean;
  installStarted: boolean;
  installComplete: boolean;
  instanceId?: string;
  index: PreviewDiagnosticIndexState;
  errors: PreviewDiagnosticError[];
};

export type PreviewDiagnosticsEnvironment = {
  pageUrl: string;
  readyState: DocumentReadyState;
  userAgent: string;
  viewport: { width: number; height: number };
  online: boolean;
  hasChat: boolean;
  messageCount: number;
  rootCount: number;
  eligibleMessageCount: number;
  highlightCount: number;
  highlightSamples: string[];
  configHelperFound: boolean;
  configHelperOverlap: boolean;
  features: {
    moduleScript: boolean;
    fetch: boolean;
    abortController: boolean;
    abortSignalTimeout: boolean;
    abortTimeoutStrategy: AbortTimeoutStrategy;
    customElements: boolean;
    shadowRoot: boolean;
    attachShadow: boolean;
    mutationObserver: boolean;
    pointerEvents: boolean;
  };
};

export type PreviewDiagnosticsSnapshot = {
  state: PreviewDiagnosticsState;
  environment: PreviewDiagnosticsEnvironment;
};

export type PreviewDiagnosticConclusion = {
  severity: PreviewDiagnosticSeverity;
  message: string;
};

export function createPreviewDiagnosticsState(): PreviewDiagnosticsState {
  return {
    startedAt: new Date().toISOString(),
    loaderStatus: 'idle',
    bridgeKeys: [],
    runtimeReady: false,
    installStarted: false,
    installComplete: false,
    index: { status: 'idle' },
    errors: [],
  };
}

export function beginPreviewDiagnosticsRun(state: PreviewDiagnosticsState): void {
  state.startedAt = new Date().toISOString();
  state.loaderStatus = 'loading';
  state.target = undefined;
  state.bridgeKeys = [];
  state.runtimeMode = undefined;
  state.runtimeReady = false;
  state.installStarted = false;
  state.installComplete = false;
  state.instanceId = undefined;
  state.index = { status: 'loading' };
  state.errors = [];
}

export function applyLoaderEvent(
  state: PreviewDiagnosticsState,
  event: TermWidgetLoaderEvent,
): void {
  switch (event.type) {
    case 'target-resolved':
      state.target = event.target;
      return;
    case 'bridge-installed':
      state.bridgeKeys = [...event.keys];
      return;
    case 'runtime-load-started':
      state.runtimeMode = event.mode;
      state.runtimeReady = false;
      return;
    case 'runtime-ready':
      state.runtimeMode = event.mode;
      state.runtimeReady = true;
      return;
    case 'install-started':
      state.installStarted = true;
      return;
    case 'install-completed':
      state.installComplete = true;
      state.instanceId = event.instance?.id;
      state.loaderStatus = 'complete';
  }
}

export function readPreviewDiagnosticsEnvironment(
  targetWindow: Window,
  diagnosticBubble?: Element,
): PreviewDiagnosticsEnvironment {
  const document = targetWindow.document;
  const constructors = targetWindow as Window & {
    HTMLElement?: typeof HTMLElement;
    MutationObserver?: typeof MutationObserver;
    PointerEvent?: typeof PointerEvent;
    ShadowRoot?: typeof ShadowRoot;
  };
  const messages = Array.from(document.querySelectorAll('#chat > .mes'));
  const roots = Array.from(document.querySelectorAll('#chat > .mes .mes_text'));
  const eligibleMessageCount = messages.filter(isDomEligibleTavernMessage).length;
  const highlights = Array.from(document.querySelectorAll('dao-term'));
  const configHelper = document.querySelector('#bp-switch-bubble, .bp-switch-bubble');
  const abortTimeout = inspectAbortTimeoutCapabilities(targetWindow);

  return {
    pageUrl: String(targetWindow.location?.href ?? ''),
    readyState: document.readyState,
    userAgent: targetWindow.navigator.userAgent,
    viewport: {
      width: targetWindow.innerWidth,
      height: targetWindow.innerHeight,
    },
    online: targetWindow.navigator.onLine,
    hasChat: document.querySelector('#chat') !== null,
    messageCount: messages.length,
    rootCount: roots.length,
    eligibleMessageCount,
    highlightCount: highlights.length,
    highlightSamples: highlights
      .slice(0, 8)
      .map((node) => node.textContent?.trim() ?? '')
      .filter(Boolean),
    configHelperFound: configHelper !== null,
    configHelperOverlap: Boolean(
      configHelper
      && diagnosticBubble
      && rectanglesOverlap(
        diagnosticBubble.getBoundingClientRect(),
        configHelper.getBoundingClientRect(),
      ),
    ),
    features: {
      moduleScript: 'noModule' in document.createElement('script'),
      fetch: typeof targetWindow.fetch === 'function',
      abortController: abortTimeout.abortController,
      abortSignalTimeout: abortTimeout.abortSignalTimeout,
      abortTimeoutStrategy: abortTimeout.strategy,
      customElements: typeof targetWindow.customElements !== 'undefined',
      shadowRoot: typeof constructors.ShadowRoot !== 'undefined',
      attachShadow: typeof constructors.HTMLElement?.prototype?.attachShadow === 'function',
      mutationObserver: typeof constructors.MutationObserver !== 'undefined',
      pointerEvents: typeof constructors.PointerEvent === 'function',
    },
  };
}

export function concludePreviewDiagnostics(
  snapshot: PreviewDiagnosticsSnapshot,
): PreviewDiagnosticConclusion {
  const { state, environment } = snapshot;
  const unsupportedFeatures = [
    environment.features.customElements,
    environment.features.shadowRoot,
    environment.features.attachShadow,
    environment.features.mutationObserver,
  ].some((supported) => !supported);

  if (state.loaderStatus === 'error') {
    const error = state.errors.at(-1);
    return {
      severity: 'error',
      message: error
        ? `${error.stage} 失败：${error.message}`
        : 'Term Widget loader 执行失败。',
    };
  }
  if (unsupportedFeatures) {
    return {
      severity: 'error',
      message: 'WebView 缺少 Widget 必需的 Custom Elements、Shadow DOM 或 MutationObserver。',
    };
  }
  if (!environment.hasChat) {
    return {
      severity: state.loaderStatus === 'loading' ? 'loading' : 'error',
      message: '当前可见页面没有 #chat，loader 无法确认 Tavern 宿主。',
    };
  }
  if (state.index.status === 'error') {
    return {
      severity: 'error',
      message: `词条索引加载失败：${state.index.message}`,
    };
  }
  if (state.loaderStatus === 'loading' || state.index.status === 'loading') {
    return {
      severity: 'loading',
      message: '正在加载 runtime、词条索引并检查高亮结果…',
    };
  }
  if (!state.runtimeReady) {
    return {
      severity: 'error',
      message: 'runtime 没有在目标页面就绪。',
    };
  }
  if (!state.installComplete || !state.instanceId) {
    return {
      severity: 'warning',
      message: 'runtime 已就绪，但 autoInstall 没有返回实例；请检查宿主识别与消息结构。',
    };
  }
  if (environment.rootCount === 0) {
    return {
      severity: 'warning',
      message: 'Widget 已安装，但没有找到 #chat > .mes .mes_text。',
    };
  }
  if (environment.eligibleMessageCount === 0) {
    return {
      severity: 'warning',
      message: 'Widget 已安装，但当前没有可扫描的助手消息。',
    };
  }
  if (environment.highlightCount === 0) {
    return {
      severity: 'warning',
      message: '安装链路正常；当前正文尚未命中词条，或消息元数据将正文排除。',
    };
  }
  return {
    severity: 'success',
    message: 'runtime、词条索引和高亮均正常。',
  };
}

export function formatPreviewDiagnosticsReport(
  snapshot: PreviewDiagnosticsSnapshot,
): string {
  const { state, environment } = snapshot;
  const conclusion = concludePreviewDiagnostics(snapshot);
  const indexDescription = state.index.status === 'ready'
    ? `HTTP ${state.index.httpStatus}；records=${state.index.recordCount}；appOrigin=${state.index.appOrigin}`
    : state.index.status === 'error'
      ? `失败：${state.index.message}`
      : state.index.status === 'loading'
        ? '加载中'
        : '尚未请求';

  return [
    'DaoYuan Term Widget Preview 诊断结果',
    `运行开始: ${state.startedAt}`,
    `报告更新: ${new Date().toISOString()}`,
    '',
    '[结论]',
    `${conclusion.severity.toUpperCase()}: ${conclusion.message}`,
    '',
    '[加载链路]',
    `目标窗口: ${state.target ?? '尚未解析'}`,
    `Tavern bridge: ${state.bridgeKeys.length > 0 ? state.bridgeKeys.join(', ') : '未发现；使用 DOM 回退'}`,
    `runtime 模式: ${state.runtimeMode ?? '尚未开始'}`,
    `runtime 就绪: ${state.runtimeReady}`,
    `autoInstall 已开始: ${state.installStarted}`,
    `autoInstall 已完成: ${state.installComplete}`,
    `实例 ID: ${state.instanceId ?? '无'}`,
    `term index: ${indexDescription}`,
    '',
    '[DOM 与共存]',
    `页面 URL: ${environment.pageUrl}`,
    `document.readyState: ${environment.readyState}`,
    `#chat: ${environment.hasChat}`,
    `#chat > .mes: ${environment.messageCount}`,
    `#chat > .mes .mes_text: ${environment.rootCount}`,
    `可扫描助手消息: ${environment.eligibleMessageCount}`,
    `dao-term 高亮数: ${environment.highlightCount}`,
    `高亮样例: ${environment.highlightSamples.join('、') || '无'}`,
    `道渊配置小助手: ${environment.configHelperFound ? '已检测到' : '未检测到'}`,
    `两个悬浮按钮重叠: ${environment.configHelperOverlap}`,
    '诊断器层级: bubble=999990, panel=999989（低于配置小助手）',
    '',
    '[运行时能力]',
    `module script: ${environment.features.moduleScript}`,
    `fetch: ${environment.features.fetch}`,
    `AbortController: ${environment.features.abortController}`,
    `AbortSignal.timeout: ${environment.features.abortSignalTimeout}`,
    `索引超时策略: ${abortTimeoutStrategyLabel(environment.features.abortTimeoutStrategy)}`,
    `customElements: ${environment.features.customElements}`,
    `ShadowRoot: ${environment.features.shadowRoot}`,
    `HTMLElement.attachShadow: ${environment.features.attachShadow}`,
    `MutationObserver: ${environment.features.mutationObserver}`,
    `PointerEvent: ${environment.features.pointerEvents}（false 时使用触摸/鼠标回退）`,
    '',
    '[环境]',
    `User-Agent: ${environment.userAgent}`,
    `viewport: ${environment.viewport.width} × ${environment.viewport.height}`,
    `online: ${environment.online}`,
    '',
    '[错误]',
    state.errors.length > 0
      ? state.errors.map((error) => `${error.stage}: ${error.message}`).join('\n')
      : '无',
  ].join('\n');
}

function abortTimeoutStrategyLabel(strategy: AbortTimeoutStrategy): string {
  switch (strategy) {
    case 'abort-signal-timeout':
      return 'AbortSignal.timeout 原生实现';
    case 'abort-controller-fallback':
      return 'AbortController + setTimeout 兼容回退';
    case 'unavailable':
      return '不可用';
  }
}

function rectanglesOverlap(first: DOMRect, second: DOMRect): boolean {
  return first.left < second.right
    && first.right > second.left
    && first.top < second.bottom
    && first.bottom > second.top;
}
