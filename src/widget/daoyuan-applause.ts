import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
  type VersionKey,
} from '../config/versions';
import {
  createApplauseHostAnchorMessage,
  createApplauseHostDismissMessage,
  createApplauseHostGestureMessage,
  createApplauseHostReleaseMessage,
  isApplauseEmbedMessage,
  type ApplauseEmbedAnchor,
  type ApplauseEmbedGestureIntent,
  type ApplauseEmbedMessage,
  type ApplauseEmbedSurface,
  type ApplauseEmbedTarget,
  type ApplauseHostMessage,
} from './applause-embed-messages';
import {
  findAccessibleParentTavernWindow,
  injectWindowModule,
} from './daoyuan-term-widget-loader-helpers';

export const DAOYUAN_APPLAUSE_TAG = 'daoyuan-applause';
export const DAOYUAN_APPLAUSE_READY_TIMEOUT_MS = 12_000;

const DEFAULT_APP_ORIGIN = 'https://daoyuan.mayuworld.com';
const SANDBOX_TOKENS = [
  'allow-scripts',
  'allow-same-origin',
  'allow-forms',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-storage-access-by-user-activation',
].join(' ');

type RuntimeState = 'idle' | 'loading' | 'ready' | 'error';
type ErrorScope = 'runtime' | 'instance' | 'action';
type ElementConfig = {
  characterId: number;
  label: string;
  version: VersionKey;
};
type ActiveOwner = {
  element: DaoyuanApplauseElementPort;
  ownerId: string;
  revision: number;
  surface: ApplauseEmbedSurface;
};
type PendingGesture = {
  messages: ApplauseHostMessage[];
  queuedAt: number;
};
type CapturedPointerGesture = {
  owner: DaoyuanApplauseElementPort;
  pointerId: number;
};

interface PopoverHost extends HTMLDivElement {
  hidePopover(): void;
  showPopover(): void;
}

interface DaoyuanApplauseElementPort extends HTMLElement {
  readonly ownerId: string;
  readonly revision: number;
  beginInteractionRevision(): number;
  getAnchor(): ApplauseEmbedAnchor;
  getConfig(): ElementConfig | undefined;
  isInteractionDisabled(): boolean;
  receiveRuntimeMessage(message: ApplauseEmbedMessage): void;
  receiveRuntimeState(state: RuntimeState): void;
  reportError(scope: ErrorScope, code: string, message: string, retryable: boolean): void;
  restoreFocus(): void;
}

const applauseElements = new Set<DaoyuanApplauseElementPort>();
let runtime: ApplauseRuntime | undefined;
let captureCoordinatorInstalled = false;
let configuredAppOrigin: string | undefined;
let configuredSurfaceWindow: Window | undefined;

class ApplauseRuntime {
  readonly appOrigin: string;
  readonly channelId = createId(16);
  private readonly sourceWindow = window;
  private readonly surfaceWindow: Window;
  private readonly surfaceDocument: Document;
  private active?: ActiveOwner;
  private frame?: HTMLIFrameElement;
  private host?: PopoverHost;
  private pending?: PendingGesture;
  private readyTimer?: number;
  private restoreFocusTo?: DaoyuanApplauseElementPort;
  private state: RuntimeState = 'idle';

  constructor(appOrigin: string, surfaceWindow: Window = window) {
    this.appOrigin = appOrigin;
    this.surfaceWindow = surfaceWindow;
    this.surfaceDocument = surfaceWindow.document;
    this.surfaceWindow.addEventListener('message', this.handleMessage);
    this.surfaceWindow.addEventListener('resize', this.publishAnchor, { passive: true });
    this.surfaceWindow.addEventListener('scroll', this.publishAnchor, {
      capture: true,
      passive: true,
    });
    if (this.surfaceWindow !== this.sourceWindow) {
      this.sourceWindow.addEventListener('scroll', this.publishAnchor, {
        capture: true,
        passive: true,
      });
    }
  }

  register(element: DaoyuanApplauseElementPort): void {
    element.receiveRuntimeState(this.state);
  }

  getState(): RuntimeState {
    return this.state;
  }

