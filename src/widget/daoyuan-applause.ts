import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
} from '../config/versions';
import {
  type ApplauseEmbedAnchor,
  type ApplauseEmbedMessage,
} from './applause-embed-messages';
import {
  DEFAULT_APPLAUSE_APP_ORIGIN,
  getApplauseSurfaceRuntime,
  installApplauseSurfaceRuntime,
  normalizeApplauseOrigin,
  type ApplauseElementConfig,
  type ApplauseErrorScope,
  type ApplauseRuntimeState,
  type ApplauseSurfaceRuntimePort,
  type DaoyuanApplauseElementPort,
} from './applause-surface-runtime';
import {
  findAccessibleParentTavernWindow,
  injectWindowModule,
} from './daoyuan-term-widget-loader-helpers';

export const DAOYUAN_APPLAUSE_TAG = 'daoyuan-applause';

export {
  DAOYUAN_APPLAUSE_READY_TIMEOUT_MS,
  translateApplauseAnchor,
  translateApplauseGestureIntent,
} from './applause-surface-runtime';

type CapturedPointerGesture = {
  owner: DaoyuanApplauseElementPort;
  pointerId: number;
};

const applauseElements = new Set<DaoyuanApplauseElementPort>();
let runtime: ApplauseSurfaceRuntimePort | undefined;
let captureCoordinatorInstalled = false;
let configuredAppOrigin: string | undefined;

export function registerDaoyuanApplauseElement(surfaceWindow: Window = window): void {
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;
  if (customElements.get(DAOYUAN_APPLAUSE_TAG)) return;

  const requestedOrigin = normalizeApplauseOrigin(
    findScriptAppOrigin() ?? DEFAULT_APPLAUSE_APP_ORIGIN,
  ) ?? DEFAULT_APPLAUSE_APP_ORIGIN;
  const surfaceHost = getApplauseSurfaceRuntime(surfaceWindow)
    ?? (surfaceWindow === window
      ? installApplauseSurfaceRuntime(surfaceWindow, requestedOrigin)
      : undefined);
  if (!surfaceHost) {
    throw new Error('DaoYuan applause surface runtime is not installed in the target window.');
  }
  if (surfaceHost.appOrigin !== requestedOrigin) {
    throw new Error('Conflicting DaoYuan applause app origins in one component document.');
  }
  configuredAppOrigin ??= surfaceHost.appOrigin;
  runtime ??= surfaceHost.runtime;

  class DaoyuanApplauseElement extends HTMLElement implements DaoyuanApplauseElementPort {
    static get observedAttributes(): string[] {
      return ['aria-label', 'character-id', 'disabled', 'version'];
    }

    readonly ownerId = createId(12);
    revision = 0;
    private config?: ApplauseElementConfig;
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

    getConfig(): ApplauseElementConfig | undefined {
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

    receiveRuntimeState(state: ApplauseRuntimeState): void {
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
      scope: ApplauseErrorScope,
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

    private eventConfig(): ApplauseElementConfig {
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
      const targetWindow = this.ownerDocument.defaultView;
      if (!targetWindow || typeof targetWindow.CustomEvent !== 'function') return;
      this.dispatchEvent(new targetWindow.CustomEvent(type, {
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

function runtimeState(): ApplauseRuntimeState {
  return runtime?.getState() ?? 'idle';
}

function findScriptAppOrigin(): string | undefined {
  return document.currentScript?.getAttribute('data-app-origin')
    ?? document.querySelector<HTMLScriptElement>('script[data-daoyuan-applause][data-app-origin]')
      ?.getAttribute('data-app-origin')
    ?? document.querySelector<HTMLScriptElement>(
      'script[data-daoyuan-applause-surface][data-app-origin]',
    )?.getAttribute('data-app-origin')
    ?? undefined;
}

function createId(bytesLength: number): string {
  const bytes = new Uint8Array(bytesLength);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2).padEnd(16, '0')}`;
}

async function boot(): Promise<void> {
  const appOrigin = normalizeApplauseOrigin(
    findScriptAppOrigin() ?? DEFAULT_APPLAUSE_APP_ORIGIN,
  ) ?? DEFAULT_APPLAUSE_APP_ORIGIN;
  const isSurfaceRuntime = new URL(import.meta.url).searchParams.has(
    'daoyuan-applause-surface',
  );
  if (isSurfaceRuntime) {
    installApplauseSurfaceRuntime(window, appOrigin);
    return;
  }

  const isLocalMode = document.currentScript?.hasAttribute('data-local-mode') === true
    || document.querySelector('script[data-daoyuan-applause][data-local-mode]') !== null;
  const parentWindow = findAccessibleParentTavernWindow(window);

  if (isLocalMode) {
    if (parentWindow) {
      await ensureParentSurfaceRuntime(parentWindow, appOrigin);
    }
    registerDaoyuanApplauseElement(parentWindow ?? window);
    return;
  }

  if (!parentWindow) {
    registerDaoyuanApplauseElement();
    return;
  }
  await injectWindowModule(
    parentWindow,
    `import ${JSON.stringify(import.meta.url)};`,
    { appOrigin, daoyuanApplause: '' },
  );
}

async function ensureParentSurfaceRuntime(
  parentWindow: Window,
  appOrigin: string,
): Promise<void> {
  const existing = getApplauseSurfaceRuntime(parentWindow);
  if (existing) {
    if (existing.appOrigin !== appOrigin) {
      throw new Error('Conflicting DaoYuan applause app origins in the Tavern surface.');
    }
    return;
  }

  const selector = 'script[data-daoyuan-applause-surface]';
  if (!parentWindow.document.querySelector(selector)) {
    const surfaceModuleUrl = new URL(import.meta.url);
    surfaceModuleUrl.searchParams.set('daoyuan-applause-surface', '1');
    await injectWindowModule(
      parentWindow,
      `import ${JSON.stringify(surfaceModuleUrl.href)};`,
      { appOrigin, daoyuanApplauseSurface: '' },
    );
  }

  await waitForParentSurfaceRuntime(parentWindow, appOrigin);
}

function waitForParentSurfaceRuntime(
  parentWindow: Window,
  appOrigin: string,
): Promise<void> {
  const timeoutAt = Date.now() + 4_000;
  return new Promise((resolve, reject) => {
    const inspect = () => {
      const host = getApplauseSurfaceRuntime(parentWindow);
      if (host) {
        if (host.appOrigin === appOrigin) resolve();
        else reject(new Error('Conflicting DaoYuan applause app origins in the Tavern surface.'));
        return;
      }
      if (Date.now() >= timeoutAt) {
        reject(new Error('Timed out while installing the DaoYuan applause surface runtime.'));
        return;
      }
      window.setTimeout(inspect, 10);
    };
    inspect();
  });
}

void boot().catch((error: unknown) => {
  console.error('[daoyuan-applause] Failed to initialize.', error);
});
