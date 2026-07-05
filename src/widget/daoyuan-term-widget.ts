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
};

type WidgetState = {
  instances: Map<string, InternalWidgetInstance>;
  recordRegistry: Map<string, TermRecord>;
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
  private record?: TermRecord;
  private anchor?: Element;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    this.render();
    this.ownerDocument.addEventListener('pointerdown', this.handleOutsidePointerDown, true);
    this.ownerDocument.addEventListener('keydown', this.handleKeyDown);
    if (this.anchor) {
      positionPopover(this, this.anchor);
    }
  }

  disconnectedCallback(): void {
    this.ownerDocument.removeEventListener('pointerdown', this.handleOutsidePointerDown, true);
    this.ownerDocument.removeEventListener('keydown', this.handleKeyDown);
  }

  setRecord(record: TermRecord, anchor: Element): void {
    this.record = record;
    this.anchor = anchor;
    this.render();
  }

  private handleOutsidePointerDown = (event: PointerEvent): void => {
    if (!event.composedPath().includes(this)) {
      this.remove();
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      this.remove();
    }
  };

  private handleOpenEmbed = (): void => {
    if (!this.record?.embedHref) {
      return;
    }

    const frame = this.ownerDocument.createElement('dao-modal-frame');
    frame.setAttribute('src', this.record.embedHref);
    this.ownerDocument.body.append(frame);
    this.remove();
  };

  private render(): void {
    if (!this.shadowRoot || !this.record) {
      return;
    }

    const summary = this.record.summary?.trim()
      ? `<p class="summary">${escapeHtml(this.record.summary.trim())}</p>`
      : '';
    const thumbnail = thumbnailMarkup(this.record);
    const kindLabel = kindLabelForRecord(this.record);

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
      <article class="card" role="dialog" aria-label="${escapeHtml(this.record.title)}">
        <div class="content">
          ${thumbnail}
          <div class="body">
            <div class="meta">
              <span class="kind" data-kind-badge>${escapeHtml(kindLabel)}</span>
            </div>
            <h2 class="title">${escapeHtml(this.record.title)}</h2>
            ${summary}
            <div class="actions">
              <a href="${escapeHtml(this.record.href)}" target="_blank" rel="noopener noreferrer">Open full page</a>
              <button class="embed-button" type="button" data-open-embed aria-label="Open embed">
                <span aria-hidden="true">&#8599;</span>
              </button>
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
    return ['src'];
  }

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
  }

  attributeChangedCallback(): void {
    this.render();
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      this.remove();
    }
  };

  private handleMessage = (event: MessageEvent): void => {
    const sourceOrigin = originForUrl(this.src);
    const frameWindow = this.shadowRoot?.querySelector('iframe')?.contentWindow;
    if (event.origin !== sourceOrigin || event.source !== frameWindow) {
      return;
    }

    if (isEmbedCloseMessage(event.data)) {
      this.remove();
    }
  };

  private handleClose = (): void => {
    this.remove();
  };

  private get src(): string {
    return this.getAttribute('src') ?? '';
  }

  private render(): void {
    if (!this.shadowRoot) {
      return;
    }

    const src = this.src;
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
      </style>
      <div class="overlay" data-close>
        <section class="frame" role="dialog" aria-modal="true" aria-label="DaoYuan embed">
          <div class="toolbar">
            <button type="button" data-close aria-label="Close">&times;</button>
          </div>
          <iframe title="DaoYuan embed" src="${escapeHtml(src)}" allow="clipboard-write; fullscreen; web-share"></iframe>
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
  }
}

class DaoTermWidgetElement extends HTMLElement {}

export async function install(options: InstallOptions = {}): Promise<WidgetInstance> {
  defineElements();

  const version = options.version ?? DEFAULT_VERSION;
  const origin = normalizeOrigin(options.origin ?? new URL(import.meta.url).origin);
  const indexUrl = options.indexUrl ?? `${origin}/widgets/term-index/${version}.json`;
  const root = normalizeRoot(options.root);
  const index = await loadTermIndex(indexUrl);

  for (const record of index.records) {
    recordRegistry.set(record.id, record);
  }

  const matcher = createTermMatcher(index);
  const id = `dao-widget-${state.nextInstanceId += 1}`;
  let scanScheduled = false;

  const refresh = (): void => {
    scanRoot(root, matcher, options.messageSelector, options.maxMatchesPerRoot);
  };

  const scheduleRefresh = (): void => {
    if (scanScheduled) {
      return;
    }
    scanScheduled = true;
    queueMicrotask(() => {
      scanScheduled = false;
      if (instances.has(id)) {
        refresh();
      }
    });
  };

  const observer = new MutationObserver(scheduleRefresh);
  observer.observe(root, {
    childList: true,
    characterData: true,
    subtree: true,
  });

  const instance: InternalWidgetInstance = {
    id,
    observer,
    refresh,
    uninstall() {
      uninstall(id);
    },
  };

  instances.set(id, instance);
  refresh();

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

    instance.observer.disconnect();
    instances.delete(id);
  }

  if (!instanceId || instances.size === 0) {
    removeTransientElements();
    recordRegistry.clear();
  }
}

function defineElements(): void {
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
): number {
  let replacementCount = 0;
  for (const element of collectScanRoots(root, selector)) {
    replacementCount += scanElementForTerms(element, matcher, { maxMatchesPerRoot }).replacementCount;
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

function thumbnailMarkup(record: TermRecord): string {
  const imageThumb = record.imageThumb?.trim();
  if (!imageThumb) {
    return '';
  }

  const width = safePositiveInteger(record.imageThumbSize?.width);
  const height = safePositiveInteger(record.imageThumbSize?.height);
  const widthAttribute = width ? ` width="${width}"` : '';
  const heightAttribute = height ? ` height="${height}"` : '';

  return `<img class="thumbnail" data-thumbnail src="${escapeHtml(imageThumb)}" alt="${escapeHtml(record.title)}"${widthAttribute}${heightAttribute} loading="lazy" decoding="async" />`;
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
  const recordId = termElement.getAttribute('data-term-id');
  const record = recordId ? recordRegistry.get(recordId) : undefined;
  if (!record) {
    return;
  }

  termElement.ownerDocument.querySelectorAll('dao-term-popover').forEach((popover) => popover.remove());

  const popover = termElement.ownerDocument.createElement('dao-term-popover') as DaoTermPopoverElement;
  popover.setRecord(record, termElement);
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
  return message.source === 'daoyuan-embed'
    && message.version === 1
    && message.type === 'close';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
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
