import { scanElementForTerms } from './dom-scanner';
import { createTermMatcher, type TermMatcher } from './term-matcher';
import type { TermIndex, TermRecord } from './term-index';

export type InstallOptions = {
  root?: Document | DocumentFragment | Element;
  version?: string;
  messageSelector?: string;
  indexUrl?: string;
  origin?: string;
  maxMatchesPerRoot?: number;
  debug?: boolean;
  target?: 'selector' | 'tavern-assistant-messages';
  tavernBridge?: TavernBridge;
};

export type WidgetInstance = {
  id: string;
  uninstall(): void;
  refresh(): void;
};

export type TavernBridge = {
  tavern_events?: Record<string, unknown>;
  eventOn?: (eventName: string, listener: (...args: unknown[]) => void) => { stop?: () => void } | void;
  retrieveDisplayedMessage?: (messageId: number) => unknown;
  getChatMessages?: (
    messageId: number,
    options?: { role?: 'assistant' | 'all' | string; hide_state?: 'unhidden' | string },
  ) => unknown;
};

type DaoYuanTermWidgetApi = {
  install(options?: InstallOptions): Promise<WidgetInstance>;
  autoInstall(options?: InstallOptions): Promise<WidgetInstance | undefined>;
  uninstall(instanceId?: string): void;
};

type InternalWidgetInstance = WidgetInstance & {
  observer: MutationObserver;
  registryKeys: Set<string>;
  eventStops: Array<() => void>;
  root: Document | DocumentFragment | Element;
  disposed: boolean;
};

type RegisteredTermRecord = {
  record: TermRecord;
  safeHref?: string;
  safeEmbedHref?: string;
};

type NavigatorConnection = {
  saveData?: boolean;
  effectiveType?: string;
};

type WidgetState = {
  instances: Map<string, InternalWidgetInstance>;
  recordRegistry: Map<string, RegisteredTermRecord>;
  nextInstanceId: number;
  defaultInstanceId?: string;
  defaultInstallPromise?: Promise<WidgetInstance | undefined>;
};

type ScanContext = {
  root: Document | DocumentFragment | Element;
  selector: string | undefined;
  target: 'selector' | 'tavern-assistant-messages';
  tavernBridge?: TavernBridge;
};

type TavernEventHandlers = {
  scanMessageById(messageId: number): void;
  refreshVisibleMessages(): void;
  scanLatestMessage(): void;
};

declare global {
  interface Window {
    DaoYuanTermWidget: DaoYuanTermWidgetApi;
    __DaoYuanTermWidgetState__?: WidgetState;
    __DaoYuanTermWidgetTavernBridge__?: TavernBridge;
  }
}

const DEFAULT_VERSION = 'v52';
const AUTO_INSTALL_VERSION = 'latest';
const DEFAULT_TAVERN_MESSAGE_SELECTOR = '#chat > .mes:not([is_user="true"]):not([is_system="true"]) .mes_text';
const STATE_KEY = '__DaoYuanTermWidgetState__';
const TAVERN_BRIDGE_KEY = '__DaoYuanTermWidgetTavernBridge__';
const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';
const TERM_ID_ATTRIBUTE = 'data-term-id';
const TERM_KIND_ATTRIBUTE = 'data-term-kind';
const REGISTRY_KEY_ATTRIBUTE = 'data-dao-registry-key';
const WIDGET_ID_ATTRIBUTE = 'data-dao-widget-id';
const FRAME_LOAD_TIMEOUT_MS = 12000;
const EMBED_MESSAGE_SOURCE = 'daoyuan-embed';
const EMBED_PREFETCH_ATTRIBUTE = 'data-dao-embed-prefetch';
const EMBED_PREFETCH_FALLBACK_DELAY_MS = 250;
const EMBED_PREFETCH_IDLE_TIMEOUT_MS = 1500;

const state = getWidgetState();
const instances = state.instances;
const recordRegistry = state.recordRegistry;
const prefetchedEmbedHrefs = new Set<string>();

class DaoTermElement extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.addEventListener('click', this.handleClick);
  }

  connectedCallback(): void {
    this.render();
  }

  focus(options?: FocusOptions): void {
    const button = this.shadowRoot?.querySelector<HTMLButtonElement>('button');
    if (button) {
      button.focus(options);
      return;
    }

    super.focus(options);
  }

  private handleClick = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    openTermPopover(this);
  };

  private render(): void {
    if (!this.shadowRoot) {
      return;
    }

    const label = escapeHtml(this.textContent ?? '');
    this.shadowRoot.innerHTML = `<style>
        :host {
          --dao-term-character-decoration: rgba(228, 200, 120, 0.56);
          --dao-term-character-decoration-hover: rgba(228, 200, 120, 0.9);
          --dao-term-character-focus: var(--ring, rgba(228, 200, 120, 0.5));
          --dao-term-lore-decoration: rgba(121, 205, 193, 0.64);
          --dao-term-lore-decoration-hover: rgba(158, 216, 207, 0.95);
          --dao-term-decoration-color: var(--dao-term-lore-decoration);
          --dao-term-decoration-style: dotted;
          --dao-term-focus: rgba(121, 205, 193, 0.6);
          --dao-term-hover-bg: rgba(121, 205, 193, 0.1);
          --dao-term-hover-decoration-color: var(--dao-term-lore-decoration-hover);
          --dao-term-font: inherit;
          display: inline;
          font: var(--dao-term-font);
        }

        :host([data-term-kind="character"]) {
          --dao-term-decoration-color: var(--dao-term-character-decoration);
          --dao-term-decoration-style: solid;
          --dao-term-focus: var(--dao-term-character-focus);
          --dao-term-hover-bg: rgba(228, 200, 120, 0.08);
          --dao-term-hover-decoration-color: var(--dao-term-character-decoration-hover);
        }

        :host([data-term-kind="lore"]) {
          --dao-term-decoration-color: var(--dao-term-lore-decoration);
          --dao-term-decoration-style: dotted;
          --dao-term-focus: rgba(121, 205, 193, 0.6);
          --dao-term-hover-bg: rgba(121, 205, 193, 0.1);
          --dao-term-hover-decoration-color: var(--dao-term-lore-decoration-hover);
        }

        button {
          all: unset;
          border-radius: 0.125rem;
          cursor: pointer;
          display: inline;
          font: inherit;
          line-height: inherit;
          text-decoration: underline;
          text-decoration-color: var(--dao-term-decoration-color);
          text-decoration-style: var(--dao-term-decoration-style);
          text-decoration-thickness: 0.09375rem;
          text-underline-offset: 0.125rem;
          transition: background-color 140ms ease, text-decoration-color 140ms ease;
        }

        button:hover {
          background-color: var(--dao-term-hover-bg);
          text-decoration-color: var(--dao-term-hover-decoration-color);
        }

        button:focus-visible {
          outline: 0.125rem solid var(--dao-term-focus);
          outline-offset: 0.0625rem;
        }
      </style><button type="button" aria-haspopup="dialog">${label}</button>`;
  }
}

