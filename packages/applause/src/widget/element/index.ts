import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { applauseWidgetText } from '../messages';
import type {
  ApplauseEmbedAnchor,
  ApplauseEmbedMessage,
  ApplauseEmbedTarget,
} from '@daoyuan/applause/protocol/embed-messages';
import { isApplauseActivationKey, isPrimaryApplausePointer } from '@daoyuan/applause/protocol/gesture';
import { createEmbedRandomId } from '@daoyuan/embed/host/random-id';
import { normalizeHttpOrigin } from '@daoyuan/auth/external-auth-host';
import {
  DEFAULT_APPLAUSE_APP_ORIGIN,
  getApplauseSurfaceRuntime,
  installApplauseSurfaceRuntime,
  type ApplauseErrorEvidence,
  type ApplauseErrorScope,
  type ApplauseRuntimeState,
  type ApplauseSurfaceRuntimePort,
  type DaoyuanApplauseElementPort,
} from '../runtime';

export type ApplauseWidgetVersionPolicy = {
  defaultVersion: string;
  normalizeVersion: (value: string) => string | undefined;
};

export const DAOYUAN_APPLAUSE_TAG = 'daoyuan-applause';

type CapturedPointerGesture = {
  owner: DaoyuanApplauseElementPort;
  pointerId: number;
};

const applauseElements = new Set<DaoyuanApplauseElementPort>();
let runtime: ApplauseSurfaceRuntimePort | undefined;
let stopCaptureCoordinator: (() => void) | undefined;
let configuredAppOrigin: string | undefined;
let configuredVersionPolicy: ApplauseWidgetVersionPolicy | undefined;

export function configureDaoyuanApplauseVersionPolicy(
  versionPolicy: ApplauseWidgetVersionPolicy,
): void {
  const defaultVersion = versionPolicy.normalizeVersion(versionPolicy.defaultVersion);
  if (!defaultVersion || defaultVersion !== versionPolicy.defaultVersion) {
    throw new Error('DaoYuan applause default version must be published and canonical.');
  }
  configuredVersionPolicy = versionPolicy;
}

function requireVersionPolicy(): ApplauseWidgetVersionPolicy {
  if (!configuredVersionPolicy) {
    throw new Error('DaoYuan applause version policy is not configured.');
  }
  return configuredVersionPolicy;
}

