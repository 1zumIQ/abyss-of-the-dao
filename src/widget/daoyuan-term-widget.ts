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
};

export type WidgetInstance = {
  id: string;
  uninstall(): void;
  refresh(): void;
};

type DaoYuanTermWidgetApi = {
  install(options?: InstallOptions): Promise<WidgetInstance>;
  uninstall(instanceId?: string): void;
};

type InternalWidgetInstance = WidgetInstance & {
  observer: MutationObserver;
  registryKeys: Set<string>;
  root: Document | DocumentFragment | Element;
  disposed: boolean;
};

type RegisteredTermRecord = {
  record: TermRecord;
  safeHref?: string;
  safeEmbedHref?: string;
  safeImageThumb?: string;
};

type WidgetState = {
  instances: Map<string, InternalWidgetInstance>;
  recordRegistry: Map<string, RegisteredTermRecord>;
  nextInstanceId: number;
};

declare global {
  interface Window {
    DaoYuanTermWidget: DaoYuanTermWidgetApi;
    __DaoYuanTermWidgetState__?: WidgetState;
  }
}

const DEFAULT_VERSION = 'v52';
const STATE_KEY = '__DaoYuanTermWidgetState__';
const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';
const TERM_ID_ATTRIBUTE = 'data-term-id';
const REGISTRY_KEY_ATTRIBUTE = 'data-dao-registry-key';
const WIDGET_ID_ATTRIBUTE = 'data-dao-widget-id';
const FRAME_LOAD_TIMEOUT_MS = 12000;
const EMBED_MESSAGE_SOURCE = 'daoyuan-embed';
const DAOYUAN_CDN_ORIGIN = 'https://cdn.daoyuan.mayuworld.com';