class DaoTermPopoverElement extends HTMLElement {
  private registeredRecord?: RegisteredTermRecord;
  private anchor?: HTMLElement;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    this.render();
    this.ownerDocument.addEventListener('pointerdown', this.handleOutsidePointerDown, true);
    this.ownerDocument.addEventListener('keydown', this.handleKeyDown);
    this.ownerDocument.defaultView?.addEventListener('resize', this.handleViewportChange);
    this.ownerDocument.defaultView?.addEventListener('scroll', this.handleViewportChange, true);
    if (this.anchor) {
      positionPopover(this, this.anchor);
    }
    this.scheduleEmbedPrefetch();
  }

  disconnectedCallback(): void {
    this.ownerDocument.removeEventListener('pointerdown', this.handleOutsidePointerDown, true);
    this.ownerDocument.removeEventListener('keydown', this.handleKeyDown);
    this.ownerDocument.defaultView?.removeEventListener('resize', this.handleViewportChange);
    this.ownerDocument.defaultView?.removeEventListener('scroll', this.handleViewportChange, true);
  }

  setRecord(record: RegisteredTermRecord, anchor: Element): void {
    this.registeredRecord = record;
    this.anchor = anchor instanceof HTMLElement ? anchor : undefined;
    this.render();
    if (this.isConnected) {
      this.scheduleEmbedPrefetch();
    }
  }

  private handleOutsidePointerDown = (event: PointerEvent): void => {
    if (!event.composedPath().includes(this)) {
      this.close();
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      this.close();
    }
  };

  private handleViewportChange = (): void => {
    if (this.anchor) {
      positionPopover(this, this.anchor);
    }
  };

  private handleOpenEmbed = (): void => {
    if (!this.registeredRecord?.safeEmbedHref) {
      return;
    }

    const frame = this.ownerDocument.createElement('dao-modal-frame') as DaoModalFrameElement;
    frame.setAttribute('src', this.registeredRecord.safeEmbedHref);
    if (this.registeredRecord.safeHref) {
      frame.setAttribute('fallback-href', this.registeredRecord.safeHref);
    }
    frame.setReturnFocusElement(this.anchor);
    copyOwnershipAttributes(this, frame);
    this.ownerDocument.body.append(frame);
    this.remove();
  };

  private scheduleEmbedPrefetch(): void {
    if (this.registeredRecord?.safeEmbedHref) {
      scheduleEmbedDocumentPrefetch(this.ownerDocument, this.registeredRecord.safeEmbedHref);
    }
  }

  private close(): void {
    this.remove();
    if (this.anchor?.isConnected) {
      this.anchor.focus({ preventScroll: true });
    }
  }

  private render(): void {
    if (!this.shadowRoot || !this.registeredRecord) {
      return;
    }

    const { record } = this.registeredRecord;
    const summary = record.summary?.trim()
      ? `<p class="summary">${escapeHtml(record.summary.trim())}</p>`
      : '';
    const kindLabel = kindLabelForRecord(record);
    const embedButton = this.registeredRecord.safeEmbedHref
      ? '<button class="action-button action-button--embed" type="button" data-open-embed aria-label="窥探天道">窥探天道</button>'
      : '';

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          --dao-popover-bg: rgba(18, 20, 15, 0.98);
          --dao-popover-bg-solid: rgb(18, 20, 15);
          --dao-popover-border: rgba(242, 234, 216, 0.18);
          --dao-popover-border-strong: rgba(228, 200, 120, 0.36);
          --dao-popover-border-soft: rgba(242, 234, 216, 0.14);
          --dao-popover-button-bg: rgba(18, 20, 15, 0.72);
          --dao-popover-button-bg-hover: rgba(31, 31, 22, 0.9);
          --dao-popover-text: #f2ead8;
          --dao-popover-muted: #aaa08c;
          --dao-popover-gold: #e4c878;
          --dao-popover-jade: #85ad95;
          --dao-popover-arrow-inline: 1.5rem;
          box-sizing: border-box;
          color: var(--dao-popover-text);
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          max-inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          position: fixed;
          z-index: 2147483646;
        }

        .popover-shell {
          isolation: isolate;
          position: relative;
        }

        .popover-shell::before {
          background: var(--dao-popover-bg-solid);
          block-size: 0.625rem;
          border: 0.0625rem solid var(--dao-popover-border);
          box-sizing: border-box;
          content: "";
          inline-size: 0.625rem;
          inset-inline-start: var(--dao-popover-arrow-inline);
          position: absolute;
          transform: translateX(-50%) rotate(45deg);
          z-index: 0;
        }

        :host([data-placement="bottom"]) .popover-shell::before {
          border-block-end: 0;
          border-inline-end: 0;
          inset-block-start: -0.3125rem;
        }

        :host([data-placement="top"]) .popover-shell::before {
          border-block-start: 0;
          border-inline-start: 0;
          inset-block-end: -0.3125rem;
        }

        .card {
          background: var(--dao-popover-bg);
          border: 0.0625rem solid var(--dao-popover-border);
          border-radius: 0.5rem;
          box-shadow:
            0 0.875rem 2rem rgba(6, 7, 4, 0.36),
            0 0.25rem 0.75rem rgba(6, 7, 4, 0.24),
            inset 0 0 0 0.0625rem rgba(242, 234, 216, 0.055);
          box-sizing: border-box;
          max-block-size: min(52dvh, 16rem);
          overflow: auto;
          padding: 0.5625rem;
          position: relative;
          scrollbar-width: thin;
          z-index: 1;
        }

        .header {
          align-items: center;
          display: flex;
          gap: 0.5rem;
          justify-content: space-between;
        }

        .identity {
          align-items: baseline;
          display: flex;
          flex: 1 1 auto;
          gap: 0.375rem;
          min-inline-size: 0;
        }

        .kind {
          background: rgba(200, 164, 90, 0.12);
          border: 0.0625rem solid rgba(228, 200, 120, 0.2);
          border-radius: 999rem;
          color: var(--dao-popover-gold);
          flex: 0 0 auto;
          font-size: 0.6875rem;
          font-weight: 700;
          line-height: 1.2;
          padding-block: 0.125rem;
          padding-inline: 0.375rem;
        }

        .title {
          color: var(--dao-popover-text);
          flex: 1 1 auto;
          font-size: 0.875rem;
          font-weight: 700;
          line-height: 1.3;
          margin: 0;
          min-inline-size: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .summary {
          display: -webkit-box;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 2;
          color: var(--dao-popover-muted);
          font-size: 0.8125rem;
          line-height: 1.45;
          margin: 0.375rem 0 0;
          overflow: hidden;
        }

        .actions {
          align-items: center;
          display: flex;
          flex: 0 0 auto;
          gap: 0.375rem;
        }

        .action-button {
          align-items: center;
          background: var(--dao-popover-button-bg);
          border: 0.0625rem solid rgba(228, 200, 120, 0.44);
          border-radius: 0.3125rem;
          box-sizing: border-box;
          color: var(--dao-popover-gold);
          cursor: pointer;
          display: inline-flex;
          font-family: inherit;
          font-size: 0.6875rem;
          font-weight: 700;
          block-size: 1.375rem;
          inline-size: auto;
          justify-content: center;
          letter-spacing: 0;
          line-height: 1;
          margin: 0;
          min-inline-size: 0;
          padding-block: 0;
          padding-inline: 0.375rem;
          text-decoration: none;
          transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 140ms ease;
          white-space: nowrap;
        }

        .action-button:hover {
          background: var(--dao-popover-button-bg-hover);
          border-color: rgba(228, 200, 120, 0.68);
          color: #f8e8aa;
        }

        .action-button:active {
          transform: translateY(0.0625rem) scale(0.98);
        }

        .action-button:focus-visible {
          outline: 0.125rem solid rgba(228, 200, 120, 0.72);
          outline-offset: 0.125rem;
        }
      </style>
      <div class="popover-shell">
        <article class="card" role="dialog" aria-label="${escapeHtml(record.title)}">
          <div class="header">
            <div class="identity">
              <h2 class="title">${escapeHtml(record.title)}</h2>
              <span class="kind" data-kind-badge>${escapeHtml(kindLabel)}</span>
            </div>
            <div class="actions">
              ${embedButton}
            </div>
          </div>
          ${summary}
        </article>
      </div>
    `;

    this.shadowRoot
      .querySelector<HTMLButtonElement>('[data-open-embed]')
      ?.addEventListener('click', this.handleOpenEmbed);
  }
}

class DaoModalFrameElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['src', 'fallback-href'];
  }

  private returnFocusElement?: HTMLElement;
  private frameLoadTimeoutId?: number;
  private iframeFailed = false;
  private iframeReady = false;
  private focusRestored = false;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    this.render();
    this.ownerDocument.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('message', this.handleMessage);
  }

  disconnectedCallback(): void {
    this.ownerDocument.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('message', this.handleMessage);
    this.clearFrameLoadTimeout();
    this.restoreFocus();
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (oldValue === newValue) {
      return;
    }
    if (name === 'src') {
      this.iframeFailed = false;
      this.iframeReady = false;
      this.setIframeCloseSurface(false);
    }
    this.render();
  }

  setReturnFocusElement(element: HTMLElement | undefined): void {
    this.returnFocusElement = element;
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      this.requestClose();
    }
  };

  private handleMessage = (event: MessageEvent): void => {
    const sourceOrigin = originForUrl(sanitizeHttpUrl(this.src) ?? '');
    const frameWindow = this.shadowRoot?.querySelector('iframe')?.contentWindow;
    if (event.origin !== sourceOrigin || event.source !== frameWindow) {
      return;
    }

    if (isEmbedReadyMessage(event.data)) {
      this.markFrameReady();
      return;
    }

    if (isEmbedRouteChangeMessage(event.data)) {
      this.setIframeCloseSurface(isEmbedCloseSurfaceRoute(event.data.payload.path));
      return;
    }

    if (isEmbedCloseMessage(event.data)) {
      this.closeModal();
    }
  };

  private handleFrameError = (): void => {
    this.showFallback();
  };

  private handleFallbackCloseClick = (): void => {
    this.closeModal();
  };

  private handleIframeCloseSurfaceClick = (): void => {
    this.closeModal();
  };

  private get src(): string {
    return this.getAttribute('src') ?? '';
  }

  private requestClose(): void {
    this.postEmbedMessage('close-request');
    this.closeModal();
  }

  private closeModal(): void {
    if (this.isConnected) {
      this.remove();
    } else {
      this.restoreFocus();
    }
  }

  private postEmbedMessage(type: 'close-request' | 'focus-request'): void {
    const targetOrigin = originForUrl(sanitizeHttpUrl(this.src) ?? '');
    const frameWindow = this.shadowRoot?.querySelector('iframe')?.contentWindow;
    if (!targetOrigin || !frameWindow) {
      return;
    }

    frameWindow.postMessage({ source: EMBED_MESSAGE_SOURCE, version: 1, type }, targetOrigin);
  }

  private showFallback = (): void => {
    if (this.iframeFailed) {
      return;
    }

    this.iframeFailed = true;
    this.iframeReady = false;
    this.clearFrameLoadTimeout();
    this.render();
  };

  private markFrameReady(): void {
    if (this.iframeFailed || this.iframeReady) {
      return;
    }

    this.iframeReady = true;
    this.clearFrameLoadTimeout();
    this.syncLoadingState();
    this.postEmbedMessage('focus-request');
  }

  private scheduleFrameLoadTimeout(): void {
    this.clearFrameLoadTimeout();
    const view = this.ownerDocument.defaultView;
    if (!view || !this.isConnected) {
      return;
    }

    this.frameLoadTimeoutId = view.setTimeout(this.showFallback, FRAME_LOAD_TIMEOUT_MS);
  }

  private clearFrameLoadTimeout(): void {
    if (this.frameLoadTimeoutId === undefined) {
      return;
    }

    this.ownerDocument.defaultView?.clearTimeout(this.frameLoadTimeoutId);
    this.frameLoadTimeoutId = undefined;
  }

  private restoreFocus(): void {
    if (this.focusRestored) {
      return;
    }

    this.focusRestored = true;
    if (this.returnFocusElement?.isConnected) {
      this.returnFocusElement.focus({ preventScroll: true });
    }
  }

  private syncLoadingState(): void {
    const isReady = this.iframeReady && !this.iframeFailed;
    const dialog = this.shadowRoot?.querySelector<HTMLElement>('[data-frame-dialog]');
    const loading = this.shadowRoot?.querySelector<HTMLElement>('[data-frame-loading]');

    if (isReady) {
      this.setAttribute('data-frame-ready', 'true');
    } else {
      this.removeAttribute('data-frame-ready');
    }

    if (dialog) {
      dialog.setAttribute('aria-busy', isReady ? 'false' : 'true');
    }

    if (!loading) {
      return;
    }

    if (isReady) {
      loading.setAttribute('aria-hidden', 'true');
      return;
    }

    loading.removeAttribute('aria-hidden');
  }

  private setIframeCloseSurface(enabled: boolean): void {
    if (enabled) {
      this.setAttribute('data-frame-close-surface', 'true');
    } else {
      this.removeAttribute('data-frame-close-surface');
    }

    const surface = this.shadowRoot?.querySelector<HTMLButtonElement>('[data-frame-close-surface-button]');
    if (!surface) {
      return;
    }

    if (enabled) {
      surface.removeAttribute('aria-hidden');
      surface.removeAttribute('tabindex');
      return;
    }

    surface.setAttribute('aria-hidden', 'true');
    surface.tabIndex = -1;
  }

  private render(): void {
    if (!this.shadowRoot) {
      return;
    }

    const src = sanitizeHttpUrl(this.src);
    const frameMarkup = src
      ? `<iframe title="DaoYuan embed" src="${escapeHtml(src)}" allow="clipboard-write; fullscreen; web-share"></iframe>`
      : '';
    const loadingMarkup = src && !this.iframeFailed
      ? `<div class="loading" data-frame-loading role="status" aria-live="polite">
          <span class="loading__spinner" aria-hidden="true"></span>
          <span class="loading__label">Loading DaoYuan</span>
        </div>`
      : '';
    const fallbackMarkup = this.iframeFailed
      ? `<div class="fallback" data-frame-fallback role="status">
          <p class="fallback__title">Embed could not load</p>
          <p class="fallback__text">Close this panel and try again later.</p>
          <button class="fallback__close" type="button" data-frame-fallback-close>Close</button>
        </div>`
      : '';
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          color: #f2ead8;
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inset: 0;
          position: fixed;
          z-index: 2147483647;
        }

        .overlay {
          background: transparent;
          box-sizing: border-box;
          display: block;
          inset: 0;
          padding: 0;
          position: fixed;
        }

        .frame {
          background: transparent;
          border: 0;
          border-radius: 0;
          box-sizing: border-box;
          display: grid;
          grid-template-rows: 1fr;
          inline-size: 100dvw;
          block-size: 100dvh;
          overflow: hidden;
          position: relative;
        }

        iframe {
          background: transparent;
          border: 0;
          block-size: 100%;
          grid-area: 1 / 1;
          inline-size: 100%;
        }

        .iframe-close-catcher {
          appearance: none;
          background: transparent;
          border: 0;
          block-size: 100%;
          grid-area: 1 / 1;
          inline-size: 100%;
          margin: 0;
          padding: 0;
          pointer-events: none;
          z-index: 2;
        }

        :host([data-frame-close-surface="true"]) .iframe-close-catcher {
          cursor: pointer;
          pointer-events: auto;
        }

        .loading {
          align-self: center;
          background: rgba(18, 20, 15, 0.88);
          border: 0.0625rem solid rgba(228, 200, 120, 0.28);
          border-radius: 0.625rem;
          box-sizing: border-box;
          display: grid;
          gap: 0.5rem;
          grid-area: 1 / 1;
          justify-items: center;
          justify-self: center;
          max-inline-size: min(16rem, calc(100dvw - 2rem));
          padding: 1rem 1.125rem;
          pointer-events: auto;
          text-align: center;
          transition: opacity 160ms ease, visibility 160ms ease;
          z-index: 1;
        }

        :host([data-frame-ready="true"]) .loading {
          opacity: 0;
          pointer-events: none;
          visibility: hidden;
        }

        .loading__spinner {
          block-size: 1rem;
          border: 0.0625rem solid rgba(228, 200, 120, 0.24);
          border-block-start-color: #e4c878;
          border-radius: 999rem;
          box-sizing: border-box;
          display: block;
          inline-size: 1rem;
          transform: rotate(0turn);
        }

        .loading__label {
          color: #f2ead8;
          font-size: 0.8125rem;
          font-weight: 600;
          line-height: 1.4;
        }

        .fallback {
          align-self: center;
          box-sizing: border-box;
          color: #aaa08c;
          grid-area: 1 / 1;
          justify-self: center;
          max-inline-size: 28rem;
          padding: 1.25rem;
          text-align: center;
        }

        .fallback__title {
          color: #f2ead8;
          font-size: 1rem;
          font-weight: 700;
          margin: 0;
          text-shadow: 0 0.125rem 0.375rem rgba(0, 0, 0, 0.92), 0 0 1rem rgba(0, 0, 0, 0.72), 0 0 2rem rgba(0, 0, 0, 0.48);
        }

        .fallback__text {
          font-size: 0.875rem;
          line-height: 1.5;
          margin-block: 0.5rem 1rem;
          text-shadow: 0 0.125rem 0.375rem rgba(0, 0, 0, 0.9), 0 0 0.875rem rgba(0, 0, 0, 0.72), 0 0 1.5rem rgba(0, 0, 0, 0.48);
        }

        .fallback__close {
          appearance: none;
          background: #e4c878;
          border: 0.0625rem solid #f0db9b;
          border-radius: 0.375rem;
          box-shadow: 0 0.625rem 1.5rem rgba(0, 0, 0, 0.58), 0 0 2.25rem rgba(0, 0, 0, 0.42), inset 0 0.0625rem 0 rgba(255, 255, 255, 0.36);
          color: #17110a;
          cursor: pointer;
          display: inline-flex;
          font: inherit;
          font-size: 0.875rem;
          padding-block: 0.5rem;
          padding-inline: 0.75rem;
          text-shadow: 0 0.0625rem 0 rgba(255, 255, 255, 0.36);
        }

        .fallback__close:focus-visible {
          outline: 0.125rem solid rgba(228, 200, 120, 0.72);
          outline-offset: 0.125rem;
        }

        @media (prefers-reduced-motion: no-preference) {
          .loading__spinner {
            animation: dao-frame-spin 780ms linear infinite;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .loading__spinner {
            border-style: double;
          }
        }

        @keyframes dao-frame-spin {
          to {
            transform: rotate(1turn);
          }
        }
      </style>
      <div class="overlay">
        <section class="frame" data-frame-dialog role="dialog" aria-modal="true" aria-label="DaoYuan embed" aria-busy="${this.iframeReady && !this.iframeFailed ? 'false' : 'true'}">
          ${loadingMarkup}
          ${this.iframeFailed ? fallbackMarkup : frameMarkup}
          <button class="iframe-close-catcher" type="button" data-frame-close-surface-button aria-label="Close embed" aria-hidden="true" tabindex="-1"></button>
        </section>
      </div>
    `;

    const iframe = this.shadowRoot.querySelector<HTMLIFrameElement>('iframe');
    if (iframe) {
      iframe.addEventListener('error', this.handleFrameError);
      this.scheduleFrameLoadTimeout();
    } else {
      this.clearFrameLoadTimeout();
    }

    this.shadowRoot
      .querySelector<HTMLButtonElement>('[data-frame-fallback-close]')
      ?.addEventListener('click', this.handleFallbackCloseClick);

    if (this.iframeFailed) {
      this.shadowRoot
        .querySelector<HTMLElement>('[data-frame-dialog]')
        ?.addEventListener('click', this.handleFallbackCloseClick);
    }

    this.shadowRoot
      .querySelector<HTMLButtonElement>('[data-frame-close-surface-button]')
      ?.addEventListener('click', this.handleIframeCloseSurfaceClick);
    this.setIframeCloseSurface(this.getAttribute('data-frame-close-surface') === 'true');
    this.syncLoadingState();
  }
}