/** `timers` reach the surface runtime when this call installs it; tests pass virtual ones. */
export function registerDaoyuanApplauseElement(surfaceWindow: Window = window, timers?: TimerPort): void {
  if (typeof HTMLElement === 'undefined' || typeof customElements === 'undefined') return;
  if (customElements.get(DAOYUAN_APPLAUSE_TAG)) return;
  const versionPolicy = requireVersionPolicy();

  const requestedOrigin = resolveApplauseAppOrigin();
  const surfaceHost = getApplauseSurfaceRuntime(surfaceWindow)
    ?? (surfaceWindow === window
      ? installApplauseSurfaceRuntime(surfaceWindow, requestedOrigin, timers)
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

    readonly ownerId = createEmbedRandomId(window, 12);
    revision = 0;
    private config?: ApplauseEmbedTarget;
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
        <span class="c-daoyuan-applause__visual" part="visual"><slot>${applauseWidgetText("Applaud")}</slot></span>
      </button>`;
      const button = shadow.querySelector<HTMLButtonElement>('button');
      if (!button) throw new Error('Failed to create applause button.');
      this.button = button;
      button.addEventListener('keydown', this.handleKeyDown);
      button.addEventListener('keyup', this.handleKeyUp);
      button.addEventListener('click', stopEvent);
    }

    connectedCallback(): void {
      if (applauseElements.has(this)) return;
      this.setAttribute('data-daoyuan-term-ignore', '');
      applauseElements.add(this);
      installCaptureCoordinator();
      window.addEventListener('pagehide', this.handlePageHide);
      runtime?.register(this);
      this.refreshConfig(false);
      if (this.config && !this.hasAttribute('disabled')) this.observePrewarm();
    }

    disconnectedCallback(): void {
      if (!applauseElements.delete(this)) return;
      window.removeEventListener('pagehide', this.handlePageHide);
      this.intersectionObserver?.disconnect();
      this.intersectionObserver = undefined;
      runtime?.unregister(this);
      if (applauseElements.size === 0) {
        stopCaptureCoordinator?.();
        stopCaptureCoordinator = undefined;
      }
    }

    private readonly handlePageHide = (event: PageTransitionEvent) => {
      // Removing a containing iframe does not invoke custom-element disconnection.
      this.disconnectedCallback();
      if (event.persisted) {
        window.addEventListener('pageshow', () => {
          if (this.isConnected) this.connectedCallback();
        }, { once: true });
      }
    };

    attributeChangedCallback(name: string): void {
      if (!applauseElements.has(this)) return;
      const hadConfig = Boolean(this.config);
      this.refreshConfig(true);
      if (!this.config || this.hasAttribute('disabled')) {
        this.intersectionObserver?.disconnect();
        this.intersectionObserver = undefined;
      } else if (!hadConfig || name === 'disabled') {
        this.observePrewarm();
      }
    }

    retry(): void {
      runtime?.retry();
    }

    getConfig(): ApplauseEmbedTarget | undefined {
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
      evidence?: ApplauseErrorEvidence,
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
        ...(evidence ? { evidence } : {}),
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
      this.button.setAttribute('aria-label', this.getAttribute('aria-label')?.trim() || applauseWidgetText("Applaud"));
      this.dataset.surface = 'closed';
      this.dataset.holdState = 'idle';

      const characterId = this.getAttribute('character-id')?.trim();
      if (!characterId) {
        this.config = undefined;
        this.reportError('instance', 'missing-character-id', 'Missing character-id.', false);
        return;
      }
      if (
        !/^\d+$/.test(characterId)
        || Number(characterId) <= 0
        || Number(characterId) > Number.MAX_SAFE_INTEGER
      ) {
        this.config = undefined;
        this.reportError('instance', 'invalid-character-id', 'character-id must be a safe positive integer.', false);
        return;
      }
      const rawVersion = this.getAttribute('version');
      const version = rawVersion === null
        ? versionPolicy.defaultVersion
        : versionPolicy.normalizeVersion(rawVersion);
      if (!version) {
        this.config = undefined;
        this.reportError('instance', 'invalid-version', 'Unsupported version.', false);
        return;
      }
      this.config = {
        characterId: Number(characterId),
        label: this.getAttribute('aria-label')?.trim() || applauseWidgetText("Applaud"),
        version,
      };
      this.clearError();
      this.receiveRuntimeState(runtimeState());
    }

    private observePrewarm(): void {
      if (typeof IntersectionObserver !== 'function') {
        runtime?.prewarm();
        return;
      }
      const observer = new IntersectionObserver((entries) => {
        if (observer !== this.intersectionObserver || !applauseElements.has(this)
          || !this.config || this.hasAttribute('disabled') || !entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        this.intersectionObserver = undefined;
        runtime?.prewarm();
      }, { rootMargin: '25% 0px' });
      this.intersectionObserver = observer;
      observer.observe(this);
    }

    private readonly handleKeyDown = (event: KeyboardEvent) => {
      if (!isApplauseActivationKey(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      runtime?.beginGesture(this, { kind: 'key-start', key: event.key, elapsedMs: 0 });
    };

    private readonly handleKeyUp = (event: KeyboardEvent) => {
      if (!isApplauseActivationKey(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      runtime?.continueGesture(this, { kind: 'key-end', key: event.key });
    };

    private eventConfig(): ApplauseEmbedTarget {
      return this.config ?? {
        characterId: Number(this.getAttribute('character-id')) || 0,
        label: this.getAttribute('aria-label')?.trim() || applauseWidgetText("Applaud"),
        version: versionPolicy.normalizeVersion(this.getAttribute('version') ?? '')
          ?? versionPolicy.defaultVersion,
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
}

function installCaptureCoordinator(): void {
  if (stopCaptureCoordinator) return;
  const controller = new window.AbortController();
  const options = { capture: true, signal: controller.signal };
  let capturedPointer: CapturedPointerGesture | undefined;
  stopCaptureCoordinator = () => {
    capturedPointer = undefined;
    controller.abort();
  };

  document.addEventListener('pointerdown', (event) => {
    if (!isPrimaryPointerStart(event)) return;
    if (capturedPointer?.owner.dataset.state === 'loading'
      && capturedPointer.owner.dataset.holdState === 'arming'
      && capturedPointer.pointerId !== event.pointerId) return;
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
  }, options);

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
  }, options);

  const finishPointer = (event: PointerEvent, cancelled: boolean) => {
    const captured = capturedPointer;
    if (!captured || event.pointerId !== captured.pointerId) return;
    suppressHostInteraction(event);
    capturedPointer = undefined;
    runtime?.continueGesture(captured.owner, cancelled
      ? { kind: 'pointer-cancel', pointerId: event.pointerId }
      : { kind: 'pointer-end', pointerId: event.pointerId });
  };
  document.addEventListener('pointerup', (event) => finishPointer(event, false), options);
  document.addEventListener('pointercancel', (event) => finishPointer(event, true), options);
  document.addEventListener('click', (event) => {
    if (!resolveApplauseTarget(event)) return;
    suppressHostInteraction(event);
  }, options);
}

function isPrimaryPointerStart(event: PointerEvent): boolean {
  return isPrimaryApplausePointer(event.button, event.pointerType)
    && event.isPrimary !== false
    && !event.defaultPrevented;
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

/** The origin the widget script names, or the production site; it is also the runtime's identity. */
export function resolveApplauseAppOrigin(): string {
  const named = document.currentScript?.getAttribute('data-app-origin')
    ?? document.querySelector<HTMLScriptElement>('script[data-daoyuan-applause][data-app-origin]')
      ?.getAttribute('data-app-origin')
    ?? document.querySelector<HTMLScriptElement>(
      'script[data-daoyuan-applause-surface][data-app-origin]',
    )?.getAttribute('data-app-origin');
  return normalizeHttpOrigin(named ?? DEFAULT_APPLAUSE_APP_ORIGIN) ?? DEFAULT_APPLAUSE_APP_ORIGIN;
}
