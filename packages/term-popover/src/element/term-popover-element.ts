import { translate, type Locale } from '@daoyuan/i18n/core';
import { termPopoverMessages } from './messages';
import type { EmbedTheme } from '@daoyuan/embed/protocol/theme';
import { MODAL_ESCAPE_OWNER_ATTRIBUTE } from '@daoyuan/modal/escape';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

export const DAO_TERM_POPOVER_TAG_NAME = 'dao-term-popover';
export const DAO_TERM_POPOVER_OPEN_EVENT = 'dao-term-popover-open';
export const DAO_TERM_POPOVER_CLOSE_EVENT = 'dao-term-popover-close';
export const DAO_TERM_POPOVER_CHANGE_EVENT = 'dao-term-popover-change';
export type TermPopoverRecord = {
  id: string;
  kind: WikiEntryKind;
  title: string;
  href: string;
  badgeLabel: string;
  summary?: string;
  summaryKind?: 'description' | 'attribution';
  category?: string;
  embedHref?: string;
  actionAvailable?: boolean;
};

export type TermPopoverConfig = {
  anchor: Element;
  records: {
    primary: TermPopoverRecord;
    alternatives: readonly TermPopoverRecord[];
  };
  actionLabel: string;
  /** Language for this in-memory popover; omitted configurations use English. */
  locale?: Locale;
  /** Set data-theme before the first render to avoid a dark flash after mounting. */
  theme?: EmbedTheme;
};

export type TermPopoverRecordEventDetail = {
  record: TermPopoverRecord;
};

const BaseHTMLElement = typeof HTMLElement === 'undefined'
  ? class {} as typeof HTMLElement
  : HTMLElement;

export class DaoTermPopoverElement extends BaseHTMLElement {
  private anchor?: HTMLElement;
  private actionLabel = translate(termPopoverMessages, 'en', 'open');
  private locale: Locale = 'en';
  private records: TermPopoverRecord[] = [];
  private currentRecordId = '';
  private positionFrame: number | null = null;

  constructor() {
    super();
    if (typeof this.attachShadow === 'function' && !this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
    }
  }

  connectedCallback(): void {
    this.render();
    this.ownerDocument.addEventListener('pointerdown', this.handleOutsidePointerDown, true);
    this.ownerDocument.addEventListener('keydown', this.handleKeyDown, true);
    this.ownerDocument.defaultView?.addEventListener('resize', this.handleViewportChange);
    this.ownerDocument.defaultView?.addEventListener('scroll', this.handleViewportChange, true);
    this.position();
  }

  disconnectedCallback(): void {
    this.removeAttribute(MODAL_ESCAPE_OWNER_ATTRIBUTE);
    this.ownerDocument.removeEventListener('pointerdown', this.handleOutsidePointerDown, true);
    this.ownerDocument.removeEventListener('keydown', this.handleKeyDown, true);
    this.ownerDocument.defaultView?.removeEventListener('resize', this.handleViewportChange);
    this.ownerDocument.defaultView?.removeEventListener('scroll', this.handleViewportChange, true);
    if (this.positionFrame !== null) {
      this.ownerDocument.defaultView?.cancelAnimationFrame(this.positionFrame);
      this.positionFrame = null;
    }
  }

  configure(config: TermPopoverConfig): void {
    this.anchor = config.anchor instanceof HTMLElement ? config.anchor : undefined;
    this.actionLabel = config.actionLabel;
    this.locale = config.locale ?? 'en';
    this.records = uniqueRecords([config.records.primary, ...config.records.alternatives]);
    this.currentRecordId = config.records.primary.id;
    if (config.theme) {
      this.setAttribute('data-theme', config.theme);
    }
    this.setAttribute(MODAL_ESCAPE_OWNER_ATTRIBUTE, 'true');
    this.render();
    this.position();
  }

  private get currentRecord(): TermPopoverRecord | undefined {
    return this.records.find((record) => record.id === this.currentRecordId) ?? this.records[0];
  }

