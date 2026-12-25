import { previewDiagnosticsText } from './messages';
import { beforeEach, describe, expect, it } from 'vitest';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import {
  applyLoaderEvent,
  clearPreviewDiagnosticErrors,
  describePreviewDiagnosticError,
  concludePreviewDiagnostics,
  createPreviewDiagnosticsState,
  formatPreviewDiagnosticsReport,
  readPreviewDiagnosticsEnvironment,
  type PreviewDiagnosticsSnapshot,
} from './model';

describe('preview diagnostics model', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('reports a successful parent-page install with highlights and helper coexistence', () => {
    document.body.innerHTML = `
      <main id="chat">
        <article class="mes" is_user="false" is_system="false">
          <div class="mes_text"><dao-term>瑶汐</dao-term>来到广寒宫。</div>
        </article>
      </main>
      <div id="bp-switch-bubble"></div>
      <button id="diagnostic-bubble"></button>
    `;
    const helper = document.querySelector('#bp-switch-bubble')!;
    const bubble = document.querySelector('#diagnostic-bubble')!;
    viRect(helper, { left: 20, top: 200, right: 60, bottom: 240 });
    viRect(bubble, { left: 320, top: 200, right: 368, bottom: 248 });

    const state = createPreviewDiagnosticsState();
    Object.assign(state, {
      loaderStatus: 'complete',
      target: 'parent-tavern',
      bridgeKeys: ['eventOn'],
      runtimeMode: 'parent-injection',
      runtimeReady: true,
      installStarted: true,
      installComplete: true,
      instanceId: 'dao-instance',
      index: {
        status: 'ready',
        httpStatus: 200,
        recordCount: 42,
        appOrigin: 'https://daoyuan.mayuworld.com',
      },
    });
    const snapshot: PreviewDiagnosticsSnapshot = {
      state,
      environment: readPreviewDiagnosticsEnvironment(window, bubble),
    };

    expect(concludePreviewDiagnostics(snapshot)).toMatchObject({
      severity: 'success',
      message: expect.stringMatching(/\S/u),
    });
    expect(snapshot.environment.configHelperFound).toBe(true);
    expect(snapshot.environment.configHelperOverlap).toBe(false);
    expect(formatPreviewDiagnosticsReport(snapshot)).toContain('Instance ID: dao-instance');
    expect(formatPreviewDiagnosticsReport(snapshot)).toContain('DaoYuan configuration helper: Detected');
  });

  it('prioritizes explicit loader failures over downstream DOM symptoms', () => {
    const state = createPreviewDiagnosticsState();
    state.loaderStatus = 'error';
    state.errors = [{ stage: 'loader', message: 'Failed to load module' }];
    const environment = readPreviewDiagnosticsEnvironment(window);

    expect(concludePreviewDiagnostics({ state, environment })).toEqual({
      severity: 'error',
      message: previewDiagnosticsText('Loader failed: {message}', { message: 'Failed to load module' }),
    });
  });

  it('names the runtime failure instead of host detection when autoInstall resolved empty', () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const state = createPreviewDiagnosticsState();
    Object.assign(state, {
      loaderStatus: 'complete',
      runtimeReady: true,
      installStarted: true,
      installComplete: true,
      index: { status: 'ready', httpStatus: 200, recordCount: 1, appOrigin: 'https://daoyuan.mayuworld.com' },
    });
    applyLoaderEvent(state, { type: 'install-failed', error: new Error('Term index request failed with HTTP 503.') });
    const snapshot: PreviewDiagnosticsSnapshot = { state, environment: readPreviewDiagnosticsEnvironment(window) };

    expect(concludePreviewDiagnostics(snapshot)).toEqual({
      severity: 'error',
      message: expect.stringContaining(previewDiagnosticsText('Install failed: {message}', { message: 'Term index request failed with HTTP 503.' })),
    });
    expect(formatPreviewDiagnosticsReport(snapshot)).toContain('autoInstall failure: Term index request failed with HTTP 503.');
  });

  it('drops a previous autoInstall failure once a new attempt succeeds', () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const state = createPreviewDiagnosticsState();
    Object.assign(state, {
      loaderStatus: 'complete',
      runtimeReady: true,
      index: { status: 'ready', httpStatus: 200, recordCount: 1, appOrigin: 'https://daoyuan.mayuworld.com' },
    });
    applyLoaderEvent(state, { type: 'install-failed', error: new Error('Term index request failed with HTTP 503.') });

    applyLoaderEvent(state, { type: 'install-started' });
    applyLoaderEvent(state, { type: 'install-completed', instance: { id: 'dao-instance', refresh: () => undefined, uninstall: () => undefined } });

    const conclusion = concludePreviewDiagnostics({ state, environment: readPreviewDiagnosticsEnvironment(window) });
    expect(conclusion.message).not.toContain('Install failed');
    expect(state.errors).toEqual([]);
  });

  it('fails the banner for any recorded error, though the instance looks healthy', () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const state = createPreviewDiagnosticsState();
    Object.assign(state, {
      loaderStatus: 'complete', runtimeReady: true, installComplete: true, instanceId: 'dao-instance',
      index: { status: 'ready', httpStatus: 200, recordCount: 1, appOrigin: 'https://daoyuan.mayuworld.com' },
    });
    const environment = readPreviewDiagnosticsEnvironment(window);
    state.errors.push({ stage: 'refresh-highlights', message: 'refresh refused' });
    expect(concludePreviewDiagnostics({ state, environment }).severity).toBe('error');

    clearPreviewDiagnosticErrors(state, 'refresh-highlights');
    expect(concludePreviewDiagnostics({ state, environment }).severity).not.toBe('error');
  });

  it('keeps a bounded cause chain beside a wrapped error message', () => {
    const root = new TypeError('Failed to fetch');
    const wrapped = new Error('Failed to fetch DaoYuan term index: https://example.test/terms.json', { cause: root });
    expect(describePreviewDiagnosticError(wrapped)).toBe(
      'Failed to fetch DaoYuan term index: https://example.test/terms.json ← caused by TypeError: Failed to fetch',
    );
    expect(describePreviewDiagnosticError('plain')).toBe('plain');
  });

  it('keeps the causes a failure report covers and omits deeper ones', () => {
    let error: Error = new TypeError('origin');
    for (let index = 0; index < REPORTED_FAILURE_LIMITS.causes; index += 1) {
      error = new Error(`wrapper ${index}`, { cause: error });
    }
    const described = describePreviewDiagnosticError(error);
    expect(described.split(' ← caused by ')).toHaveLength(REPORTED_FAILURE_LIMITS.causes + 1);
    expect(described).toContain('TypeError: origin');
    expect(describePreviewDiagnosticError(new Error('beyond', { cause: error }))).not.toContain('origin');
  });

  it('names the required features the WebView lacks', () => {
    document.body.innerHTML = '<main id="chat"></main>';
    const mutationObserver = Object.getOwnPropertyDescriptor(window, 'MutationObserver');
    Reflect.deleteProperty(window, 'MutationObserver');
    let environment: ReturnType<typeof readPreviewDiagnosticsEnvironment>;
    try {
      environment = readPreviewDiagnosticsEnvironment(window);
    } finally {
      if (mutationObserver) Object.defineProperty(window, 'MutationObserver', mutationObserver);
    }

    expect(concludePreviewDiagnostics({ state: createPreviewDiagnosticsState(), environment }))
      .toMatchObject({ severity: 'error', message: expect.stringContaining('MutationObserver') });
  });

  it('reports index timeout support', () => {
    const state = createPreviewDiagnosticsState();
    const environment = readPreviewDiagnosticsEnvironment(window);
    const report = formatPreviewDiagnosticsReport({ state, environment });

    expect(environment.features).toMatchObject({ abortController: true });
    expect(report).toContain('AbortController: true');
    expect(report).toContain('Index timeout strategy: Operation deadline');
  });
});

function viRect(
  element: Element,
  rect: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>,
): void {
  element.getBoundingClientRect = () => ({
    ...rect,
    x: rect.left,
    y: rect.top,
    width: rect.right - rect.left,
    height: rect.bottom - rect.top,
    toJSON: () => ({}),
  });
}