const state = getWidgetState();
const instances = state.instances;
const recordRegistry = state.recordRegistry;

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
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          --dao-term-accent: #0f766e;
          --dao-term-bg: color-mix(in srgb, var(--dao-term-accent) 12%, transparent);
          --dao-term-fg: #0f513f;
          --dao-term-radius: 0.25rem;
          --dao-term-font: inherit;
          display: inline;
          font: var(--dao-term-font);
        }

        button {
          all: unset;
          border-block-end: 0.0625rem solid var(--dao-term-accent);
          border-radius: var(--dao-term-radius);
          background: var(--dao-term-bg);
          color: var(--dao-term-fg);
          cursor: pointer;
          display: inline;
          font: inherit;
          line-height: inherit;
          padding-inline: 0.125em;
          text-decoration: none;
        }

        button:focus-visible {
          outline: 0.125rem solid var(--dao-term-accent);
          outline-offset: 0.125rem;
        }
      </style>
      <button type="button" aria-haspopup="dialog">${label}</button>
    `;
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
    const thumbnail = thumbnailMarkup(this.registeredRecord);
    const kindLabel = kindLabelForRecord(record);
    const canonicalLink = this.registeredRecord.safeHref
      ? `<a href="${escapeHtml(this.registeredRecord.safeHref)}" target="_blank" rel="noopener noreferrer">Open full page</a>`
      : '';
    const embedButton = this.registeredRecord.safeEmbedHref
      ? `<button class="embed-button" type="button" data-open-embed aria-label="Open embed">
          <span aria-hidden="true">&#8599;</span>
        </button>`
      : '';

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          box-sizing: border-box;
          color: #111827;
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inline-size: min(calc(100dvw - 2rem), 22rem);
          max-inline-size: min(calc(100dvw - 2rem), 22rem);
          position: fixed;
          z-index: 2147483646;
        }

        .card {
          background: #ffffff;
          border: 0.0625rem solid rgba(15, 23, 42, 0.12);
          border-radius: 0.75rem;
          box-shadow: 0 1rem 2.5rem rgba(15, 23, 42, 0.18);
          box-sizing: border-box;
          max-block-size: min(70dvh, 32rem);
          overflow: auto;
          padding: 0.875rem;
        }

        .content {
          align-items: flex-start;
          display: flex;
          gap: 0.75rem;
        }

        .thumbnail {
          aspect-ratio: 3 / 4;
          background: #f3f4f6;
          border-radius: 0.625rem;
          flex: 0 0 min(7rem, 34%);
          inline-size: min(7rem, 34%);
          object-fit: cover;
        }

        .body {
          min-inline-size: 0;
        }

        .meta {
          align-items: center;
          display: flex;
          flex-wrap: wrap;
          gap: 0.375rem;
          margin-block-end: 0.375rem;
        }

        .kind {
          background: rgba(15, 118, 110, 0.1);
          border: 0.0625rem solid rgba(15, 118, 110, 0.22);
          border-radius: 999rem;
          color: #0f766e;
          font-size: 0.75rem;
          font-weight: 700;
          line-height: 1.2;
          padding-block: 0.1875rem;
          padding-inline: 0.5rem;
        }

        .title {
          font-size: 1rem;
          font-weight: 700;
          line-height: 1.35;
          margin: 0;
        }

        .summary {
          color: #374151;
          font-size: 0.875rem;
          line-height: 1.5;
          margin: 0.5rem 0 0;
        }

        .actions {
          align-items: center;
          display: flex;
          flex-wrap: wrap;
          gap: 0.5rem;
          margin-block-start: 0.75rem;
        }

        a,
        button {
          align-items: center;
          border-radius: 0.5rem;
          box-sizing: border-box;
          display: inline-flex;
          font: inherit;
          font-size: 0.875rem;
          justify-content: center;
          min-block-size: 2.25rem;
          padding-block: 0.375rem;
          padding-inline: 0.75rem;
          text-decoration: none;
        }

        a {
          color: #0f766e;
        }

        button {
          background: #0f766e;
          border: 0;
          color: #ffffff;
          cursor: pointer;
        }

        .embed-button {
          border-radius: 999rem;
          inline-size: 2.25rem;
          padding-inline: 0;
        }

        a:focus-visible,
        button:focus-visible {
          outline: 0.125rem solid #0f766e;
          outline-offset: 0.125rem;
        }
      </style>
      <article class="card" role="dialog" aria-label="${escapeHtml(record.title)}">
        <div class="content">
          ${thumbnail}
          <div class="body">
            <div class="meta">
              <span class="kind" data-kind-badge>${escapeHtml(kindLabel)}</span>
            </div>
            <h2 class="title">${escapeHtml(record.title)}</h2>
            ${summary}
            <div class="actions">
              ${canonicalLink}
              ${embedButton}
            </div>
          </div>
        </div>
      </article>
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
  private focusRestored = false;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    this.render();
    this.ownerDocument.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('message', this.handleMessage);
    this.focusFrame();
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

    if (isEmbedCloseMessage(event.data)) {
      this.closeModal();
    }
  };

  private handleClose = (): void => {
    this.requestClose();
  };

  private handleFrameLoad = (): void => {
    this.clearFrameLoadTimeout();
    this.postEmbedMessage('focus-request');
  };

  private handleFrameError = (): void => {
    this.showFallback();
  };

  private get src(): string {
    return this.getAttribute('src') ?? '';
  }

  private get fallbackHref(): string {
    return this.getAttribute('fallback-href') ?? '';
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

  private focusFrame(): void {
    this.shadowRoot?.querySelector<HTMLIFrameElement>('iframe')?.focus({ preventScroll: true });
    this.postEmbedMessage('focus-request');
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
    this.clearFrameLoadTimeout();
    this.render();
  };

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

  private render(): void {
    if (!this.shadowRoot) {
      return;
    }

    const src = sanitizeHttpUrl(this.src);
    const fallbackHref = safeFallbackHref(this.fallbackHref, src);
    const frameMarkup = src
      ? `<iframe title="DaoYuan embed" src="${escapeHtml(src)}" allow="clipboard-write; fullscreen; web-share"></iframe>`
      : '';
    const fallbackLink = fallbackHref
      ? `<a href="${escapeHtml(fallbackHref)}" target="_blank" rel="noopener noreferrer">Open full page</a>`
      : '';
    const fallbackMarkup = this.iframeFailed
      ? `<div class="fallback" data-frame-fallback role="status">
          <p class="fallback__title">Embed could not load</p>
          <p class="fallback__text">Open the full page instead.</p>
          ${fallbackLink}
        </div>`
      : '';
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          color: #111827;
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inset: 0;
          position: fixed;
          z-index: 2147483647;
        }

        .overlay {
          align-items: center;
          background: rgba(15, 23, 42, 0.58);
          box-sizing: border-box;
          display: flex;
          inset: 0;
          justify-content: center;
          padding: clamp(1rem, 3dvw, 2rem);
          position: fixed;
        }

        .frame {
          background: #ffffff;
          border-radius: 0.875rem;
          box-shadow: 0 1.5rem 4rem rgba(15, 23, 42, 0.28);
          box-sizing: border-box;
          display: grid;
          grid-template-rows: auto 1fr;
          inline-size: min(100%, 56rem);
          block-size: min(82dvh, 44rem);
          overflow: hidden;
        }

        .toolbar {
          align-items: center;
          border-block-end: 0.0625rem solid rgba(15, 23, 42, 0.1);
          display: flex;
          justify-content: flex-end;
          min-block-size: 2.75rem;
          padding-inline: 0.5rem;
        }

        button {
          align-items: center;
          background: transparent;
          border: 0;
          border-radius: 999rem;
          color: #111827;
          cursor: pointer;
          display: inline-flex;
          font: inherit;
          font-size: 1.25rem;
          inline-size: 2.25rem;
          justify-content: center;
          min-block-size: 2.25rem;
        }

        button:focus-visible {
          outline: 0.125rem solid #0f766e;
          outline-offset: 0.125rem;
        }

        iframe {
          border: 0;
          block-size: 100%;
          inline-size: 100%;
        }

        .fallback {
          align-self: center;
          box-sizing: border-box;
          color: #374151;
          justify-self: center;
          max-inline-size: 28rem;
          padding: 1.25rem;
          text-align: center;
        }

        .fallback__title {
          color: #111827;
          font-size: 1rem;
          font-weight: 700;
          margin: 0;
        }

        .fallback__text {
          font-size: 0.875rem;
          line-height: 1.5;
          margin-block: 0.5rem 1rem;
        }

        .fallback a {
          border: 0.0625rem solid rgba(15, 118, 110, 0.28);
          border-radius: 0.5rem;
          color: #0f766e;
          display: inline-flex;
          font-size: 0.875rem;
          padding-block: 0.5rem;
          padding-inline: 0.75rem;
          text-decoration: none;
        }

        .fallback a:focus-visible {
          outline: 0.125rem solid #0f766e;
          outline-offset: 0.125rem;
        }
      </style>
      <div class="overlay" data-close>
        <section class="frame" role="dialog" aria-modal="true" aria-label="DaoYuan embed">
          <div class="toolbar">
            <button type="button" data-close aria-label="Close">&times;</button>
          </div>
          ${this.iframeFailed ? fallbackMarkup : frameMarkup}
        </section>
      </div>
    `;

    this.shadowRoot.querySelectorAll<HTMLElement>('[data-close]').forEach((element) => {
      element.addEventListener('click', (event) => {
        if (event.target === element) {
          this.handleClose();
        }
      });
    });

    const iframe = this.shadowRoot.querySelector<HTMLIFrameElement>('iframe');
    if (iframe) {
      iframe.addEventListener('load', this.handleFrameLoad);
      iframe.addEventListener('error', this.handleFrameError);
      this.scheduleFrameLoadTimeout();
    } else {
      this.clearFrameLoadTimeout();
    }
  }
}