  private handleOutsidePointerDown = (event: PointerEvent): void => {
    if (!event.composedPath().includes(this)) {
      this.close();
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  };

  // Capture-phase scroll fires for every scrolling element; one layout read per frame is enough.
  private handleViewportChange = (): void => {
    const view = this.ownerDocument.defaultView;
    if (!view || this.positionFrame !== null) return;
    this.positionFrame = view.requestAnimationFrame(() => {
      this.positionFrame = null;
      this.position();
    });
  };

  private handleOpen = (): void => {
    const record = this.currentRecord;
    if (!record) return;

    this.dispatchEvent(new CustomEvent<TermPopoverRecordEventDetail>(DAO_TERM_POPOVER_OPEN_EVENT, {
      bubbles: true,
      composed: true,
      detail: { record },
    }));
  };

  private handleAlternativeClick = (event: Event): void => {
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement)) return;
    const recordId = target.dataset.alternativeId;
    if (!recordId || recordId === this.currentRecordId) return;

    const record = this.records.find((item) => item.id === recordId);
    if (!record) return;

    this.currentRecordId = record.id;
    this.render();
    this.position();
    // Rendering replaces the buttons; keep focus on the chosen candidate.
    this.focusControl((button) => button.dataset.alternativeId === record.id);
    this.dispatchEvent(new CustomEvent<TermPopoverRecordEventDetail>(DAO_TERM_POPOVER_CHANGE_EVENT, {
      bubbles: true,
      composed: true,
      detail: { record },
    }));
  };

  private focusControl(matches: (button: HTMLButtonElement) => boolean): void {
    if (!this.isConnected || !this.shadowRoot) return;
    Array.from(this.shadowRoot.querySelectorAll<HTMLButtonElement>('button'))
      .find(matches)
      ?.focus({ preventScroll: true });
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent(DAO_TERM_POPOVER_CLOSE_EVENT, {
      bubbles: true,
      composed: true,
    }));
    this.remove();
    if (this.anchor?.isConnected) {
      this.anchor.focus({ preventScroll: true });
    }
  }

  private position(): void {
    if (!this.isConnected || !this.anchor) return;

    const doc = this.anchor.ownerDocument;
    const docElement = doc.documentElement;
    const ownerView = doc.defaultView ?? window;
    const anchorRect = this.anchor.getBoundingClientRect();
    const popoverRect = this.getBoundingClientRect();
    const rootRem = Number.parseFloat(ownerView.getComputedStyle(docElement).fontSize) || 16;
    const viewport = ownerView.visualViewport;
    const viewportLeft = viewport?.offsetLeft ?? 0;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportWidth = viewport?.width ?? ownerView.innerWidth;
    const viewportHeight = viewport?.height ?? ownerView.innerHeight;
    const viewportGutter = rootRem * 0.75;
    const offset = rootRem * 0.5;
    const popoverWidth = measuredOrFallback(popoverRect.width, rootRem * 17.5);
    const popoverHeight = measuredOrFallback(popoverRect.height, rootRem * 8);
    const minLeft = viewportLeft + viewportGutter;
    const maxLeft = viewportLeft + viewportWidth - popoverWidth - viewportGutter;
    const left = clamp(anchorRect.left, minLeft, maxLeft);
    const spaceAbove = anchorRect.top - viewportTop - viewportGutter;
    const spaceBelow = viewportTop + viewportHeight - anchorRect.bottom - viewportGutter;
    const belowTop = anchorRect.bottom + offset;
    const aboveTop = anchorRect.top - popoverHeight - offset;
    const maxTop = viewportTop + viewportHeight - popoverHeight - viewportGutter;
    const placeAbove = popoverHeight > spaceBelow && spaceAbove > spaceBelow;
    const top = placeAbove
      ? clamp(aboveTop, viewportTop + viewportGutter, maxTop)
      : clamp(belowTop, viewportTop + viewportGutter, maxTop);
    const anchorCenter = anchorRect.left + anchorRect.width / 2;
    const arrowInline = clamp(anchorCenter - left, rootRem * 0.75, popoverWidth - rootRem * 0.75);

    this.setAttribute('data-placement', placeAbove ? 'top' : 'bottom');
    this.style.insetInlineStart = `${left}px`;
    this.style.insetBlockStart = `${top}px`;
    this.style.setProperty('--dao-popover-arrow-inline', `${arrowInline}px`);
  }

  private render(): void {
    if (!this.shadowRoot) return;
    const record = this.currentRecord;
    if (!record) {
      this.shadowRoot.innerHTML = '';
      return;
    }

    const summaryText = record.summary?.trim();
    const summary = summaryText
      ? record.summaryKind === 'attribution'
        ? `<p class="c-term-popover__summary c-term-popover__summary--attribution"><cite>${escapeHtml(summaryText)}</cite></p>`
        : `<p class="c-term-popover__summary" data-term-popover-summary>${escapeHtml(summaryText)}</p>`
      : '';
    const relatedLabel = escapeHtml(translate(termPopoverMessages, this.locale, 'related'));
    const related = this.records.length > 1
      ? `<div class="c-term-popover__related" aria-label="${relatedLabel}">
          <p class="c-term-popover__related-label">${relatedLabel}</p>
          <div class="c-term-popover__related-list">
            ${this.records.map((item) => this.renderRelatedButton(item)).join('')}
          </div>
        </div>`
      : '';

    const actionButton = this.actionLabel && record.actionAvailable !== false
      ? `<button class="c-term-popover__action-button c-term-popover__action-button--open" type="button" data-open-record data-open-embed aria-label="${escapeHtml(this.actionLabel)}">${escapeHtml(this.actionLabel)}</button>`
      : '';

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          --dao-popover-bg: rgba(18, 20, 15, 0.98);
          --dao-popover-bg-solid: rgb(18, 20, 15);
          --dao-popover-border: rgba(242, 234, 216, 0.18);
          --dao-popover-border-soft: rgba(242, 234, 216, 0.14);
          --dao-popover-card-shadow:
            0 0.875rem 2rem rgba(6, 7, 4, 0.36),
            0 0.25rem 0.75rem rgba(6, 7, 4, 0.24),
            inset 0 0 0 0.0625rem rgba(242, 234, 216, 0.055);
          --dao-popover-button-bg: rgba(18, 20, 15, 0.72);
          --dao-popover-button-bg-hover: rgba(31, 31, 22, 0.9);
          --dao-popover-action-border: rgba(228, 200, 120, 0.44);
          --dao-popover-action-border-hover: rgba(228, 200, 120, 0.68);
          --dao-popover-focus-ring: rgba(228, 200, 120, 0.72);
          --dao-popover-text: #f2ead8;
          --dao-popover-muted: #aaa08c;
          --dao-popover-gold: #e4c878;
          --dao-popover-gold-hover: #f8e8aa;
          --dao-popover-lore: #9ed8cf;
          --dao-popover-lore-hover: #c4eee7;
          --dao-popover-kind-bg: rgba(200, 164, 90, 0.12);
          --dao-popover-kind-border: rgba(228, 200, 120, 0.2);
          --dao-popover-kind-bg-character: rgba(228, 200, 120, 0.12);
          --dao-popover-kind-border-character: rgba(228, 200, 120, 0.24);
          --dao-popover-kind-bg-lore: rgba(121, 205, 193, 0.1);
          --dao-popover-kind-border-lore: rgba(121, 205, 193, 0.26);
          --dao-popover-related-bg: rgba(121, 205, 193, 0.08);
          --dao-popover-related-bg-hover: rgba(121, 205, 193, 0.13);
          --dao-popover-related-border: rgba(121, 205, 193, 0.32);
          --dao-popover-related-border-hover: rgba(121, 205, 193, 0.58);
          --dao-popover-related-color: var(--dao-popover-lore);
          --dao-popover-related-color-hover: var(--dao-popover-lore-hover);
          --dao-popover-related-divider: rgba(121, 205, 193, 0.24);
          --dao-popover-related-bg-character: rgba(228, 200, 120, 0.1);
          --dao-popover-related-bg-hover-character: rgba(228, 200, 120, 0.16);
          --dao-popover-related-border-character: rgba(228, 200, 120, 0.34);
          --dao-popover-related-border-hover-character: rgba(228, 200, 120, 0.62);
          --dao-popover-related-color-character: var(--dao-popover-gold);
          --dao-popover-related-color-hover-character: var(--dao-popover-gold-hover);
          --dao-popover-related-divider-character: rgba(228, 200, 120, 0.26);
          --dao-popover-arrow-inline: 1.5rem;
          box-sizing: border-box;
          color: var(--dao-popover-text);
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          max-inline-size: min(calc(100dvw - 1.5rem), 17.5rem);
          position: fixed;
          z-index: 2147483646;
        }

        /* The host Widget writes data-theme on the host element; the popover follows its variables. */
        :host([data-theme='light']) {
          --dao-popover-bg: rgba(252, 251, 247, 0.98);
          --dao-popover-bg-solid: rgb(252, 251, 247);
          --dao-popover-border: rgba(82, 79, 68, 0.16);
          --dao-popover-border-soft: rgba(82, 79, 68, 0.12);
          --dao-popover-card-shadow:
            0 0.875rem 2rem rgba(102, 98, 90, 0.14),
            0 0.25rem 0.75rem rgba(102, 98, 90, 0.1),
            inset 0 0 0 0.0625rem rgba(82, 79, 68, 0.06);
          --dao-popover-button-bg: rgba(240, 239, 234, 0.9);
          --dao-popover-button-bg-hover: rgb(240, 239, 234);
          --dao-popover-action-border: rgba(156, 123, 44, 0.4);
          --dao-popover-action-border-hover: rgba(156, 123, 44, 0.62);
          --dao-popover-focus-ring: rgba(156, 123, 44, 0.6);
          --dao-popover-text: #2b2a26;
          --dao-popover-muted: #6c6960;
          --dao-popover-gold: #9c7b2c;
          --dao-popover-gold-hover: #7f631f;
          --dao-popover-lore: #4c7a5e;
          --dao-popover-lore-hover: #3a6350;
          --dao-popover-kind-bg: rgba(156, 123, 44, 0.1);
          --dao-popover-kind-border: rgba(156, 123, 44, 0.22);
          --dao-popover-kind-bg-character: rgba(156, 123, 44, 0.1);
          --dao-popover-kind-border-character: rgba(156, 123, 44, 0.24);
          --dao-popover-kind-bg-lore: rgba(76, 122, 94, 0.09);
          --dao-popover-kind-border-lore: rgba(76, 122, 94, 0.24);
          --dao-popover-related-bg: rgba(76, 122, 94, 0.07);
          --dao-popover-related-bg-hover: rgba(76, 122, 94, 0.12);
          --dao-popover-related-border: rgba(76, 122, 94, 0.3);
          --dao-popover-related-border-hover: rgba(76, 122, 94, 0.5);
          --dao-popover-related-divider: rgba(76, 122, 94, 0.2);
          --dao-popover-related-bg-character: rgba(156, 123, 44, 0.09);
          --dao-popover-related-bg-hover-character: rgba(156, 123, 44, 0.14);
          --dao-popover-related-border-character: rgba(156, 123, 44, 0.32);
          --dao-popover-related-border-hover-character: rgba(156, 123, 44, 0.56);
          --dao-popover-related-divider-character: rgba(156, 123, 44, 0.22);
        }

        .c-term-popover__shell {
          isolation: isolate;
          position: relative;
        }

        .c-term-popover__shell::before {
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

        :host([data-placement="bottom"]) .c-term-popover__shell::before {
          border-block-end: 0;
          border-inline-end: 0;
          inset-block-start: -0.3125rem;
        }

        :host([data-placement="top"]) .c-term-popover__shell::before {
          border-block-start: 0;
          border-inline-start: 0;
          inset-block-end: -0.3125rem;
        }

        .c-term-popover__card {
          background: var(--dao-popover-bg);
          border: 0.0625rem solid var(--dao-popover-border);
          border-radius: 0.5rem;
          box-shadow: var(--dao-popover-card-shadow);
          box-sizing: border-box;
          max-block-size: min(52dvh, 18rem);
          overflow: auto;
          padding: 0.5625rem;
          position: relative;
          scrollbar-width: thin;
          z-index: 1;
        }

        .c-term-popover__header {
          align-items: center;
          display: flex;
          gap: 0.5rem;
          justify-content: space-between;
        }

        /*
         * The title and the category share the row evenly. Either takes all it
         * needs while the other leaves room, so a long category ends in an
         * ellipsis beside a short title instead of pushing it out; the title
         * takes any space left over.
         */
        .c-term-popover__identity {
          align-items: baseline;
          display: grid;
          flex: 1 1 auto;
          gap: 0.375rem;
          grid-template-columns: minmax(0, auto) minmax(0, max-content);
          min-inline-size: 0;
        }

        .c-term-popover__kind {
          --dao-popover-kind-color: var(--dao-popover-gold);
          background: var(--dao-popover-kind-bg);
          border: 0.0625rem solid var(--dao-popover-kind-border);
          border-radius: 999rem;
          color: var(--dao-popover-kind-color);
          font-size: 0.6875rem;
          font-weight: 700;
          line-height: 1.2;
          overflow: hidden;
          padding-block: 0.125rem;
          padding-inline: 0.375rem;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .c-term-popover__kind[data-kind="character"] {
          --dao-popover-kind-bg: var(--dao-popover-kind-bg-character);
          --dao-popover-kind-border: var(--dao-popover-kind-border-character);
        }

        .c-term-popover__kind[data-kind="lore"] {
          --dao-popover-kind-bg: var(--dao-popover-kind-bg-lore);
          --dao-popover-kind-border: var(--dao-popover-kind-border-lore);
          --dao-popover-kind-color: var(--dao-popover-lore);
        }

        .c-term-popover__title {
          color: var(--dao-popover-text);
          font-size: 0.875rem;
          font-weight: 700;
          line-height: 1.3;
          margin: 0;
          min-inline-size: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .c-term-popover__summary {
          display: -webkit-box;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 2;
          color: var(--dao-popover-muted);
          font-size: 0.8125rem;
          line-height: 1.45;
          margin: 0.375rem 0 0;
          overflow: hidden;
          overflow-wrap: anywhere;
        }

        .c-term-popover__summary--attribution {
          display: block;
          font-size: 0.75rem;
          letter-spacing: 0.04em;
          text-align: end;
        }

        .c-term-popover__summary--attribution cite {
          font-style: normal;
        }

        .c-term-popover__actions {
          align-items: center;
          display: flex;
          flex: 0 0 auto;
          gap: 0.375rem;
        }

        .c-term-popover__action-button,
        .c-term-popover__related-button {
          align-items: center;
          background: var(--dao-popover-button-bg);
          border: 0.0625rem solid var(--dao-popover-action-border);
          border-radius: 0.3125rem;
          box-sizing: border-box;
          color: var(--dao-popover-gold);
          cursor: pointer;
          display: inline-flex;
          font-family: inherit;
          font-size: 0.6875rem;
          font-weight: 700;
          justify-content: center;
          letter-spacing: 0;
          line-height: 1;
          margin: 0;
          min-inline-size: 0;
          text-decoration: none;
          transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, transform 140ms ease;
          white-space: nowrap;
        }

        .c-term-popover__action-button {
          block-size: 1.375rem;
          inline-size: auto;
          padding-block: 0;
          padding-inline: 0.375rem;
        }

        .c-term-popover__action-button:hover,
        .c-term-popover__related-button:hover {
          background: var(--dao-popover-button-bg-hover);
          border-color: var(--dao-popover-action-border-hover);
          color: var(--dao-popover-gold-hover);
        }

        .c-term-popover__action-button:active,
        .c-term-popover__related-button:active {
          transform: translateY(0.0625rem) scale(0.98);
        }

        .c-term-popover__action-button:focus-visible,
        .c-term-popover__related-button:focus-visible {
          outline: 0.125rem solid var(--dao-popover-focus-ring);
          outline-offset: 0.125rem;
        }

        .c-term-popover__related {
          border-block-start: 0.0625rem solid var(--dao-popover-border-soft);
          margin-block-start: 0.4375rem;
          padding-block-start: 0.4375rem;
        }

        .c-term-popover__related-label {
          color: var(--dao-popover-muted);
          font-size: 0.6875rem;
          font-weight: 700;
          letter-spacing: 0;
          line-height: 1.2;
          margin: 0 0 0.375rem;
        }

        .c-term-popover__related-list {
          align-items: center;
          display: flex;
          flex-wrap: wrap;
          gap: 0.25rem;
        }

        /* Shares its width between title and category as the card header does. */
        .c-term-popover__related-button {
          background: var(--dao-popover-related-bg);
          border-color: var(--dao-popover-related-border);
          border-radius: 999rem;
          color: var(--dao-popover-related-color);
          display: inline-grid;
          gap: 0.3125rem;
          grid-template-columns: minmax(0, auto) minmax(0, max-content);
          justify-content: stretch;
          max-inline-size: 100%;
          min-block-size: 1.375rem;
          overflow: hidden;
          padding-block: 0.1875rem;
          padding-inline: 0.375rem;
          text-align: start;
        }

        .c-term-popover__related-button[data-kind="character"] {
          --dao-popover-related-bg: var(--dao-popover-related-bg-character);
          --dao-popover-related-bg-hover: var(--dao-popover-related-bg-hover-character);
          --dao-popover-related-border: var(--dao-popover-related-border-character);
          --dao-popover-related-border-hover: var(--dao-popover-related-border-hover-character);
          --dao-popover-related-color: var(--dao-popover-related-color-character);
          --dao-popover-related-color-hover: var(--dao-popover-related-color-hover-character);
          --dao-popover-related-divider: var(--dao-popover-related-divider-character);
        }

        .c-term-popover__related-button:hover {
          background: var(--dao-popover-related-bg-hover);
          border-color: var(--dao-popover-related-border-hover);
          color: var(--dao-popover-related-color-hover);
        }

        .c-term-popover__related-button:focus-visible {
          outline-color: var(--dao-popover-related-color);
        }

        .c-term-popover__related-button[aria-current="true"] {
          background: var(--dao-popover-related-bg-hover);
          border-color: var(--dao-popover-related-border-hover);
          color: var(--dao-popover-text);
          cursor: default;
        }

        .c-term-popover__related-title {
          min-inline-size: 0;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .c-term-popover__related-kind {
          border-inline-start: 0.0625rem solid var(--dao-popover-related-divider);
          color: var(--dao-popover-related-color);
          font-size: 0.625rem;
          line-height: 1;
          overflow: hidden;
          padding-inline-start: 0.3125rem;
          text-overflow: ellipsis;
        }
      </style>
      <div class="c-term-popover__shell">
        <article class="c-term-popover__card" role="dialog" aria-label="${escapeHtml(record.title)}">
          <div class="c-term-popover__header">
            <div class="c-term-popover__identity">
              <h2 class="c-term-popover__title" data-term-popover-title>${escapeHtml(record.title)}</h2>
              <span class="c-term-popover__kind" data-kind="${escapeHtml(record.kind)}" data-kind-badge>${escapeHtml(record.badgeLabel)}</span>
            </div>
            <div class="c-term-popover__actions">
              ${actionButton}
            </div>
          </div>
          ${summary}
          ${related}
        </article>
      </div>
    `;

    this.shadowRoot
      .querySelector<HTMLButtonElement>('[data-open-record]')
      ?.addEventListener('click', this.handleOpen);
    this.shadowRoot
      .querySelectorAll<HTMLButtonElement>('[data-alternative-id]')
      .forEach((button) => button.addEventListener('click', this.handleAlternativeClick));
  }

  private renderRelatedButton(record: TermPopoverRecord): string {
    const isCurrent = record.id === this.currentRecordId;
    return `
      <button
        class="c-term-popover__related-button"
        type="button"
        data-kind="${escapeHtml(record.kind)}"
        data-alternative-id="${escapeHtml(record.id)}"
        aria-current="${isCurrent ? 'true' : 'false'}"
      >
        <span class="c-term-popover__related-title">${escapeHtml(record.title)}</span>
        <span class="c-term-popover__related-kind">${escapeHtml(record.badgeLabel)}</span>
      </button>
    `;
  }
}

export function registerDaoTermPopoverElement(): void {
  if (
    typeof window === 'undefined'
    || typeof customElements === 'undefined'
    || typeof HTMLElement === 'undefined'
  ) {
    return;
  }
  if (!customElements.get(DAO_TERM_POPOVER_TAG_NAME)) {
    customElements.define(DAO_TERM_POPOVER_TAG_NAME, DaoTermPopoverElement);
  }
}

function uniqueRecords(records: readonly TermPopoverRecord[]): TermPopoverRecord[] {
  const recordsById = new Map<string, TermPopoverRecord>();
  for (const record of records) {
    if (!recordsById.has(record.id)) {
      recordsById.set(record.id, record);
    }
  }
  return Array.from(recordsById.values());
}

function measuredOrFallback(measured: number, fallback: number): number {
  return measured > 0 ? measured : Math.max(0, fallback);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function escapeHtml(value: string): string {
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

declare global {
  interface HTMLElementTagNameMap {
    [DAO_TERM_POPOVER_TAG_NAME]: DaoTermPopoverElement;
  }
}
