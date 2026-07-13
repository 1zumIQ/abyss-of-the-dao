import type { ApplauseFeedbackPresentation } from '../applause/feedback-presentation';
import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
  type VersionKey,
} from '../config/versions';
import {
  isApplauseEmbedMessage,
  type ApplauseEmbedMessage,
  type ApplauseEmbedState,
} from './applause-embed-messages';
import {
  findAccessibleParentTavernWindow,
  injectWindowModule,
} from './daoyuan-term-widget-loader-helpers';

export const DAOYUAN_APPLAUSE_TAG = 'daoyuan-applause';
export const DAOYUAN_APPLAUSE_READY_TIMEOUT_MS = 12_000;

const DEFAULT_APP_ORIGIN = 'https://daoyuan.mayuworld.com';
const DEFAULT_FRAME_LOADING: FrameLoading = 'lazy';
const SANDBOX_TOKENS = [
  'allow-scripts',
  'allow-same-origin',
  'allow-forms',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-storage-access-by-user-activation',
].join(' ');

type ApplauseElementDetail = {
  appOrigin?: string;
  characterId?: string;
  code?: string;
  message?: string;
  overlayOpen?: boolean;
  retryable?: boolean;
  version?: string;
};

type FrameLoading = 'eager' | 'lazy';
type DaoyuanApplauseErrorCode =
  | 'embed-error'
  | 'iframe-load-failed'
  | 'invalid-character-id'
  | 'missing-character-id'
  | 'ready-timeout';

type FrameRegistration = {
  appOrigin: string;
  element: HTMLElement & { receiveFrameMessage(message: ApplauseEmbedMessage): void };
  iframe: HTMLIFrameElement;
  instanceId: string;
};

const frameRegistrations = new Set<FrameRegistration>();
let isListeningForMessages = false;
let activeFeedbackToken: object | undefined;
let closeActiveFeedback: (() => void) | undefined;

