import { classifyClipboardFailure, recordClipboardFailure, type ClipboardFailureReason } from '@daoyuan/ui/clipboard';
import { previewDiagnosticsText } from './messages';
import * as z from 'zod';
import { systemTimers, windowTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import { PREVIEW_DIAGNOSTICS_MARKER } from './marker';
import {
  concludePreviewDiagnostics,
  formatPreviewDiagnosticsReport,
  type PreviewDiagnosticsSnapshot,
} from './model';

const PREVIEW_DIAGNOSTICS_BUBBLE_ID = 'dao-term-preview-diagnostics-bubble';
const PREVIEW_DIAGNOSTICS_PANEL_ID = 'dao-term-preview-diagnostics-panel';
export const PREVIEW_DIAGNOSTICS_STYLE_ID = 'dao-term-preview-diagnostics-style';
const PREVIEW_DIAGNOSTICS_CLEANUP_KEY = '__DaoYuanTermWidgetPreviewDiagnosticsCleanup__';

const POSITION_STORAGE_KEY = '__daoyuan_term_widget_preview_diagnostics_position_v1__';
const DOCUMENT_BODY_TIMEOUT_MS = 10_000;
const COPY_FEEDBACK_MS = 1_800;
const savedPositionSchema = z.object({
  left: z.number().finite(),
  top: z.number().finite(),
});

type PreviewDiagnosticsHostWindow = Window & {
  __DaoYuanTermWidgetPreviewDiagnosticsCleanup__?: () => void;
};

type PreviewDiagnosticsViewOptions = {
  targetWindow: Window;
  onRetry(): void | Promise<void>;
  onRefresh(): void | Promise<void>;
  /**
   * The wait for the page body and the copy feedback; tests pass virtual
   * timers. By default the wait uses the system's timers and the feedback
   * the target window's.
   */
  timers?: TimerPort;
};

export type PreviewDiagnosticsView = {
  bubble: HTMLButtonElement;
  render(snapshot: PreviewDiagnosticsSnapshot): void;
  dispose(): void;
};

type DragOptions = {
  ignoreInteractiveDescendants?: boolean;
  onMoveEnd?(): void;
  onTap?(): void;
};

type DragState = {
  pointerId?: number;
  startX: number;
  startY: number;
  startLeft: number;
  startTop: number;
  moved: boolean;
};

export async function mountPreviewDiagnosticsView({
  targetWindow,
  onRetry,
  onRefresh,
  timers,
}: PreviewDiagnosticsViewOptions): Promise<PreviewDiagnosticsView> {
  const document = targetWindow.document;
  const body = await waitForDocumentBody(targetWindow, timers ?? systemTimers);
  const feedbackTimers = timers ?? windowTimers(targetWindow);
  const hostWindow = targetWindow as PreviewDiagnosticsHostWindow;

  try {
    hostWindow[PREVIEW_DIAGNOSTICS_CLEANUP_KEY]?.();
  } catch (error) {
    // A stale preview diagnostic surface must not block the next loader run.
    console.warn('[daoyuan-term-widget] The previous Preview diagnostics panel failed to clean up.', error);
  }

  for (const id of [
    PREVIEW_DIAGNOSTICS_STYLE_ID,
    PREVIEW_DIAGNOSTICS_BUBBLE_ID,
    PREVIEW_DIAGNOSTICS_PANEL_ID,
  ]) {
    document.getElementById(id)?.remove();
  }

  const style = document.createElement('style');
  style.id = PREVIEW_DIAGNOSTICS_STYLE_ID;
  style.setAttribute(PREVIEW_DIAGNOSTICS_MARKER, '');
  style.textContent = previewDiagnosticsCss();
  (document.head ?? document.documentElement).append(style);

  const bubble = document.createElement('button');
  bubble.id = PREVIEW_DIAGNOSTICS_BUBBLE_ID;
  bubble.type = 'button';
  bubble.textContent = previewDiagnosticsText("D");
  bubble.title = previewDiagnosticsText("Click to open diagnostics; hold to drag");
  bubble.setAttribute('aria-label', previewDiagnosticsText("Open DaoYuan Preview diagnostics"));
  bubble.setAttribute('aria-controls', PREVIEW_DIAGNOSTICS_PANEL_ID);
  bubble.setAttribute('aria-expanded', 'false');
  bubble.dataset.state = 'loading';

  const panel = document.createElement('section');
  panel.id = PREVIEW_DIAGNOSTICS_PANEL_ID;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-label', previewDiagnosticsText("DaoYuan Term Widget Preview diagnostics"));
  panel.setAttribute('aria-hidden', 'true');

  const header = element(document, 'header', 'dao-term-preview-diagnostics__header');
  const title = element(document, 'strong', 'dao-term-preview-diagnostics__title');
  title.textContent = previewDiagnosticsText("DaoYuan Preview diagnostics");
  const retryButton = actionButton(document, previewDiagnosticsText("Retry"), 'retry');
  const closeButton = actionButton(document, '×', 'close');
  closeButton.setAttribute('aria-label', previewDiagnosticsText("Close diagnostics panel"));
  header.append(title, retryButton, closeButton);

  const bodyElement = element(document, 'div', 'dao-term-preview-diagnostics__body');
  const status = element(document, 'div', 'dao-term-preview-diagnostics__status');
  status.setAttribute('role', 'status');
  const summary = element(document, 'div', 'dao-term-preview-diagnostics__summary');
  const report = document.createElement('textarea');
  report.className = 'dao-term-preview-diagnostics__report';
  report.readOnly = true;
  report.spellcheck = false;
  report.setAttribute('aria-label', previewDiagnosticsText("Diagnostic results"));
  const actions = element(document, 'div', 'dao-term-preview-diagnostics__actions');
  const copyButton = actionButton(document, previewDiagnosticsText("Copy diagnostic results"), 'copy');
  copyButton.classList.add('dao-term-preview-diagnostics__button--primary');
  const refreshButton = actionButton(document, previewDiagnosticsText("Refresh highlights"), 'refresh');
  actions.append(copyButton, refreshButton);
  const logoutFrame = document.createElement('iframe');
  logoutFrame.className = 'dao-term-preview-diagnostics__logout-frame';
  logoutFrame.title = previewDiagnosticsText("Clear DaoYuan sign-in cookies");
  logoutFrame.loading = 'eager';
  logoutFrame.referrerPolicy = 'no-referrer';
  logoutFrame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  const note = element(document, 'p', 'dao-term-preview-diagnostics__note');
  note.textContent = previewDiagnosticsText("Sign-out clears only the DaoYuan sign-in cookies visible to this Tavern partition. Drag the button or panel title to move them.");
  bodyElement.append(status, summary, report, actions, logoutFrame, note);
  panel.append(header, bodyElement);
  body.append(bubble, panel);

  let currentReport = '';
  let panelWasMoved = false;
  let logoutFrameOrigin: string | undefined;

  const render = (snapshot: PreviewDiagnosticsSnapshot): void => {
    const conclusion = concludePreviewDiagnostics(snapshot);
    currentReport = formatPreviewDiagnosticsReport(snapshot);
    bubble.dataset.state = conclusion.severity;
    status.dataset.state = conclusion.severity;
    status.textContent = conclusion.message;
    summary.textContent = [
      `${previewDiagnosticsText("API")}: ${snapshot.state.runtimeReady ? previewDiagnosticsText("Ready") : previewDiagnosticsText("Not ready")}`,
      `${previewDiagnosticsText("Instance")}: ${snapshot.state.instanceId ?? previewDiagnosticsText("None")}`,
      `${previewDiagnosticsText("Message bodies")}: ${snapshot.environment.rootCount}`,
      `${previewDiagnosticsText("Eligible messages")}: ${snapshot.environment.eligibleMessageCount}`,
      `${previewDiagnosticsText("Highlights")}: ${snapshot.environment.highlightCount}`,
    ].join('　');
    if (document.activeElement !== report) {
      report.value = currentReport;
    }
    retryButton.disabled = snapshot.state.loaderStatus === 'loading';
    refreshButton.disabled = !snapshot.state.runtimeReady;
    if (
      snapshot.state.index.status === 'ready'
      && logoutFrameOrigin !== snapshot.state.index.appOrigin
    ) {
      logoutFrameOrigin = snapshot.state.index.appOrigin;
      logoutFrame.src = new URL('/embed/auth/logout', logoutFrameOrigin).href;
    }
  };

  const viewport = (): { width: number; height: number } => ({
    width: targetWindow.innerWidth || document.documentElement.clientWidth,
    height: targetWindow.innerHeight || document.documentElement.clientHeight,
  });
  const rootRem = (): number => {
    const value = Number.parseFloat(targetWindow.getComputedStyle(document.documentElement).fontSize);
    return Number.isFinite(value) ? value : 16;
  };
  const clampElement = (target: HTMLElement, margin = rootRem() / 2): void => {
    const bounds = viewport();
    const rect = target.getBoundingClientRect();
    const safeMargin = Math.max(
      0,
      Math.min(margin, (bounds.width - rect.width) / 2, (bounds.height - rect.height) / 2),
    );
    const left = Math.max(
      safeMargin,
      Math.min(rect.left, bounds.width - rect.width - safeMargin),
    );
    const top = Math.max(
      safeMargin,
      Math.min(rect.top, bounds.height - rect.height - safeMargin),
    );
    setFixedPosition(target, left, top);
  };
  const saveBubblePosition = (): void => {
    try {
      const rect = bubble.getBoundingClientRect();
      targetWindow.localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify({
        left: rect.left,
        top: rect.top,
      }));
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Storage is unavailable in sandboxed or opaque contexts; the bubble then just forgets its position.
    } catch {}
  };
  const restoreBubblePosition = (): void => {
    try {
      const parsed: unknown = JSON.parse(
        targetWindow.localStorage.getItem(POSITION_STORAGE_KEY) ?? 'null',
      );
      const position = savedPositionSchema.safeParse(parsed);
      if (!position.success) {
        return;
      }
      setFixedPosition(bubble, position.data.left, position.data.top);
      clampElement(bubble);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Unavailable storage or a malformed saved position keeps the CSS default position.
    } catch {}
  };
  const positionPanel = (): void => {
    const bounds = viewport();
    const bubbleRect = bubble.getBoundingClientRect();
    const gap = rootRem() / 2;
    const margin = rootRem() / 2;
    const panelRect = panel.getBoundingClientRect();
    let left = bubbleRect.left - panelRect.width - gap;
    if (left < margin) {
      left = bubbleRect.right + gap;
    }
    if (left + panelRect.width > bounds.width - margin) {
      left = margin;
    }
    const top = Math.max(
      margin,
      Math.min(bubbleRect.top - margin, bounds.height - panelRect.height - margin),
    );
    setFixedPosition(panel, left, top);
  };
  const openPanel = (): void => {
    panel.dataset.open = 'true';
    panel.setAttribute('aria-hidden', 'false');
    bubble.dataset.panelOpen = 'true';
    bubble.setAttribute('aria-expanded', 'true');
    if (panelWasMoved) {
      clampElement(panel);
    } else {
      positionPanel();
    }
  };
  const closePanel = (): void => {
    delete panel.dataset.open;
    panel.setAttribute('aria-hidden', 'true');
    delete bubble.dataset.panelOpen;
    bubble.setAttribute('aria-expanded', 'false');
  };
  const togglePanel = (): void => {
    if (panel.dataset.open === 'true') {
      closePanel();
    } else {
      openPanel();
    }
  };

  const stopBubbleDrag = makeDraggable(targetWindow, bubble, bubble, {
    onTap: togglePanel,
    onMoveEnd: () => {
      saveBubblePosition();
      if (panel.dataset.open === 'true' && !panelWasMoved) {
        positionPanel();
      }
    },
  });
  const stopPanelDrag = makeDraggable(targetWindow, panel, header, {
    ignoreInteractiveDescendants: true,
    onMoveEnd: () => {
      panelWasMoved = true;
    },
  });

  const stopPanelClick = (event: MouseEvent): void => event.stopPropagation();
  const stopBubbleClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.detail === 0) {
      togglePanel();
    }
  };
  const handleRetry = (): void => {
    void runAction(retryButton, previewDiagnosticsText("Retrying…"), previewDiagnosticsText("Retry"), onRetry);
  };
  const handleRefresh = (): void => {
    void runAction(refreshButton, previewDiagnosticsText("Refreshing…"), previewDiagnosticsText("Refresh highlights"), onRefresh);
  };
  const handleCopy = (): void => {
    void copyReport({
      sourceWindow: window,
      targetWindow,
      timers: feedbackTimers,
      report,
      value: currentReport,
      button: copyButton,
    });
  };
  const handleResize = (): void => {
    clampElement(bubble);
    if (panel.dataset.open === 'true') {
      clampElement(panel);
    }
  };

  panel.addEventListener('click', stopPanelClick);
  bubble.addEventListener('click', stopBubbleClick);
  retryButton.addEventListener('click', handleRetry);
  refreshButton.addEventListener('click', handleRefresh);
  copyButton.addEventListener('click', handleCopy);
  closeButton.addEventListener('click', closePanel);
  targetWindow.addEventListener('resize', handleResize);
  targetWindow.visualViewport?.addEventListener('resize', handleResize);
  restoreBubblePosition();

  const dispose = (): void => {
    stopBubbleDrag();
    stopPanelDrag();
    panel.removeEventListener('click', stopPanelClick);
    bubble.removeEventListener('click', stopBubbleClick);
    retryButton.removeEventListener('click', handleRetry);
    refreshButton.removeEventListener('click', handleRefresh);
    copyButton.removeEventListener('click', handleCopy);
    closeButton.removeEventListener('click', closePanel);
    targetWindow.removeEventListener('resize', handleResize);
    targetWindow.visualViewport?.removeEventListener('resize', handleResize);
    bubble.remove();
    panel.remove();
    style.remove();
  };

  return {
    bubble,
    render,
    dispose,
  };
}