  prewarm(): void {
    if (this.state !== 'error') this.ensureFrame();
  }

  retry(): void {
    if (this.state !== 'error') return;
    this.teardownFrame();
    this.setState('idle');
    this.ensureFrame();
  }

  beginGesture(
    element: DaoyuanApplauseElementPort,
    intent: ApplauseEmbedGestureIntent,
  ): void {
    const config = element.getConfig();
    if (!config || element.isInteractionDisabled()) return;
    if (!this.ensureFrame()) return;

    if (
      this.active
      && (
        this.active.element !== element
        || this.active.revision !== element.revision
      )
    ) this.releaseActive(true);

    if (!this.active) {
      const revision = element.beginInteractionRevision();
      this.active = {
        element,
        ownerId: element.ownerId,
        revision,
        surface: 'closed',
      };
      this.syncBlockedState();
    }

    const active = this.active;

    const message = createApplauseHostGestureMessage(
      this.channelId,
      active.ownerId,
      active.revision,
      this.getAnchor(element),
      intent,
      gestureStarts(intent) ? toTarget(config) : undefined,
    );
    this.sendOrQueue(message);
  }

  continueGesture(
    element: DaoyuanApplauseElementPort,
    intent: ApplauseEmbedGestureIntent,
  ): void {
    if (!this.isActive(element)) return;
    this.sendOrQueue(createApplauseHostGestureMessage(
      this.channelId,
      element.ownerId,
      element.revision,
      this.getAnchor(element),
      intent,
    ));
  }

  cancelFor(element: DaoyuanApplauseElementPort): void {
    if (!this.isActive(element)) return;
    this.post(createApplauseHostDismissMessage(
      this.channelId,
      element.ownerId,
      element.revision,
    ));
    this.hideSurface();
    this.releaseActive(false);
  }

  unregister(element: DaoyuanApplauseElementPort): void {
    if (this.active?.element === element) this.releaseActive(true);
  }

  private ensureFrame(): boolean {
    if (this.frame && this.host?.isConnected) return this.state !== 'error';
    if (this.frame) {
      this.teardownFrame();
      this.setState('idle');
    }
    if (!supportsTopLayer(this.surfaceWindow)) {
      this.failRuntime(
        'unsupported-top-layer',
        '当前浏览器不支持点赞组件所需的 top-layer 能力。',
        false,
      );
      return false;
    }

    const host = this.surfaceDocument.createElement('div') as PopoverHost;
    host.dataset.daoyuanApplauseRuntime = '';
    host.popover = 'manual';
    host.setAttribute('aria-label', 'DaoYuan 点赞窗口');
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>
      :host {
        background: transparent;
        border: 0;
        block-size: 100dvh;
        inline-size: 100vw;
        inset: 0;
        margin: 0;
        max-block-size: none;
        max-inline-size: none;
        padding: 0;
        position: fixed;
      }

      iframe {
        background: transparent;
        border: 0;
        block-size: 100%;
        color-scheme: normal;
        display: block;
        inline-size: 100%;
      }
    </style>`;
    const iframe = this.surfaceDocument.createElement('iframe');
    iframe.title = 'DaoYuan 点赞';
    iframe.src = `${this.appOrigin}/embed/applause#channel=${encodeURIComponent(this.channelId)}`;
    iframe.setAttribute('sandbox', SANDBOX_TOKENS);
    iframe.setAttribute('allow', 'storage-access');
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.addEventListener('error', () => {
      this.failRuntime('iframe-load-failed', '点赞窗口加载失败。', true);
    });
    shadow.append(iframe);
    (this.surfaceDocument.body ?? this.surfaceDocument.documentElement).append(host);
    this.host = host;
    this.frame = iframe;
    this.setState('loading');
    this.readyTimer = this.surfaceWindow.setTimeout(() => {
      this.failRuntime('ready-timeout', '点赞窗口连接超时。', true);
    }, DAOYUAN_APPLAUSE_READY_TIMEOUT_MS);
    return true;
  }