class DaoTermWidgetElement extends HTMLElement {}

export async function install(options: InstallOptions = {}): Promise<WidgetInstance> {
  if (!supportsWidgetRuntime()) {
    throw new Error('DaoYuanTermWidget is not supported in this browser.');
  }

  defineElements();

  const version = options.version ?? DEFAULT_VERSION;
  const origin = normalizeOrigin(options.origin ?? new URL(import.meta.url).origin);
  const indexUrl = options.indexUrl ?? `${origin}/widgets/term-index/${version}.json`;
  const root = normalizeRoot(options.root);
  validateSelector(root, options.messageSelector);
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
  const allowedOrigins = allowedRecordOrigins(origin, index.canonicalOrigin);
  const allowedImageOrigins = allowedRecordImageOrigins(origin, index.canonicalOrigin);
  const registryKeys = registerRecords(
    id,
    index.records,
    allowedOrigins,
    allowedImageOrigins,
    origin,
    index.canonicalOrigin,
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
        scanRoot(root, matcher, options.messageSelector, options.maxMatchesPerRoot, id);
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
    const affectedRoots = collectAffectedScanRootsForMutations(root, options.messageSelector, mutationRecords);
    if (affectedRoots.size > 0) {
      scheduleRefresh(affectedRoots);
    }
  });
  const instance: InternalWidgetInstance = {
    id,
    observer,
    registryKeys,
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

export function uninstall(instanceId?: string): void {
  const ids = instanceId ? [instanceId] : Array.from(instances.keys());
  for (const id of ids) {
    const instance = instances.get(id);
    if (!instance) {
      continue;
    }

    instance.disposed = true;
    instance.observer.disconnect();
    removeTransientElementsForInstance(id);
    unwrapTermElementsForInstance(instance.root, id);
    for (const registryKey of instance.registryKeys) {
      recordRegistry.delete(registryKey);
    }
    instances.delete(id);
  }

  if (!instanceId || instances.size === 0) {
    removeTransientElements();
    recordRegistry.clear();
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
  selector: string | undefined,
  maxMatchesPerRoot: number | undefined,
  instanceId: string,
): number {
  return scanElements(collectScanRoots(root, selector), matcher, maxMatchesPerRoot, instanceId);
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

function collectScanRoots(root: Document | DocumentFragment | Element, selector: string | undefined): Element[] {
  if (selector?.trim()) {
    const elements = new Set<Element>();
    if (root instanceof Element && root.matches(selector)) {
      elements.add(root);
    }
    root.querySelectorAll(selector).forEach((element) => elements.add(element));
    return Array.from(elements);
  }

  if (root instanceof Element) {
    return [root];
  }
  if (root instanceof Document) {
    return root.body ? [root.body] : [root.documentElement];
  }
  return Array.from(root.children);
}

function collectAffectedScanRootsForMutations(
  root: Document | DocumentFragment | Element,
  selector: string | undefined,
  mutationRecords: MutationRecord[],
): Set<Element> {
  const roots = new Set<Element>();

  for (const mutationRecord of mutationRecords) {
    if (isWidgetOwnedMutationRecord(mutationRecord)) {
      continue;
    }

    addAffectedScanRoot(roots, root, selector, mutationRecord.target);
    mutationRecord.addedNodes.forEach((node) => {
      addAffectedScanRoot(roots, root, selector, node);
      addDescendantScanRoots(roots, root, selector, node);
    });
  }

  roots.forEach((element) => element.removeAttribute(PROCESSED_ATTRIBUTE));
  return roots;
}

function addAffectedScanRoot(
  roots: Set<Element>,
  root: Document | DocumentFragment | Element,
  selector: string | undefined,
  node: Node,
): void {
  const element = node instanceof Element ? node : node.parentElement;
  if (!element || !rootContainsElement(root, element)) {
    return;
  }

  const scanRoot = findScanRootForElement(root, selector, element);
  if (scanRoot) {
    roots.add(scanRoot);
  }
}

function addDescendantScanRoots(
  roots: Set<Element>,
  root: Document | DocumentFragment | Element,
  selector: string | undefined,
  node: Node,
): void {
  if (!selector?.trim() || !(node instanceof Element)) {
    return;
  }

  node.querySelectorAll(selector).forEach((element) => {
    if (rootContainsElement(root, element)) {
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
  selector: string | undefined,
  element: Element,
): Element | undefined {
  if (selector?.trim()) {
    const scanRoot = element.matches(selector) ? element : element.closest(selector);
    return scanRoot && rootContainsElement(root, scanRoot) ? scanRoot : undefined;
  }

  if (root instanceof Element) {
    return root;
  }
  if (root instanceof Document) {
    return root.body ?? root.documentElement;
  }
  return element;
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
    if (!recordRegistry.has(key)) {
      continue;
    }

    termElement.setAttribute(REGISTRY_KEY_ATTRIBUTE, key);
    termElement.setAttribute(WIDGET_ID_ATTRIBUTE, instanceId);
  }
}

function registerRecords(
  instanceId: string,
  records: readonly TermRecord[],
  allowedOrigins: ReadonlySet<string>,
  allowedImageOrigins: ReadonlySet<string>,
  origin: string,
  canonicalOrigin: string,
): Set<string> {
  const registryKeys = new Set<string>();

  for (const record of records) {
    const key = registryKey(instanceId, record.id);
    recordRegistry.set(key, {
      record,
      safeHref: sanitizeRecordLink(record.href, origin, canonicalOrigin, allowedOrigins),
      safeEmbedHref: sanitizeRecordLink(record.embedHref, origin, canonicalOrigin, allowedOrigins),
      safeImageThumb: sanitizeHttpUrl(record.imageThumb, { allowedOrigins: allowedImageOrigins }),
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

function kindLabelForRecord(record: TermRecord): string {
  if (record.kind === 'character') {
    return 'Character';
  }

  const category = record.category?.trim();
  return category ? `Lore - ${category}` : 'Lore';
}

function thumbnailMarkup(registeredRecord: RegisteredTermRecord): string {
  const { record, safeImageThumb } = registeredRecord;
  if (!safeImageThumb) {
    return '';
  }

  const width = safePositiveInteger(record.imageThumbSize?.width);
  const height = safePositiveInteger(record.imageThumbSize?.height);
  const widthAttribute = width ? ` width="${width}"` : '';
  const heightAttribute = height ? ` height="${height}"` : '';

  return `<img class="thumbnail" data-thumbnail src="${escapeHtml(safeImageThumb)}" alt="${escapeHtml(record.title)}"${widthAttribute}${heightAttribute} loading="lazy" decoding="async" />`;
}

function safePositiveInteger(value: number | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Number.isFinite(value)) {
    return undefined;
  }

  const integer = Math.trunc(value);
  return integer > 0 ? integer : undefined;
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
  const anchorRect = anchor.getBoundingClientRect();
  const rootRem = parseFloat(getComputedStyle(docElement).fontSize) || 16;
  const viewportWidth = window.innerWidth || docElement.clientWidth;
  const viewportHeight = window.innerHeight || docElement.clientHeight;
  const viewportGutter = rootRem;
  const maxPopoverWidth = Math.min(viewportWidth - viewportGutter * 2, rootRem * 22);
  const maxPopoverHeight = Math.min(viewportHeight - viewportGutter * 2, rootRem * 32);
  const left = clamp(anchorRect.left, viewportGutter, viewportWidth - maxPopoverWidth - viewportGutter);
  let top = anchorRect.bottom + rootRem * 0.5;

  if (top + maxPopoverHeight > viewportHeight - viewportGutter) {
    top = Math.max(viewportGutter, anchorRect.top - maxPopoverHeight - rootRem * 0.5);
  }

  popover.style.insetInlineStart = `${Math.max(viewportGutter, left)}px`;
  popover.style.insetBlockStart = `${Math.max(viewportGutter, top)}px`;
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

function copyOwnershipAttributes(source: Element, target: Element): void {
  for (const attribute of [WIDGET_ID_ATTRIBUTE, REGISTRY_KEY_ATTRIBUTE]) {
    const value = source.getAttribute(attribute);
    if (value) {
      target.setAttribute(attribute, value);
    }
  }
}

function allowedRecordOrigins(origin: string, canonicalOrigin: string): ReadonlySet<string> {
  const origins = new Set<string>();
  addAllowedOrigin(origins, origin);
  addAllowedOrigin(origins, canonicalOrigin);
  return origins;
}

function allowedRecordImageOrigins(origin: string, canonicalOrigin: string): ReadonlySet<string> {
  const origins = new Set(allowedRecordOrigins(origin, canonicalOrigin));
  addAllowedOrigin(origins, DAOYUAN_CDN_ORIGIN);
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

function safeFallbackHref(value: string, src: string | undefined): string | undefined {
  const srcOrigin = src ? originForUrl(src) : '';
  if (!srcOrigin) {
    return sanitizeHttpUrl(value);
  }

  return sanitizeHttpUrl(value, { allowedOrigins: new Set([srcOrigin]) });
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
  if (!value || typeof value !== 'object') {
    return false;
  }

  const message = value as { source?: unknown; version?: unknown; type?: unknown };
  return message.source === EMBED_MESSAGE_SOURCE
    && message.version === 1
    && message.type === 'close';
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
window.DaoYuanTermWidget = { install, uninstall };

export {};