export function registerDaoyuanApplauseElement(): void {
  if (
    typeof HTMLElement === 'undefined'
    || typeof customElements === 'undefined'
  ) return;

  if (customElements.get(DAOYUAN_APPLAUSE_TAG)) return;

  class DaoyuanApplauseElement extends HTMLElement {
    static get observedAttributes(): string[] {
      return ['app-origin', 'aria-label', 'character-id', 'loading', 'version'];
    }

    private configKey?: string;
    private frameLoadObserver?: IntersectionObserver;
    private readonly feedbackToken = {};
    private iframe?: HTMLIFrameElement;
    private removeFrameRegistration?: () => void;
    private readyTimer?: number;

    constructor() {
      super();
      const shadowRoot = this.attachShadow({ mode: 'open' });
      shadowRoot.innerHTML = `<style>
        :host {
          display: inline-grid;
          position: relative;
          vertical-align: middle;
        }

        :host([hidden]) {
          display: none;
        }

        .c-daoyuan-applause__surface {
          block-size: 100%;
          inline-size: 100%;
          position: relative;
        }

        .c-daoyuan-applause__visual {
          align-items: inherit;
          display: inherit;
          justify-content: inherit;
          pointer-events: none;
          position: relative;
          z-index: 1;
        }

        .c-daoyuan-applause__frame {
          background: transparent;
          block-size: 100%;
          border: 0;
          display: block;
          inline-size: 100%;
          inset: 0;
          opacity: 0;
          position: absolute;
        }

        :host([data-overlay-open]) .c-daoyuan-applause__visual {
          visibility: hidden;
        }

        :host([data-overlay-open]) {
          block-size: 100dvh;
          display: block;
          inline-size: 100vw;
          inset: 0;
          margin: 0;
          position: fixed;
          transform: none;
          z-index: 2147483000;
        }

        :host([data-overlay-open]) .c-daoyuan-applause__frame {
          opacity: 1;
          position: fixed;
        }

        .c-daoyuan-applause__feedback {
          align-items: center;
          background: rgba(13, 17, 12, 0.98);
          border: 0.0625rem solid rgba(228, 200, 120, 0.38);
          border-radius: 0.5rem;
          box-shadow: 0 0.75rem 1.75rem rgba(3, 7, 3, 0.42);
          color: #f2ead8;
          display: inline-flex;
          gap: 0.375rem;
          margin: 0;
          min-block-size: 2.25rem;
          overflow: visible;
          padding: 0.375rem 0.5625rem 0.375rem 0.4375rem;
          pointer-events: none;
          position: fixed;
          width: max-content;
        }

        .c-daoyuan-applause__feedback[data-state="open"] {
          animation: c-daoyuan-applause-feedback-in 140ms cubic-bezier(0.16, 1, 0.3, 1) both;
        }

        .c-daoyuan-applause__feedback[data-state="closed"] {
          animation: c-daoyuan-applause-feedback-out 100ms ease both;
        }

        .c-daoyuan-applause__feedback::before {
          background: rgba(13, 17, 12, 0.98);
          block-size: 0.5rem;
          content: "";
          inline-size: 0.5rem;
          inset-inline-start: var(--feedback-arrow-inline, 50%);
          position: absolute;
          transform: translateX(-50%) rotate(45deg);
        }

        .c-daoyuan-applause__feedback[data-placement="top"]::before {
          border-block-end: 0.0625rem solid rgba(228, 200, 120, 0.38);
          border-inline-end: 0.0625rem solid rgba(228, 200, 120, 0.38);
          inset-block-end: -0.3125rem;
        }

        .c-daoyuan-applause__feedback[data-placement="bottom"]::before {
          border-block-start: 0.0625rem solid rgba(228, 200, 120, 0.38);
          border-inline-start: 0.0625rem solid rgba(228, 200, 120, 0.38);
          inset-block-start: -0.3125rem;
        }

        .c-daoyuan-applause__badge,
        .c-daoyuan-applause__heart,
        .c-daoyuan-applause__number,
        .c-daoyuan-applause__divider,
        .c-daoyuan-applause__quota {
          position: relative;
          z-index: 1;
        }

        .c-daoyuan-applause__badge {
          block-size: 1.375rem;
          display: grid;
          inline-size: 1.375rem;
          place-items: center;
        }

        .c-daoyuan-applause__badge-image {
          block-size: 100%;
          inline-size: 100%;
          object-fit: contain;
        }

        .c-daoyuan-applause__badge-neutral {
          color: rgba(242, 234, 216, 0.52);
          font-size: 0.75rem;
        }

        .c-daoyuan-applause__heart {
          block-size: 1rem;
          color: #dd6464;
          fill: currentColor;
          inline-size: 1rem;
        }

        .c-daoyuan-applause__heart[data-pulse="true"] {
          animation: c-daoyuan-applause-heart-pulse 260ms ease-out;
        }

        .c-daoyuan-applause__number {
          font: 750 0.92rem/1 system-ui, sans-serif;
          font-variant-numeric: tabular-nums;
        }

        .c-daoyuan-applause__divider {
          background: rgba(228, 200, 120, 0.22);
          block-size: 1.375rem;
          inline-size: 0.0625rem;
        }

        .c-daoyuan-applause__quota {
          align-items: center;
          block-size: 2rem;
          display: grid;
          font: 720 0.5625rem/1 system-ui, sans-serif;
          inline-size: 2rem;
          justify-items: center;
        }

        .c-daoyuan-applause__quota-ring,
        .c-daoyuan-applause__quota-number {
          grid-area: 1 / 1;
        }

        .c-daoyuan-applause__quota-ring {
          block-size: 100%;
          inline-size: 100%;
          transform: rotate(-90deg);
        }

        .c-daoyuan-applause__quota-track,
        .c-daoyuan-applause__quota-value {
          fill: none;
          stroke-width: 2.5;
        }

        .c-daoyuan-applause__quota-track { stroke: rgba(228, 217, 185, 0.12); }
        .c-daoyuan-applause__quota-value {
          stroke: #d2b565;
          stroke-dasharray: 100;
          stroke-dashoffset: var(--feedback-quota-offset, 0);
          stroke-linecap: round;
        }

        @keyframes c-daoyuan-applause-feedback-in {
          from { opacity: 0; transform: translateY(0.25rem) scale(0.96); }
          to { opacity: 1; transform: none; }
        }

        @keyframes c-daoyuan-applause-feedback-out {
          from { opacity: 1; transform: none; }
          to { opacity: 0; transform: translateY(0.25rem) scale(0.98); }
        }

        @keyframes c-daoyuan-applause-heart-pulse {
          0%, 100% { transform: scale(1); }
          45% { transform: scale(1.28); }
        }

        @media (prefers-reduced-motion: reduce) {
          .c-daoyuan-applause__feedback[data-state="open"],
          .c-daoyuan-applause__feedback[data-state="closed"],
          .c-daoyuan-applause__heart[data-pulse="true"] {
            animation: none;
          }
        }
      </style>
      <span class="c-daoyuan-applause__surface" part="surface">
        <span class="c-daoyuan-applause__visual" part="visual" aria-hidden="true"><slot>点赞</slot></span>
      </span>
      <div class="c-daoyuan-applause__feedback" popover="manual" hidden role="status" aria-live="polite" aria-atomic="true" aria-label="" data-placement="top" data-state="closed">
        <span class="c-daoyuan-applause__badge"><img class="c-daoyuan-applause__badge-image" alt="" hidden><span class="c-daoyuan-applause__badge-neutral" aria-hidden="true"></span></span>
        <svg class="c-daoyuan-applause__heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z"></path></svg>
        <span class="c-daoyuan-applause__number"></span>
        <span class="c-daoyuan-applause__divider"></span>
        <span class="c-daoyuan-applause__quota"><svg class="c-daoyuan-applause__quota-ring" viewBox="0 0 36 36" aria-hidden="true"><circle class="c-daoyuan-applause__quota-track" cx="18" cy="18" r="15" pathLength="100"></circle><circle class="c-daoyuan-applause__quota-value" cx="18" cy="18" r="15" pathLength="100"></circle></svg><span class="c-daoyuan-applause__quota-number"></span></span>
      </div>`;
    }

    connectedCallback(): void {
      this.setAttribute('data-daoyuan-term-ignore', '');
      this.render();
      this.addEventListener('pointerenter', this.handleFrameIntent);
      this.addEventListener('focusin', this.handleFrameIntent);
    }

    disconnectedCallback(): void {
      this.removeEventListener('pointerenter', this.handleFrameIntent);
      this.removeEventListener('focusin', this.handleFrameIntent);
      this.hideFeedback();
      this.disposeFrame();
    }

    attributeChangedCallback(name: string): void {
      if (!this.isConnected) return;
      if (name === 'aria-label') {
        this.updateFrameTitle();
        return;
      }
      this.render();
    }

    retry(): void {
      if (this.dataset.state !== 'error') return;
      this.render(true, true);
    }

    receiveFrameMessage(message: ApplauseEmbedMessage): void {
      const detail = this.createDetail();

      switch (message.type) {
        case 'state':
          this.applyState(message.payload);
          this.dispatch('daoyuan-applause-state-change', {
            ...detail,
            ...message.payload,
          });
          return;
        case 'action':
          this.dispatch('daoyuan-applause-action', {
            ...detail,
            ...message.payload,
          });
          return;
        case 'feedback': {
          const wasOpen = this.hasAttribute('data-feedback-open');
          this.applyFeedback(message.payload.presentation);
          const feedbackOpen = this.hasAttribute('data-feedback-open');
          if (feedbackOpen !== wasOpen) {
            this.dispatch('daoyuan-applause-feedback-change', {
              ...detail,
              feedbackOpen,
            });
          }
          return;
        }
        case 'overlay':
          this.toggleAttribute('data-overlay-open', message.payload.open);
          if (message.payload.open) {
            const feedbackWasOpen = this.hasAttribute('data-feedback-open');
            this.removeAttribute('data-feedback-open');
            this.hideFeedback();
            if (feedbackWasOpen) {
              this.dispatch('daoyuan-applause-feedback-change', {
                ...detail,
                feedbackOpen: false,
              });
            }
          }
          this.dispatch('daoyuan-applause-overlay-change', {
            ...detail,
            overlayOpen: message.payload.open,
          });
          return;
        case 'error':
          this.fail(
            normalizeErrorCode(message.payload.code),
            message.payload.message,
            true,
          );
          return;
        case 'ready':
          this.clearReadyTimer();
          this.dataset.state = 'ready';
          this.dispatch('daoyuan-applause-ready', detail);
      }
    }

    private readonly handleFrameIntent = (): void => {
      if (this.iframe || this.dataset.state === 'error') return;
      this.render(true, true);
    };

    private render(force = false, immediate = false): void {
      const config = resolveConfig(this);
      const nextConfigKey = config.characterId
        ? `${config.appOrigin}|${config.version}|${config.characterId}|${config.loading}`
        : undefined;
      if (
        !force
        && nextConfigKey
        && nextConfigKey === this.configKey
        && (this.iframe || this.frameLoadObserver)
      ) return;

      this.disposeFrame();
      this.resetRuntimeState();
      if (!config.characterId) {
        const hasCharacterId = Boolean(this.getAttribute('character-id')?.trim());
        this.fail(
          hasCharacterId ? 'invalid-character-id' : 'missing-character-id',
          hasCharacterId ? 'character-id 必须是数字' : '缺少 character-id',
          false,
        );
        return;
      }

      const shadowRoot = this.shadowRoot;
      if (!shadowRoot) return;

      this.configKey = nextConfigKey;
      if (
        immediate
        || config.loading === 'eager'
        || typeof IntersectionObserver === 'undefined'
      ) {
        this.createFrame(config);
        return;
      }

      this.dataset.state = 'idle';
      const frameObserver = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        frameObserver.disconnect();
        if (this.frameLoadObserver === frameObserver) this.frameLoadObserver = undefined;
        if (!this.isConnected || this.configKey !== nextConfigKey || this.iframe) return;
        this.createFrame(config);
      }, { rootMargin: '200px' });
      this.frameLoadObserver = frameObserver;
      frameObserver.observe(this);
    }

    private createFrame(config: ReturnType<typeof resolveConfig>): void {
      const shadowRoot = this.shadowRoot;
      const characterId = config.characterId;
      if (!shadowRoot || !characterId) return;
      this.dataset.state = 'loading';
      const iframe = document.createElement('iframe');
      const instanceId = createInstanceId();
      const source = new URL(`/embed/applause/${config.version}`, config.appOrigin);
      source.searchParams.set('characterId', characterId);
      source.searchParams.set('instanceId', instanceId);
      if (isHttpOrigin(window.location.origin)) {
        source.searchParams.set('parentOrigin', window.location.origin);
      }

      iframe.className = 'c-daoyuan-applause__frame';
      iframe.setAttribute('part', 'frame');
      iframe.title = this.getFrameTitle();
      iframe.loading = config.loading;
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.setAttribute('sandbox', SANDBOX_TOKENS);
      iframe.allow = 'storage-access';
      iframe.src = source.href;
      iframe.addEventListener(
        'error',
        () => this.fail('iframe-load-failed', '点赞控件加载失败', true),
        { once: true },
      );

      this.iframe = iframe;
      this.removeFrameRegistration = registerFrame({
        appOrigin: config.appOrigin,
        element: this,
        iframe,
        instanceId,
      });
      shadowRoot.append(iframe);
      this.readyTimer = window.setTimeout(() => {
        if (this.iframe !== iframe) return;
        this.fail('ready-timeout', '点赞控件响应超时', true);
      }, DAOYUAN_APPLAUSE_READY_TIMEOUT_MS);
    }

    private getFrameTitle(): string {
      return this.getAttribute('aria-label')?.trim() || 'DaoYuan 点赞';
    }

    private updateFrameTitle(): void {
      if (this.iframe) this.iframe.title = this.getFrameTitle();
    }

    private applyState(state: ApplauseEmbedState): void {
      this.dataset.holdState = state.holdState;
      this.toggleAttribute('data-busy', state.busy);
      this.toggleAttribute('data-disabled', state.disabled);
    }

    private createDetail(): ApplauseElementDetail {
      const config = resolveConfig(this);
      return {
        appOrigin: config.appOrigin,
        characterId: config.characterId,
        version: config.version,
      };
    }

    private dispatch(type: string, detail: Record<string, unknown>): void {
      this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail }));
    }

    private fail(code: DaoyuanApplauseErrorCode, message: string, retryable: boolean): void {
      this.disposeFrame();
      this.resetRuntimeState();
      this.dataset.state = 'error';
      this.dataset.error = message;
      this.dataset.errorCode = code;
      this.toggleAttribute('data-retryable', retryable);
      this.removeAttribute('data-overlay-open');
      this.removeAttribute('data-feedback-open');
      this.hideFeedback();
      this.dispatch('daoyuan-applause-error', {
        ...this.createDetail(),
        code,
        message,
        retryable,
      });
    }

    private resetRuntimeState(): void {
      for (const key of ['busy', 'disabled', 'error', 'errorCode', 'holdState']) {
        delete this.dataset[key];
      }
      this.removeAttribute('data-retryable');
      this.removeAttribute('data-overlay-open');
      this.removeAttribute('data-feedback-open');
      this.hideFeedback();
    }

    private applyFeedback(presentation: ApplauseFeedbackPresentation | null): void {
      if (!presentation) {
        this.removeAttribute('data-feedback-open');
        this.hideFeedback();
        return;
      }
      if (presentation.open && activeFeedbackToken !== this.feedbackToken) {
        closeActiveFeedback?.();
        activeFeedbackToken = this.feedbackToken;
        closeActiveFeedback = () => {
          const wasOpen = this.hasAttribute('data-feedback-open');
          this.removeAttribute('data-feedback-open');
          this.hideFeedback();
          if (wasOpen) {
            this.dispatch('daoyuan-applause-feedback-change', {
              ...this.createDetail(),
              feedbackOpen: false,
            });
          }
        };
      }
      this.setAttribute('data-feedback-open', '');
      const feedback = this.shadowRoot?.querySelector<HTMLElement>('.c-daoyuan-applause__feedback');
      if (!feedback) return;
      feedback.hidden = false;
      feedback.dataset.state = presentation.open ? 'open' : 'closed';
      feedback.dataset.continuous = String(presentation.continuous);
      feedback.dataset.direction = presentation.direction;
      feedback.dataset.revision = String(presentation.revision);
      feedback.setAttribute('aria-label', formatFeedbackLabel(presentation));
      feedback.querySelector<HTMLElement>('.c-daoyuan-applause__number')!.textContent = presentation.currentText;
      feedback.querySelector<HTMLElement>('.c-daoyuan-applause__quota-number')!.textContent = String(presentation.quota.remaining);
      const progress = Math.max(0, Math.min(1, presentation.quota.remaining / presentation.quota.limit));
      feedback.style.setProperty('--feedback-quota-offset', String(100 - progress * 100));
      const image = feedback.querySelector<HTMLImageElement>('.c-daoyuan-applause__badge-image')!;
      const neutral = feedback.querySelector<HTMLElement>('.c-daoyuan-applause__badge-neutral')!;
      if (presentation.badge.state === 'ranked') {
        image.alt = `周榜第 ${presentation.badge.rank} 名`;
        image.src = new URL(
          `/rank-logos/runtime/${presentation.badge.tier}.webp`,
          resolveConfig(this).appOrigin,
        ).href;
        image.hidden = false;
        neutral.hidden = true;
      } else {
        image.alt = '';
        image.hidden = true;
        neutral.hidden = false;
        neutral.textContent = presentation.badge.state === 'failed' ? '?' : '';
      }
      const heart = feedback.querySelector<SVGElement>('.c-daoyuan-applause__heart')!;
      heart.dataset.pulse = 'false';
      if (presentation.direction === 'up' && !presentation.continuous) {
        window.requestAnimationFrame(() => {
          heart.dataset.pulse = 'true';
        });
      }
      if (typeof feedback.showPopover === 'function' && !feedback.hasAttribute('data-popover-open')) {
        try {
          feedback.showPopover();
          feedback.setAttribute('data-popover-open', '');
        } catch {
          // The element may disconnect between the frame message and this render.
        }
      }
      window.requestAnimationFrame(() => this.positionFeedback(feedback));
    }

    private positionFeedback(feedback: HTMLElement): void {
      if (feedback.hidden || !this.isConnected) return;
      const trigger = this.getBoundingClientRect();
      const rootRem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const gutter = rootRem * 0.5;
      const offset = rootRem * 0.625;
      const width = feedback.offsetWidth;
      const height = feedback.offsetHeight;
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportRight = viewportLeft + (viewport?.width ?? window.innerWidth);
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const left = Math.max(
        viewportLeft + gutter,
        Math.min(
          trigger.left + trigger.width / 2 - width / 2,
          viewportRight - gutter - width,
        ),
      );
      const above = trigger.top - height - offset;
      const below = trigger.bottom + offset;
      const placement = above >= viewportTop + gutter || below + height > viewportBottom - gutter
        ? 'top'
        : 'bottom';
      const top = placement === 'top'
        ? Math.max(viewportTop + gutter, above)
        : Math.min(below, viewportBottom - gutter - height);
      feedback.dataset.placement = placement;
      feedback.style.left = `${left}px`;
      feedback.style.top = `${top}px`;
      feedback.style.setProperty(
        '--feedback-arrow-inline',
        `${Math.max(rootRem * 0.75, Math.min(trigger.left + trigger.width / 2 - left, width - rootRem * 0.75))}px`,
      );
    }

    private hideFeedback(): void {
      const feedback = this.shadowRoot?.querySelector<HTMLElement>('.c-daoyuan-applause__feedback');
      if (!feedback) return;
      if (typeof feedback.hidePopover === 'function' && feedback.hasAttribute('data-popover-open')) {
        feedback.hidePopover();
      }
      feedback.removeAttribute('data-popover-open');
      feedback.setAttribute('aria-label', '');
      feedback.hidden = true;
      if (activeFeedbackToken === this.feedbackToken) {
        activeFeedbackToken = undefined;
        closeActiveFeedback = undefined;
      }
    }

    private disposeFrame(): void {
      this.frameLoadObserver?.disconnect();
      this.frameLoadObserver = undefined;
      this.clearReadyTimer();
      this.removeFrameRegistration?.();
      this.removeFrameRegistration = undefined;
      this.iframe?.remove();
      this.iframe = undefined;
      this.configKey = undefined;
    }

    private clearReadyTimer(): void {
      if (this.readyTimer === undefined) return;
      window.clearTimeout(this.readyTimer);
      this.readyTimer = undefined;
    }

  }

  customElements.define(DAOYUAN_APPLAUSE_TAG, DaoyuanApplauseElement);
}