  private readonly handleMessage = (event: MessageEvent<unknown>) => {
    if (
      event.origin !== this.appOrigin
      || event.source !== this.frame?.contentWindow
    ) return;
    if (!isApplauseEmbedMessage(event.data)) {
      const record = event.data as { source?: unknown } | null;
      if (record?.source === 'daoyuan-applause-embed') {
        this.failRuntime('protocol-error', '点赞窗口消息协议不兼容。', true);
      }
      return;
    }
    const message = event.data;
    if (message.channelId !== this.channelId) return;
    if (message.type === 'ready') {
      if (this.state === 'ready') return;
      this.clearReadyTimer();
      this.setState('ready');
      this.flushPending();
      return;
    }

    const active = this.active;
    if (
      !active
      || message.ownerId !== active.ownerId
      || message.revision !== active.revision
    ) return;
    active.element.receiveRuntimeMessage(message);
    if (message.type === 'surface') this.setSurface(message.payload.surface);
    if (message.type === 'error') {
      active.element.reportError(
        'action',
        message.payload.code,
        message.payload.message,
        true,
      );
    }
  };

  private setSurface(surface: ApplauseEmbedSurface): void {
    const active = this.active;
    if (!active) return;
    const previous = active.surface;
    active.surface = surface;
    if (surface === 'closed') {
      this.hideSurface();
      if (previous !== 'closed') this.releaseActive(true);
      return;
    }
    if (surface === 'auth' && previous !== 'auth') {
      this.restoreFocusTo = active.element;
    }
    try {
      this.host?.showPopover();
    } catch {
      this.failRuntime('unsupported-top-layer', '无法打开浏览器 top layer。', false);
    }
  }

  private hideSurface(): void {
    try {
      this.host?.hidePopover();
    } catch {
      // A hidden manual popover is already in the requested state.
    }
  }

  private sendOrQueue(message: ApplauseHostMessage): void {
    if (this.state === 'ready') {
      this.post(message);
      return;
    }
    if (!this.pending) {
      this.pending = { messages: [message], queuedAt: now() };
      return;
    }
    if (message.type !== 'gesture') return;
    const messages = this.pending.messages;
    const last = messages.at(-1);
    if (
      message.payload.intent.kind === 'pointer-move'
      && last?.type === 'gesture'
      && last.payload.intent.kind === 'pointer-move'
    ) {
      messages[messages.length - 1] = message;
      return;
    }
    if (messages.length < 4) messages.push(message);
  }

  private flushPending(): void {
    const pending = this.pending;
    this.pending = undefined;
    if (!pending || !this.active) return;
    const elapsed = Math.max(0, now() - pending.queuedAt);
    for (const message of pending.messages) {
      if (message.type === 'gesture') {
        const intent = message.payload.intent;
        if (intent.kind === 'pointer-start' || intent.kind === 'key-start') {
          this.post({
            ...message,
            payload: {
              ...message.payload,
              intent: { ...intent, elapsedMs: intent.elapsedMs + elapsed },
            },
          });
          continue;
        }
      }
      this.post(message);
    }
  }

  private post(message: ApplauseHostMessage): void {
    this.frame?.contentWindow?.postMessage(message, this.appOrigin);
  }

  private readonly publishAnchor = () => {
    const active = this.active;
    if (!active || this.state !== 'ready') return;
    this.post(createApplauseHostAnchorMessage(
      this.channelId,
      active.ownerId,
      active.revision,
      this.getAnchor(active.element),
    ));
  };

  private getAnchor(element: DaoyuanApplauseElementPort): ApplauseEmbedAnchor {
    return translateApplauseAnchor(
      element.getAnchor(),
      this.sourceWindow,
      this.surfaceWindow,
    );
  }

  private releaseActive(notifyFrame: boolean): void {
    const active = this.active;
    if (!active) return;
    if (notifyFrame) {
      this.post(createApplauseHostReleaseMessage(
        this.channelId,
        active.ownerId,
        active.revision,
      ));
    }
    this.pending = undefined;
    this.active = undefined;
    this.hideSurface();
    this.syncBlockedState();
    if (this.restoreFocusTo === active.element) {
      this.restoreFocusTo = undefined;
      active.element.restoreFocus();
    }
  }