class DaoTermWidgetElement extends HTMLElement {}

export async function install(options: InstallOptions = {}): Promise<WidgetInstance> {
  if (!supportsWidgetRuntime()) {
    throw new Error('DaoYuanTermWidget is not supported in this browser.');
  }

  defineElements();

  const version = options.version ?? DEFAULT_VERSION;
  const hasExplicitOrigin = Boolean(options.origin);
  const origin = normalizeOrigin(options.origin ?? new URL(import.meta.url).origin);
  const indexVersion = version === AUTO_INSTALL_VERSION ? AUTO_INSTALL_VERSION : version;
  const indexUrl = options.indexUrl ?? defaultTermIndexUrl(indexVersion, origin, hasExplicitOrigin);
  const root = normalizeRoot(options.root);
  validateSelector(root, options.messageSelector);
  const scanContext: ScanContext = {
    root,
    selector: options.messageSelector,
    target: options.target ?? 'selector',
    tavernBridge: options.tavernBridge ?? resolveTavernBridge(),
  };
  let index: TermIndex;

  try {
    index = await loadTermIndex(indexUrl);
  } catch (error) {
    if (options.debug) {
      console.warn('DaoYuanTermWidget failed to load term index.', error);
    }
    throw error;
  }

  const id = `dao-widget-${state.nextInstanceId += 1}`;
  const appOrigin = normalizeOrigin(index.appOrigin ?? index.canonicalOrigin);
  const allowedOrigins = allowedRecordOrigins(origin, index.canonicalOrigin, appOrigin, index.assetOrigin);
  const registryKeys = registerRecords(
    id,
    index.records,
    allowedOrigins,
    origin,
    index.canonicalOrigin,
    appOrigin,
  );
  const matcher = createTermMatcher(index);
  let scanScheduled = false;
  const pendingScanRoots = new Set<Element>();
  const instanceRef: { current?: InternalWidgetInstance } = {};
  const observerOptions: MutationObserverInit = {
    childList: true,
    characterData: true,
    subtree: true,
  };

  const refresh = (): void => {
    const currentInstance = instanceRef.current;
    if (!currentInstance || currentInstance.disposed || !instances.has(id)) {
      return;
    }

    runScan(currentInstance);
  };

  const runScan = (currentInstance: InternalWidgetInstance, scanRoots?: Iterable<Element>): void => {
    observer.disconnect();
    try {
      if (scanRoots) {
        scanElements(scanRoots, matcher, options.maxMatchesPerRoot, id);
      } else {
        scanRoot(root, matcher, scanContext, options.maxMatchesPerRoot, id);
      }
    } finally {
      observer.takeRecords();
      if (!currentInstance.disposed && instances.has(id)) {
        observer.observe(root, observerOptions);
      }
    }
  };

  const scheduleRefresh = (scanRoots: Iterable<Element>): void => {
    for (const scanRoot of scanRoots) {
      pendingScanRoots.add(scanRoot);
    }
    if (pendingScanRoots.size === 0) {
      return;
    }
    if (scanScheduled) {
      return;
    }
    scanScheduled = true;
    queueMicrotask(() => {
      scanScheduled = false;
      const currentInstance = instanceRef.current;
      if (currentInstance && !currentInstance.disposed && instances.has(id)) {
        const scanRoots = Array.from(pendingScanRoots);
        pendingScanRoots.clear();
        runScan(currentInstance, scanRoots);
      } else {
        pendingScanRoots.clear();
      }
    });
  };

  const observer = new MutationObserver((mutationRecords) => {
    const affectedRoots = collectAffectedScanRootsForMutations(root, scanContext, mutationRecords);
    if (affectedRoots.size > 0) {
      scheduleRefresh(affectedRoots);
    }
  });
  const instance: InternalWidgetInstance = {
    id,
    observer,
    registryKeys,
    eventStops: [],
    root,
    disposed: false,
    refresh,
    uninstall() {
      uninstall(id);
    },
  };
  instanceRef.current = instance;

  try {
    observer.observe(root, observerOptions);
    instances.set(id, instance);
    instance.eventStops.push(...subscribeTavernEvents(scanContext, {
      scanMessageById(messageId) {
        const currentInstance = instanceRef.current;
        if (!currentInstance || currentInstance.disposed || !instances.has(id)) {
          return;
        }
        const messageRoot = findTavernMessageBodyById(scanContext, messageId);
        if (messageRoot) {
          messageRoot.removeAttribute(PROCESSED_ATTRIBUTE);
          runScan(currentInstance, [messageRoot]);
        }
      },
      refreshVisibleMessages() {
        refresh();
      },
      scanLatestMessage() {
        const currentInstance = instanceRef.current;
        if (!currentInstance || currentInstance.disposed || !instances.has(id)) {
          return;
        }
        const roots = collectScanRoots(root, scanContext);
        const latestRoot = roots.at(-1);
        if (latestRoot) {
          latestRoot.removeAttribute(PROCESSED_ATTRIBUTE);
          runScan(currentInstance, [latestRoot]);
        }
      },
    }));
    refresh();
  } catch (error) {
    rollbackInstall(instance);
    throw error;
  }

  return {
    id,
    refresh,
    uninstall: instance.uninstall,
  };
}