function registerFrame(registration: FrameRegistration): () => void {
  frameRegistrations.add(registration);
  if (!isListeningForMessages) {
    window.addEventListener('message', handleWindowMessage);
    isListeningForMessages = true;
  }
  return () => {
    frameRegistrations.delete(registration);
    if (frameRegistrations.size > 0 || !isListeningForMessages) return;
    window.removeEventListener('message', handleWindowMessage);
    isListeningForMessages = false;
  };
}

function handleWindowMessage(event: MessageEvent<unknown>): void {
  if (!isApplauseEmbedMessage(event.data)) return;
  for (const registration of frameRegistrations) {
    if (
      event.origin === registration.appOrigin
      && event.source === registration.iframe.contentWindow
      && event.data.instanceId === registration.instanceId
    ) {
      registration.element.receiveFrameMessage(event.data);
      return;
    }
  }
}

function resolveConfig(element: HTMLElement): {
  appOrigin: string;
  characterId?: string;
  loading: FrameLoading;
  version: VersionKey;
} {
  const appOrigin = normalizeOrigin(
    element.getAttribute('app-origin')
    ?? findScriptAppOrigin()
    ?? DEFAULT_APP_ORIGIN,
  ) ?? DEFAULT_APP_ORIGIN;
  const characterId = element.getAttribute('character-id')?.trim() || undefined;
  const version = normalizeVersionKey(element.getAttribute('version')) ?? DEFAULT_VERSION_KEY;

  return {
    appOrigin,
    characterId: /^\d+$/.test(characterId ?? '') ? characterId : undefined,
    loading: resolveFrameLoading(element.getAttribute('loading')),
    version,
  };
}