  private isActive(element: DaoyuanApplauseElementPort): boolean {
    return this.active?.element === element
      && this.active.revision === element.revision;
  }

  private syncBlockedState(): void {
    for (const element of applauseElements) {
      element.toggleAttribute(
        'data-runtime-blocked',
        Boolean(this.active && this.active.element !== element),
      );
    }
  }

  private setState(state: RuntimeState): void {
    this.state = state;
    for (const element of applauseElements) element.receiveRuntimeState(state);
  }

  private failRuntime(
    code: string,
    message: string,
    retryable: boolean,
  ): void {
    this.clearReadyTimer();
    this.releaseActive(false);
    this.teardownFrame();
    this.setState('error');
    for (const element of applauseElements) {
      element.reportError('runtime', code, message, retryable);
    }
  }

  private teardownFrame(): void {
    this.clearReadyTimer();
    this.hideSurface();
    this.frame?.remove();
    this.host?.remove();
    this.frame = undefined;
    this.host = undefined;
    this.pending = undefined;
  }

  private clearReadyTimer(): void {
    if (this.readyTimer === undefined) return;
    this.surfaceWindow.clearTimeout(this.readyTimer);
    this.readyTimer = undefined;
  }
}

export function registerDaoyuanApplauseElement(surfaceWindow: Window = window): void {
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;
  if (customElements.get(DAOYUAN_APPLAUSE_TAG)) return;

  configuredAppOrigin ??= normalizeOrigin(findScriptAppOrigin() ?? DEFAULT_APP_ORIGIN)
    ?? DEFAULT_APP_ORIGIN;
  configuredSurfaceWindow ??= surfaceWindow;
  runtime ??= new ApplauseRuntime(configuredAppOrigin, configuredSurfaceWindow);

  class DaoyuanApplauseElement extends HTMLElement implements DaoyuanApplauseElementPort {
    static get observedAttributes(): string[] {
      return ['aria-label', 'character-id', 'disabled', 'version'];
    }

    readonly ownerId = createId(12);
    revision = 0;
    private config?: ElementConfig;
    private connected = false;
    private intersectionObserver?: IntersectionObserver;
    private readonly button: HTMLButtonElement;

    constructor() {
      super();
      const shadow = this.attachShadow({ mode: 'open' });
      shadow.innerHTML = `<style>
        :host {
          display: inline-grid;
          position: relative;
          vertical-align: middle;
        }

        :host([hidden]) { display: none; }

        .c-daoyuan-applause__surface {
          align-items: inherit;
          appearance: none;
          background: transparent;
          border: 0;
          color: inherit;
          cursor: pointer;
          display: grid;
          font: inherit;
          inline-size: 100%;
          justify-items: inherit;
          margin: 0;
          min-block-size: 100%;
          padding: 0;
          position: relative;
          text-align: inherit;
          touch-action: none;
          user-select: none;
          -webkit-tap-highlight-color: transparent;
        }

        .c-daoyuan-applause__surface:disabled { cursor: not-allowed; }

        .c-daoyuan-applause__visual {
          align-items: inherit;
          display: inherit;
          inline-size: 100%;
          justify-content: inherit;
          pointer-events: none;
        }
      </style>
      <button class="c-daoyuan-applause__surface" part="surface" type="button">
        <span class="c-daoyuan-applause__visual" part="visual"><slot>点赞</slot></span>
      </button>`;
      const button = shadow.querySelector<HTMLButtonElement>('button');
      if (!button) throw new Error('Failed to create applause button.');
      this.button = button;
      button.addEventListener('keydown', this.handleKeyDown);
      button.addEventListener('keyup', this.handleKeyUp);
      button.addEventListener('click', stopEvent);
    }

    connectedCallback(): void {
      this.connected = true;
      this.setAttribute('data-daoyuan-term-ignore', '');
      applauseElements.add(this);
      runtime?.register(this);
      this.refreshConfig(false);
      this.observePrewarm();
    }

    disconnectedCallback(): void {
      this.connected = false;
      this.intersectionObserver?.disconnect();
      this.intersectionObserver = undefined;
      runtime?.unregister(this);
      applauseElements.delete(this);
    }

    attributeChangedCallback(): void {
      if (!this.connected) return;
      this.refreshConfig(true);
    }

    retry(): void {
      runtime?.retry();
    }

    getConfig(): ElementConfig | undefined {
      return this.config;
    }

    beginInteractionRevision(): number {
      this.revision += 1;
      return this.revision;
    }

    getAnchor(): ApplauseEmbedAnchor {
      const rect = this.getBoundingClientRect();
      return {
        height: rect.height,
        left: rect.left,
        top: rect.top,
        width: rect.width,
      };
    }

    isInteractionDisabled(): boolean {
      return this.hasAttribute('disabled')
        || this.hasAttribute('data-disabled')
        || !this.config;
    }

    restoreFocus(): void {
      if (this.isConnected && !this.button.disabled) this.button.focus({ preventScroll: true });
    }

    receiveRuntimeState(state: RuntimeState): void {
      if (!this.config && state !== 'error') return;
      this.dataset.state = state;
      if (state !== 'error') this.clearError();
      if (state === 'ready') {
        this.dispatch('daoyuan-applause-ready', {
          appOrigin: configuredAppOrigin,
          ...this.eventConfig(),
        });
      }
    }

    receiveRuntimeMessage(message: ApplauseEmbedMessage): void {
      if (message.type === 'state') {
        if (this.dataset.errorScope === 'action') this.clearError();
        this.dataset.holdState = message.payload.holdState;
        this.toggleAttribute('data-busy', message.payload.busy);
        this.toggleAttribute('data-disabled', message.payload.disabled);
        this.button.disabled = this.hasAttribute('disabled') || message.payload.disabled;
        this.dispatch('daoyuan-applause-state-change', {
          ...message.payload,
          ...this.eventConfig(),
        });
      } else if (message.type === 'action') {
        this.dispatch('daoyuan-applause-action', {
          ...message.payload,
          ...this.eventConfig(),
        });
      } else if (message.type === 'surface') {
        this.dataset.surface = message.payload.surface;
        this.dispatch('daoyuan-applause-surface-change', {
          ...message.payload,
          ...this.eventConfig(),
        });
      }
    }

    reportError(
      scope: ErrorScope,
      code: string,
      message: string,
      retryable: boolean,
    ): void {
      if (scope !== 'action') this.dataset.state = 'error';
      this.dataset.errorScope = scope;
      this.dataset.errorCode = code;
      this.toggleAttribute('data-retryable', retryable);
      this.dispatch('daoyuan-applause-error', {
        code,
        message,
        retryable,
        scope,
        ...this.eventConfig(),
      });
    }

    private refreshConfig(incrementRevision: boolean): void {
      if (incrementRevision) {
        runtime?.cancelFor(this);
        this.revision += 1;
      }
      this.removeAttribute('data-busy');
      this.removeAttribute('data-disabled');
      this.button.disabled = this.hasAttribute('disabled');
      this.button.setAttribute('aria-label', this.getAttribute('aria-label')?.trim() || '点赞');
      this.dataset.surface = 'closed';
      this.dataset.holdState = 'idle';

      const characterId = this.getAttribute('character-id')?.trim();
      if (!characterId) {
        this.config = undefined;
        this.reportError('instance', 'missing-character-id', '缺少 character-id。', false);
        return;
      }
      if (
        !/^\d+$/.test(characterId)
        || Number(characterId) <= 0
        || Number(characterId) > Number.MAX_SAFE_INTEGER
      ) {
        this.config = undefined;
        this.reportError('instance', 'invalid-character-id', 'character-id 必须是安全的正整数。', false);
        return;
      }
      const rawVersion = this.getAttribute('version');
      const version = rawVersion === null ? DEFAULT_VERSION_KEY : normalizeVersionKey(rawVersion);
      if (!version) {
        this.config = undefined;
        this.reportError('instance', 'invalid-version', 'version 不受支持。', false);
        return;
      }
      this.config = {
        characterId: Number(characterId),
        label: this.getAttribute('aria-label')?.trim() || '点赞',
        version,
      };
      this.clearError();
      this.receiveRuntimeState(runtimeState());
    }

    private observePrewarm(): void {
      if (this.hasAttribute('disabled')) return;
      if (typeof IntersectionObserver !== 'function') {
        runtime?.prewarm();
        return;
      }
      this.intersectionObserver = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        this.intersectionObserver?.disconnect();
        this.intersectionObserver = undefined;
        runtime?.prewarm();
      }, { rootMargin: '25% 0px' });
      this.intersectionObserver.observe(this);
    }

    private readonly handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      runtime?.beginGesture(this, { kind: 'key-start', key: event.key, elapsedMs: 0 });
    };

    private readonly handleKeyUp = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      runtime?.continueGesture(this, { kind: 'key-end', key: event.key });
    };

    private eventConfig(): ElementConfig {
      return this.config ?? {
        characterId: Number(this.getAttribute('character-id')) || 0,
        label: this.getAttribute('aria-label')?.trim() || '点赞',
        version: normalizeVersionKey(this.getAttribute('version')) ?? DEFAULT_VERSION_KEY,
      };
    }

    private clearError(): void {
      delete this.dataset.errorScope;
      delete this.dataset.errorCode;
      this.removeAttribute('data-retryable');
    }

    private dispatch(type: string, detail: Record<string, unknown>): void {
      this.dispatchEvent(new CustomEvent(type, {
        bubbles: true,
        composed: true,
        detail,
      }));
    }
  }

  customElements.define(DAOYUAN_APPLAUSE_TAG, DaoyuanApplauseElement);
  installCaptureCoordinator();
}