export async function autoInstall(options: InstallOptions = {}): Promise<WidgetInstance | undefined> {
  if (!supportsWidgetRuntime()) {
    return undefined;
  }

  const existingDefault = state.defaultInstanceId ? instances.get(state.defaultInstanceId) : undefined;
  if (existingDefault && !existingDefault.disposed) {
    existingDefault.refresh();
    return existingDefault;
  }

  if (state.defaultInstallPromise) {
    return state.defaultInstallPromise;
  }

  const origin = normalizeOrigin(options.origin ?? new URL(import.meta.url).origin);
  const hasExplicitOrigin = Boolean(options.origin);
  const root = normalizeRoot(options.root);
  if (!hasTavernChatSurface(root) && !options.messageSelector?.trim()) {
    return undefined;
  }

  state.defaultInstallPromise = install({
    ...options,
    root,
    origin,
    version: options.version ?? AUTO_INSTALL_VERSION,
    indexUrl: options.indexUrl ?? defaultTermIndexUrl(AUTO_INSTALL_VERSION, origin, hasExplicitOrigin),
    messageSelector: options.messageSelector ?? DEFAULT_TAVERN_MESSAGE_SELECTOR,
    target: options.target ?? 'tavern-assistant-messages',
    tavernBridge: options.tavernBridge ?? resolveTavernBridge(),
  }).then((instance) => {
    state.defaultInstanceId = instance.id;
    state.defaultInstallPromise = undefined;
    return instance;
  }).catch((error: unknown) => {
    state.defaultInstallPromise = undefined;
    if (options.debug) {
      console.warn('DaoYuanTermWidget auto-install failed.', error);
    }
    return undefined;
  });

  return state.defaultInstallPromise;
}

