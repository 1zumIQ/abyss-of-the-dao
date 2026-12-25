import { isDomEligibleTavernMessage } from '../../adapters/silly-tavern/scan-eligibility';
import { previewDiagnosticsText } from './messages';
import type {
  TermWidgetLoaderEvent,
  TermWidgetLoaderTarget,
  TermWidgetRuntimeLoadMode,
} from '../loader-core';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { listMissingEmbedCapabilities, readEmbedCapabilities, type EmbedCapabilities } from '@daoyuan/embed/host/capabilities';
import { isTavernChatWindow } from '@daoyuan/embed/host/parent-window';
import { TERM_TAG } from '../../highlighting/dom-attributes';
import { DEFAULT_AUTO_INSTALL_SCAN_RULES } from '../../highlighting/scan-rules';
import { TERM_WIDGET_REQUIRED_CAPABILITIES } from '../browser-requirements';

type PreviewDiagnosticSeverity = 'loading' | 'success' | 'warning' | 'error';

type PreviewDiagnosticIndexState =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; httpStatus: number; recordCount: number; appOrigin: string }
  | { status: 'error'; message: string };

type PreviewDiagnosticError = {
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

type PreviewDiagnosticsEnvironment = {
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
  features: EmbedCapabilities;
  /** Public API names of features the Widget requires and this engine lacks. */
  missingRequiredFeatures: readonly string[];
};

export type PreviewDiagnosticsSnapshot = {
  state: PreviewDiagnosticsState;
  environment: PreviewDiagnosticsEnvironment;
};

type PreviewDiagnosticConclusion = {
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
  Object.assign(state, {
    target: undefined, runtimeMode: undefined, instanceId: undefined,
    ...createPreviewDiagnosticsState(),
    loaderStatus: 'loading', index: { status: 'loading' },
  } satisfies PreviewDiagnosticsState);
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
      // A new attempt replaces the previous one's failure; a new failure records it again.
      clearPreviewDiagnosticErrors(state, 'autoInstall');
      return;
    case 'install-failed':
      state.errors.push({ stage: 'autoInstall', message: describePreviewDiagnosticError(event.error) });
      return;
    case 'install-completed':
      state.installComplete = true;
      state.instanceId = event.instance?.id;
      state.loaderStatus = 'complete';
  }
}

/** Forgets a step's earlier failures once it is tried again or succeeds. */
export function clearPreviewDiagnosticErrors(state: PreviewDiagnosticsState, stage: string): void {
  state.errors = state.errors.filter((error) => error.stage !== stage);
}

export function readPreviewDiagnosticsEnvironment(
  targetWindow: Window,
  diagnosticBubble?: Element,
): PreviewDiagnosticsEnvironment {
  const document = targetWindow.document;
  const messages = Array.from(document.querySelectorAll('#chat > .mes'));
  const roots = Array.from(document.querySelectorAll(DEFAULT_AUTO_INSTALL_SCAN_RULES.roots[0].match.value));
  const eligibleMessageCount = messages.filter(isDomEligibleTavernMessage).length;
  const highlights = Array.from(document.querySelectorAll(TERM_TAG));
  const configHelper = document.querySelector('#bp-switch-bubble, .bp-switch-bubble');
  const capabilities = readEmbedCapabilities(targetWindow);

  return {
    pageUrl: String(targetWindow.location?.href ?? ''),
    readyState: document.readyState,
    userAgent: targetWindow.navigator.userAgent,
    viewport: {
      width: targetWindow.innerWidth,
      height: targetWindow.innerHeight,
    },
    online: targetWindow.navigator.onLine,
    hasChat: isTavernChatWindow(targetWindow),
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
    features: capabilities,
    missingRequiredFeatures: listMissingEmbedCapabilities(
      capabilities,
      TERM_WIDGET_REQUIRED_CAPABILITIES,
    ),
  };
}

function formatDiagnosticStageError(error: PreviewDiagnosticError): string {
  switch (error.stage) {
    case 'autoInstall':
      return previewDiagnosticsText('Install failed: {message}', { message: error.message });
    case 'loader':
      return previewDiagnosticsText('Loader failed: {message}', { message: error.message });
    case 'term index':
      return previewDiagnosticsText('Term index failed: {message}', { message: error.message });
    case 'refresh-highlights':
      return previewDiagnosticsText('Highlight refresh failed: {message}', { message: error.message });
    default:
      return previewDiagnosticsText('{stage} failed: {message}', { stage: error.stage, message: error.message });
  }
}

