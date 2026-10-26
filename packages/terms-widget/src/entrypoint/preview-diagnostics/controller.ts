import { decodeTermIndexJson } from '@daoyuan/content/terms/index';
import { findAccessibleParentWindow } from '@daoyuan/ui/embed/parent-window';
import {
  findAccessibleParentTavernWindow,
} from '../../adapters/silly-tavern/tavern-window-bridge';
import {
  loadTermWidget,
  type TermWidgetLoaderEvent,
  type TermWidgetLoaderObserver,
} from '../loader-core';
import { isAdmissibleDeclaredOrigin } from '../embed-origin-policy';
import {
  applyLoaderEvent,
  beginPreviewDiagnosticsRun,
  createPreviewDiagnosticsState,
  describePreviewDiagnosticError,
  readPreviewDiagnosticsEnvironment,
  type PreviewDiagnosticsSnapshot,
  type PreviewDiagnosticsState,
} from './model';
import {
  installPreviewDiagnosticsCleanup,
  mountPreviewDiagnosticsView,
  type PreviewDiagnosticsView,
} from './view';

const REPORT_REFRESH_INTERVAL_MS = 1_500;
const INDEX_FETCH_TIMEOUT_MS = 15_000;

type PreviewTermWidgetDiagnosticsOptions = {
  sourceWindow: Window;
  displayWindow: Window;
  indexUrl: string;
};

type PreviewTermWidgetDiagnostics = {
  observer: TermWidgetLoaderObserver;
  begin(): void;
  fail(stage: string, error: unknown): void;
  setRetry(action: () => Promise<void>): void;
  snapshot(): PreviewDiagnosticsSnapshot;
  dispose(): void;
};

/**
 * Starts the Preview loader and keeps its retry and diagnostics lifecycle with
 * the Term Widget. Scripts supplies only the release-specific resource URLs.
 */
export async function runPreviewTermWidgetLoader({
  sourceWindow,
  runtimeUrl,
  indexUrl,
}: Readonly<{
  sourceWindow: Window;
  runtimeUrl: string;
  indexUrl: string;
}>): Promise<void> {
  const displayWindow = findAccessibleParentTavernWindow(sourceWindow)
    ?? findAccessibleParentWindow(sourceWindow)
    ?? sourceWindow;

  let diagnostics: PreviewTermWidgetDiagnostics | undefined;
  try {
    diagnostics = await createPreviewTermWidgetDiagnostics({
      sourceWindow,
      displayWindow,
      indexUrl,
    });
  } catch (error) {
    console.warn('[daoyuan-term-widget] Preview diagnostics failed to mount.', error);
  }

  let activeRun: Promise<void> | undefined;
  const run = (): Promise<void> => {
    activeRun ??= (async () => {
      diagnostics?.begin();
      try {
        await loadTermWidget({
          sourceWindow,
          runtimeUrl,
          observer: diagnostics?.observer,
        });
      } catch (error) {
        diagnostics?.fail('loader', error);
        throw error;
      }
    })().finally(() => {
      activeRun = undefined;
    });
    return activeRun;
  };

  diagnostics?.setRetry(async () => {
    try {
      await run();
    } catch {
      // The panel already owns the error state; keep retry failures visible there.
    }
  });

  await run();
}