export function uninstall(instanceId?: string): void {
  const ids = instanceId ? [instanceId] : Array.from(instances.keys());
  for (const id of ids) {
    const instance = instances.get(id);
    if (!instance) {
      continue;
    }

    instance.disposed = true;
    instance.observer.disconnect();
    for (const stop of instance.eventStops) {
      stop();
    }
    instance.eventStops = [];
    removeTransientElementsForInstance(id);
    unwrapTermElementsForInstance(instance.root, id);
    for (const registryKey of instance.registryKeys) {
      recordRegistry.delete(registryKey);
    }
    instances.delete(id);
    if (state.defaultInstanceId === id) {
      state.defaultInstanceId = undefined;
    }
  }

  if (!instanceId || instances.size === 0) {
    removeTransientElements();
    recordRegistry.clear();
    state.defaultInstanceId = undefined;
    state.defaultInstallPromise = undefined;
  }
}

function defineElements(): void {
  if (!supportsWidgetRuntime()) {
    return;
  }

  defineElement('dao-term', DaoTermElement);
  defineElement('dao-term-popover', DaoTermPopoverElement);
  defineElement('dao-modal-frame', DaoModalFrameElement);
  defineElement('dao-term-widget', DaoTermWidgetElement);
}

function defineElement(name: string, constructor: CustomElementConstructor): void {
  if (!customElements.get(name)) {
    customElements.define(name, constructor);
  }
}

function validateSelector(root: Document | DocumentFragment | Element, selector: string | undefined): void {
  if (!selector?.trim()) {
    return;
  }

  if (root instanceof Element) {
    root.matches(selector);
  }
  root.querySelectorAll(selector);
}

function rollbackInstall(instance: InternalWidgetInstance): void {
  instance.disposed = true;
  instance.observer.disconnect();
  for (const stop of instance.eventStops) {
    stop();
  }
  instance.eventStops = [];
  removeTransientElementsForInstance(instance.id);
  unwrapTermElementsForInstance(instance.root, instance.id);
  for (const registryKey of instance.registryKeys) {
    recordRegistry.delete(registryKey);
  }
  instances.delete(instance.id);
}

async function loadTermIndex(indexUrl: string): Promise<TermIndex> {
  const response = await fetch(indexUrl);
  if (!response.ok) {
    throw new Error(`Failed to load DaoYuan term index: ${response.status}`);
  }
  return await response.json() as TermIndex;
}

function scanRoot(
  root: Document | DocumentFragment | Element,
  matcher: TermMatcher,
  scanContext: ScanContext,
  maxMatchesPerRoot: number | undefined,
  instanceId: string,
): number {
  return scanElements(collectScanRoots(root, scanContext), matcher, maxMatchesPerRoot, instanceId);
}

function scanElements(
  elements: Iterable<Element>,
  matcher: TermMatcher,
  maxMatchesPerRoot: number | undefined,
  instanceId: string,
): number {
  let replacementCount = 0;
  for (const element of elements) {
    const result = scanElementForTerms(element, matcher, { maxMatchesPerRoot });
    replacementCount += result.replacementCount;
    stampTermElements(element, instanceId);
  }
  return replacementCount;
}

function collectScanRoots(root: Document | DocumentFragment | Element, scanContext: ScanContext): Element[] {
  const selector = scanContext.selector;
  if (selector?.trim()) {
    const elements = new Set<Element>();
    if (root instanceof Element && root.matches(selector)) {
      elements.add(root);
    }
    root.querySelectorAll(selector).forEach((element) => elements.add(element));
    return Array.from(elements).filter((element) => isEligibleScanRoot(element, scanContext));
  }

  if (root instanceof Element) {
    return isEligibleScanRoot(root, scanContext) ? [root] : [];
  }
  if (root instanceof Document) {
    const element = root.body ?? root.documentElement;
    return isEligibleScanRoot(element, scanContext) ? [element] : [];
  }
  return Array.from(root.children).filter((element) => isEligibleScanRoot(element, scanContext));
}

function collectAffectedScanRootsForMutations(
  root: Document | DocumentFragment | Element,
  scanContext: ScanContext,
  mutationRecords: MutationRecord[],
): Set<Element> {
  const roots = new Set<Element>();

  for (const mutationRecord of mutationRecords) {
    if (isWidgetOwnedMutationRecord(mutationRecord)) {
      continue;
    }

    addAffectedScanRoot(roots, root, scanContext, mutationRecord.target);
    mutationRecord.addedNodes.forEach((node) => {
      addAffectedScanRoot(roots, root, scanContext, node);
      addDescendantScanRoots(roots, root, scanContext, node);
    });
  }

  roots.forEach((element) => element.removeAttribute(PROCESSED_ATTRIBUTE));
  return roots;
}

function addAffectedScanRoot(
  roots: Set<Element>,
  root: Document | DocumentFragment | Element,
  scanContext: ScanContext,
  node: Node,
): void {
  const element = node instanceof Element ? node : node.parentElement;
  if (!element || !rootContainsElement(root, element)) {
    return;
  }

  const scanRoot = findScanRootForElement(root, scanContext, element);
  if (scanRoot) {
    roots.add(scanRoot);
  }
}

function addDescendantScanRoots(
  roots: Set<Element>,
  root: Document | DocumentFragment | Element,
  scanContext: ScanContext,
  node: Node,
): void {
  const selector = scanContext.selector;
  if (!selector?.trim() || !(node instanceof Element)) {
    return;
  }

  node.querySelectorAll(selector).forEach((element) => {
    if (rootContainsElement(root, element) && isEligibleScanRoot(element, scanContext)) {
      roots.add(element);
    }
  });
}

function isWidgetOwnedMutationRecord(mutationRecord: MutationRecord): boolean {
  if (mutationRecord.type !== 'childList') {
    return false;
  }

  const changedNodes = [
    ...Array.from(mutationRecord.addedNodes),
    ...Array.from(mutationRecord.removedNodes),
  ];
  return changedNodes.length > 0 && changedNodes.every(isWidgetOwnedNode);
}

function isWidgetOwnedNode(node: Node): boolean {
  if (!(node instanceof Element)) {
    return false;
  }

  const tagName = node.tagName.toLowerCase();
  return tagName === 'dao-term-popover'
    || tagName === 'dao-modal-frame'
    || node.hasAttribute(WIDGET_ID_ATTRIBUTE);
}