function installCaptureCoordinator(): void {
  if (captureCoordinatorInstalled) return;
  captureCoordinatorInstalled = true;
  let capturedPointer: CapturedPointerGesture | undefined;

  document.addEventListener('pointerdown', (event) => {
    if (!isPrimaryPointerStart(event)) return;
    const element = resolveApplauseTarget(event);
    if (!element || element.isInteractionDisabled()) return;
    suppressHostInteraction(event);
    capturedPointer = { owner: element, pointerId: event.pointerId };
    element.restoreFocus();
    runtime?.beginGesture(element, {
      kind: 'pointer-start',
      clientX: event.clientX,
      clientY: event.clientY,
      elapsedMs: 0,
      pointerId: event.pointerId,
      pointerType: event.pointerType || 'mouse',
    });
  }, true);

  document.addEventListener('pointermove', (event) => {
    const captured = capturedPointer;
    if (!captured || event.pointerId !== captured.pointerId) return;
    suppressHostInteraction(event);
    runtime?.continueGesture(captured.owner, {
      kind: 'pointer-move',
      clientX: event.clientX,
      clientY: event.clientY,
      pointerId: event.pointerId,
    });
  }, true);

  const finishPointer = (event: PointerEvent, cancelled: boolean) => {
    const captured = capturedPointer;
    if (!captured || event.pointerId !== captured.pointerId) return;
    suppressHostInteraction(event);
    capturedPointer = undefined;
    runtime?.continueGesture(captured.owner, cancelled
      ? { kind: 'pointer-cancel', pointerId: event.pointerId }
      : { kind: 'pointer-end', pointerId: event.pointerId });
  };
  document.addEventListener('pointerup', (event) => finishPointer(event, false), true);
  document.addEventListener('pointercancel', (event) => finishPointer(event, true), true);
  document.addEventListener('click', (event) => {
    if (!resolveApplauseTarget(event)) return;
    suppressHostInteraction(event);
  }, true);
}