export function installPreviewDiagnosticsCleanup(targetWindow: Window, cleanup: () => void): void {
  const hostWindow = targetWindow as PreviewDiagnosticsHostWindow;
  hostWindow[PREVIEW_DIAGNOSTICS_CLEANUP_KEY] = () => {
    cleanup();
    try {
      delete hostWindow[PREVIEW_DIAGNOSTICS_CLEANUP_KEY];
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Some WebView Window proxies refuse deletes; the cleanup already ran, and a second call only repeats it.
    } catch {}
  };
}

function previewDiagnosticsCss(): string {
  return `
#${PREVIEW_DIAGNOSTICS_BUBBLE_ID} {
  all: initial !important;
  position: fixed !important;
  top: 42vh !important;
  right: .875rem !important;
  left: auto !important;
  box-sizing: border-box !important;
  display: flex !important;
  width: 3rem !important;
  height: 3rem !important;
  align-items: center !important;
  justify-content: center !important;
  border: .125rem solid #d8b45c !important;
  border-radius: 50% !important;
  background: #111827 !important;
  color: #fff4c2 !important;
  box-shadow: 0 .25rem 1.125rem rgb(0 0 0 / 55%), 0 0 1rem rgb(216 180 92 / 35%) !important;
  font: 700 1.25rem/1 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
  cursor: move !important;
  user-select: none !important;
  -webkit-user-select: none !important;
  -webkit-tap-highlight-color: transparent !important;
  touch-action: none !important;
  pointer-events: auto !important;
  opacity: 1 !important;
  visibility: visible !important;
  transform: none !important;
  z-index: 999990 !important;
}

#${PREVIEW_DIAGNOSTICS_BUBBLE_ID}[data-state="success"] {
  border-color: #52d273 !important;
  box-shadow: 0 .25rem 1.125rem rgb(0 0 0 / 55%), 0 0 1.125rem rgb(82 210 115 / 45%) !important;
}

#${PREVIEW_DIAGNOSTICS_BUBBLE_ID}[data-state="warning"] {
  border-color: #ffb020 !important;
}

#${PREVIEW_DIAGNOSTICS_BUBBLE_ID}[data-state="error"] {
  border-color: #ff5d5d !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} {
  all: initial !important;
  position: fixed !important;
  top: .5rem !important;
  left: .5rem !important;
  box-sizing: border-box !important;
  display: none !important;
  width: min(24rem, calc(100vw - 1rem)) !important;
  max-height: calc(100vh - 1rem) !important;
  max-height: calc(100dvh - 1rem) !important;
  flex-direction: column !important;
  overflow: hidden !important;
  border: .0625rem solid #596271 !important;
  border-radius: .75rem !important;
  background: #111318 !important;
  color: #edf0f5 !important;
  box-shadow: 0 .875rem 3.125rem rgb(0 0 0 / 72%) !important;
  font: .8125rem/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
  text-align: left !important;
  pointer-events: auto !important;
  opacity: 1 !important;
  visibility: visible !important;
  transform: none !important;
  z-index: 999989 !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID}[data-open="true"] {
  display: flex !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID},
#${PREVIEW_DIAGNOSTICS_PANEL_ID} * {
  box-sizing: border-box !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__header {
  display: flex !important;
  flex: 0 0 auto !important;
  align-items: center !important;
  gap: .5rem !important;
  padding: .6875rem .75rem !important;
  border-bottom: .0625rem solid #343a45 !important;
  background: #171a21 !important;
  cursor: move !important;
  touch-action: none !important;
  user-select: none !important;
  -webkit-user-select: none !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__title {
  all: initial !important;
  flex: 1 1 auto !important;
  color: #fff !important;
  font: 700 .9375rem/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__body {
  display: block !important;
  overflow: auto !important;
  padding: .75rem !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__status {
  display: block !important;
  overflow-wrap: anywhere !important;
  margin: 0 0 .625rem !important;
  padding: .5rem .625rem !important;
  border: .0625rem solid #46505e !important;
  border-radius: .5rem !important;
  background: #1b2028 !important;
  color: #dce3ee !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__status[data-state="success"] {
  border-color: #347f49 !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__status[data-state="warning"] {
  border-color: #8a6116 !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__status[data-state="error"] {
  border-color: #944040 !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__summary {
  display: block !important;
  margin: 0 0 .625rem !important;
  color: #b9c2d0 !important;
  white-space: pre-wrap !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__report {
  display: block !important;
  width: 100% !important;
  height: clamp(13rem, 42vh, 26rem) !important;
  height: clamp(13rem, 42dvh, 26rem) !important;
  resize: vertical !important;
  overflow: auto !important;
  margin: 0 0 .625rem !important;
  padding: .625rem !important;
  border: .0625rem solid #444d5a !important;
  border-radius: .5rem !important;
  background: #090b0f !important;
  color: #d8e0ea !important;
  -webkit-text-fill-color: #d8e0ea !important;
  font: .75rem/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important;
  white-space: pre !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__actions {
  display: flex !important;
  flex-wrap: wrap !important;
  gap: .5rem !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__logout-frame {
  display: block !important;
  width: 100% !important;
  height: 2.75rem !important;
  margin: .625rem 0 0 !important;
  border: 0 !important;
  background: transparent !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__button {
  all: initial !important;
  box-sizing: border-box !important;
  min-height: 2.125rem !important;
  padding: .375rem .75rem !important;
  border: .0625rem solid #596577 !important;
  border-radius: .5rem !important;
  background: #252b35 !important;
  color: #f2f5f9 !important;
  font: 600 .8125rem/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
  cursor: pointer !important;
  touch-action: manipulation !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__button:disabled {
  cursor: wait !important;
  opacity: .55 !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__button--primary {
  border-color: #b6903d !important;
  background: #9b772c !important;
  color: #fff !important;
}

#${PREVIEW_DIAGNOSTICS_PANEL_ID} .dao-term-preview-diagnostics__note {
  all: initial !important;
  display: block !important;
  margin: .5625rem 0 0 !important;
  color: #818b9b !important;
  font: .6875rem/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
}

@media (max-width: 30rem) {
  #${PREVIEW_DIAGNOSTICS_BUBBLE_ID}[data-panel-open="true"] {
    visibility: hidden !important;
    pointer-events: none !important;
  }
}
`;
}