function findScanRootForElement(
  root: Document | DocumentFragment | Element,
  scanContext: ScanContext,
  element: Element,
): Element | undefined {
  const selector = scanContext.selector;
  if (selector?.trim()) {
    const scanRoot = element.matches(selector) ? element : element.closest(selector);
    return scanRoot && rootContainsElement(root, scanRoot) && isEligibleScanRoot(scanRoot, scanContext)
      ? scanRoot
      : undefined;
  }

  if (root instanceof Element) {
    return isEligibleScanRoot(root, scanContext) ? root : undefined;
  }
  if (root instanceof Document) {
    const scanRoot = root.body ?? root.documentElement;
    return isEligibleScanRoot(scanRoot, scanContext) ? scanRoot : undefined;
  }
  return isEligibleScanRoot(element, scanContext) ? element : undefined;
}

function rootContainsElement(root: Document | DocumentFragment | Element, element: Element): boolean {
  if (root instanceof Document) {
    return root.documentElement.contains(element);
  }
  if (root instanceof Element) {
    return root === element || root.contains(element);
  }
  return root.contains(element);
}

function isEligibleScanRoot(element: Element, scanContext: ScanContext): boolean {
  if (scanContext.target !== 'tavern-assistant-messages') {
    return true;
  }

  const messageElement = findTavernMessageElement(element);
  if (!messageElement) {
    return false;
  }

  const metadataEligibility = getMetadataMessageEligibility(messageElement, scanContext.tavernBridge);
  if (metadataEligibility !== undefined) {
    return metadataEligibility;
  }

  return isDomEligibleTavernMessage(messageElement);
}

function findTavernMessageElement(element: Element): Element | undefined {
  const messageElement = element.closest('.mes');
  return messageElement ?? undefined;
}

function getMetadataMessageEligibility(
  messageElement: Element,
  tavernBridge: TavernBridge | undefined,
): boolean | undefined {
  const messageId = messageIdForElement(messageElement);
  if (messageId === undefined || typeof tavernBridge?.getChatMessages !== 'function') {
    return undefined;
  }

  try {
    const strictMessages = getTavernBridgeMessages(tavernBridge, messageId, {
      role: 'assistant',
      hide_state: 'unhidden',
    });
    const strictEligibility = getBridgeMessagesEligibility(strictMessages);
    if (strictEligibility !== undefined) {
      return strictEligibility;
    }

    const broadMessages = getTavernBridgeMessages(tavernBridge, messageId, { role: 'all' });
    const broadEligibility = getBridgeMessagesEligibility(broadMessages);
    if (broadEligibility !== undefined) {
      return broadEligibility;
    }

    const unfilteredMessages = getTavernBridgeMessages(tavernBridge, messageId);
    const unfilteredEligibility = getBridgeMessagesEligibility(unfilteredMessages);
    if (unfilteredEligibility !== undefined) {
      return unfilteredEligibility;
    }

    return Array.isArray(strictMessages) || Array.isArray(broadMessages) || Array.isArray(unfilteredMessages)
      ? false
      : undefined;
  } catch {
    return undefined;
  }
}

function getTavernBridgeMessages(
  tavernBridge: TavernBridge,
  messageId: number,
  options?: { role?: 'assistant' | 'all' | string; hide_state?: 'unhidden' | string },
): unknown[] | undefined {
  try {
    const messages = tavernBridge.getChatMessages?.(messageId, options);
    return Array.isArray(messages) ? messages : undefined;
  } catch {
    return undefined;
  }
}

function getBridgeMessagesEligibility(messages: unknown[] | undefined): boolean | undefined {
  if (!messages || messages.length === 0) {
    return undefined;
  }

  return messages.some((message) => (
    isRecord(message)
    && message.role === 'assistant'
    && message.is_hidden !== true
  ));
}

function isDomEligibleTavernMessage(messageElement: Element): boolean {
  return !hasTruthyAttribute(messageElement, 'is_user')
    && !hasTruthyAttribute(messageElement, 'data-is-user')
    && !hasTruthyAttribute(messageElement, 'is_system')
    && !hasTruthyAttribute(messageElement, 'data-is-system')
    && !messageElement.hasAttribute('hidden')
    && messageElement.getAttribute('aria-hidden') !== 'true'
    && !messageElement.classList.contains('displayNone');
}

function hasTruthyAttribute(element: Element, attribute: string): boolean {
  const value = element.getAttribute(attribute);
  return value === '' || value?.toLowerCase() === 'true' || value === '1';
}

function messageIdForElement(element: Element): number | undefined {
  const rawValue = element.getAttribute('mesid')
    ?? element.getAttribute('data-message-id')
    ?? element.getAttribute('data-mesid');
  if (!rawValue) {
    return undefined;
  }

  const messageId = Number.parseInt(rawValue, 10);
  return Number.isFinite(messageId) ? messageId : undefined;
}

function findTavernMessageBodyById(scanContext: ScanContext, messageId: number): Element | undefined {
  const fromBridge = normalizeDisplayedMessage(scanContext.tavernBridge?.retrieveDisplayedMessage?.(messageId));
  if (fromBridge && rootContainsElement(scanContext.root, fromBridge) && isEligibleScanRoot(fromBridge, scanContext)) {
    return fromBridge;
  }

  const fallback = findTavernMessageBodyByDomId(scanContext.root, messageId);

  return fallback && isEligibleScanRoot(fallback, scanContext) ? fallback : undefined;
}

function findTavernMessageBodyByDomId(root: Document | DocumentFragment | Element, messageId: number): Element | undefined {
  const candidates = root instanceof Element && root.matches('.mes')
    ? [root]
    : Array.from(root.querySelectorAll('.mes'));
  const message = candidates.find((element) => messageIdForElement(element) === messageId);
  return message?.querySelector('.mes_text') ?? undefined;
}

function normalizeDisplayedMessage(value: unknown): Element | undefined {
  if (value instanceof Element) {
    return value;
  }
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const maybeGet = (value as { get?: unknown }).get;
  if (typeof maybeGet === 'function') {
    const element = maybeGet.call(value, 0);
    return element instanceof Element ? element : undefined;
  }

  const first = (value as { 0?: unknown })[0];
  return first instanceof Element ? first : undefined;
}

function subscribeTavernEvents(scanContext: ScanContext, handlers: TavernEventHandlers): Array<() => void> {
  const bridge = scanContext.tavernBridge;
  if (typeof bridge?.eventOn !== 'function' || !bridge.tavern_events) {
    return [];
  }

  const stops: Array<() => void> = [];
  subscribeTavernEvent(stops, bridge, 'CHARACTER_MESSAGE_RENDERED', (messageId) => {
    const normalizedId = normalizeMessageIdArg(messageId);
    if (normalizedId !== undefined) {
      handlers.scanMessageById(normalizedId);
    }
  });
  subscribeTavernEvent(stops, bridge, 'MESSAGE_UPDATED', (messageId) => {
    const normalizedId = normalizeMessageIdArg(messageId);
    if (normalizedId !== undefined) {
      handlers.scanMessageById(normalizedId);
    }
  });
  subscribeTavernEvent(stops, bridge, 'MESSAGE_SWIPED', (messageId) => {
    const normalizedId = normalizeMessageIdArg(messageId);
    if (normalizedId !== undefined) {
      handlers.scanMessageById(normalizedId);
    }
  });
  subscribeTavernEvent(stops, bridge, 'MORE_MESSAGES_LOADED', () => {
    handlers.refreshVisibleMessages();
  });
  subscribeTavernEvent(stops, bridge, 'STREAM_TOKEN_RECEIVED', () => {
    handlers.scanLatestMessage();
  });

  return stops;
}

function subscribeTavernEvent(
  stops: Array<() => void>,
  bridge: TavernBridge,
  eventKey: string,
  listener: (...args: unknown[]) => void,
): void {
  const eventName = bridge.tavern_events?.[eventKey];
  if (typeof eventName !== 'string') {
    return;
  }

  const result = bridge.eventOn?.(eventName, listener);
  if (result && typeof result.stop === 'function') {
    stops.push(() => {
      result.stop?.();
    });
  }
}

