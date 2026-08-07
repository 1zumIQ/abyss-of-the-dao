import { beforeEach, describe, expect, it } from 'vitest';
import {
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

    expect(concludePreviewDiagnostics(snapshot)).toEqual({
      severity: 'success',
      message: 'runtime、词条索引和高亮均正常。',
    });
    expect(snapshot.environment.configHelperFound).toBe(true);
    expect(snapshot.environment.configHelperOverlap).toBe(false);
    expect(formatPreviewDiagnosticsReport(snapshot)).toContain('实例 ID: dao-instance');
    expect(formatPreviewDiagnosticsReport(snapshot)).toContain('道渊配置小助手: 已检测到');
  });

  it('prioritizes explicit loader failures over downstream DOM symptoms', () => {
    const state = createPreviewDiagnosticsState();
    state.loaderStatus = 'error';
    state.errors = [{ stage: 'loader', message: 'Failed to load module' }];
    const environment = readPreviewDiagnosticsEnvironment(window);

    expect(concludePreviewDiagnostics({ state, environment })).toEqual({
      severity: 'error',
      message: 'loader 失败：Failed to load module',
    });
  });

  it('reports the AbortController timeout fallback when native timeout is missing', () => {
    const timeoutDescriptor = Object.getOwnPropertyDescriptor(window.AbortSignal, 'timeout');
    Object.defineProperty(window.AbortSignal, 'timeout', {
      configurable: true,
      value: undefined,
    });

    try {
      const state = createPreviewDiagnosticsState();
      const environment = readPreviewDiagnosticsEnvironment(window);
      const report = formatPreviewDiagnosticsReport({ state, environment });

      expect(environment.features).toMatchObject({
        abortController: true,
        abortSignalTimeout: false,
        abortTimeoutStrategy: 'abort-controller-fallback',
      });
      expect(report).toContain('AbortController: true');
      expect(report).toContain('AbortSignal.timeout: false');
      expect(report).toContain('索引超时策略: AbortController + setTimeout 兼容回退');
    } finally {
      if (timeoutDescriptor) {
        Object.defineProperty(window.AbortSignal, 'timeout', timeoutDescriptor);
      } else {
        Reflect.deleteProperty(window.AbortSignal, 'timeout');
      }
    }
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
