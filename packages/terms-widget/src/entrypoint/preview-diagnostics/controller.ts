import { termIndexCodec } from '@daoyuan/content/terms/index';
import {
  createHostOperationScope,
  readHostFailure,
  readHostOperationEnding,
  withHostReadDeadline,
  type HostOperationScope,
} from '@daoyuan/tavern-runtime/host-operations';
import { findAccessibleParentWindow, findTavernPageWindow } from '@daoyuan/embed/host/parent-window';
import { windowTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import {
  loadTermWidget,
  type TermWidgetLoaderEvent,
  type TermWidgetLoaderObserver,
} from '../loader-core';
import type { WidgetInstance } from '../runtime';
import { isAdmissibleDeclaredOrigin } from '../embed-origin-policy';
import {
  applyLoaderEvent,
  beginPreviewDiagnosticsRun,
  clearPreviewDiagnosticErrors,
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
  timers: TimerPort | undefined;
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
  timers,
}: Readonly<{
  sourceWindow: Window;
  runtimeUrl: string;
  indexUrl: string;
  /**
   * Timers of the loader, the index probe and the panel's refreshes; tests
   * pass virtual timers. By default each keeps the timers it used before:
   * the system's for deadlines and the display window's for the panel.
   */
  timers?: TimerPort;
}>): Promise<void> {
  // The panel's cleanup key outlives this frame there, so the next run can end this one's panel.
  const displayWindow = findTavernPageWindow(sourceWindow)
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
          timers,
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
      timers,
      onRetry: async () => {
        try {
          await run();
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- run() already recorded the failure in the panel, which is where a retry click shows it.
        } catch {}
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
  timers,
}: PreviewTermWidgetDiagnosticsOptions): Promise<PreviewTermWidgetDiagnostics> {
  const state = createPreviewDiagnosticsState();
  let instance: WidgetInstance | undefined;
  // The panel lives in the display window, so its refreshes use that window's timers.
  const displayTimers = timers ?? windowTimers(displayWindow);
  // The panel's lifetime; each run's index probe is a child the next run supersedes.
  const lifetime = createHostOperationScope({ operation: 'term widget preview diagnostics', timers });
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
      if (!instance) {
        await onRetry();
        return;
      }
      instance.refresh();
      clearPreviewDiagnosticErrors(state, 'refresh-highlights');
      render();
      displayTimers.setTimeout(render, 300);
    } catch (error) {
      appendError(state, 'refresh-highlights', error);
      render();
    }
  };

  const view: PreviewDiagnosticsView = await mountPreviewDiagnosticsView({
    targetWindow: displayWindow,
    onRetry,
    onRefresh: refreshHighlights,
    timers,
  });

  const observer: TermWidgetLoaderObserver = (event: TermWidgetLoaderEvent): void => {
    if (event.type === 'install-completed') instance = event.instance;
    applyLoaderEvent(state, event);
    render();
    if (event.type === 'install-completed') {
      displayTimers.setTimeout(render, 300);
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
  // A repeating refresh: each tick schedules the next before rendering.
  let refreshTimer: unknown;
  const scheduleRefresh = (): void => {
    refreshTimer = displayTimers.setTimeout(() => {
      scheduleRefresh();
      render();
    }, REPORT_REFRESH_INTERVAL_MS);
  };
  scheduleRefresh();
  lifetime.defer(() => {
    displayTimers.clearTimeout(refreshTimer);
  });
  lifetime.defer(() => {
    view.dispose();
  });

  const endPanel = (): void => { lifetime.end('disposed'); };
  installPreviewDiagnosticsCleanup(displayWindow, endPanel);
  // Tavern Helper removes only what a frame made through its own parent proxy,
  // so the panel leaves with the script frame that opened it.
  sourceWindow.addEventListener('pagehide', endPanel, { once: true });
  lifetime.defer(() => { sourceWindow.removeEventListener('pagehide', endPanel); });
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
    const decoded = termIndexCodec.decodeJson(response.text);
    if (!isAdmissibleDeclaredOrigin(decoded.data.appOrigin)) {
      throw new Error('The term index declared an untrusted appOrigin.');
    }
    scope.throwIfEnded();
    state.index = {
      status: 'ready',
      httpStatus: response.status,
      recordCount: decoded.data.records.length,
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