function normalizeMessageIdArg(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return undefined;
  }

  const messageId = typeof value === 'number' ? value : Number.parseInt(value, 10);
  return Number.isFinite(messageId) ? messageId : undefined;
}

function hasTavernChatSurface(root: Document | DocumentFragment | Element): boolean {
  if (root instanceof Element && root.matches('#chat')) {
    return true;
  }
  return Boolean(root.querySelector('#chat'));
}

function unwrapTermElementsForInstance(root: Document | DocumentFragment | Element, instanceId: string): void {
  const affectedRoots = new Set<Element>();

  for (const termElement of collectDaoTermElements(root)) {
    if (termElement.getAttribute(WIDGET_ID_ATTRIBUTE) !== instanceId) {
      continue;
    }

    const processedRoot = findClosestProcessedRoot(termElement, root);
    if (processedRoot) {
      affectedRoots.add(processedRoot);
    }

    termElement.replaceWith(termElement.ownerDocument.createTextNode(termElement.textContent ?? ''));
  }

  affectedRoots.forEach((element) => element.removeAttribute(PROCESSED_ATTRIBUTE));
}

function collectDaoTermElements(root: Document | DocumentFragment | Element): HTMLElement[] {
  const termElements: HTMLElement[] = [];
  if (root instanceof Element && root.tagName.toLowerCase() === 'dao-term') {
    termElements.push(root as HTMLElement);
  }
  root.querySelectorAll('dao-term').forEach((element) => {
    termElements.push(element as HTMLElement);
  });
  return termElements;
}

function findClosestProcessedRoot(element: Element, boundary: Document | DocumentFragment | Element): Element | undefined {
  let current: Element | null = element.parentElement;
  while (current && rootContainsElement(boundary, current)) {
    if (current.hasAttribute(PROCESSED_ATTRIBUTE)) {
      return current;
    }
    if (current === boundary) {
      break;
    }
    current = current.parentElement;
  }

  return boundary instanceof Element && boundary.hasAttribute(PROCESSED_ATTRIBUTE) ? boundary : undefined;
}

function stampTermElements(root: Element, instanceId: string): void {
  const termElements = root.matches('dao-term')
    ? [root]
    : Array.from(root.querySelectorAll('dao-term'));

  for (const termElement of termElements) {
    if (termElement.hasAttribute(REGISTRY_KEY_ATTRIBUTE)) {
      continue;
    }

    const recordId = termElement.getAttribute(TERM_ID_ATTRIBUTE);
    if (!recordId) {
      continue;
    }

    const key = registryKey(instanceId, recordId);
    const registeredRecord = recordRegistry.get(key);
    if (!registeredRecord) {
      continue;
    }

    termElement.setAttribute(REGISTRY_KEY_ATTRIBUTE, key);
    termElement.setAttribute(WIDGET_ID_ATTRIBUTE, instanceId);
    termElement.setAttribute(TERM_KIND_ATTRIBUTE, registeredRecord.record.kind);
  }
}

function registerRecords(
  instanceId: string,
  records: readonly TermRecord[],
  allowedOrigins: ReadonlySet<string>,
  origin: string,
  canonicalOrigin: string,
  appOrigin: string,
): Set<string> {
  const registryKeys = new Set<string>();

  for (const record of records) {
    const key = registryKey(instanceId, record.id);
    recordRegistry.set(key, {
      record,
      safeHref: sanitizeRecordLink(record.href, appOrigin, canonicalOrigin, allowedOrigins),
      safeEmbedHref: sanitizeRecordLink(record.embedHref, appOrigin, canonicalOrigin, allowedOrigins),
    });
    registryKeys.add(key);
  }

  return registryKeys;
}

function registryKey(instanceId: string, recordId: string): string {
  return `${instanceId}:${recordId}`;
}

function fallbackRegistryKeyForTerm(termElement: HTMLElement): string | undefined {
  const recordId = termElement.getAttribute(TERM_ID_ATTRIBUTE);
  const instanceId = termElement.getAttribute(WIDGET_ID_ATTRIBUTE);
  if (!recordId) {
    return undefined;
  }

  if (instanceId) {
    const key = registryKey(instanceId, recordId);
    return recordRegistry.has(key) ? key : undefined;
  }

  const matchingKeys = Array.from(recordRegistry.keys()).filter((key) => key.endsWith(`:${recordId}`));
  return matchingKeys.length === 1 ? matchingKeys[0] : undefined;
}

function normalizeRoot(root: InstallOptions['root']): Document | DocumentFragment | Element {
  return root ?? document.body ?? document.documentElement;
}

function resolveTavernBridge(): TavernBridge | undefined {
  return window[TAVERN_BRIDGE_KEY] ?? bridgeFromWindow(window);
}

function bridgeFromWindow(sourceWindow: Window): TavernBridge | undefined {
  const record = sourceWindow as Window & Record<string, unknown>;
  const bridge: TavernBridge = {};
  if (typeof record.eventOn === 'function') {
    bridge.eventOn = record.eventOn as TavernBridge['eventOn'];
  }
  if (isRecord(record.tavern_events)) {
    bridge.tavern_events = record.tavern_events;
  }
  if (typeof record.retrieveDisplayedMessage === 'function') {
    bridge.retrieveDisplayedMessage = record.retrieveDisplayedMessage as TavernBridge['retrieveDisplayedMessage'];
  }
  if (typeof record.getChatMessages === 'function') {
    bridge.getChatMessages = record.getChatMessages as TavernBridge['getChatMessages'];
  }

  return Object.keys(bridge).length > 0 ? bridge : undefined;
}

function kindLabelForRecord(record: TermRecord): string {
  if (record.kind === 'character') {
    return 'Character';
  }

  const category = record.category?.trim();
  return category ? `Lore - ${category}` : 'Lore';
}

function openTermPopover(termElement: HTMLElement): void {
  const registryKey = termElement.getAttribute(REGISTRY_KEY_ATTRIBUTE)
    ?? fallbackRegistryKeyForTerm(termElement);
  const registeredRecord = registryKey ? recordRegistry.get(registryKey) : undefined;
  if (!registryKey || !registeredRecord) {
    return;
  }

  termElement.ownerDocument.querySelectorAll('dao-term-popover').forEach((popover) => popover.remove());

  const popover = termElement.ownerDocument.createElement('dao-term-popover') as DaoTermPopoverElement;
  popover.setAttribute(REGISTRY_KEY_ATTRIBUTE, registryKey);
  const widgetId = termElement.getAttribute(WIDGET_ID_ATTRIBUTE);
  if (widgetId) {
    popover.setAttribute(WIDGET_ID_ATTRIBUTE, widgetId);
  }
  popover.setRecord(registeredRecord, termElement);
  termElement.ownerDocument.body.append(popover);
}

function positionPopover(popover: HTMLElement, anchor: Element): void {
  const doc = anchor.ownerDocument;
  const docElement = doc.documentElement;
  const ownerView = doc.defaultView ?? window;
  const anchorRect = anchor.getBoundingClientRect();
  const popoverRect = popover.getBoundingClientRect();
  const rootRem = parseFloat(ownerView.getComputedStyle(docElement).fontSize) || 16;
  const viewportWidth = ownerView.innerWidth || docElement.clientWidth;
  const viewportHeight = ownerView.innerHeight || docElement.clientHeight;
  const viewportGutter = rootRem;
  const popoverWidth = measuredOrFallback(
    popoverRect.width,
    Math.min(viewportWidth - viewportGutter * 2, rootRem * 17.5),
  );
  const popoverHeight = measuredOrFallback(
    popoverRect.height,
    Math.min(viewportHeight - viewportGutter * 2, viewportHeight * 0.52, rootRem * 16),
  );
  const offset = rootRem * 0.5;
  const left = clamp(anchorRect.left, viewportGutter, viewportWidth - popoverWidth - viewportGutter);
  const belowTop = anchorRect.bottom + offset;
  const aboveTop = anchorRect.top - popoverHeight - offset;
  const maxTop = viewportHeight - popoverHeight - viewportGutter;
  const spaceBelow = viewportHeight - viewportGutter - belowTop;
  const spaceAbove = anchorRect.top - viewportGutter - offset;
  const placeAbove = popoverHeight > spaceBelow && spaceAbove > spaceBelow;
  const top = placeAbove
    ? clamp(aboveTop, viewportGutter, maxTop)
    : clamp(belowTop, viewportGutter, maxTop);
  const anchorCenter = anchorRect.left + anchorRect.width / 2;
  const arrowInline = clamp(anchorCenter - left, rootRem * 0.75, popoverWidth - rootRem * 0.75);

  popover.setAttribute('data-placement', placeAbove ? 'top' : 'bottom');
  popover.style.insetInlineStart = `${left}px`;
  popover.style.insetBlockStart = `${top}px`;
  popover.style.setProperty('--dao-popover-arrow-inline', `${arrowInline}px`);
}