function actionButton(document: Document, text: string, action: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'dao-term-preview-diagnostics__button';
  button.dataset.action = action;
  button.textContent = text;
  return button;
}

function element<K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tagName: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tagName);
  node.className = className;
  return node;
}

/**
 * The Preview loader can run while the Tavern page is still parsing its head,
 * so the panel waits for the parser to insert the body, up to a deadline.
 */
function waitForDocumentBody(targetWindow: Window, timers: TimerPort): Promise<HTMLElement> {
  const document = targetWindow.document;
  if (document.body) return Promise.resolve(document.body);
  return new Promise((resolve, reject) => {
    // The body arrives in the target document, so observe it from that realm.
    const Observer = (targetWindow as Window & { MutationObserver?: typeof MutationObserver }).MutationObserver
      ?? MutationObserver;
    const observer = new Observer(() => {
      const { body } = document;
      if (!body) return;
      observer.disconnect();
      timers.clearTimeout(deadline);
      resolve(body);
    });
    const deadline = timers.setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Preview diagnostics could not find the visible document.body within ${DOCUMENT_BODY_TIMEOUT_MS}ms.`));
    }, DOCUMENT_BODY_TIMEOUT_MS);
    observer.observe(document, { childList: true, subtree: true });
  });
}

function makeDraggable(
  targetWindow: Window,
  target: HTMLElement,
  handle: HTMLElement,
  options: DragOptions,
): () => void {
  const document = targetWindow.document;
  const PointerEventConstructor = (targetWindow as Window & {
    PointerEvent?: typeof PointerEvent;
  }).PointerEvent;
  const hasPointerEvents = typeof PointerEventConstructor === 'function';
  let drag: DragState | undefined;

  const start = (event: MouseEvent | PointerEvent | TouchEvent): void => {
    if (event.type === 'mousedown' && 'button' in event && event.button !== 0) {
      return;
    }
    const eventTarget = event.target;
    const closest = eventTarget && typeof (eventTarget as Element).closest === 'function'
      ? (eventTarget as Element).closest.bind(eventTarget as Element)
      : undefined;
    if (
      options.ignoreInteractiveDescendants
      && closest?.('button, input, textarea, select, a')
    ) {
      return;
    }
    const point = eventPoint(event);
    const rect = target.getBoundingClientRect();
    drag = {
      pointerId: 'pointerId' in event ? event.pointerId : undefined,
      startX: point.x,
      startY: point.y,
      startLeft: rect.left,
      startTop: rect.top,
      moved: false,
    };
    if ('pointerId' in event && handle.setPointerCapture) {
      try {
        handle.setPointerCapture(event.pointerId);
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Some WebViews expose setPointerCapture but reject synthetic pointers; the drag then follows the document's pointer events.
      } catch {}
    }
    preventAndStop(event);
  };

  const move = (event: MouseEvent | PointerEvent | TouchEvent): void => {
    if (!drag) {
      return;
    }
    if (
      'pointerId' in event
      && drag.pointerId !== undefined
      && event.pointerId !== drag.pointerId
    ) {
      return;
    }
    const point = eventPoint(event);
    const deltaX = point.x - drag.startX;
    const deltaY = point.y - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 5) {
      return;
    }
    drag.moved = true;
    const width = target.offsetWidth || target.getBoundingClientRect().width;
    const height = target.offsetHeight || target.getBoundingClientRect().height;
    const left = Math.max(0, Math.min(
      drag.startLeft + deltaX,
      targetWindow.innerWidth - width,
    ));
    const top = Math.max(0, Math.min(
      drag.startTop + deltaY,
      targetWindow.innerHeight - height,
    ));
    setFixedPosition(target, left, top);
    preventAndStop(event);
  };

  const end = (event: MouseEvent | PointerEvent | TouchEvent): void => {
    if (!drag) {
      return;
    }
    const didMove = drag.moved;
    const cancelled = event.type.endsWith('cancel');
    drag = undefined;
    preventAndStop(event);
    if (didMove) {
      options.onMoveEnd?.();
    } else if (!cancelled) {
      options.onTap?.();
    }
  };

  if (hasPointerEvents) {
    handle.addEventListener('pointerdown', start);
    document.addEventListener('pointermove', move, { passive: false });
    document.addEventListener('pointerup', end, { passive: false });
    document.addEventListener('pointercancel', end, { passive: false });
  } else {
    handle.addEventListener('mousedown', start);
    handle.addEventListener('touchstart', start, { passive: false });
    document.addEventListener('mousemove', move, { passive: false });
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('mouseup', end, { passive: false });
    document.addEventListener('touchend', end, { passive: false });
    document.addEventListener('touchcancel', end, { passive: false });
  }

  return () => {
    if (hasPointerEvents) {
      handle.removeEventListener('pointerdown', start);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
    } else {
      handle.removeEventListener('mousedown', start);
      handle.removeEventListener('touchstart', start);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('touchmove', move);
      document.removeEventListener('mouseup', end);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    }
  };
}

function eventPoint(event: MouseEvent | PointerEvent | TouchEvent): { x: number; y: number } {
  if ('touches' in event) {
    const touch = event.touches[0] ?? event.changedTouches[0];
    if (touch) {
      return { x: touch.clientX, y: touch.clientY };
    }
  }
  const pointer = event as MouseEvent | PointerEvent;
  return { x: pointer.clientX, y: pointer.clientY };
}

function preventAndStop(event: Event): void {
  if (event.cancelable) {
    event.preventDefault();
  }
  event.stopPropagation();
}

function setFixedPosition(target: HTMLElement, left: number, top: number): void {
  target.style.setProperty('left', `${left}px`, 'important');
  target.style.setProperty('top', `${top}px`, 'important');
  target.style.setProperty('right', 'auto', 'important');
  target.style.setProperty('bottom', 'auto', 'important');
}

async function runAction(
  button: HTMLButtonElement,
  pendingLabel: string,
  idleLabel: string,
  action: () => void | Promise<void>,
): Promise<void> {
  button.disabled = true;
  button.textContent = pendingLabel;
  try {
    await action();
  } finally {
    button.disabled = false;
    button.textContent = idleLabel;
  }
}

async function copyReport({
  sourceWindow,
  targetWindow,
  timers,
  report,
  value,
  button,
}: {
  sourceWindow: Window;
  targetWindow: Window;
  timers: TimerPort;
  report: HTMLTextAreaElement;
  value: string;
  button: HTMLButtonElement;
}): Promise<void> {
  report.value = value;
  report.focus();
  report.select();
  report.setSelectionRange(0, value.length);

  let copied = false;
  try {
    copied = typeof targetWindow.document.execCommand === 'function'
      && targetWindow.document.execCommand('copy');
  } catch {
    copied = false;
  }

  if (!copied) {
    let reason: ClipboardFailureReason = 'unavailable';
    for (const clipboard of [targetWindow.navigator.clipboard, sourceWindow.navigator.clipboard]) {
      if (typeof clipboard?.writeText !== 'function') {
        continue;
      }
      try {
        await clipboard.writeText(value);
        copied = true;
        break;
      } catch (error) {
        // Try the next realm, then leave the report selected for manual copy.
        reason = classifyClipboardFailure(error, targetWindow.document);
      }
    }
    if (!copied) recordClipboardFailure('copy-term-widget-diagnostics', reason);
  }

  button.textContent = copied ? previewDiagnosticsText("Copied") : previewDiagnosticsText("Copy failed; the results are selected");
  timers.setTimeout(() => {
    button.textContent = previewDiagnosticsText("Copy diagnostic results");
  }, COPY_FEEDBACK_MS);
}