function isPrimaryPointerStart(event: PointerEvent): boolean {
  return isPrimaryPointerButton(event.button, event.pointerType)
    && event.isPrimary !== false
    && !event.defaultPrevented;
}

function isPrimaryPointerButton(button: number, pointerType: string): boolean {
  return button === 0 || (pointerType === 'touch' && button === -1);
}

function resolveApplauseTarget(event: MouseEvent): DaoyuanApplauseElementPort | undefined {
  const fromPath = event.composedPath().find((node) => (
    node instanceof HTMLElement && node.localName === DAOYUAN_APPLAUSE_TAG
  ));
  if (fromPath) return fromPath as DaoyuanApplauseElementPort;
  const top = document.elementFromPoint?.(event.clientX, event.clientY);
  if (!top) return undefined;
  return [...applauseElements]
    .filter((element) => {
      if (!element.isConnected || element.hasAttribute('hidden')) return false;
      const rect = element.getBoundingClientRect();
      const inside = event.clientX >= rect.left
        && event.clientX <= rect.right
        && event.clientY >= rect.top
        && event.clientY <= rect.bottom;
      return inside && (element.contains(top) || top.contains(element));
    })
    .sort((a, b) => rectArea(a) - rectArea(b))[0];
}

function suppressHostInteraction(event: Event): void {
  if (event.cancelable) event.preventDefault();
  event.stopImmediatePropagation();
}