function measuredOrFallback(measured: number, fallback: number): number {
  return measured > 0 ? measured : Math.max(0, fallback);
}

function removeTransientElements(): void {
  document.querySelectorAll('dao-term-popover, dao-modal-frame').forEach((element) => element.remove());
}

function removeTransientElementsForInstance(instanceId: string): void {
  document.querySelectorAll('dao-term-popover, dao-modal-frame').forEach((element) => {
    if (element.getAttribute(WIDGET_ID_ATTRIBUTE) === instanceId) {
      element.remove();
    }
  });
}

function defaultTermIndexUrl(indexVersion: string, origin: string, hasExplicitOrigin: boolean): string {
  if (hasExplicitOrigin) {
    return `${origin}/scripts/prod/latest/term-index/${indexVersion}.json`;
  }

  const url = new URL(import.meta.url);
  url.pathname = url.pathname.replace(
    /\/daoyuan-term-widget(?:\.runtime)?(?:\.min)?\.js$/,
    `/term-index/${indexVersion}.json`,
  );
  return url.href;
}

function copyOwnershipAttributes(source: Element, target: Element): void {
  for (const attribute of [WIDGET_ID_ATTRIBUTE, REGISTRY_KEY_ATTRIBUTE]) {
    const value = source.getAttribute(attribute);
    if (value) {
      target.setAttribute(attribute, value);
    }
  }
}

function allowedRecordOrigins(
  origin: string,
  canonicalOrigin: string,
  appOrigin: string,
  assetOrigin?: string,
): ReadonlySet<string> {
  const origins = new Set<string>();
  addAllowedOrigin(origins, origin);
  addAllowedOrigin(origins, canonicalOrigin);
  addAllowedOrigin(origins, appOrigin);
  if (assetOrigin) {
    addAllowedOrigin(origins, assetOrigin);
  }
  return origins;
}

function addAllowedOrigin(origins: Set<string>, value: string): void {
  const safeUrl = sanitizeHttpUrl(value);
  if (safeUrl) {
    origins.add(new URL(safeUrl).origin);
  }
}

function sanitizeRecordLink(
  value: string | undefined,
  origin: string,
  canonicalOrigin: string,
  allowedOrigins: ReadonlySet<string>,
): string | undefined {
  return sanitizeHttpUrl(rebaseCanonicalRecordUrl(value, origin, canonicalOrigin), { allowedOrigins });
}

function rebaseCanonicalRecordUrl(
  value: string | undefined,
  origin: string,
  canonicalOrigin: string,
): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  const safeOrigin = sanitizeHttpUrl(origin);
  const safeCanonicalOrigin = sanitizeHttpUrl(canonicalOrigin);
  if (!safeOrigin || !safeCanonicalOrigin) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    const targetOrigin = new URL(safeOrigin).origin;
    const sourceOrigin = new URL(safeCanonicalOrigin).origin;
    if (url.origin !== sourceOrigin || url.origin === targetOrigin) {
      return trimmed;
    }

    return `${targetOrigin}${url.pathname}${url.search}${url.hash}`;
  } catch {
    return trimmed;
  }
}

function scheduleEmbedDocumentPrefetch(doc: Document, href: string): void {
  const safeHref = sanitizeHttpUrl(href);
  const view = doc.defaultView;
  if (!safeHref || !view || prefetchedEmbedHrefs.has(safeHref) || shouldSkipEmbedPrefetch(view.navigator)) {
    return;
  }

  const prefetch = () => appendEmbedPrefetchLink(doc, safeHref);
  if (typeof view.requestIdleCallback === 'function') {
    view.requestIdleCallback(prefetch, { timeout: EMBED_PREFETCH_IDLE_TIMEOUT_MS });
    return;
  }

  view.setTimeout(prefetch, EMBED_PREFETCH_FALLBACK_DELAY_MS);
}

function appendEmbedPrefetchLink(doc: Document, href: string): void {
  if (!doc.head) {
    return;
  }
  if (hasEmbedPrefetchLink(doc, href)) {
    prefetchedEmbedHrefs.add(href);
    return;
  }

  prefetchedEmbedHrefs.add(href);
  const link = doc.createElement('link');
  link.rel = 'prefetch';
  link.as = 'document';
  link.href = href;
  link.setAttribute(EMBED_PREFETCH_ATTRIBUTE, '');
  link.setAttribute('fetchpriority', 'low');
  doc.head.append(link);
}

function hasEmbedPrefetchLink(doc: Document, href: string): boolean {
  return Array.from(doc.head?.querySelectorAll<HTMLLinkElement>(`link[${EMBED_PREFETCH_ATTRIBUTE}]`) ?? [])
    .some((link) => link.href === href);
}

function shouldSkipEmbedPrefetch(navigator: Navigator): boolean {
  const connection = (navigator as Navigator & { connection?: NavigatorConnection }).connection;
  return Boolean(
    connection?.saveData
      || connection?.effectiveType === 'slow-2g'
      || connection?.effectiveType === '2g',
  );
}

function sanitizeHttpUrl(
  value: string | undefined,
  options?: { allowedOrigins?: ReadonlySet<string> },
): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return undefined;
  }
  if (options?.allowedOrigins && !options.allowedOrigins.has(url.origin)) {
    return undefined;
  }

  return url.href;
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/\/+$/, '');
}

function originForUrl(url: string): string {
  try {
    return new URL(url, window.location.href).origin;
  } catch {
    return '';
  }
}

function isEmbedCloseMessage(value: unknown): boolean {
  return isEmbedMessageType(value, 'close');
}

function isEmbedReadyMessage(value: unknown): boolean {
  return isEmbedMessageType(value, 'ready');
}

function isEmbedRouteChangeMessage(value: unknown): value is { payload: { path: string } } {
  if (!isEmbedMessageType(value, 'route-change')) {
    return false;
  }

  const message = value as { payload?: unknown };
  return isRecord(message.payload) && typeof message.payload.path === 'string';
}

function isEmbedCloseSurfaceRoute(path: string): boolean {
  return path === '/embed/not-found' || path === '/embed/error';
}

function isEmbedMessageType(value: unknown, type: 'close' | 'ready' | 'route-change'): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const message = value as { source?: unknown; version?: unknown; type?: unknown };
  return message.source === EMBED_MESSAGE_SOURCE
    && message.version === 1
    && message.type === type;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function supportsWidgetRuntime(): boolean {
  return typeof window !== 'undefined'
    && typeof document !== 'undefined'
    && typeof customElements !== 'undefined'
    && typeof HTMLElement !== 'undefined'
    && typeof ShadowRoot !== 'undefined'
    && typeof MutationObserver !== 'undefined'
    && typeof HTMLElement.prototype.attachShadow === 'function';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return char;
    }
  });
}

function getWidgetState(): WidgetState {
  const existingState = window[STATE_KEY];
  if (existingState) {
    return existingState;
  }

  const nextState: WidgetState = {
    instances: new Map(),
    recordRegistry: new Map(),
    nextInstanceId: 0,
  };
  window[STATE_KEY] = nextState;
  return nextState;
}

defineElements();
window.DaoYuanTermWidget = { install, autoInstall, uninstall };

export {};