export function concludePreviewDiagnostics(
  snapshot: PreviewDiagnosticsSnapshot,
): PreviewDiagnosticConclusion {
  const { state, environment } = snapshot;
  const missingFeatures = environment.missingRequiredFeatures;

  if (state.loaderStatus === 'error') {
    const error = state.errors.at(-1);
    return {
      severity: 'error',
      message: error
        ? formatDiagnosticStageError(error)
        : previewDiagnosticsText('Preview loader failed.'),
    };
  }
  if (missingFeatures.length > 0) {
    return {
      severity: 'error',
      message: previewDiagnosticsText('This browser or app lacks features required by the Term Widget: {features}.', {
        features: missingFeatures.join(', '),
      }),
    };
  }
  if (!environment.hasChat) {
    return {
      severity: state.loaderStatus === 'loading' ? 'loading' : 'error',
      message: previewDiagnosticsText('No Tavern chat area found on this page.'),
    };
  }
  // Every failure of the run is recorded here, including one the loader survived.
  const failure = state.errors.at(-1);
  if (failure) return { severity: 'error', message: formatDiagnosticStageError(failure) };
  if (state.loaderStatus === 'loading' || state.index.status === 'loading') {
    return {
      severity: 'loading',
      message: previewDiagnosticsText('Loading the Term Widget and term index, then checking highlights…'),
    };
  }
  if (!state.runtimeReady) {
    return {
      severity: 'error',
      message: previewDiagnosticsText('The Term Widget is not ready on this page.'),
    };
  }
  if (!state.installComplete || !state.instanceId) {
    return {
      severity: 'warning',
      message: previewDiagnosticsText('The Term Widget loaded but didn’t finish installing. Check the host page and message structure.'),
    };
  }
  if (environment.rootCount === 0) {
    return {
      severity: 'warning',
      message: previewDiagnosticsText('The Term Widget is installed, but no message text was found.'),
    };
  }
  if (environment.eligibleMessageCount === 0) {
    return {
      severity: 'warning',
      message: previewDiagnosticsText('The Term Widget is installed, but there are no scannable assistant messages.'),
    };
  }
  if (environment.highlightCount === 0) {
    return {
      severity: 'warning',
      message: previewDiagnosticsText('Installed, but no terms matched or message metadata excluded the content.'),
    };
  }
  return {
    severity: 'success',
    message: previewDiagnosticsText('Term Widget, term index, and highlights are ready.'),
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
      ? `failed: ${state.index.message}`
      : state.index.status === 'loading'
        ? 'Loading'
        : 'Not requested';

  return [
    'DaoYuan Term Widget Preview diagnostic report',
    `Run started: ${state.startedAt}`,
    `Report updated: ${new Date().toISOString()}`,
    '',
    '[Conclusion]',
    `${conclusion.severity.toUpperCase()}: ${conclusion.message}`,
    '',
    '[Loading pipeline]',
    `Target window: ${state.target ?? 'Unresolved'}`,
    `Tavern bridge: ${state.bridgeKeys.length > 0 ? state.bridgeKeys.join(', ') : 'Not found; using DOM fallback'}`,
    `runtime mode: ${state.runtimeMode ?? 'Not started'}`,
    `runtime ready: ${state.runtimeReady}`,
    `autoInstall started: ${state.installStarted}`,
    `autoInstall completed: ${state.installComplete}`,
    `autoInstall failure: ${state.errors.find(({ stage }) => stage === 'autoInstall')?.message ?? 'None'}`,
    `Instance ID: ${state.instanceId ?? 'None'}`,
    `term index: ${indexDescription}`,
    '',
    '[DOM and coexistence]',
    `Page URL: ${environment.pageUrl}`,
    `document.readyState: ${environment.readyState}`,
    `#chat: ${environment.hasChat}`,
    `#chat > .mes: ${environment.messageCount}`,
    `#chat > .mes .mes_text: ${environment.rootCount}`,
    `Eligible assistant messages: ${environment.eligibleMessageCount}`,
    `dao-term highlights: ${environment.highlightCount}`,
    `Highlight samples: ${environment.highlightSamples.join(', ') || 'None'}`,
    `DaoYuan configuration helper: ${environment.configHelperFound ? 'Detected' : 'Not detected'}`,
    `Floating buttons overlap: ${environment.configHelperOverlap}`,
    'Diagnostic layers: bubble=999990, panel=999989 (below configuration helper)',
    '',
    '[Runtime capabilities]',
    `module script: ${environment.features.moduleScript}`,
    `fetch: ${environment.features.fetch}`,
    `AbortController: ${environment.features.abortController}`,
    `Index timeout strategy: ${environment.features.abortController ? 'Operation deadline' : 'Unavailable'}`,
    `customElements: ${environment.features.customElements}`,
    `ShadowRoot: ${environment.features.shadowRoot}`,
    `HTMLElement.attachShadow: ${environment.features.attachShadow}`,
    `MutationObserver: ${environment.features.mutationObserver}`,
    `PointerEvent: ${environment.features.pointerEvents} (false uses touch/mouse fallback)`,
    '',
    '[Environment]',
    `User-Agent: ${environment.userAgent}`,
    `viewport: ${environment.viewport.width} × ${environment.viewport.height}`,
    `online: ${environment.online}`,
    '',
    '[Errors]',
    state.errors.length > 0
      ? state.errors.map((error) => `${error.stage}: ${error.message}`).join('\n')
      : 'None',
  ].join('\n');
}

function rectanglesOverlap(first: DOMRect, second: DOMRect): boolean {
  return first.left < second.right
    && first.right > second.left
    && first.top < second.bottom
    && first.bottom > second.top;
}

/** The message plus the causes a report covers, so a wrapped failure keeps its origin. */
export function describePreviewDiagnosticError(error: unknown): string {
  if (!(error instanceof Error)) return describeNonError(error);
  const parts = [error.message];
  const seen = new Set<unknown>([error]);
  let cause = error.cause;
  while (cause !== undefined && parts.length <= REPORTED_FAILURE_LIMITS.causes && !seen.has(cause)) {
    seen.add(cause);
    parts.push(cause instanceof Error ? `${cause.name}: ${cause.message}` : describeNonError(cause));
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  return parts.join(' ← caused by ');
}

function describeNonError(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? typeof value;
  } catch {
    // A cyclic value has no text of its own, so only its type is named.
    return typeof value;
  }
}
