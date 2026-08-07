import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPreviewDiagnosticsState,
  readPreviewDiagnosticsEnvironment,
  type PreviewDiagnosticsSnapshot,
} from './model';
import {
  PREVIEW_DIAGNOSTICS_BUBBLE_ID,
  PREVIEW_DIAGNOSTICS_MARKER,
  PREVIEW_DIAGNOSTICS_PANEL_ID,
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

describe('preview diagnostics view', () => {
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

  it('mounts an isolated, draggable panel and does not close the configuration helper', async () => {
    document.body.innerHTML = `
      <main id="chat">
        <article class="mes" is_user="false" is_system="false">
          <div class="mes_text">瑶汐来到广寒宫。</div>
        </article>
      </main>
      <div id="bp-switch-panel" data-open="true"></div>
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

    const style = document.querySelector(`#${PREVIEW_DIAGNOSTICS_STYLE_ID}`);
    const bubble = document.querySelector<HTMLButtonElement>(`#${PREVIEW_DIAGNOSTICS_BUBBLE_ID}`)!;
    const panel = document.querySelector<HTMLElement>(`#${PREVIEW_DIAGNOSTICS_PANEL_ID}`)!;
    const logoutFrame = panel.querySelector<HTMLIFrameElement>(
      '.dao-term-preview-diagnostics__logout-frame',
    );
    expect(style?.hasAttribute(PREVIEW_DIAGNOSTICS_MARKER)).toBe(true);
    expect(style?.textContent).toContain('z-index: 999990');
    expect(style?.textContent).toContain('@media (max-width: 30rem)');
    expect(logoutFrame?.getAttribute('src'))
      .toBe('https://daoyuan.mayuworld.com/embed/auth/logout');
    expect(logoutFrame?.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');

    bubble.dispatchEvent(new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      detail: 0,
    }));
    expect(panel.dataset.open).toBe('true');
    expect(panel.getAttribute('aria-hidden')).toBe('false');
    expect(outsideClicks).toBe(0);
    expect(document.querySelector('#bp-switch-panel')?.getAttribute('data-open')).toBe('true');

    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommand,
    });
    panel.querySelector<HTMLButtonElement>('[data-action="copy"]')?.click();
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(panel.querySelector('[data-action="copy"]')?.textContent).toBe('已复制');

    dispatchDrag(bubble, { x: 10, y: 20 }, { x: 110, y: 140 });
    expect(bubble.style.left).toBe('100px');
    expect(bubble.style.top).toBe('120px');
    expect(bubble.style.getPropertyPriority('left')).toBe('important');
    expect(bubble.style.getPropertyPriority('top')).toBe('important');

    document.removeEventListener('click', countOutsideClick);
  });
});

function dispatchDrag(
  target: HTMLElement,
  start: { x: number; y: number },
  end: { x: number; y: number },
): void {
  const PointerEventConstructor = (window as Window & {
    PointerEvent?: typeof PointerEvent;
  }).PointerEvent;
  if (typeof PointerEventConstructor === 'function') {
    const event = (type: string, point: { x: number; y: number }): PointerEvent => (
      new PointerEventConstructor(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: point.x,
        clientY: point.y,
        pointerId: 1,
      })
    );
    target.dispatchEvent(event('pointerdown', start));
    document.dispatchEvent(event('pointermove', end));
    document.dispatchEvent(event('pointerup', end));
    return;
  }

  const event = (type: string, point: { x: number; y: number }): MouseEvent => (
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: point.x,
      clientY: point.y,
    })
  );
  target.dispatchEvent(event('mousedown', start));
  document.dispatchEvent(event('mousemove', end));
  document.dispatchEvent(event('mouseup', end));
}