function resolveFrameLoading(value: string | null): FrameLoading {
  return value?.trim().toLowerCase() === 'eager' ? 'eager' : DEFAULT_FRAME_LOADING;
}

function normalizeErrorCode(value: string | undefined): DaoyuanApplauseErrorCode {
  switch (value) {
    case 'iframe-load-failed':
    case 'invalid-character-id':
    case 'missing-character-id':
    case 'ready-timeout':
      return value;
    default:
      return 'embed-error';
  }
}

function formatFeedbackLabel(presentation: ApplauseFeedbackPresentation): string {
  const action = presentation.direction === 'down'
    ? `点赞反馈 ${presentation.currentText}`
    : `已点赞 ${presentation.currentText}`;
  const quota = presentation.quota.remaining > 0
    ? `今日剩余 ${presentation.quota.remaining} 次`
    : '今日点赞额度已用尽';
  const rank = presentation.badge.state === 'ranked'
    ? `周榜第 ${presentation.badge.rank} 名`
    : undefined;
  return [action, quota, rank].filter(Boolean).join('，');
}

function findScriptAppOrigin(): string | undefined {
  return document.currentScript?.getAttribute('data-app-origin')
    ?? document.querySelector<HTMLScriptElement>('script[data-daoyuan-applause][data-app-origin]')
      ?.getAttribute('data-app-origin')
    ?? undefined;
}

function normalizeOrigin(value: string): string | undefined {
  try {
    const url = new URL(value);
    return isHttpOrigin(url.href) ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function createInstanceId(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

async function boot(): Promise<void> {
  const isLocalMode =
    document.currentScript?.hasAttribute('data-local-mode') === true
    || document.querySelector(
      'script[data-daoyuan-applause][data-local-mode]',
    ) !== null;

  if (isLocalMode) {
    registerDaoyuanApplauseElement();
    return;
  }

  const parentWindow = findAccessibleParentTavernWindow(window);
  if (!parentWindow) {
    registerDaoyuanApplauseElement();
    return;
  }

  const appOrigin = findScriptAppOrigin();
  await injectWindowModule(
    parentWindow,
    `import ${JSON.stringify(import.meta.url)};`,
    {
      daoyuanApplause: '',
      ...(appOrigin ? { appOrigin } : {}),
    },
  );
}

void boot();
