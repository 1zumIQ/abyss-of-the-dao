import { windowTimers, type TimerHandle, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import { applauseWidgetText } from '../messages';
import {
  createApplauseHostMessage,
  decodeApplauseEmbedMessage,
  encodeApplauseHostMessage,
  hasApplauseEmbedMessageSource,
  isApplauseGestureStart,
  type ApplauseEmbedAnchor,
  type ApplauseEmbedGestureIntent,
  type ApplauseEmbedMessage,
  type ApplauseEmbedSurface,
  type ApplauseEmbedTarget,
  type ApplauseHostMessage,
  type ApplauseMessageOwner,
} from '@daoyuan/applause/protocol/embed-messages';
import { PendingApplauseGesture } from '@daoyuan/applause/protocol/gesture';
import {
  createExternalAuthHostBridge,
  type ExternalAuthHostBridge,
} from '@daoyuan/auth/external-auth-host';
import { EMBED_FRAME_SANDBOX } from '@daoyuan/embed/host/iframe-permissions';
import { withEmbedThemeQuery } from '@daoyuan/embed/protocol/theme';
import { createEmbedRandomId } from '@daoyuan/embed/host/random-id';
import { getHostThemeObserver } from '@daoyuan/embed/protocol/host-theme';

import {
  invalidateRegionalAvailability,
  isRegionalDenialConfirmed,
  probeRegionalAvailability,
  readCachedRegionalAvailability,
  recordRegionalAvailability,
} from '@daoyuan/embed/host/regional-availability';
import { decodeEmbedRegionUnavailableMessage } from '@daoyuan/embed/protocol/regional-denial';

const PASSIVE_FAILURE_COOLDOWN_MS = 15_000;
export const DAOYUAN_APPLAUSE_READY_TIMEOUT_MS = 12_000;
export const DEFAULT_APPLAUSE_APP_ORIGIN = 'https://daoyuan.mayuworld.com';

const SURFACE_RUNTIME_KEY = '__DaoYuanApplauseSurfaceRuntimeV2__';

export type ApplauseRuntimeState = 'idle' | 'loading' | 'ready' | 'error';
export type ApplauseErrorScope = 'runtime' | 'instance' | 'action';
/** Bounded facts the host page observed about a runtime failure. */
export type ApplauseErrorEvidence = Readonly<Record<string, string | number | boolean>>;

type ActiveOwner = {
  element: DaoyuanApplauseElementPort;
  ownerId: string;
  revision: number;
  surface: ApplauseEmbedSurface;
  lastAnchor?: ApplauseEmbedAnchor;
  anchorFrame?: number;
};

const RELEASED_OWNER_LIMIT = 8;

function sameApplauseTarget(
  left: ApplauseEmbedTarget | undefined,
  right: ApplauseEmbedTarget | undefined,
): boolean {
  return left !== undefined
    && right !== undefined
    && left.characterId === right.characterId
    && left.version === right.version;
}

function ownerKey({ ownerId, revision }: Readonly<{ ownerId: string; revision: number }>): string {
  return `${ownerId}:${revision}`;
}

type Preparation = {
  mode: 'passive' | 'active';
  gestureCancelled?: boolean;
};

interface PopoverHost extends HTMLDivElement {
  hidePopover(): void;
  showPopover(): void;
}

export interface DaoyuanApplauseElementPort extends HTMLElement {
  readonly ownerId: string;
  readonly revision: number;
  beginInteractionRevision(): number;
  getAnchor(): ApplauseEmbedAnchor;
  getConfig(): ApplauseEmbedTarget | undefined;
  isInteractionDisabled(): boolean;
  receiveRuntimeMessage(message: ApplauseEmbedMessage): void;
  receiveRuntimeState(state: ApplauseRuntimeState): void;
  reportError(
    scope: ApplauseErrorScope,
    code: string,
    message: string,
    retryable: boolean,
    evidence?: ApplauseErrorEvidence,
  ): void;
  restoreFocus(): void;
}

export interface ApplauseSurfaceRuntimePort {
  readonly appOrigin: string;
  beginGesture(
    element: DaoyuanApplauseElementPort,
    intent: ApplauseEmbedGestureIntent,
  ): void;
  cancelFor(element: DaoyuanApplauseElementPort): void;
  continueGesture(
    element: DaoyuanApplauseElementPort,
    intent: ApplauseEmbedGestureIntent,
  ): void;
  getState(): ApplauseRuntimeState;
  prewarm(): void;
  register(element: DaoyuanApplauseElementPort): void;
  retry(): void;
  unregister(element: DaoyuanApplauseElementPort): void;
}

type ApplauseSurfaceRuntimeHost = {
  appOrigin: string;
  runtime: ApplauseSurfaceRuntimePort;
};

type SurfaceRuntimeWindow = Window & {
  [SURFACE_RUNTIME_KEY]?: ApplauseSurfaceRuntimeHost;
};

export function installApplauseSurfaceRuntime(
  surfaceWindow: Window,
  /** A resolved origin, as `resolveApplauseAppOrigin` gives. */
  appOrigin: string,
  /** The runtime's timers; tests pass virtual ones. Defaults to the page window's. */
  timers?: TimerPort,
): ApplauseSurfaceRuntimeHost {
  const runtimeWindow = surfaceWindow as SurfaceRuntimeWindow;
  const existing = runtimeWindow[SURFACE_RUNTIME_KEY];
  if (existing) {
    if (existing.appOrigin !== appOrigin) {
      throw new Error('Conflicting DaoYuan applause app origins in one surface document.');
    }
    return existing;
  }

  const host: ApplauseSurfaceRuntimeHost = {
    appOrigin,
    runtime: new ApplauseSurfaceRuntime(appOrigin, surfaceWindow, timers),
  };
  Object.defineProperty(runtimeWindow, SURFACE_RUNTIME_KEY, {
    configurable: true,
    value: host,
  });
  return host;
}

export function getApplauseSurfaceRuntime(
  surfaceWindow: Window,
): ApplauseSurfaceRuntimeHost | undefined {
  return (surfaceWindow as SurfaceRuntimeWindow)[SURFACE_RUNTIME_KEY];
}

class ApplauseSurfaceRuntime implements ApplauseSurfaceRuntimePort {
  readonly channelId = createEmbedRandomId(window, 16);
  private readonly elements = new Set<DaoyuanApplauseElementPort>();
  private readonly observedWindows = new Map<Window, number>();
  private readonly observedWindowsByElement = new Map<DaoyuanApplauseElementPort, Window[]>();
  private readonly surfaceDocument: Document;
  private active?: ActiveOwner;
  /**
   * Recently released interactions and the configuration they applauded; an
   * applause write can fail after its surface closed.
   */
  private readonly releasedOwners = new Map<string, Readonly<{
    element: DaoyuanApplauseElementPort;
    config: ApplauseEmbedTarget | undefined;
  }>>();
  private externalAuthBridge?: ExternalAuthHostBridge;
  private frame?: HTMLIFrameElement;
  private loadEventFired = false;
  private host?: PopoverHost;
  private pending?: PendingApplauseGesture;
  private preparation?: Preparation;
  private passiveRetryAt = 0;
  /** The page window's own timers: the runtime lives in that window, and loads no Effect. */
  private readonly timers: TimerPort;
  /**
   * Timers for the shared regional probe, only when a caller chose them. By
   * default the probe keeps the timers of the window that owns it.
   */
  private readonly probeTimers: TimerPort | undefined;
  private readyTimer: TimerHandle | undefined;
  private restoreFocusTo?: DaoyuanApplauseElementPort;
  private state: ApplauseRuntimeState = 'idle';

  constructor(
    readonly appOrigin: string,
    private readonly surfaceWindow: Window,
    timers?: TimerPort,
  ) {
    this.timers = timers ?? windowTimers(surfaceWindow);
    this.probeTimers = timers;
    this.surfaceDocument = surfaceWindow.document;
  }

  register(element: DaoyuanApplauseElementPort): void {
    if (this.elements.size === 0) {
      this.surfaceWindow.addEventListener('online', this.clearPassiveCooldown);
      this.surfaceWindow.addEventListener('message', this.handleMessage);
      this.surfaceWindow.addEventListener('resize', this.publishAnchor, { passive: true });
      this.surfaceWindow.addEventListener('scroll', this.publishAnchor, { capture: true, passive: true });
    }
    if (!this.elements.has(element)) {
      this.elements.add(element);
      this.observeElementWindows(element);
    }
    // Only a change of owner affects the other buttons. A vanished owner's
    // release also unblocks the button that just arrived.
    const owner = this.active?.element;
    if (owner && !owner.ownerDocument.defaultView) this.purgeElement(owner);
    else this.syncBlockedState([element]);
    element.receiveRuntimeState(this.state);
  }

  unregister(element: DaoyuanApplauseElementPort): void {
    this.purgeElement(element);
    element.removeAttribute('data-runtime-blocked');
  }

  getState(): ApplauseRuntimeState {
    return this.state;
  }

  private readonly clearPassiveCooldown = () => {
    this.passiveRetryAt = 0;
  };

  prewarm(): void {
    this.discardDetachedFrame();
    if (this.preparation || this.frame?.isConnected || !this.hasEligibleElement()) return;
    this.prepare('passive');
  }

  retry(): void {
    this.discardDetachedFrame();
    if (this.preparation || this.frame?.isConnected || !this.hasEligibleElement()) return;
    this.clearPassiveCooldown();
    invalidateRegionalAvailability(this.surfaceWindow, this.appOrigin);
    this.prepare('active');
  }

  beginGesture(
    element: DaoyuanApplauseElementPort,
    intent: ApplauseEmbedGestureIntent,
  ): void {
    if (!element.isConnected || !this.elements.has(element)
      || element.isInteractionDisabled() || !isApplauseGestureStart(intent)) return;
    this.discardDetachedFrame();
    if (this.pending || this.preparation?.gestureCancelled) return;

    if (this.active && !this.isActive(element)) this.releaseActive(true);
    if (!this.active) {
      this.active = {
        element,
        ownerId: element.ownerId,
        revision: element.beginInteractionRevision(),
        surface: 'closed',
      };
      this.syncBlockedState();
    }

    if (this.state === 'ready') {
      this.postGesture(element, intent);
      return;
    }

    this.pending = new PendingApplauseGesture(intent, () => this.timers.now());
    element.dataset.holdState = 'arming';
    this.prepare('active');
  }

  continueGesture(
    element: DaoyuanApplauseElementPort,
    intent: ApplauseEmbedGestureIntent,
  ): void {
    if (!this.isActive(element)) return;
    if (this.pending) {
      const result = this.pending.update(intent, element.ownerDocument);
      if (result === 'cancelled') {
        if (this.preparation) this.preparation.gestureCancelled = true;
        this.releaseActive(false);
      }
      if (result === 'released') element.dataset.holdState = 'idle';
    } else if (this.state === 'ready') {
      this.postGesture(element, intent);
    }
  }

  private postGesture(element: DaoyuanApplauseElementPort, intent: ApplauseEmbedGestureIntent): void {
    const config = element.getConfig();
    if (!config) return;
    this.post(createApplauseHostMessage(this.owner(element), {
      type: 'gesture',
      payload: {
        anchor: this.getAnchor(element),
        intent: this.getIntent(element, intent),
        ...(isApplauseGestureStart(intent) ? { target: config } : {}),
      },
    }));
  }

  cancelFor(element: DaoyuanApplauseElementPort): void {
    if (!this.isActive(element)) return;
    if (this.state === 'ready') this.post(createApplauseHostMessage(this.owner(element), { type: 'dismiss' }));
    this.releaseActive(false);
  }

  private hasEligibleElement(): boolean {
    return this.liveElements().some((element) => element.isConnected && !element.isInteractionDisabled());
  }

  private discardDetachedFrame(): void {
    if (this.frame && !this.frame.isConnected) {
      this.releaseActive(false);
      this.teardownFrame();
      this.setState('idle');
    }
  }

  private prepare(mode: Preparation['mode']): void {
    const cached = readCachedRegionalAvailability(this.surfaceWindow, this.appOrigin);
    if (mode === 'passive') {
      if (cached && cached.state !== 'available') return;
      if (this.timers.now() < this.passiveRetryAt) return;
    }
    const inFlight = this.preparation;
    const attempt = inFlight ?? { mode };
    attempt.mode = mode;
    this.preparation = attempt;
    if (mode === 'active') {
      this.setState('loading');
      // The CDN marker is advisory: a press ends regionally only on the
      // applause page's own denial, which the host remembers per origin.
      if (isRegionalDenialConfirmed(this.surfaceWindow, this.appOrigin)) {
        this.failRegionUnavailable();
        return;
      }
      this.startReadyDeadline();
    }
    if (inFlight) return;
    const probeOptions = this.probeTimers === undefined ? {} : { timers: this.probeTimers };
    void probeRegionalAvailability(this.surfaceWindow, this.appOrigin, probeOptions).then((state) => {
      if (this.preparation !== attempt) return;
      if (!this.hasEligibleElement() || (attempt.mode === 'passive' && state !== 'available')) {
        this.teardownFrame();
        this.setState('idle');
      } else if (isRegionalDenialConfirmed(this.surfaceWindow, this.appOrigin)) {
        this.failRegionUnavailable();
      } else {
        this.createFrame();
      }
    });
  }

  private createFrame(): void {
    if (!supportsTopLayer(this.surfaceWindow)) {
      this.failRuntime(
        'unsupported-top-layer',
        'The browser does not support the top-layer capabilities required by the applause component.',
        false,
        { stage: 'install' },
      );
      return;
    }

    const host = this.surfaceDocument.createElement('div') as PopoverHost;
    host.dataset.daoyuanApplauseRuntime = '';
    host.popover = 'manual';
    host.setAttribute('aria-label', applauseWidgetText("DaoYuan applause window"));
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
    iframe.title = applauseWidgetText("DaoYuan applause");
    iframe.src = withEmbedThemeQuery(
      `${this.appOrigin}/embed/applause#channel=${encodeURIComponent(this.channelId)}`,
      getHostThemeObserver(this.surfaceDocument).getTheme(),
    );
    iframe.setAttribute('sandbox', EMBED_FRAME_SANDBOX);
    iframe.setAttribute('allow', 'storage-access');
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.addEventListener('error', () => {
      if (this.frame !== iframe) return;
      this.failRuntime('iframe-load-failed', 'The applause frame failed to load.', true);
    });
    iframe.addEventListener('load', () => {
      if (this.frame === iframe) this.loadEventFired = true;
    });
    shadow.append(iframe);
    (this.surfaceDocument.body ?? this.surfaceDocument.documentElement).append(host);
    this.host = host;
    this.frame = iframe;
    const frameWindow = iframe.contentWindow;
    if (frameWindow) {
      this.externalAuthBridge = createExternalAuthHostBridge({
        surfaceWindow: this.surfaceWindow,
        frameWindow,
        appOrigin: this.appOrigin,
      });
    }
    this.setState('loading');
    if (this.readyTimer === undefined) this.startReadyDeadline();
  }

  private startReadyDeadline(): void {
    this.clearReadyTimer();
    this.readyTimer = this.timers.setTimeout(() => {
      // Browsers fire `load` for network, CSP and error pages too, so this is
      // a raw fact, not proof that the applause page arrived.
      this.failRuntime('ready-timeout', 'The applause frame connection timed out.', true, {
        loadEventFired: this.loadEventFired,
        timeoutMs: DAOYUAN_APPLAUSE_READY_TIMEOUT_MS,
      });
    }, DAOYUAN_APPLAUSE_READY_TIMEOUT_MS);
  }

  private readonly handleMessage = (event: MessageEvent<unknown>) => {
    if (
      !event.source
      || event.origin !== this.appOrigin
      || event.source !== this.frame?.contentWindow
    ) return;
    this.discardDetachedFrame();
    if (!this.frame) return;
    if (this.preparation) {
      const denial = decodeEmbedRegionUnavailableMessage(event.data);
      if (denial?.route === 'applause' && denial.channelId === this.channelId) {
        recordRegionalAvailability(this.surfaceWindow, this.appOrigin, 'restricted');
        this.failRegionUnavailable();
        return;
      }
    }
    const message = decodeApplauseEmbedMessage(event.data);
    if (!message) {
      if (hasApplauseEmbedMessageSource(event.data)) {
        this.failRuntime('protocol-error', 'The applause frame message protocol is incompatible.', true, {
          ...describeApplauseMessageEnvelope(event.data),
          receivedBeforeReady: this.state !== 'ready',
        });
      }
      return;
    }
    if (message.channelId !== this.channelId) return;
    if (message.type === 'ready') {
      if (this.state === 'ready') return;
      this.clearReadyTimer();
      this.preparation = undefined;
      this.clearPassiveCooldown();
      this.setState('ready');
      this.externalAuthBridge?.announce();
      this.flushPending();
      return;
    }
    if (this.state !== 'ready') return;

    const active = this.active;
    if (
      !active
      || message.ownerId !== active.ownerId
      || message.revision !== active.revision
    ) {
      // A late action error still belongs to the element whose applause it concerns.
      const released = message.type === 'error' ? this.releasedOwners.get(ownerKey(message)) : undefined;
      // An element now configured for another character must not report this one's failure.
      if (message.type === 'error' && released && sameApplauseTarget(released.config, released.element.getConfig())) {
        released.element.reportError(
          'action',
          message.payload.code,
          message.payload.message,
          message.payload.retryable ?? true,
        );
      }
      return;
    }
    active.element.receiveRuntimeMessage(message);
    if (message.type === 'surface') this.setSurface(message.payload.surface);
    if (message.type === 'error') {
      active.element.reportError(
        'action',
        message.payload.code,
        message.payload.message,
        // Older iframes do not say; their relayed errors keep the previous default.
        message.payload.retryable ?? true,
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
    } catch (error) {
      this.failRuntime('unsupported-top-layer', 'Could not open the browser top layer.', false, {
        stage: 'show',
        exception: error instanceof Error ? bounded(error.name) : 'unavailable',
      });
    }
  }

  private hideSurface(): void {
    try {
      this.host?.hidePopover();
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- hidePopover throws for a host that is disconnected or no longer a popover, and such a host is already not showing.
    } catch {
      // A hidden manual popover is already in the requested state.
    }
  }

  private flushPending(): void {
    const pending = this.pending;
    const active = this.active;
    this.pending = undefined;
    if (!pending || !active || !this.isActive(active.element) || !active.element.isConnected) return;
    for (const intent of pending.replay()) this.postGesture(active.element, intent);
  }

  private post(message: ApplauseHostMessage): void {
    this.frame?.contentWindow?.postMessage(
      encodeApplauseHostMessage(message),
      this.appOrigin,
    );
    if (this.active && message.type === 'gesture') this.active.lastAnchor = message.payload.anchor;
  }

  private readonly publishAnchor = () => {
    const active = this.active;
    if (!active || this.state !== 'ready' || active.anchorFrame !== undefined) return;
    active.anchorFrame = this.surfaceWindow.requestAnimationFrame(() => {
      active.anchorFrame = undefined;
      const anchor = this.getAnchor(active.element);
      const previous = active.lastAnchor;
      if (previous && previous.left === anchor.left && previous.top === anchor.top
        && previous.width === anchor.width && previous.height === anchor.height) return;
      this.post(createApplauseHostMessage(this.owner(active), { type: 'anchor', payload: anchor }));
      active.lastAnchor = anchor;
    });
  };

  private owner(
    { ownerId, revision }: Pick<ActiveOwner, 'ownerId' | 'revision'>,
  ): ApplauseMessageOwner {
    return { channelId: this.channelId, ownerId, revision };
  }

  private getAnchor(element: DaoyuanApplauseElementPort): ApplauseEmbedAnchor {
    return translateApplauseAnchor(
      element.getAnchor(),
      sourceWindowFor(element, this.surfaceWindow),
      this.surfaceWindow,
    );
  }

  private getIntent(
    element: DaoyuanApplauseElementPort,
    intent: ApplauseEmbedGestureIntent,
  ): ApplauseEmbedGestureIntent {
    return translateApplauseGestureIntent(
      intent,
      sourceWindowFor(element, this.surfaceWindow),
      this.surfaceWindow,
    );
  }

  private releaseActive(notifyFrame: boolean, restoreFocus = true): void {
    const active = this.active;
    if (!active) return;
    if (active.anchorFrame !== undefined) this.surfaceWindow.cancelAnimationFrame(active.anchorFrame);
    if (notifyFrame && this.state === 'ready') {
      this.post(createApplauseHostMessage(this.owner(active), { type: 'release' }));
    }
    if (this.pending) {
      active.element.dataset.holdState = 'idle';
      if (this.preparation) this.preparation.mode = 'passive';
    }
    this.pending = undefined;
    this.active = undefined;
    const key = ownerKey(active);
    this.releasedOwners.delete(key);
    // Configuration changes release before they apply, so this is still the applauded one.
    this.releasedOwners.set(key, { element: active.element, config: active.element.getConfig() });
    for (const oldest of this.releasedOwners.keys()) {
      if (this.releasedOwners.size <= RELEASED_OWNER_LIMIT) break;
      this.releasedOwners.delete(oldest);
    }
    this.hideSurface();
    this.syncBlockedState();
    if (this.restoreFocusTo === active.element) {
      this.restoreFocusTo = undefined;
      if (restoreFocus) active.element.restoreFocus();
    }
  }

  private isActive(element: DaoyuanApplauseElementPort): boolean {
    return this.active?.element === element
      && this.active.revision === element.revision;
  }

  private syncBlockedState(elements = this.liveElements()): void {
    for (const element of elements) {
      element.toggleAttribute(
        'data-runtime-blocked',
        Boolean(this.active && this.active.element !== element),
      );
    }
  }

  private setState(state: ApplauseRuntimeState): void {
    this.state = state;
    for (const element of this.liveElements()) element.receiveRuntimeState(state);
  }

  private failRegionUnavailable(): void {
    this.failRuntime('iframe-load-failed', 'Applause is unavailable in this region.', true);
  }

  private failRuntime(
    code: string,
    message: string,
    retryable: boolean,
    evidence?: ApplauseErrorEvidence,
  ): void {
    const passive = this.preparation?.mode === 'passive';
    this.passiveRetryAt = this.timers.now() + PASSIVE_FAILURE_COOLDOWN_MS;
    this.releaseActive(false);
    this.teardownFrame();
    // The widget has no remote reporter; the console keeps evidence for hosts
    // that do not listen to `daoyuan-applause-error`, and for a prewarm, which
    // raises no event because the visitor did not ask for it. A region the
    // prewarm finds denied is an answer rather than a failure.
    if (!passive || !isRegionalDenialConfirmed(this.surfaceWindow, this.appOrigin)) {
      console.warn(`[daoyuan-applause] ${message}`, {
        code,
        retryable,
        ...(passive ? { prewarm: true } : {}),
        appOrigin: this.appOrigin,
        ...evidence,
      });
    }
    if (passive) {
      this.setState('idle');
      return;
    }
    this.setState('error');
    for (const element of this.liveElements()) {
      element.reportError('runtime', code, message, retryable, evidence);
    }
  }

  /**
   * Yields only elements whose owning window is still alive, then purges any
   * detached elements discovered during iteration. This prevents operating on
   * elements from destroyed iframes and avoids mutating the Set mid-iteration.
   */
  private liveElements(): DaoyuanApplauseElementPort[] {
    const live: DaoyuanApplauseElementPort[] = [];
    const dead: DaoyuanApplauseElementPort[] = [];
    for (const element of this.elements) {
      (element.ownerDocument.defaultView ? live : dead).push(element);
    }
    for (const element of dead) this.purgeElement(element);
    return live;
  }

  /**
   * Removes an element from all tracking structures. A destroyed active owner
   * still releases the shared frame and the remaining element lock, but skips
   * focus restoration because its document realm no longer exists.
   */
  private purgeElement(element: DaoyuanApplauseElementPort): void {
    const wasActive = this.active?.element === element;
    this.elements.delete(element);
    this.unobserveElementWindows(element);
    if (wasActive) {
      this.releaseActive(true, false);
    } else if (this.restoreFocusTo === element) {
      this.restoreFocusTo = undefined;
    }
    for (const [key, released] of this.releasedOwners) {
      if (released.element === element) this.releasedOwners.delete(key);
    }
    if (this.elements.size === 0) {
      this.teardownFrame();
      this.state = 'idle';
      this.surfaceWindow.removeEventListener('online', this.clearPassiveCooldown);
      this.surfaceWindow.removeEventListener('message', this.handleMessage);
      this.surfaceWindow.removeEventListener('resize', this.publishAnchor);
      this.surfaceWindow.removeEventListener('scroll', this.publishAnchor, true);
    }
  }

  private teardownFrame(): void {
    this.preparation = undefined;
    this.clearReadyTimer();
    this.externalAuthBridge?.dispose();
    this.externalAuthBridge = undefined;
    this.hideSurface();
    this.frame?.remove();
    this.host?.remove();
    this.frame = undefined;
    this.loadEventFired = false;
    this.host = undefined;
    this.pending = undefined;
  }

  private clearReadyTimer(): void {
    if (this.readyTimer === undefined) return;
    this.timers.clearTimeout(this.readyTimer);
    this.readyTimer = undefined;
  }

  private observeElementWindows(element: DaoyuanApplauseElementPort): void {
    const windows = collectSourceWindows(
      sourceWindowFor(element, this.surfaceWindow),
      this.surfaceWindow,
    );
    this.observedWindowsByElement.set(element, windows);
    for (const observedWindow of windows) {
      const count = this.observedWindows.get(observedWindow) ?? 0;
      if (count === 0) {
        observedWindow.addEventListener('resize', this.publishAnchor, { passive: true });
        observedWindow.addEventListener('scroll', this.publishAnchor, {
          capture: true,
          passive: true,
        });
      }
      this.observedWindows.set(observedWindow, count + 1);
    }
  }

  private unobserveElementWindows(element: DaoyuanApplauseElementPort): void {
    const windows = this.observedWindowsByElement.get(element) ?? [];
    this.observedWindowsByElement.delete(element);
    for (const observedWindow of windows) {
      const count = this.observedWindows.get(observedWindow) ?? 0;
      if (count > 1) {
        this.observedWindows.set(observedWindow, count - 1);
        continue;
      }
      this.observedWindows.delete(observedWindow);
      observedWindow.removeEventListener('resize', this.publishAnchor);
      observedWindow.removeEventListener('scroll', this.publishAnchor, true);
    }
  }
}

export function translateApplauseAnchor(
  anchor: ApplauseEmbedAnchor,
  sourceWindow: Window,
  surfaceWindow: Window,
): ApplauseEmbedAnchor {
  const offset = viewportOffset(sourceWindow, surfaceWindow);
  if (!offset) return anchor;
  return {
    ...anchor,
    left: anchor.left + offset.left,
    top: anchor.top + offset.top,
  };
}

export function translateApplauseGestureIntent(
  intent: ApplauseEmbedGestureIntent,
  sourceWindow: Window,
  surfaceWindow: Window,
): ApplauseEmbedGestureIntent {
  if (intent.kind !== 'pointer-start' && intent.kind !== 'pointer-move') return intent;
  const offset = viewportOffset(sourceWindow, surfaceWindow);
  if (!offset) return intent;
  return {
    ...intent,
    clientX: intent.clientX + offset.left,
    clientY: intent.clientY + offset.top,
  };
}

function viewportOffset(
  sourceWindow: Window,
  surfaceWindow: Window,
): { left: number; top: number } | undefined {
  if (sourceWindow === surfaceWindow) return { left: 0, top: 0 };

  let currentWindow = sourceWindow;
  let left = 0;
  let top = 0;
  const visited = new Set<Window>();

  try {
    while (currentWindow !== surfaceWindow && !visited.has(currentWindow)) {
      visited.add(currentWindow);
      const frameElement = currentWindow.frameElement;
      if (!frameElement) return undefined;
      const frameRect = frameElement.getBoundingClientRect();
      left += frameRect.left + frameElement.clientLeft;
      top += frameRect.top + frameElement.clientTop;

      const parentWindow = currentWindow.parent;
      if (!parentWindow || parentWindow === currentWindow) return undefined;
      currentWindow = parentWindow;
    }
  } catch {
    // A cross-origin parent hides its frame: the offset cannot be known.
    return undefined;
  }

  return currentWindow === surfaceWindow ? { left, top } : undefined;
}

function collectSourceWindows(sourceWindow: Window, surfaceWindow: Window): Window[] {
  if (sourceWindow === surfaceWindow) return [];
  const windows: Window[] = [];
  const visited = new Set<Window>();
  let currentWindow = sourceWindow;

  try {
    while (currentWindow !== surfaceWindow && !visited.has(currentWindow)) {
      visited.add(currentWindow);
      windows.push(currentWindow);
      const parentWindow = currentWindow.parent;
      if (!parentWindow || parentWindow === currentWindow) return [];
      currentWindow = parentWindow;
    }
  } catch {
    // A cross-origin parent ends the chain before the surface window.
    return [];
  }

  return currentWindow === surfaceWindow ? windows : [];
}

function sourceWindowFor(
  element: DaoyuanApplauseElementPort,
  fallback: Window,
): Window {
  return element.ownerDocument.defaultView ?? fallback;
}

function supportsTopLayer(surfaceWindow: Window): boolean {
  const elementConstructor = (surfaceWindow as Window & {
    HTMLElement?: typeof HTMLElement;
  }).HTMLElement;
  return typeof elementConstructor?.prototype.showPopover === 'function'
    && typeof elementConstructor.prototype.hidePopover === 'function';
}

const MAX_EVIDENCE_LABEL = 64;

function bounded(value: string): string {
  return value.length > MAX_EVIDENCE_LABEL ? `${value.slice(0, MAX_EVIDENCE_LABEL)}…` : value;
}

function envelopeLabel(value: unknown): string {
  if (value === undefined) return 'missing';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && value ? bounded(value) : 'invalid';
}

/**
 * The version and type of an applause message this runtime could not decode,
 * so a newer or older frame is told apart from a malformed one. Payloads are
 * never copied.
 */
function describeApplauseMessageEnvelope(value: unknown): {
  messageVersion: string;
  messageType: string;
} {
  const record = typeof value === 'object' && value !== null
    ? value as Record<string, unknown> : {};
  const data = typeof record.data === 'object' && record.data !== null
    ? record.data as Record<string, unknown> : undefined;
  return data
    ? { messageVersion: envelopeLabel(record.schemaVersion), messageType: envelopeLabel(data.type) }
    : { messageVersion: envelopeLabel(record.version), messageType: envelopeLabel(record.type) };
}
