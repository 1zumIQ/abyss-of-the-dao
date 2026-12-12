import { afterEach, describe, expect, it, vi } from 'vitest';
import { within } from '@testing-library/react';
import { createVirtualTimers } from '@daoyuan/effect-kit/testing/virtual-timers';
import {
  createPreviewDiagnosticsState,
  readPreviewDiagnosticsEnvironment,
  type PreviewDiagnosticsSnapshot,
} from './model';
import {
  PREVIEW_DIAGNOSTICS_STYLE_ID,
  mountPreviewDiagnosticsView,
  type PreviewDiagnosticsView,
} from './view';

let mountedView: PreviewDiagnosticsView | undefined;

afterEach(() => {
  mountedView?.dispose();
  mountedView = undefined;
  document.body.innerHTML = '';
  document.head.querySelector(`#${PREVIEW_DIAGNOSTICS_STYLE_ID}`)?.remove();
  localStorage.clear();
  Reflect.deleteProperty(document, 'execCommand');
});

/** Runs `run` while the page has no body element, as during head parsing; restores it after. */
async function withoutDocumentBody(run: (restore: () => void) => Promise<void>): Promise<void> {
  const body = document.body;
  body.remove();
  const restore = (): void => {
    if (!body.isConnected) document.documentElement.append(body);
  };
  try {
    await run(restore);
  } finally {
    restore();
  }
}

describe('preview diagnostics view', () => {
  it('mounts once the parser inserts the page body', async () => {
    const clock = createVirtualTimers();
    await withoutDocumentBody(async (restore) => {
      const mounting = mountPreviewDiagnosticsView({
        targetWindow: window,
        onRetry: vi.fn(),
        onRefresh: vi.fn(),
        timers: clock.port,
      });
      expect(clock.pending()).toBe(1);

      restore();
      mountedView = await mounting;
    });

    expect(document.body).toContainElement(mountedView!.bubble);
    expect(clock.pending()).toBe(0);
  });

  it('gives up when the page body does not appear within 10 seconds', async () => {
    const clock = createVirtualTimers();
    await withoutDocumentBody(async () => {
      const mounting = mountPreviewDiagnosticsView({
        targetWindow: window,
        onRetry: vi.fn(),
        onRefresh: vi.fn(),
        timers: clock.port,
      });
      const rejection = expect(mounting).rejects.toThrow('within 10000ms');

      clock.advance(9_999);
      expect(clock.pending()).toBe(1);
      clock.advance(1);
      await rejection;
    });
  });

  it('restores only finite numeric coordinates from storage', async () => {
    localStorage.setItem(
      '__daoyuan_term_widget_preview_diagnostics_position_v1__',
      JSON.stringify({ left: 72, top: 96 }),
    );

    mountedView = await mountPreviewDiagnosticsView({
      targetWindow: window,
      onRetry: vi.fn(),
      onRefresh: vi.fn(),
    });

    expect(mountedView.bubble.style.left).not.toBe('');
    expect(mountedView.bubble.style.top).not.toBe('');
    mountedView.dispose();
    mountedView = undefined;
    document.body.innerHTML = '';
    document.head.querySelector(`#${PREVIEW_DIAGNOSTICS_STYLE_ID}`)?.remove();

    localStorage.setItem(
      '__daoyuan_term_widget_preview_diagnostics_position_v1__',
      JSON.stringify({ left: '72', top: 96 }),
    );
    mountedView = await mountPreviewDiagnosticsView({
      targetWindow: window,
      onRetry: vi.fn(),
      onRefresh: vi.fn(),
    });

    expect(mountedView.bubble.style.left).toBe('');
    expect(mountedView.bubble.style.top).toBe('');
  });

  it('opens diagnostics without bubbling to host controls and copies the rendered report', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <article class="mes" is_user="false" is_system="false">
          <div class="mes_text">瑶汐来到广寒宫。</div>
        </article>
      </main>
    `;
    let outsideClicks = 0;
    const countOutsideClick = (): void => {
      outsideClicks += 1;
    };
    document.addEventListener('click', countOutsideClick);

    mountedView = await mountPreviewDiagnosticsView({
      targetWindow: window,
      onRetry: vi.fn(),
      onRefresh: vi.fn(),
    });
    const state = createPreviewDiagnosticsState();
    state.loaderStatus = 'complete';
    state.runtimeReady = true;
    state.installStarted = true;
    state.installComplete = true;
    state.instanceId = 'dao-instance';
    state.index = {
      status: 'ready',
      httpStatus: 200,
      recordCount: 42,
      appOrigin: 'https://daoyuan.mayuworld.com',
    };
    const snapshot: PreviewDiagnosticsSnapshot = {
      state,
      environment: readPreviewDiagnosticsEnvironment(window, mountedView.bubble),
    };
    mountedView.render(snapshot);

    const bubble = within(document.body).getByRole('button', {
      name: 'Open DaoYuan Preview diagnostics',
    });
    bubble.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      detail: 0,
    }));
    const panel = within(document.body).getByRole('dialog', {
      name: 'DaoYuan Term Widget Preview diagnostics',
    });
    expect(panel).toBeVisible();
    expect(outsideClicks).toBe(0);
    const view = within(panel);
    const logoutFrame = view.getByTitle('Clear DaoYuan sign-in cookies');
    expect(logoutFrame.getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/embed/auth/logout');
    expect(logoutFrame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');

    const report = view.getByRole('textbox', { name: 'Diagnostic results' }) as HTMLTextAreaElement;
    const copiedReports: string[] = [];
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: (command: string) => {
        if (command !== 'copy' || document.activeElement !== report) return false;
        copiedReports.push(report.value.slice(report.selectionStart, report.selectionEnd));
        return true;
      },
    });
    view.getByRole('button', { name: 'Copy results' }).click();
    expect(copiedReports).toEqual([report.value]);
    expect(copiedReports[0]).toContain('dao-instance');

    Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new DOMException('Denied', 'SecurityError')) },
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    view.getByRole('button', { name: /^(Copied|Copy results)$/u }).click();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.any(String), {
      operation: 'copy-term-widget-diagnostics',
      reason: 'permission-denied',
      recovered: false,
    }));
    expect(JSON.stringify(warn.mock.calls)).not.toContain('dao-instance');
    expect(report.selectionEnd - report.selectionStart).toBe(report.value.length);
    warn.mockRestore();
    Reflect.deleteProperty(navigator, 'clipboard');
    Reflect.deleteProperty(document, 'execCommand');

    document.removeEventListener('click', countOutsideClick);
  });
});