async function createPreviewTermWidgetDiagnostics({
  sourceWindow,
  displayWindow,
  indexUrl,
}: PreviewTermWidgetDiagnosticsOptions): Promise<PreviewTermWidgetDiagnostics> {
  const state = createPreviewDiagnosticsState();
  let runtimeWindow = sourceWindow;
  let retryAction: (() => Promise<void>) | undefined;
  let probeGeneration = 0;
  let probeController: AbortController | undefined;
  let disposed = false;

  const snapshot = (): PreviewDiagnosticsSnapshot => ({
    state,
    environment: readPreviewDiagnosticsEnvironment(displayWindow, view.bubble),
  });
  const render = (): void => {
    if (!disposed) {
      view.render(snapshot());
    }
  };
  const refreshHighlights = async (): Promise<void> => {
    try {
      const api = runtimeWindow.DaoYuanTermWidget;
      if (typeof api?.autoInstall !== 'function') {
        throw new Error('The target page DaoYuanTermWidget API is not ready.');
      }
      applyLoaderEvent(state, { type: 'install-started' });
      const instance = await api.autoInstall({
        debug: true,
        onInstallFailure: (error) => applyLoaderEvent(state, { type: 'install-failed', error }),
      });
      instance?.refresh();
      state.installStarted = true;
      state.installComplete = true;
      state.instanceId = instance?.id;
      render();
      displayWindow.setTimeout(render, 300);
    } catch (error) {
      appendError(state, 'refresh-highlights', error);
      render();
    }
  };

  const view: PreviewDiagnosticsView = await mountPreviewDiagnosticsView({
    targetWindow: displayWindow,
    onRetry: async () => {
      if (retryAction) {
        await retryAction();
      }
    },
    onRefresh: refreshHighlights,
  });

  const observer: TermWidgetLoaderObserver = (event: TermWidgetLoaderEvent): void => {
    if (event.type === 'target-resolved') {
      runtimeWindow = event.targetWindow;
    }
    applyLoaderEvent(state, event);
    render();
    if (event.type === 'install-completed') {
      displayWindow.setTimeout(render, 300);
    }
  };

  const begin = (): void => {
    beginPreviewDiagnosticsRun(state);
    render();
    probeGeneration += 1;
    probeController?.abort();
    probeController = createAbortController(displayWindow);
    void probeTermIndex({
      targetWindow: displayWindow,
      indexUrl,
      state,
      generation: probeGeneration,
      currentGeneration: () => probeGeneration,
      controller: probeController,
      render,
    });
  };
  const fail = (stage: string, error: unknown): void => {
    state.loaderStatus = 'error';
    appendError(state, stage, error);
    render();
  };
  const setRetry = (action: () => Promise<void>): void => {
    retryAction = action;
  };
  const refreshTimer = displayWindow.setInterval(render, REPORT_REFRESH_INTERVAL_MS);
  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    probeGeneration += 1;
    probeController?.abort();
    displayWindow.clearInterval(refreshTimer);
    view.dispose();
  };

  installPreviewDiagnosticsCleanup(displayWindow, dispose);
  render();

  return {
    observer,
    begin,
    fail,
    setRetry,
    snapshot,
    dispose,
  };
}

async function probeTermIndex({
  targetWindow,
  indexUrl,
  state,
  generation,
  currentGeneration,
  controller,
  render,
}: {
  targetWindow: Window;
  indexUrl: string;
  state: PreviewDiagnosticsState;
  generation: number;
  currentGeneration(): number;
  controller?: AbortController;
  render(): void;
}): Promise<void> {
  let timeout: number | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = targetWindow.setTimeout(() => {
      controller?.abort();
      reject(new Error(`Request exceeded ${INDEX_FETCH_TIMEOUT_MS}ms.`));
    }, INDEX_FETCH_TIMEOUT_MS);
  });
  try {
    const response = await Promise.race([
      targetWindow.fetch(indexUrl, {
        cache: 'no-store',
        signal: controller?.signal,
      }),
      timeoutPromise,
    ]);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const decoded = decodeTermIndexJson(await response.text());
    if (!isAdmissibleDeclaredOrigin(decoded.data.appOrigin)) {
      throw new Error('The term index declared an untrusted appOrigin.');
    }
    if (generation !== currentGeneration()) {
      return;
    }
    state.index = {
      status: 'ready',
      httpStatus: response.status,
      recordCount: decoded.data.records?.length ?? 0,
      appOrigin: decoded.data.appOrigin,
    };
  } catch (error) {
    if (generation !== currentGeneration()) {
      return;
    }
    const message = describePreviewDiagnosticError(error);
    state.index = { status: 'error', message };
    appendError(state, 'term index', error);
  } finally {
    if (timeout !== undefined) {
      targetWindow.clearTimeout(timeout);
    }
    if (generation === currentGeneration()) {
      render();
    }
  }
}

function createAbortController(targetWindow: Window): AbortController | undefined {
  const AbortControllerConstructor = (targetWindow as Window & {
    AbortController?: typeof AbortController;
  }).AbortController;
  return typeof AbortControllerConstructor === 'function'
    ? new AbortControllerConstructor()
    : undefined;
}

function appendError(state: PreviewDiagnosticsState, stage: string, error: unknown): void {
  state.errors.push({
    stage,
    message: describePreviewDiagnosticError(error),
  });
}