function stopEvent(event: Event): void {
  suppressHostInteraction(event);
}

function rectArea(element: Element): number {
  const rect = element.getBoundingClientRect();
  return rect.width * rect.height;
}

export function translateApplauseAnchor(
  anchor: ApplauseEmbedAnchor,
  sourceWindow: Window,
  surfaceWindow: Window,
): ApplauseEmbedAnchor {
  if (sourceWindow === surfaceWindow) return anchor;

  let currentWindow = sourceWindow;
  let leftOffset = 0;
  let topOffset = 0;
  const visited = new Set<Window>();

  try {
    while (currentWindow !== surfaceWindow && !visited.has(currentWindow)) {
      visited.add(currentWindow);
      const frameElement = currentWindow.frameElement;
      if (!frameElement) return anchor;

      const frameRect = frameElement.getBoundingClientRect();
      leftOffset += frameRect.left + frameElement.clientLeft;
      topOffset += frameRect.top + frameElement.clientTop;

      const parentWindow = currentWindow.parent;
      if (!parentWindow || parentWindow === currentWindow) return anchor;
      currentWindow = parentWindow;
    }
  } catch {
    return anchor;
  }

  if (currentWindow !== surfaceWindow) return anchor;
  return {
    ...anchor,
    left: anchor.left + leftOffset,
    top: anchor.top + topOffset,
  };
}

function gestureStarts(intent: ApplauseEmbedGestureIntent): boolean {
  return intent.kind === 'pointer-start' || intent.kind === 'key-start';
}

function toTarget(config: ElementConfig): ApplauseEmbedTarget {
  return {
    characterId: config.characterId,
    label: config.label,
    version: config.version,
  };
}

function supportsTopLayer(surfaceWindow: Window): boolean {
  const elementConstructor = (surfaceWindow as Window & {
    HTMLElement?: typeof HTMLElement;
  }).HTMLElement;
  return typeof elementConstructor?.prototype.showPopover === 'function'
    && typeof elementConstructor.prototype.hidePopover === 'function';
}

function runtimeState(): RuntimeState {
  return runtime?.getState() ?? 'idle';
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
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

function createId(bytesLength: number): string {
  const bytes = new Uint8Array(bytesLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2).padEnd(16, '0')}`;
}

function now(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

async function boot(): Promise<void> {
  const isLocalMode = document.currentScript?.hasAttribute('data-local-mode') === true
    || document.querySelector('script[data-daoyuan-applause][data-local-mode]') !== null;
  const parentWindow = findAccessibleParentTavernWindow(window);

  if (isLocalMode) {
    // Local mode keeps the custom element in this document, but an accessible
    // SillyTavern parent still owns the viewport-level surface. This matters
    // for srcdoc message frames: fixed positioning cannot escape their iframe.
    registerDaoyuanApplauseElement(parentWindow ?? window);
    return;
  }

  if (!parentWindow) {
    registerDaoyuanApplauseElement();
    return;
  }
  const appOrigin = findScriptAppOrigin();
  await injectWindowModule(
    parentWindow,
    `import ${JSON.stringify(import.meta.url)};`,
    { daoyuanApplause: '', ...(appOrigin ? { appOrigin } : {}) },
  );
}

void boot();
