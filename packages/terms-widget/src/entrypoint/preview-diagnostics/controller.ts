import { decodeTermIndexJson } from '@daoyuan/content/terms/index';
import {
  createHostOperationScope,
  readHostFailure,
  readHostOperationEnding,
  withHostReadDeadline,
  type HostOperationScope,
} from '@daoyuan/tavern-runtime/host-operations';
import { findAccessibleParentWindow, isTavernChatWindow } from '@daoyuan/embed/host/parent-window';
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
  onRetry(): Promise<void>;
};

type PreviewTermWidgetDiagnostics = {
  observer: TermWidgetLoaderObserver;
  begin(): void;
  fail(stage: string, error: unknown): void;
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
  const displayWindow = findAccessibleParentWindow(sourceWindow, isTavernChatWindow)
    ?? findAccessibleParentWindow(sourceWindow)
    ?? sourceWindow;

  let diagnostics: PreviewTermWidgetDiagnostics | undefined;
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
        // A load that ended with its frame did not fail.
        if (readHostOperationEnding(error) === null) {
          diagnostics?.fail('loader', error);
        }
        throw error;
      }
    })().finally(() => {
      activeRun = undefined;
    });
    return activeRun;
  };

  try {
    diagnostics = await createPreviewTermWidgetDiagnostics({
      sourceWindow,
      displayWindow,
      indexUrl,
      onRetry: async () => {
        try {
          await run();
        } catch {
          // The panel already owns the error state; keep retry failures visible there.
        }
      },
    });
  } catch (error) {
    console.warn('[daoyuan-term-widget] Preview diagnostics failed to mount.', error);
  }

  await run();
}

async function createPreviewTermWidgetDiagnostics({
  sourceWindow,
  displayWindow,
  indexUrl,
  onRetry,
}: PreviewTermWidgetDiagnosticsOptions): Promise<PreviewTermWidgetDiagnostics> {
  const state = createPreviewDiagnosticsState();
  let runtimeWindow = sourceWindow;
  // The panel's lifetime; each run's index probe is a child the next run supersedes.
  const lifetime = createHostOperationScope({ operation: 'term widget preview diagnostics' });
  let probe: HostOperationScope | undefined;

  const snapshot = (): PreviewDiagnosticsSnapshot => ({
    state,
    environment: readPreviewDiagnosticsEnvironment(displayWindow, view.bubble),
  });
  const render = (): void => {
    if (!lifetime.ended) {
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
    onRetry,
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
    probe?.end('superseded');
    probe = lifetime.child('term index probe');
    void probeTermIndex({
      scope: probe,
      targetWindow: displayWindow,
      indexUrl,
      state,
      render,
    });
  };
  const fail = (stage: string, error: unknown): void => {
    state.loaderStatus = 'error';
    appendError(state, stage, error);
    render();
  };
  const refreshTimer = displayWindow.setInterval(render, REPORT_REFRESH_INTERVAL_MS);
  lifetime.defer(() => {
    displayWindow.clearInterval(refreshTimer);
  });
  lifetime.defer(() => {
    view.dispose();
  });

  installPreviewDiagnosticsCleanup(displayWindow, () => {
    lifetime.end('disposed');
  });
  render();

  return {
    observer,
    begin,
    fail,
  };
}

/**
 * Probes the term index as a read of `scope`, which a later run supersedes and
 * disposal ends. An ended probe writes no state.
 */
async function probeTermIndex({
  scope,
  targetWindow,
  indexUrl,
  state,
  render,
}: {
  scope: HostOperationScope;
  targetWindow: Window;
  indexUrl: string;
  state: PreviewDiagnosticsState;
  render(): void;
}): Promise<void> {
  try {
    const response = await withHostReadDeadline(
      scope,
      { hostOperation: 'termIndexProbe', timeoutMs: INDEX_FETCH_TIMEOUT_MS },
      async (signal) => {
        // The display window fetches, so its request takes a signal of that realm.
        const controller = createAbortController(targetWindow);
        const abort = (): void => controller?.abort();
        signal.addEventListener('abort', abort, { once: true });
        try {
          const fetched = await targetWindow.fetch(indexUrl, {
            cache: 'no-store',
            signal: controller?.signal,
          });
          return { ok: fetched.ok, status: fetched.status, text: fetched.ok ? await fetched.text() : '' };
        } finally {
          signal.removeEventListener('abort', abort);
        }
      },
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const decoded = decodeTermIndexJson(response.text);
    if (!isAdmissibleDeclaredOrigin(decoded.data.appOrigin)) {
      throw new Error('The term index declared an untrusted appOrigin.');
    }
    scope.throwIfEnded();
    state.index = {
      status: 'ready',
      httpStatus: response.status,
      recordCount: decoded.data.records?.length ?? 0,
      appOrigin: decoded.data.appOrigin,
    };
  } catch (error) {
    if (scope.ended) {
      return;
    }
    const failure = readHostFailure(error)?.reason === 'host-operation-timeout'
      ? new Error(`Request exceeded ${INDEX_FETCH_TIMEOUT_MS}ms.`)
      : error;
    state.index = { status: 'error', message: describePreviewDiagnosticError(failure) };
    appendError(state, 'term index', failure);
  } finally {
    if (!scope.ended) {
      render();
      scope.end('completed');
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
