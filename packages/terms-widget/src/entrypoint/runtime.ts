import {
  isRegionalDenialConfirmed,
  probeRegionalAvailability,
  readCachedRegionalAvailability,
} from '@daoyuan/embed/host/regional-availability';
import { getHostLocale } from '@daoyuan/i18n/browser';
import { windowTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import { termWidgetText } from '../messages';
import {
  createConsoleHostFailureReporter,
  createHostOperationScope,
  createSurfaceFailureReporter,
  readHostOperationEnding,
  snapshotTavernHelperGlobals,
  type HostOperationScope,
} from '@daoyuan/tavern-runtime/host-operations';
import {
  DEFAULT_OWNER_KEY,
  createWidgetTavernHelper,
  readTavernBridge,
  type TavernBridge,
} from '../adapters/silly-tavern/tavern-window-bridge';
import { loadTermIndex } from '../installation/term-index-load';
import { createTermWidgetFailureReport } from '../installation/widget-failures';
import { shouldAutoInstallOnSurface } from '../installation/auto-install-surface';
import {
  resolveTrustedEmbedOrigins,
  runtimeTrustedEmbedOrigins,
} from './embed-origin-policy';
import { termIndexUrlFor } from './runtime-url';
import {
  resolveEmbedSource,
  resolveEmbedFrameState,
  shouldShowEmbedFailureDiagnostics,
  type EmbedFrameFailureReason,
  type EmbedFrameState,
} from './embed-frame-state';
import {
  createEmbedFrameDiagnostics,
  EMBED_FRAME_DIAGNOSTICS_STYLES,
} from '@daoyuan/embed/host/frame-diagnostics';
import {
  getHostThemeObserver,
  type HostThemeObserver,
} from '@daoyuan/embed/protocol/host-theme';
import {
  listMissingEmbedCapabilities,
  readEmbedCapabilities,
} from '@daoyuan/embed/host/capabilities';
import { TERM_WIDGET_REQUIRED_CAPABILITIES } from './browser-requirements';
import {
  resolveEmbedFrameCopy,
} from '@daoyuan/embed/host/frame-copy';
import {
  DEFAULT_AUTO_INSTALL_SCAN_RULES,
  compileScanRules,
  type ScanRules,
} from '../highlighting/scan-rules';
import { createTermMatcher } from '../highlighting/term-matcher';
import {
  DAO_TERM_POPOVER_TAG_NAME,
  escapeHtml,
  mountTermPopover,
  removeMountedTermPopovers,
  type TermPopoverRecord,
} from '@daoyuan/term-popover/element';
import {
  type TermIndex,
  type TermRecord,
} from '@daoyuan/content/terms/index';
import {
  WORKSHOP_EMBED_ERROR_PATH,
  WORKSHOP_EMBED_NOT_FOUND_PATH,
} from '@daoyuan/content/workshop-identity';
import {
  createEmbedCloseRequestMessage,
  createEmbedFocusRequestMessage,
  decodeIframeToParentEmbedMessage,
  encodeDaoyuanEmbedMessage,
  WIKI_EMBED_NOT_FOUND_PATH,
  WIKI_EMBED_ERROR_PATH,
} from '@daoyuan/embed/protocol/messages';
import { withEmbedThemeQuery, type EmbedTheme } from '@daoyuan/embed/protocol/theme';
import {
  attachWorkshopEntrySource,
  readInstalledEntryWikiEmbed,
  type WidgetTermRecord,
  type WorkshopTermOverlay,
} from './workshop-entry-source';
import {
  describeIncompatibleEmbedMessage,
  embedFrameFallbackReason,
  formatEmbedFrameEvidence,
  recordIncompatibleEmbedMessage,
  type EmbedFrameEvidence,
} from './embed-frame-evidence';
import { collectWidgetTerms, unwrapWidgetTerms } from '../highlighting/dom-applier';
import {
  MODAL_FRAME_TAG,
  readCandidateIds,
  TERM_ID_ATTRIBUTE,
  TERM_TAG,
  WIDGET_ID_ATTRIBUTE,
} from '../highlighting/dom-attributes';
import type { ScanScope } from '../adapters/silly-tavern/scan-root-resolver';
import { createTavernEventBridge } from '../adapters/silly-tavern/tavern-event-bridge';
import {
  createStreamingHighlightController,
  type StreamingHighlightController,
} from '../highlighting/streaming-controller';
import { createStreamingHighlightPainter } from '../highlighting/streaming-painter';
import {
  createExternalAuthHostBridge,
  type ExternalAuthHostBridge,
} from '@daoyuan/auth/external-auth-host';
import {
  IFRAME_LOCAL_NETWORK_PERMISSIONS,
  EMBED_FRAME_PERMISSIONS,
  EMBED_FRAME_SANDBOX,
} from '@daoyuan/embed/host/iframe-permissions';

export type InstallOptions = {
  root?: Document | DocumentFragment | Element;
  version?: string;
  indexUrl?: string;
  origin?: string;
  maxMatchesPerRoot?: number;
  debug?: boolean;
  tavernBridge?: TavernBridge;
  scanRules: ScanRules;
  /**
   * Deadlines of the install, of the instance and of the detail frames its
   * terms open; tests pass virtual timers. By default each keeps the timers
   * of the window it already used: the system's for the index read, the
   * frame document's window for the frame, and the shared regional probe's
   * owner window.
   */
  timers?: TimerPort;
};

export type { TavernBridge };

export type AutoInstallOptions = Omit<InstallOptions, 'scanRules'> & {
  scanRules?: ScanRules;
  /**
   * Receives the error when installing failed and this call resolves
   * `undefined`. A call made while another install is pending shares that
   * install, and each sharing call's callback receives its failure.
   */
  onInstallFailure?: (error: unknown) => void;
};

export type WidgetInstance = {
  id: string;
  uninstall(): void;
  refresh(): void;
};

export type TermWidgetRuntimeConfig = {
  defaultVersion: string;
};

type NavigatorConnection = {
  saveData?: boolean;
  effectiveType?: string;
};

export type DaoYuanTermWidgetApi = {
  install(options: InstallOptions): Promise<WidgetInstance>;
  autoInstall(options?: AutoInstallOptions): Promise<WidgetInstance | undefined>;
  uninstall(instanceId?: string): void;
};

type DefaultOwner = Pick<DaoYuanTermWidgetApi, 'autoInstall'> & { release(): void };
type DefaultOwnership = {
  owners: Map<symbol, TavernBridge | undefined>;
  operation?: HostOperationScope;
  useBridge?(bridge: TavernBridge | undefined): void;
};

type InternalWidgetInstance = WidgetInstance & {
  observer: MutationObserver;
  registryKeys: Set<string>;
  /**
   * Releases the instance's host operation. Runtimes of other releases sharing
   * the window state dispose instances through this field, so it stays a list.
   */
  eventStops: Array<() => void>;
  root: Document | DocumentFragment | Element;
  disposed: boolean;
  highlightController?: StreamingHighlightController;
  /** Timers the install's caller chose; absent when it kept the defaults. */
  timers?: TimerPort;
};

type RegisteredTermRecord = {
  record: WidgetTermRecord;
  safeHref?: string;
  safeEmbedHref?: string;
  source: 'wiki' | 'workshop';
};

type WidgetState = {
  instances: Map<string, InternalWidgetInstance>;
  recordRegistry: Map<string, RegisteredTermRecord>;
  nextInstanceId: number;
  defaultInstanceId?: string;
  defaultInstallPromise?: Promise<WidgetInstance | undefined>;
  /** Every `onInstallFailure` of the callers sharing the pending default install. */
  defaultInstallFailureListeners?: Set<(error: unknown) => void>;
  /**
   * Sealed embed allowlist lives on window state so custom elements registered
   * once still observe later installs after module re-evaluation (tests / HMR).
   */
  sealedTrustedEmbedOrigins: Set<string>;
  /** Install operations still loading; `uninstall()` cancels them before they commit an instance. */
  pendingInstalls: Set<HostOperationScope>;
};

/** Origins that decide which record links survive sanitization. */
type RecordLinkPolicy = {
  allowedOrigins: ReadonlySet<string>;
  canonicalOrigin: string;
  appOrigin: string;
};

declare global {
  interface Window {
    DaoYuanTermWidget: DaoYuanTermWidgetApi;
    [DEFAULT_OWNER_KEY]?: {
      api: DaoYuanTermWidgetApi;
      ownership: DefaultOwnership;
      acquire(bridge?: TavernBridge): DefaultOwner;
    };
    __DaoYuanTermWidgetState__?: WidgetState;
  }
}

const AUTO_INSTALL_VERSION = 'latest';
const DIRECT_OWNER = Symbol.for('@daoyuan/terms-widget/direct-owner');
const STATE_KEY = '__DaoYuanTermWidgetState__';
const TERM_KIND_ATTRIBUTE = 'data-term-kind';
const REGISTRY_KEY_ATTRIBUTE = 'data-dao-registry-key';
const DEFAULT_FRAME_READY_TIMEOUT_MS = 12_000;
const MIN_FRAME_READY_TIMEOUT_MS = 1_000;
const MAX_FRAME_READY_TIMEOUT_MS = 60_000;
const FRAME_REVEAL_DURATION_MS = 220;
const RUNTIME_MODULE_ORIGIN = new URL(import.meta.url).origin;
const EMBED_IFRAME_ALLOW = [
  ...EMBED_FRAME_PERMISSIONS,
  ...IFRAME_LOCAL_NETWORK_PERMISSIONS,
].join('; ');

let configuredDefaultVersion: string | undefined;

export function configureTermWidgetRuntime(config: TermWidgetRuntimeConfig): void {
  const defaultVersion = config.defaultVersion.trim();
  if (!defaultVersion) {
    throw new Error('DaoYuanTermWidget defaultVersion must be a non-empty string.');
  }
  configuredDefaultVersion = defaultVersion;
}

const state = getWidgetState();
const defaultOwnership: DefaultOwnership = window[DEFAULT_OWNER_KEY]?.ownership ?? { owners: new Map() };
const instances = state.instances;
const recordRegistry = state.recordRegistry;
const pendingInstalls = state.pendingInstalls;
sealTrustedEmbedOrigins(runtimeTrustedEmbedOrigins(RUNTIME_MODULE_ORIGIN));

/**
 * Cache the host theme and synchronize mounted popovers when it changes.
 * Newly mounted popovers read the cache when opening.
 */
const hostThemeObserver: HostThemeObserver = getHostThemeObserver();
hostThemeObserver.subscribe(applyHostThemeToWidgetSurfaces);

const TERM_STYLES = `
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
    text-indent: 0;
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
    text-indent: 0;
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
`;
const TERM_BUTTON = '<button type="button" aria-haspopup="dialog"><slot></slot></button>';

type TermShadowParts = Readonly<{ template: HTMLTemplateElement; styleSheets?: CSSStyleSheet[] }>;

/** Every term's shadow content, parsed once: a page can hold thousands of terms. */
let termShadowParts: TermShadowParts | undefined;

function createTermShadowParts(): TermShadowParts {
  const template = document.createElement('template');
  if (!('adoptedStyleSheets' in ShadowRoot.prototype)) {
    // Safari before 16.4 shares no stylesheet, so each term carries its own.
    template.innerHTML = `<style>${TERM_STYLES}</style>${TERM_BUTTON}`;
    return { template };
  }
  template.innerHTML = TERM_BUTTON;
  const styleSheet = new CSSStyleSheet();
  styleSheet.replaceSync(TERM_STYLES);
  return { template, styleSheets: [styleSheet] };
}

class DaoTermElement extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.addEventListener('click', this.handleClick);
  }

  connectedCallback(): void {
    this.render();
    // Light DOM may not be fully assigned when connected; re-sync label after settle.
    queueMicrotask(() => {
      this.syncAccessibilityLabel();
    });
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

  private handleSlotChange = (): void => {
    this.syncAccessibilityLabel();
  };

  private render(): void {
    if (!this.shadowRoot) {
      return;
    }

    // Light DOM holds the lifted host region; shadow chrome is a slotted button proxy.
    // A re-inserted term keeps its button, and with it the focus.
    if (!this.shadowRoot.querySelector('button')) {
      const { template, styleSheets } = termShadowParts ??= createTermShadowParts();
      this.shadowRoot.append(document.importNode(template.content, true));
      if (styleSheets) {
        this.shadowRoot.adoptedStyleSheets = styleSheets;
      }
      this.shadowRoot.querySelector('slot')?.addEventListener('slotchange', this.handleSlotChange);
    }
    this.syncAccessibilityLabel();
  }

  private syncAccessibilityLabel(): void {
    const button = this.shadowRoot?.querySelector('button');
    if (!button) {
      return;
    }

    const label = (this.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (label) {
      button.setAttribute('aria-label', label);
    } else {
      button.removeAttribute('aria-label');
    }
  }
}

class DaoModalFrameElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['src', 'lang'];
  }

  private returnFocusElement?: HTMLElement;
  private externalAuthBridge?: ExternalAuthHostBridge;
  private warmSource?: Element;
  private sourceProbe?: HostOperationScope;
  private workshopEntry?: WidgetTermRecord['workshopEntry'];
  /** Keep the exact release as the stable warmup key and fallback even when the iframe shows the Wiki. */
  private wikiSrc?: string;
  /** Timers a trusted load's caller chose; absent when the frame keeps its window's. */
  private timers?: TimerPort;
  private frameLoadTimeout?: { timers: TimerPort; handle: unknown };
  private frameReadyTimeoutMs = DEFAULT_FRAME_READY_TIMEOUT_MS;
  private failure?: EmbedFrameFailureReason;
  private evidence: EmbedFrameEvidence = { loadEventFired: false };
  private iframeReady = false;
  private focusRestored = false;
  private isUpdatingSourceAttribute = false;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    this.startLoad();
    this.ownerDocument.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('message', this.handleMessage);
  }

  disconnectedCallback(): void {
    this.ownerDocument.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('message', this.handleMessage);
    this.disposeExternalAuthBridge();
    this.cancelProbe();
    this.clearFrameLoadTimeout();
    this.shadowRoot?.replaceChildren();
    this.iframeReady = false;
    this.evidence = { loadEventFired: false };
    this.restoreFocus();
  }

  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (oldValue === newValue) {
      return;
    }
    if (name === 'lang') {
      if (this.isConnected) {
        this.syncFrameCopy();
      }
      return;
    }
    if (name === 'src') {
      if (this.isUpdatingSourceAttribute) {
        return;
      }
      this.resetForSourceChange();
    }
    if (!this.isConnected) {
      return;
    }
    this.startLoad();
  }

  setReturnFocusElement(element: HTMLElement | undefined): void {
    this.returnFocusElement = element;
  }

  /**
   * Trusted load entry: only allowlisted http(s) URLs become iframe src.
   * Prefer this over setting the raw `src` attribute from untrusted input.
   */
  loadTrusted(
    src: string,
    options?: Pick<TrustedEmbedTarget, 'workshopEntry'> & {
      returnFocus?: HTMLElement; readyTimeoutMs?: number; timers?: TimerPort;
    },
  ): boolean {
    const safeSrc = trustedEmbedSrc(src);
    const source = resolveEmbedSource(src, safeSrc);
    if (options?.returnFocus) {
      this.returnFocusElement = options.returnFocus;
      this.focusRestored = false;
    }

    this.failure = source.kind === 'rejected' ? source.reason : undefined;
    this.evidence = { loadEventFired: false };
    this.frameReadyTimeoutMs = normalizeFrameReadyTimeoutMs(options?.readyTimeoutMs);
    this.iframeReady = false;
    this.clearFrameLoadTimeout();
    this.timers = options?.timers;
    this.workshopEntry = options?.workshopEntry;
    this.setIframeCloseSurface(false);
    this.isUpdatingSourceAttribute = true;
    try {
      if (source.kind === 'accepted') {
        this.setAttribute('src', source.src);
      } else {
        this.removeAttribute('src');
      }
    } finally {
      this.isUpdatingSourceAttribute = false;
    }
    if (this.isConnected) {
      this.startLoad();
    }
    if (source.kind === 'rejected') this.logUnavailable(source.reason, { src });
    return source.kind === 'accepted';
  }

  warm(source?: Element): void {
    this.warmSource = source;
    this.setAttribute('data-frame-warming', 'true');
    this.setAttribute('inert', '');
    this.syncPresentationState();
    this.syncFrameState();
  }

  activate(returnFocusElement?: HTMLElement): void {
    if (returnFocusElement) {
      this.returnFocusElement = returnFocusElement;
      this.focusRestored = false;
    }
    this.warmSource = undefined;
    this.removeAttribute('data-frame-warming');
    this.removeAttribute('inert');
    if (this.sourceProbe) this.render();
    this.syncPresentationState();
    this.syncFrameState();
    if (this.iframeReady && !this.failure) {
      this.postEmbedMessage('focus-request');
    }
  }

  private cancelProbe(): void {
    this.sourceProbe?.end('superseded');
    this.sourceProbe = undefined;
  }

  private startLoad(forceRefresh = false): void {
    this.cancelProbe();
    this.wikiSrc = undefined;
    const src = trustedEmbedSrc(this.src);
    if (!src || this.failure) {
      this.render();
      return;
    }
    const surface = this.ownerDocument.defaultView ?? window;
    const target = new URL(src);
    const { origin } = target;
    const probe = this.sourceProbe = createHostOperationScope({
      operation: 'term embed lookup', timers: this.timers ?? windowTimers(surface),
    });
    if (this.isWarming()) {
      this.disposeExternalAuthBridge();
      this.shadowRoot?.replaceChildren();
    } else {
      this.render();
    }
    // Only timers the caller chose reach the probe: by default its deadline
    // keeps the owner window's timers, so it outlives this frame.
    const probeOptions = this.timers === undefined ? {} : { timers: this.timers };
    void probeRegionalAvailability(surface, origin, { signal: probe.signal, forceRefresh, ...probeOptions }).then(async (state) => {
      if (probe.ended) return;
      if (this.isWarming() && (this.warmSource?.isConnected === false || state !== 'available')) {
        removeModalFrameElement(this);
        return;
      }
      // The CDN marker is advisory: an explicit open still asks the main site
      // unless an embed on that origin has received its own regional denial.
      if (isRegionalDenialConfirmed(surface, origin)) {
        this.failure = 'region-unavailable';
      } else if (this.workshopEntry) {
        const path = await readInstalledEntryWikiEmbed(probe, origin, this.workshopEntry);
        if (probe.ended) return;
        if (this.isWarming() && this.warmSource?.isConnected === false) {
          removeModalFrameElement(this);
          return;
        }
        if (path) {
          target.pathname = path;
          this.wikiSrc = target.href;
        }
      }
      probe.end('completed');
      this.sourceProbe = undefined;
      this.render();
    });
  }

  private handleRetry = (event: Event): void => {
    event.stopPropagation();
    this.failure = undefined;
    this.evidence = { loadEventFired: false };
    this.startLoad(true);
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (this.isWarming()) {
      return;
    }
    if (event.key === 'Escape') {
      this.requestClose();
    }
  };

  private handleMessage = (event: MessageEvent): void => {
    const sourceOrigin = originForUrl(trustedEmbedSrc(this.src) ?? '');
    const frameWindow = this.getEmbedIframe()?.contentWindow;
    if (!frameWindow || !sourceOrigin || event.origin !== sourceOrigin || event.source !== frameWindow) {
      return;
    }

    const message = decodeIframeToParentEmbedMessage(event.data);
    if (!message) {
      // A newer or older page may speak another envelope. Keep that as evidence
      // for a later timeout instead of failing a frame that may still be ready.
      const incompatible = describeIncompatibleEmbedMessage(event.data);
      if (incompatible && !this.iframeReady && !this.failure) {
        recordIncompatibleEmbedMessage(this.evidence, incompatible);
      }
      return;
    }

    if (message.type === 'ready') {
      this.markFrameReady();
      return;
    }

    if (message.type === 'route-change') {
      const closeSurface = isEmbedCloseSurfaceRoute(message.payload.path);
      if (this.wikiSrc && closeSurface) {
        this.showFallback('embed-error');
        return;
      }
      this.setIframeCloseSurface(closeSurface);
      return;
    }

    if (message.type === 'error') {
      this.evidence.reported = message.payload.path
        ? { message: message.payload.message, path: message.payload.path }
        : { message: message.payload.message };
      this.showFallback('embed-error');
      return;
    }

    if (message.type === 'close') {
      this.closeModal();
    }
  };

  private handleFrameError = (event: Event): void => {
    if (event.currentTarget !== this.getEmbedIframe()) return;
    this.showFallback('load-error');
  };

  private handleFrameLoad = (event: Event): void => {
    if (event.currentTarget !== this.getEmbedIframe()) return;
    this.evidence.loadEventFired = true;
  };

  private get src(): string {
    return this.getAttribute('src') ?? '';
  }

  private getEmbedIframe(): HTMLIFrameElement | null {
    return this.shadowRoot?.querySelector<HTMLIFrameElement>('[data-frame-embed]') ?? null;
  }

  private requestClose(): void {
    this.postEmbedMessage('close-request');
    this.closeModal();
  }

  private closeModal = (): void => {
    if (this.isConnected) {
      this.remove();
    } else {
      this.restoreFocus();
    }
  };

  private postEmbedMessage(type: 'close-request' | 'focus-request'): void {
    const targetOrigin = originForUrl(trustedEmbedSrc(this.src) ?? '');
    const frameWindow = this.getEmbedIframe()?.contentWindow;
    if (!targetOrigin || !frameWindow) {
      return;
    }

    const message = type === 'close-request'
      ? createEmbedCloseRequestMessage()
      : createEmbedFocusRequestMessage();
    frameWindow.postMessage(encodeDaoyuanEmbedMessage(message), targetOrigin);
  }

  private showFallback = (reason: EmbedFrameFailureReason): void => {
    if (this.failure) {
      return;
    }
    const regional = this.isLikelyRegionalRedirect(reason);
    this.iframeReady = false;
    this.clearFrameLoadTimeout();
    this.setIframeCloseSurface(false);
    if (this.wikiSrc && !regional) {
      // Publication may change after discovery. Replace the frame once, so
      // late messages from the Wiki cannot settle the exact release frame.
      this.wikiSrc = undefined;
      this.evidence = { loadEventFired: false };
      this.render();
      return;
    }
    this.failure = regional ? 'region-unavailable' : reason;
    this.render();
    this.logUnavailable(reason, { src: this.src, ...(regional ? { regionalMarker: 'restricted' } : {}) });
  };

  /** The frame has no remote reporter, so its evidence stays in the local console. */
  private logUnavailable(
    reason: EmbedFrameFailureReason,
    { src, ...facts }: Readonly<{ src: string; regionalMarker?: 'restricted' }>,
  ): void {
    console.warn('[daoyuan-term-widget] The DaoYuan content frame could not load.', {
      ...formatEmbedFrameEvidence(reason, this.evidence, { src, readyTimeoutMs: this.frameReadyTimeoutMs }),
      ...facts,
    });
  }

  /**
   * The Wiki detail route has no denial document, so on a network the main
   * site denies, its regional redirect leaves the frame silent. When the frame
   * never heard from the main site and the advisory marker cached for that
   * origin reads restricted, explain the region instead of a generic failure.
   * This changes only the explanation; it records no confirmed denial.
   */
  private isLikelyRegionalRedirect(reason: EmbedFrameFailureReason): boolean {
    if ((reason !== 'load-timeout' && reason !== 'load-error') || this.evidence.incompatible) {
      return false;
    }
    const origin = originForUrl(trustedEmbedSrc(this.src) ?? '');
    return origin !== ''
      && readCachedRegionalAvailability(this.ownerDocument.defaultView ?? window, origin)?.state === 'restricted';
  }

  private markFrameReady(): void {
    if (this.failure || this.iframeReady) {
      return;
    }

    this.iframeReady = true;
    this.clearFrameLoadTimeout();
    this.syncFrameState();
    this.externalAuthBridge?.announce();
    if (!this.isWarming()) {
      this.postEmbedMessage('focus-request');
    }
  }

  private scheduleFrameLoadTimeout(): void {
    this.clearFrameLoadTimeout();
    const view = this.ownerDocument.defaultView;
    if (!view || !this.isConnected) {
      return;
    }

    const timers = this.timers ?? windowTimers(view);
    this.frameLoadTimeout = {
      timers,
      handle: timers.setTimeout(
        () => this.showFallback('load-timeout'),
        this.frameReadyTimeoutMs,
      ),
    };
  }

  private clearFrameLoadTimeout(): void {
    if (this.frameLoadTimeout === undefined) {
      return;
    }

    this.frameLoadTimeout.timers.clearTimeout(this.frameLoadTimeout.handle);
    this.frameLoadTimeout = undefined;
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

  private isWarming(): boolean {
    return this.getAttribute('data-frame-warming') === 'true';
  }

  private syncPresentationState(): void {
    const dialog = this.shadowRoot?.querySelector<HTMLElement>('[data-frame-dialog]');
    if (!dialog) {
      return;
    }

    if (this.isWarming()) {
      dialog.setAttribute('aria-hidden', 'true');
      dialog.setAttribute('aria-modal', 'false');
      return;
    }

    dialog.removeAttribute('aria-hidden');
    dialog.setAttribute('aria-modal', 'true');
  }

  private syncFrameCopy(): void {
    const copy = resolveEmbedFrameCopy(this.getAttribute('lang'));
    const textBySelector = new Map<string, string>([
      ['[data-frame-loading-label]', copy.loadingLabel],
      ['[data-frame-retry]', copy.retryLabel],
      ['[data-frame-fallback-title]', copy.fallbackTitle],
      ...(this.failure
        ? [['[data-frame-fallback-reason]', copy.fallbackReasons[
          embedFrameFallbackReason(this.failure, this.evidence)
        ]] as const]
        : []),
      ['[data-frame-wiki-status-label]', copy.wikiStatusLabel],
      ['[data-frame-current-ip-label]', copy.currentIpLabel],
    ]);

    for (const [selector, text] of textBySelector) {
      const element = this.shadowRoot?.querySelector<HTMLElement>(selector);
      if (element) {
        element.textContent = text;
      }
    }
    this.shadowRoot?.querySelectorAll<HTMLElement>('[data-frame-close-label]')
      .forEach((element) => {
        element.textContent = copy.closeLabel;
      });
    this.shadowRoot
      ?.querySelector<HTMLElement>('[data-frame-diagnostics]')
      ?.setAttribute('aria-label', copy.diagnosticsLabel);
    this.shadowRoot
      ?.querySelector<HTMLElement>('[data-frame-dialog]')
      ?.setAttribute('aria-label', copy.frameLabel);
    const embedFrame = this.getEmbedIframe();
    if (embedFrame) {
      embedFrame.title = copy.frameLabel;
    }
    this.shadowRoot
      ?.querySelector<HTMLButtonElement>('[data-frame-close-surface-button]')
      ?.setAttribute('aria-label', copy.closeFrameLabel);
    const statusBadge = this.shadowRoot
      ?.querySelector<HTMLIFrameElement>('[data-frame-status-badge]');
    if (statusBadge) {
      statusBadge.title = copy.statusFrameTitle;
    }
  }

  private resetForSourceChange(): void {
    this.failure = undefined;
    this.evidence = { loadEventFired: false };
    this.frameReadyTimeoutMs = DEFAULT_FRAME_READY_TIMEOUT_MS;
    this.iframeReady = false;
    this.clearFrameLoadTimeout();
    this.timers = undefined;
    this.workshopEntry = undefined;
    this.setIframeCloseSurface(false);
  }

  private resolveFrameState(): EmbedFrameState {
    return resolveEmbedFrameState({
      requestedSrc: this.src,
      trustedSrc: trustedEmbedSrc(this.wikiSrc ?? this.src),
      ready: this.iframeReady,
      failure: this.failure,
    });
  }

  private syncFrameState(frameState: EmbedFrameState = this.resolveFrameState()): void {
    this.setAttribute('data-frame-state', frameState.kind);
    if (frameState.kind === 'fallback') {
      this.setAttribute('data-frame-failure', frameState.reason);
    } else {
      this.removeAttribute('data-frame-failure');
    }

    const isReady = frameState.kind === 'ready';
    const isLoading = frameState.kind === 'loading';
    const dialog = this.shadowRoot?.querySelector<HTMLElement>('[data-frame-dialog]');
    const loading = this.shadowRoot?.querySelector<HTMLElement>('[data-frame-loading]');
    const iframe = this.getEmbedIframe();
    const revealIframe = isReady && !this.isWarming();

    if (isReady) {
      this.setAttribute('data-frame-ready', 'true');
    } else {
      this.removeAttribute('data-frame-ready');
    }

    if (dialog) {
      dialog.setAttribute('aria-busy', isLoading ? 'true' : 'false');
    }

    if (iframe) {
      // Keep the document lifecycle active while the frame is visually concealed.
      iframe.hidden = false;
      iframe.toggleAttribute('inert', !revealIframe);
      if (revealIframe) {
        iframe.removeAttribute('aria-hidden');
        iframe.removeAttribute('tabindex');
      } else {
        iframe.setAttribute('aria-hidden', 'true');
        iframe.tabIndex = -1;
      }
    }

    if (!loading) {
      return;
    }

    if (isReady) {
      loading.setAttribute('aria-hidden', 'true');
      loading.hidden = true;
      return;
    }

    loading.hidden = false;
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
      surface.hidden = false;
      surface.removeAttribute('aria-hidden');
      surface.removeAttribute('tabindex');
      return;
    }

    surface.hidden = true;
    surface.setAttribute('aria-hidden', 'true');
    surface.tabIndex = -1;
  }

  private render(): void {
    if (!this.shadowRoot) {
      return;
    }

    this.disposeExternalAuthBridge();
    const frameState = this.resolveFrameState();
    const copy = resolveEmbedFrameCopy(this.getAttribute('lang'));
    const warming = this.isWarming();
    const revealIframe = frameState.kind === 'ready' && !warming;
    if (warming) {
      this.setAttribute('inert', '');
    } else {
      this.removeAttribute('inert');
    }
    const iframeMarkup = !this.sourceProbe && frameState.kind !== 'fallback'
      ? `<iframe class="c-dao-modal-frame__iframe" data-frame-embed title="${escapeHtml(copy.frameLabel)}" src="${escapeHtml(frameState.src)}" allow="${EMBED_IFRAME_ALLOW}" referrerpolicy="no-referrer" sandbox="${EMBED_FRAME_SANDBOX}"${revealIframe ? '' : ' aria-hidden="true" inert tabindex="-1"'}></iframe>`
      : '';
    const loadingMarkup = frameState.kind === 'loading'
      ? `<div class="c-dao-modal-frame__loading" data-frame-loading role="status" aria-live="polite">
          <span class="c-dao-modal-frame__spinner" aria-hidden="true"></span>
          <span class="c-dao-modal-frame__loading-label" data-frame-loading-label>${escapeHtml(copy.loadingLabel)}</span>
          <button class="c-dao-modal-frame__close-button c-dao-modal-frame__close-button--loading" type="button" data-frame-host-close data-frame-loading-close data-frame-close-label>${escapeHtml(copy.closeLabel)}</button>
        </div>`
      : '';
    const fallbackMarkup = frameState.kind === 'fallback'
      ? `<div class="c-dao-modal-frame__fallback" data-frame-fallback role="status">
          <p class="c-dao-modal-frame__fallback-title" data-frame-fallback-title>${escapeHtml(copy.fallbackTitle)}</p>
          <p class="c-dao-modal-frame__fallback-reason" data-frame-fallback-reason>${escapeHtml(copy.fallbackReasons[embedFrameFallbackReason(frameState.reason, this.evidence)])}</p>
          ${trustedEmbedSrc(this.src) ? `<button class="c-dao-modal-frame__close-button c-dao-modal-frame__close-button--fallback" type="button" data-frame-retry>${escapeHtml(copy.retryLabel)}</button>` : ''}
          <button class="c-dao-modal-frame__close-button c-dao-modal-frame__close-button--fallback" type="button" data-frame-host-close data-frame-fallback-close data-frame-close-label>${escapeHtml(copy.closeLabel)}</button>
        </div>`
      : '';
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          --dao-frame-bg: rgba(18, 20, 15, 0.96);
          --dao-frame-border: rgba(242, 234, 216, 0.18);
          --dao-frame-card-shadow:
            0 0.875rem 2rem rgba(6, 7, 4, 0.4),
            0 0.25rem 0.75rem rgba(6, 7, 4, 0.28);
          --dao-frame-text: #f2ead8;
          --dao-frame-muted: #aaa08c;
          --dao-frame-gold: #e4c878;
          --dao-frame-gold-hover: #f8e8aa;
          --dao-frame-gold-dim: rgba(228, 200, 120, 0.2);
          --dao-frame-button-bg: rgba(18, 20, 15, 0.72);
          --dao-frame-button-bg-hover: rgba(31, 31, 22, 0.9);
          --dao-frame-action-border: rgba(228, 200, 120, 0.44);
          --dao-frame-action-border-hover: rgba(228, 200, 120, 0.68);
          --dao-frame-focus-ring: rgba(228, 200, 120, 0.72);
          --dao-frame-fallback-title-shadow:
            0 0.125rem 0.375rem rgba(0, 0, 0, 0.92),
            0 0 1rem rgba(0, 0, 0, 0.72),
            0 0 2rem rgba(0, 0, 0, 0.48);
          --dao-frame-fallback-button-bg: #e4c878;
          --dao-frame-fallback-button-bg-hover: #f0db9b;
          --dao-frame-fallback-button-border: #f0db9b;
          --dao-frame-fallback-button-border-hover: #f8e8aa;
          --dao-frame-fallback-button-shadow:
            0 0.625rem 1.5rem rgba(0, 0, 0, 0.58),
            0 0 2.25rem rgba(0, 0, 0, 0.42),
            inset 0 0.0625rem 0 rgba(255, 255, 255, 0.36);
          --dao-frame-fallback-button-text: #17110a;
          --dao-frame-fallback-button-text-shadow: 0 0.0625rem 0 rgba(255, 255, 255, 0.36);
          color: var(--dao-frame-text);
          font-family: var(--dao-term-font, ui-sans-serif, system-ui, sans-serif);
          inset: 0;
          position: fixed;
          z-index: 2147483647;
        }

        /* The host Widget writes data-theme; chrome follows the theme variables. */
        :host([data-theme='light']) {
          --dao-frame-bg: rgba(252, 251, 247, 0.98);
          --dao-frame-border: rgba(82, 79, 68, 0.16);
          --dao-frame-card-shadow:
            0 0.875rem 2rem rgba(102, 98, 90, 0.14),
            0 0.25rem 0.75rem rgba(102, 98, 90, 0.1);
          --dao-frame-text: #2b2a26;
          --dao-frame-muted: #6c6960;
          --dao-frame-gold: #9c7b2c;
          --dao-frame-gold-hover: #7f631f;
          --dao-frame-gold-dim: rgba(156, 123, 44, 0.2);
          --dao-frame-button-bg: rgba(240, 239, 234, 0.9);
          --dao-frame-button-bg-hover: rgb(240, 239, 234);
          --dao-frame-action-border: rgba(156, 123, 44, 0.4);
          --dao-frame-action-border-hover: rgba(156, 123, 44, 0.62);
          --dao-frame-focus-ring: rgba(156, 123, 44, 0.6);
          --dao-frame-fallback-title-shadow:
            0 0.0625rem 0.25rem rgba(255, 255, 255, 0.85),
            0 0 0.75rem rgba(255, 255, 255, 0.55);
          --dao-frame-fallback-button-shadow:
            0 0.5rem 1.25rem rgba(102, 98, 90, 0.2),
            0 0.125rem 0.375rem rgba(102, 98, 90, 0.12),
            inset 0 0.0625rem 0 rgba(255, 255, 255, 0.5);
        }

        :host([data-frame-warming="true"]) {
          pointer-events: none;
        }

        .c-dao-modal-frame__overlay {
          background: transparent;
          box-sizing: border-box;
          display: block;
          inset: 0;
          padding: 0;
          position: fixed;
        }

        .c-dao-modal-frame__dialog {
          background: transparent;
          border: 0;
          border-radius: 0;
          box-sizing: border-box;
          display: grid;
          grid-template-rows: 1fr;
          inline-size: 100dvw;
          block-size: 100dvh;
          isolation: isolate;
          opacity: 1;
          overflow: hidden;
          position: relative;
        }

        :host([data-frame-warming="true"]) .c-dao-modal-frame__dialog {
          opacity: 0;
        }

        .c-dao-modal-frame__iframe {
          background: transparent;
          border: 0;
          block-size: 100%;
          color-scheme: normal;
          grid-area: 1 / 1;
          inline-size: 100%;
          opacity: 0;
          pointer-events: none;
        }

        :host([data-frame-ready="true"]) .c-dao-modal-frame__iframe {
          opacity: 1;
          pointer-events: auto;
        }

        .c-dao-modal-frame__close-surface {
          appearance: none;
          background: transparent;
          border: 0;
          block-size: 100%;
          grid-area: 1 / 1;
          inline-size: 100%;
          margin: 0;
          padding: 0;
          pointer-events: none;
          z-index: 3;
        }

        :host([data-frame-close-surface="true"]) .c-dao-modal-frame__close-surface {
          cursor: pointer;
          pointer-events: auto;
        }

        .c-dao-modal-frame__loading,
        .c-dao-modal-frame__fallback {
          place-self: center;
          background: var(--dao-frame-bg);
          border: 0.0625rem solid var(--dao-frame-border);
          box-shadow: var(--dao-frame-card-shadow);
          box-sizing: border-box;
          display: grid;
          grid-area: 1 / 1;
          justify-items: center;
          text-align: center;
          z-index: 2;
        }

        .c-dao-modal-frame__loading {
          border-radius: 0.5rem;
          gap: 0.625rem;
          max-inline-size: min(16.5rem, calc(100dvw - 2rem));
          min-inline-size: min(12rem, calc(100dvw - 2rem));
          padding: 1rem 1rem 0.875rem;
          pointer-events: auto;
        }

        .c-dao-modal-frame__loading[hidden],
        .c-dao-modal-frame__close-surface[hidden] {
          display: none;
        }

        :host([data-frame-ready="true"]) .c-dao-modal-frame__loading {
          opacity: 0;
          pointer-events: none;
          visibility: hidden;
        }

        :host([data-frame-warming="true"]) .c-dao-modal-frame__loading,
        :host([data-frame-warming="true"]) .c-dao-modal-frame__close-surface {
          display: none;
        }

        .c-dao-modal-frame__spinner {
          block-size: 1rem;
          border: 0.125rem solid var(--dao-frame-gold-dim);
          border-block-start-color: var(--dao-frame-gold);
          border-radius: 999rem;
          box-sizing: border-box;
          display: block;
          inline-size: 1rem;
          transform: rotate(0turn);
        }

        .c-dao-modal-frame__loading-label {
          color: var(--dao-frame-text);
          font-size: 0.8125rem;
          font-weight: 600;
          line-height: 1.4;
        }

        .c-dao-modal-frame__fallback {
          border-radius: 0.75rem;
          color: var(--dao-frame-muted);
          gap: 0.75rem;
          max-inline-size: 28rem;
          max-block-size: calc(100dvh - 1rem);
          overflow: auto;
          padding: clamp(1rem, 4vw, 1.5rem);
        }

        .c-dao-modal-frame__fallback-title {
          color: var(--dao-frame-text);
          font-size: 1rem;
          font-weight: 700;
          margin: 0;
          text-shadow: var(--dao-frame-fallback-title-shadow);
        }

        .c-dao-modal-frame__fallback-reason {
          font-size: 0.875rem;
          line-height: 1.5;
          margin: 0;
        }

        .c-dao-modal-frame__close-button {
          align-items: center;
          appearance: none;
          border-radius: 0.375rem;
          box-sizing: border-box;
          cursor: pointer;
          display: inline-flex;
          font: inherit;
          font-size: 0.8125rem;
          font-weight: 700;
          justify-content: center;
          letter-spacing: 0;
          line-height: 1.2;
          min-block-size: 2.125rem;
          padding-block: 0.4375rem;
          padding-inline: 0.75rem;
          transition:
            background-color 140ms ease,
            border-color 140ms ease,
            color 140ms ease,
            transform 140ms ease;
        }

        .c-dao-modal-frame__close-button--loading {
          background: var(--dao-frame-button-bg);
          border: 0.0625rem solid var(--dao-frame-action-border);
          color: var(--dao-frame-gold);
          inline-size: 100%;
          margin-block-start: 0.125rem;
        }

        .c-dao-modal-frame__close-button--loading:hover {
          background: var(--dao-frame-button-bg-hover);
          border-color: var(--dao-frame-action-border-hover);
          color: var(--dao-frame-gold-hover);
        }

        .c-dao-modal-frame__close-button--loading:active {
          transform: translateY(0.0625rem);
        }

        .c-dao-modal-frame__close-button--fallback {
          background: var(--dao-frame-fallback-button-bg);
          border: 0.0625rem solid var(--dao-frame-fallback-button-border);
          box-shadow: var(--dao-frame-fallback-button-shadow);
          color: var(--dao-frame-fallback-button-text);
          text-shadow: var(--dao-frame-fallback-button-text-shadow);
        }

        ${EMBED_FRAME_DIAGNOSTICS_STYLES}

        .c-dao-modal-frame__close-button--fallback:hover {
          background: var(--dao-frame-fallback-button-bg-hover);
          border-color: var(--dao-frame-fallback-button-border-hover);
        }

        .c-dao-modal-frame__close-button--fallback:active {
          transform: translateY(0.0625rem);
        }

        .c-dao-modal-frame__close-button:focus-visible {
          outline: 0.125rem solid var(--dao-frame-focus-ring);
          outline-offset: 0.125rem;
        }

        @media (prefers-reduced-motion: no-preference) {
          .c-dao-modal-frame__dialog {
            transition: opacity ${FRAME_REVEAL_DURATION_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1);
          }

          .c-dao-modal-frame__loading {
            transition: opacity 160ms ease, visibility 160ms ease;
          }

          .c-dao-modal-frame__spinner {
            animation: dao-frame-spin 780ms linear infinite;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .c-dao-modal-frame__dialog,
          .c-dao-modal-frame__loading,
          .c-dao-modal-frame__close-button {
            transition: none;
          }

          .c-dao-modal-frame__spinner {
            border-style: double;
          }
        }

        @keyframes dao-frame-spin {
          to {
            transform: rotate(1turn);
          }
        }
      </style>
      <div class="c-dao-modal-frame__overlay">
        <section class="c-dao-modal-frame__dialog" data-frame-dialog role="dialog" aria-modal="${this.isWarming() ? 'false' : 'true'}" aria-label="${escapeHtml(copy.frameLabel)}" aria-busy="${frameState.kind === 'loading' ? 'true' : 'false'}">
          ${iframeMarkup}
          ${loadingMarkup}
          ${fallbackMarkup}
          <button class="c-dao-modal-frame__close-surface" type="button" data-frame-close-surface-button aria-label="${escapeHtml(copy.closeFrameLabel)}" aria-hidden="true" tabindex="-1" hidden></button>
        </section>
      </div>
    `;

    if (
      frameState.kind === 'fallback'
      && shouldShowEmbedFailureDiagnostics(frameState.reason)
    ) {
      const fallback = this.shadowRoot.querySelector<HTMLElement>('[data-frame-fallback]');
      const closeButton = fallback?.querySelector('[data-frame-fallback-close]');
      fallback?.insertBefore(
        createEmbedFrameDiagnostics(this.ownerDocument, copy),
        closeButton ?? null,
      );
    }

    const iframe = this.getEmbedIframe();
    if (iframe) {
      iframe.addEventListener('error', this.handleFrameError);
      iframe.addEventListener('load', this.handleFrameLoad);
      const frameWindow = iframe.contentWindow;
      const appOrigin = originForUrl(frameState.kind === 'fallback' ? '' : frameState.src);
      const surfaceWindow = this.ownerDocument.defaultView;
      if (frameWindow && appOrigin && surfaceWindow) {
        this.externalAuthBridge = createExternalAuthHostBridge({
          surfaceWindow,
          frameWindow,
          appOrigin,
        });
      }
      if (frameState.kind === 'loading') {
        this.scheduleFrameLoadTimeout();
      } else {
        this.clearFrameLoadTimeout();
      }
    } else {
      this.clearFrameLoadTimeout();
    }

    this.shadowRoot.querySelectorAll('[data-frame-host-close], [data-frame-close-surface-button]').forEach((button) => {
      button.addEventListener('click', this.closeModal);
    });

    if (frameState.kind === 'fallback') {
      this.shadowRoot.querySelector('[data-frame-retry]')?.addEventListener('click', this.handleRetry);
      this.shadowRoot
        .querySelector<HTMLElement>('[data-frame-dialog]')
        ?.addEventListener('click', this.closeModal);
    }

    this.setIframeCloseSurface(
      frameState.kind !== 'fallback' && this.getAttribute('data-frame-close-surface') === 'true',
    );
    this.syncPresentationState();
    this.syncFrameState(frameState);
  }

  private disposeExternalAuthBridge(): void {
    this.externalAuthBridge?.dispose();
    this.externalAuthBridge = undefined;
  }
}

class DaoTermWidgetElement extends HTMLElement {}

const warmedEmbedFrames = new WeakMap<Document, DaoModalFrameElement>();

type TrustedEmbedTarget = {
  embedHref: string;
  workshopEntry?: WidgetTermRecord['workshopEntry'];
};

/** Apply host presentation settings before the loading or fallback chrome renders. */
function createThemedModalFrame(doc: Document): DaoModalFrameElement {
  const frame = doc.createElement(MODAL_FRAME_TAG) as DaoModalFrameElement;
  frame.setAttribute('data-theme', hostThemeObserver.getTheme());
  frame.lang = getHostLocale(doc);
  return frame;
}

function warmEmbedFrameForRecord(source: Element, target: TrustedEmbedTarget): void {
  const doc = source.ownerDocument;
  if (!target.embedHref || shouldSkipEmbedFrameWarmup(doc.defaultView?.navigator)) {
    clearWarmedEmbedFrame(doc);
    return;
  }

  const existingFrame = getWarmedEmbedFrame(doc);
  if (existingFrame && existingFrame.getAttribute('src') === target.embedHref) {
    copyOwnershipAttributes(source, existingFrame);
    return;
  }

  clearWarmedEmbedFrame(doc);
  const frame = createThemedModalFrame(doc);
  if (!frame.loadTrusted(target.embedHref, frameOptionsFor(source, target))) {
    return;
  }
  copyOwnershipAttributes(source, frame);
  frame.warm(source);
  warmedEmbedFrames.set(doc, frame);
  doc.body.append(frame);
}

/**
 * Total consume: always clears the document warm map entry.
 * Returns the frame only when src matches; otherwise removes the orphan.
 */
function takeWarmedEmbedFrame(
  source: Element,
  target: TrustedEmbedTarget,
  returnFocusElement: HTMLElement,
): DaoModalFrameElement | undefined {
  const doc = source.ownerDocument;
  const frame = getWarmedEmbedFrame(doc);
  // Always release map ownership first (total consume).
  warmedEmbedFrames.delete(doc);

  if (!frame) {
    return undefined;
  }

  if (frame.getAttribute('src') !== target.embedHref
    || isRegionalDenialConfirmed(doc.defaultView ?? window, new URL(target.embedHref).origin)) {
    frame.remove();
    return undefined;
  }

  copyOwnershipAttributes(source, frame);
  frame.lang = getHostLocale(doc);
  frame.activate(returnFocusElement);
  return frame;
}

function clearWarmedEmbedFrame(doc: Document): void {
  const frame = warmedEmbedFrames.get(doc);
  warmedEmbedFrames.delete(doc);
  if (!frame) {
    return;
  }
  if (frame.isConnected && frame.getAttribute('data-frame-warming') === 'true') {
    frame.remove();
  }
}

function getWarmedEmbedFrame(doc: Document): DaoModalFrameElement | undefined {
  const frame = warmedEmbedFrames.get(doc);
  if (!frame) {
    return undefined;
  }
  if (!frame.isConnected || frame.getAttribute('data-frame-warming') !== 'true') {
    warmedEmbedFrames.delete(doc);
    return undefined;
  }
  return frame;
}

/** Central popover/frame surface teardown — always clears warm ownership for the document. */
function removeTermPopoverSurface(popover: HTMLElement): void {
  clearWarmedEmbedFrame(popover.ownerDocument);
  if (popover.isConnected) {
    popover.remove();
  }
}

function removeModalFrameElement(frame: Element): void {
  const doc = frame.ownerDocument;
  if (warmedEmbedFrames.get(doc) === frame) {
    warmedEmbedFrames.delete(doc);
  }
  frame.remove();
}

function shouldSkipEmbedFrameWarmup(navigator: Navigator | undefined): boolean {
  if (!navigator) {
    return false;
  }

  const connection = (navigator as Navigator & { connection?: NavigatorConnection }).connection;
  return Boolean(
    connection?.saveData
      || connection?.effectiveType === 'slow-2g'
      || connection?.effectiveType === '2g',
  );
}

export function install(options: InstallOptions): Promise<WidgetInstance> {
  return installInstance(options, false);
}

async function installInstance(options: InstallOptions, isDefault: boolean): Promise<WidgetInstance> {
  if (!supportsWidgetRuntime()) {
    throw new Error('DaoYuanTermWidget is not supported in this browser.');
  }
  if (!options?.scanRules) {
    throw new Error('DaoYuanTermWidget.install() requires scanRules.');
  }

  defineElements();

  const version = options.version ?? resolveConfiguredDefaultVersion();
  const hasExplicitOrigin = Boolean(options.origin);
  const origin = normalizeOrigin(options.origin ?? RUNTIME_MODULE_ORIGIN);
  const indexUrl = options.indexUrl ?? defaultTermIndexUrl(version, origin, hasExplicitOrigin);
  const root = normalizeRoot(options.root);
  const scanRules = compileScanRules(options.scanRules);
  const operation = beginInstall(options.timers);
  if (isDefault) defaultOwnership.operation = operation;
  let index: TermIndex;

  try {
    index = await loadTermIndex(operation, indexUrl);
    // uninstall() may cancel the install after its read has completed.
    operation.throwIfEnded();
  } catch (error) {
    operation.fail(error);
    if (options.debug && readHostOperationEnding(error) === null) {
      console.warn('DaoYuanTermWidget failed to load term index.', error);
    }
    throw error;
  }
  operation.end('completed');

  const activeBridge = isDefault ? defaultBridge() : options.tavernBridge ?? readTavernBridge(window);
  const { helper: tavernHelper, useBridge } = createWidgetTavernHelper(activeBridge, window);
  const id = `dao-widget-${state.nextInstanceId += 1}`;
  const { appOrigin } = index;
  const allowedOrigins = resolveTrustedEmbedOrigins({
    runtimeOrigin: RUNTIME_MODULE_ORIGIN,
    installationOrigin: origin,
    canonicalOrigin: index.canonicalOrigin,
    appOrigin,
    assetOrigin: index.assetOrigin,
  });
  sealTrustedEmbedOrigins(allowedOrigins);
  const linkPolicy: RecordLinkPolicy = {
    allowedOrigins,
    canonicalOrigin: index.canonicalOrigin,
    appOrigin,
  };
  const registryKeys = registerRecords(id, index.records, 'wiki', linkPolicy);
  let activeMatcher = createTermMatcher(index);
  const instanceRef: { current?: InternalWidgetInstance } = {};
  const liveInstance = (): InternalWidgetInstance | undefined => {
    const currentInstance = instanceRef.current;
    return currentInstance && !currentInstance.disposed && instances.has(id)
      ? currentInstance
      : undefined;
  };
  const observerOptions: MutationObserverInit = {
    childList: true,
    characterData: true,
    subtree: true,
  };

  const observer = new MutationObserver((mutationRecords) => {
    liveInstance()?.highlightController?.handleMutations(mutationRecords);
  });

  const withDomWrite = <T>(write: () => T): T => {
    // disconnect() clears the queue, so capture host mutations before pausing.
    const pending = observer.takeRecords();
    observer.disconnect();
    try {
      return write();
    } finally {
      const currentInstance = liveInstance();
      if (currentInstance) {
        if (pending.length > 0) {
          currentInstance.highlightController?.handleMutations(pending);
        }
        observer.observe(root, observerOptions);
        // Stream re-snapshot is controller-owned (wraps this withDomWrite).
      }
    }
  };

  // Owns this instance's host subscriptions and Workshop entry reads.
  const scope = createHostOperationScope({
    operation: 'term widget instance', reporter: instanceFailureReporter, timers: options.timers,
  });
  const scanScope: ScanScope = {
    root, scanRules, tavernHelper, reportFailure: createTermWidgetFailureReport(scope),
  };
  const eventBridge = createTavernEventBridge(scope, tavernHelper);

  const highlightController = createStreamingHighlightController({
    ...scanScope,
    widgetId: id,
    matcher: activeMatcher,
    eventBridge,
    streamPainter: createStreamingHighlightPainter({
      widgetId: id,
      root,
      getRecord(recordId) {
        return activeMatcher.getCandidate(recordId);
      },
    }),
    maxMatchesPerRoot: options.maxMatchesPerRoot,
    debug: options.debug,
    withDomWrite,
    stampTerms(scanRoot, createdTerms) {
      stampTermElements(scanRoot, id, createdTerms);
    },
  });

  const refresh = (): void => {
    if (liveInstance()) {
      highlightController.refreshAll();
    }
  };

  const instance: InternalWidgetInstance = {
    id,
    observer,
    registryKeys,
    eventStops: [() => {
      scope.end('disposed');
    }],
    root,
    disposed: false,
    highlightController,
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    refresh,
    uninstall() {
      uninstall(id);
    },
  };
  instanceRef.current = instance;

  try {
    observer.observe(root, observerOptions);
    instances.set(id, instance);
    if (isDefault) {
      state.defaultInstanceId = id;
      defaultOwnership.useBridge = useBridge;
      scope.defer(() => {
        if (defaultOwnership.useBridge === useBridge) delete defaultOwnership.useBridge;
      });
    }
    refresh();
    let workshopOverlay: WorkshopTermOverlay | undefined;
    attachWorkshopEntrySource({
      scope,
      sourceWindow: window,
      onChange(nextOverlay) {
        const currentInstance = liveInstance();
        if (!currentInstance) {
          return;
        }
        if (!workshopOverlay && !nextOverlay) {
          return;
        }

        workshopOverlay = nextOverlay;
        removeTermPopoverSurfacesForInstance(id);

        const nextAllowedOrigins = new Set(allowedOrigins);
        if (nextOverlay) {
          nextAllowedOrigins.add(nextOverlay.workshopOrigin);
          sealTrustedEmbedOrigins(nextAllowedOrigins);
        }
        replaceRegisteredRecords(
          currentInstance,
          index.records,
          nextOverlay?.records ?? [],
          { ...linkPolicy, allowedOrigins: nextAllowedOrigins },
        );

        activeMatcher = createTermMatcher({
          ...index,
          records: [...index.records, ...(nextOverlay?.records ?? [])],
        });
        highlightController.replaceMatcher(activeMatcher);
      },
    });
  } catch (error) {
    disposeInstance(instance);
    throw error;
  }

  return {
    id,
    refresh,
    uninstall: instance.uninstall,
  };
}

function defaultBridge(): TavernBridge | undefined {
  for (const bridge of defaultOwnership.owners.values()) {
    if (bridge) return bridge;
  }
  return undefined;
}

function releaseDefaultOwner(token: symbol): void {
  if (!defaultOwnership.owners.delete(token)) return;
  if (defaultOwnership.owners.size) {
    defaultOwnership.useBridge?.(defaultBridge());
    return;
  }
  defaultOwnership.operation?.end('cancelled');
  defaultOwnership.operation = undefined;
  state.defaultInstallPromise = undefined;
  state.defaultInstallFailureListeners = undefined;
  if (state.defaultInstanceId) uninstall(state.defaultInstanceId);
}

function acquireDefaultOwner(bridge = snapshotTavernHelperGlobals(window)): DefaultOwner {
  const token = Symbol();
  defaultOwnership.owners.set(token, bridge);
  defaultOwnership.useBridge?.(defaultBridge());
  return {
    autoInstall: (options) => defaultOwnership.owners.has(token)
      ? installDefault(options, token)
      : Promise.resolve(undefined),
    release: () => releaseDefaultOwner(token),
  };
}

export function autoInstall(options?: AutoInstallOptions): Promise<WidgetInstance | undefined> {
  return installDefault(options, DIRECT_OWNER);
}

async function installDefault(
  { onInstallFailure, ...options }: AutoInstallOptions = {},
  token: symbol,
): Promise<WidgetInstance | undefined> {
  if (!supportsWidgetRuntime()) {
    return undefined;
  }

  const root = normalizeRoot(options.root);
  const existingDefault = state.defaultInstanceId ? instances.get(state.defaultInstanceId) : undefined;
  if (!existingDefault && !state.defaultInstallPromise &&
      !shouldAutoInstallOnSurface(root, { hasExplicitScanRules: Boolean(options.scanRules) })) {
    return undefined;
  }
  if (token === DIRECT_OWNER) defaultOwnership.owners.set(token, options.tavernBridge ?? readTavernBridge(window));
  if (existingDefault && !existingDefault.disposed) {
    if (token === DIRECT_OWNER) existingDefault.refresh();
    return existingDefault;
  }

  if (state.defaultInstallPromise) {
    if (onInstallFailure) state.defaultInstallFailureListeners?.add(onInstallFailure);
    return state.defaultInstallPromise;
  }

  const scanRules = options.scanRules ?? DEFAULT_AUTO_INSTALL_SCAN_RULES;
  const failureListeners = new Set<(error: unknown) => void>(onInstallFailure ? [onInstallFailure] : []);
  state.defaultInstallFailureListeners = failureListeners;
  // uninstall() and later auto-installs may replace this install's shared
  // state, so it settles only state that is still its own.
  const pending: Promise<WidgetInstance | undefined> = installInstance({
    ...options,
    root,
    version: options.version ?? AUTO_INSTALL_VERSION,
    scanRules,
  }, true).then((instance) => {
    if (state.defaultInstallPromise === pending) {
      defaultOwnership.operation = undefined;
      state.defaultInstallPromise = undefined;
    }
    if (state.defaultInstallFailureListeners === failureListeners) state.defaultInstallFailureListeners = undefined;
    return instance;
  }).catch((error: unknown) => {
    if (state.defaultInstallPromise === pending) {
      defaultOwnership.owners.delete(DIRECT_OWNER);
      defaultOwnership.operation = undefined;
      state.defaultInstanceId = undefined;
      state.defaultInstallPromise = undefined;
    }
    if (state.defaultInstallFailureListeners === failureListeners) state.defaultInstallFailureListeners = undefined;
    // Cancelled by uninstall(): there is no failure to report.
    if (readHostOperationEnding(error) !== null) return undefined;
    // The public contract resolves `undefined`; the console keeps the staged cause.
    console.warn('DaoYuanTermWidget auto-install failed.', error);
    for (const listener of failureListeners) {
      try {
        listener(error);
      } catch (listenerError) {
        // An observer cannot change the install result.
        console.warn('[daoyuan-term-widget] An install failure listener failed.', listenerError);
      }
    }
    return undefined;
  });
  state.defaultInstallPromise = pending;

  return pending;
}

export function uninstall(instanceId?: string): void {
  if (instanceId && instanceId === state.defaultInstanceId && defaultOwnership.owners.size) {
    // Older loaders call instance.uninstall(). They share the direct caller's
    // ownership, while lease-aware runners release their individual tokens.
    releaseDefaultOwner(DIRECT_OWNER);
    return;
  }
  if (!instanceId) {
    defaultOwnership.owners.clear();
    defaultOwnership.operation = undefined;
    for (const operation of [...pendingInstalls]) {
      operation.end('cancelled');
    }
  }
  const ids = instanceId ? [instanceId] : Array.from(instances.keys());
  for (const id of ids) {
    const instance = instances.get(id);
    if (!instance) {
      continue;
    }

    disposeInstance(instance);
    if (state.defaultInstanceId === id) {
      state.defaultInstanceId = undefined;
    }
  }

  if (!instanceId) {
    state.defaultInstallPromise = undefined;
    state.defaultInstallFailureListeners = undefined;
  }
  if (!instanceId || instances.size === 0) {
    removeTransientElements();
    recordRegistry.clear();
    state.defaultInstanceId = undefined;
    // Drop install-scoped trust while preserving the executing runtime's
    // immutable baseline. Manual frame consumers remain usable after teardown.
    state.sealedTrustedEmbedOrigins.clear();
    sealTrustedEmbedOrigins(runtimeTrustedEmbedOrigins(RUNTIME_MODULE_ORIGIN));
  }
}

/**
 * An installed instance works on without what failed, so its failures stay in
 * the Console and never reach the consented reporter.
 */
const instanceFailureReporter = createConsoleHostFailureReporter('DaoYuan Term Widget');

/**
 * Install failures, such as an unreachable or invalid term index, leave the
 * page without highlighting. The Console line prints the trace that the
 * Workshop controller's consented reporter sends as the failure ID.
 */
const installFailureReporter = createSurfaceFailureReporter({
  label: 'DaoYuan Term Widget',
  start: () => globalThis.window,
});

/** Starts an install operation, which `uninstall()` cancels until the install commits an instance. */
function beginInstall(timers: TimerPort | undefined): HostOperationScope {
  const operation = createHostOperationScope({ operation: 'term widget install', reporter: installFailureReporter, timers });
  pendingInstalls.add(operation);
  operation.defer(() => {
    pendingInstalls.delete(operation);
  });
  return operation;
}

function defineElements(): void {
  if (!supportsWidgetRuntime()) {
    return;
  }

  defineElement(TERM_TAG, DaoTermElement);
  defineElement(MODAL_FRAME_TAG, DaoModalFrameElement);
  defineElement('dao-term-widget', DaoTermWidgetElement);
}

function defineElement(name: string, constructor: CustomElementConstructor): void {
  if (!customElements.get(name)) {
    customElements.define(name, constructor);
  }
}

function disposeInstance(instance: InternalWidgetInstance): void {
  instance.disposed = true;
  instance.observer.disconnect();
  instance.highlightController?.dispose();
  instance.highlightController = undefined;
  for (const stop of instance.eventStops) {
    stop();
  }
  instance.eventStops = [];
  removeTransientElementsForInstance(instance.id);
  unwrapWidgetTerms(instance.root, instance.id);
  for (const registryKey of instance.registryKeys) {
    recordRegistry.delete(registryKey);
  }
  instances.delete(instance.id);
}

function stampTermElements(
  root: Element,
  instanceId: string,
  createdTerms?: readonly Element[],
): void {
  // Prefer the apply-created set for the hot path, then self-heal any live
  // widget terms still missing registry/kind attrs (keep-only / prior stamp throw).
  if (createdTerms) {
    for (const termElement of createdTerms) {
      stampOneTermElement(termElement, instanceId);
    }
  }

  for (const termElement of collectWidgetTerms(root, instanceId)) {
    if (termElement.hasAttribute(REGISTRY_KEY_ATTRIBUTE)) {
      continue;
    }
    stampOneTermElement(termElement, instanceId);
  }
}

function stampOneTermElement(termElement: Element, instanceId: string): void {
  if (termElement.hasAttribute(REGISTRY_KEY_ATTRIBUTE)) {
    return;
  }

  const recordId = termElement.getAttribute(TERM_ID_ATTRIBUTE);
  if (!recordId) {
    return;
  }

  const key = registryKey(instanceId, recordId);
  const registeredRecord = recordRegistry.get(key);
  if (!registeredRecord) {
    return;
  }

  termElement.setAttribute(REGISTRY_KEY_ATTRIBUTE, key);
  termElement.setAttribute(WIDGET_ID_ATTRIBUTE, instanceId);
  termElement.setAttribute(TERM_KIND_ATTRIBUTE, registeredRecord.record.kind);
}

function registerRecords(
  instanceId: string,
  records: readonly WidgetTermRecord[],
  source: RegisteredTermRecord['source'],
  linkPolicy: RecordLinkPolicy,
): Set<string> {
  const registryKeys = new Set<string>();

  for (const record of records) {
    const key = registryKey(instanceId, record.id);
    recordRegistry.set(key, {
      record,
      safeHref: sanitizeRecordLink(record.href, source, linkPolicy),
      safeEmbedHref: sanitizeRecordLink(record.embedHref, source, linkPolicy),
      source,
    });
    registryKeys.add(key);
  }

  return registryKeys;
}

function replaceRegisteredRecords(
  instance: InternalWidgetInstance,
  wikiRecords: readonly TermRecord[],
  workshopRecords: WorkshopTermOverlay['records'],
  linkPolicy: RecordLinkPolicy,
): void {
  for (const key of instance.registryKeys) {
    recordRegistry.delete(key);
  }

  const nextKeys = registerRecords(instance.id, wikiRecords, 'wiki', linkPolicy);
  for (const key of registerRecords(instance.id, workshopRecords, 'workshop', linkPolicy)) {
    nextKeys.add(key);
  }
  instance.registryKeys = nextKeys;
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

function normalizeFrameReadyTimeoutMs(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_FRAME_READY_TIMEOUT_MS;
  }
  return Math.min(
    MAX_FRAME_READY_TIMEOUT_MS,
    Math.max(MIN_FRAME_READY_TIMEOUT_MS, Math.trunc(value)),
  );
}

function normalizeRoot(root: InstallOptions['root']): Document | DocumentFragment | Element {
  return root ?? document.body ?? document.documentElement;
}

function kindLabelForRecord(registeredRecord: RegisteredTermRecord): string {
  if (registeredRecord.source === 'workshop') {
    return registeredRecord.record.kind === 'character'
      ? termWidgetText("Workshop · Character")
      : termWidgetText("Workshop · Worldbook");
  }
  if (registeredRecord.record.kind === 'character') {
    return termWidgetText("Character");
  }

  const category = registeredRecord.record.category?.trim();
  return category || termWidgetText("Setting");
}

function applyHostThemeToWidgetSurfaces(theme: EmbedTheme): void {
  document.querySelectorAll<HTMLElement>(`${DAO_TERM_POPOVER_TAG_NAME}, ${MODAL_FRAME_TAG}`).forEach((element) => {
    element.setAttribute('data-theme', theme);
  });
}

function openTermPopover(termElement: HTMLElement): void {
  const registryKey = termElement.getAttribute(REGISTRY_KEY_ATTRIBUTE)
    ?? fallbackRegistryKeyForTerm(termElement);
  const registeredRecord = registryKey ? recordRegistry.get(registryKey) : undefined;
  if (!registryKey || !registeredRecord) {
    return;
  }

  const primaryRecord = termPopoverRecord(registeredRecord);
  const alternativeRecords = alternativeRecordsForTerm(termElement, registeredRecord).map(termPopoverRecord);
  const popover = mountTermPopover({
    anchor: termElement,
    actionLabel: termWidgetText("Explore lore"),
    locale: getHostLocale(termElement.ownerDocument),
    theme: hostThemeObserver.getTheme(),
    records: {
      primary: primaryRecord,
      alternatives: alternativeRecords,
    },
    onOpenRecord: (record, activePopover) => {
      openEmbedFromPopoverRecord(record, termElement, activePopover);
    },
    onChangeRecord: (record, activePopover) => {
      const trusted = resolveTrustedPopoverEmbed(record, activePopover);
      if (trusted) {
        warmEmbedFrameForRecord(activePopover, trusted);
      } else {
        clearWarmedEmbedFrame(activePopover.ownerDocument);
      }
    },
    onClose: (activePopover) => {
      clearWarmedEmbedFrame(activePopover.ownerDocument);
    },
  });
  popover.setAttribute(REGISTRY_KEY_ATTRIBUTE, registryKey);
  const widgetId = termElement.getAttribute(WIDGET_ID_ATTRIBUTE);
  if (widgetId) {
    popover.setAttribute(WIDGET_ID_ATTRIBUTE, widgetId);
  }
  const trustedPrimary = resolveTrustedPopoverEmbed(primaryRecord, popover);
  if (trustedPrimary) {
    warmEmbedFrameForRecord(popover, trustedPrimary);
  } else {
    // Remount may have left a prior term's warm frame if close teardown was skipped.
    clearWarmedEmbedFrame(popover.ownerDocument);
  }
}

/** The term's other registered candidates; the popover drops repeats. */
function alternativeRecordsForTerm(
  termElement: HTMLElement,
  primaryRecord: RegisteredTermRecord,
): RegisteredTermRecord[] {
  const instanceId = termElement.getAttribute(WIDGET_ID_ATTRIBUTE);
  if (!instanceId) return [];
  return readCandidateIds(termElement).flatMap((candidateId) => {
    const record = recordRegistry.get(registryKey(instanceId, candidateId));
    return record && record.record.id !== primaryRecord.record.id ? [record] : [];
  });
}

function termPopoverRecord(registeredRecord: RegisteredTermRecord): TermPopoverRecord {
  return {
    id: registeredRecord.record.id,
    kind: registeredRecord.record.kind,
    title: registeredRecord.record.title,
    // Never fall back to unsanitized record.href after failed sanitize.
    href: registeredRecord.safeHref ?? '',
    embedHref: registeredRecord.safeEmbedHref,
    summary: registeredRecord.record.summary,
    summaryKind: registeredRecord.source === 'workshop'
      ? 'attribution'
      : 'description',
    category: registeredRecord.record.category,
    badgeLabel: kindLabelForRecord(registeredRecord),
    actionAvailable: Boolean(registeredRecord.safeEmbedHref),
  };
}

/**
 * Re-resolve popover event records through the install registry and sealed
 * allowlist. Event-detail embed URLs are never used for navigation.
 */
function resolveTrustedPopoverEmbed(
  record: TermPopoverRecord,
  context: Element,
): TrustedEmbedTarget | undefined {
  const registered = lookupRegisteredRecord(record.id, context);
  if (!registered?.safeEmbedHref) {
    return undefined;
  }
  const embedHref = trustedEmbedSrc(registered.safeEmbedHref);
  if (!embedHref) {
    return undefined;
  }
  // Pass the cached host theme to the iframe through query parameters.
  // Prewarming and opening use the same trusted URL.
  return {
    embedHref: withEmbedThemeQuery(embedHref, hostThemeObserver.getTheme()),
    workshopEntry: registered.record.workshopEntry,
  };
}

function lookupRegisteredRecord(
  recordId: string,
  context: Element,
): RegisteredTermRecord | undefined {
  const widgetId = context.getAttribute(WIDGET_ID_ATTRIBUTE)
    ?? context.closest(`[${WIDGET_ID_ATTRIBUTE}]`)?.getAttribute(WIDGET_ID_ATTRIBUTE)
    ?? undefined;

  if (widgetId) {
    const byId = recordRegistry.get(registryKey(widgetId, recordId));
    if (byId) {
      return byId;
    }
  }

  const contextKey = context.getAttribute(REGISTRY_KEY_ATTRIBUTE);
  if (contextKey) {
    const fromContext = recordRegistry.get(contextKey);
    if (fromContext?.record.id === recordId) {
      return fromContext;
    }
  }

  // Unique global match only (multi-instance ambiguity → undefined).
  const matches = Array.from(recordRegistry.entries())
    .filter(([key]) => key.endsWith(`:${recordId}`))
    .map(([, value]) => value);
  return matches.length === 1 ? matches[0] : undefined;
}

function openEmbedFromPopoverRecord(record: TermPopoverRecord, anchor: HTMLElement, popover: HTMLElement): void {
  const trusted = resolveTrustedPopoverEmbed(record, popover);
  if (!trusted) {
    // The popover offered this page, so its record or trusted origin left with a newer entry index.
    console.warn('[daoyuan-term-widget] The term’s page is no longer available to open.');
    removeTermPopoverSurface(popover);
    return;
  }

  const doc = popover.ownerDocument;
  // Total take: always clears warm map; mismatch orphans are removed inside take.
  let frame = takeWarmedEmbedFrame(popover, trusted, anchor);
  if (!frame) {
    frame = createThemedModalFrame(doc);
    if (!frame.loadTrusted(trusted.embedHref, {
      returnFocus: anchor,
      ...frameOptionsFor(popover, trusted),
    })) {
      removeTermPopoverSurface(popover);
      return;
    }
    copyOwnershipAttributes(popover, frame);
    doc.body.append(frame);
  }

  // popover.remove skips close event — clear any residual warm ownership explicitly.
  removeTermPopoverSurface(popover);
}

function frameOptionsFor(context: Element, { workshopEntry }: TrustedEmbedTarget) {
  const widgetId = context.getAttribute(WIDGET_ID_ATTRIBUTE)
    ?? context.closest(`[${WIDGET_ID_ATTRIBUTE}]`)?.getAttribute(WIDGET_ID_ATTRIBUTE);
  const timers = widgetId ? instances.get(widgetId)?.timers : undefined;
  return { timers, workshopEntry };
}

function removeTransientElements(): void {
  removeMountedTermPopovers(document);
  clearWarmedEmbedFrame(document);
  document.querySelectorAll(MODAL_FRAME_TAG).forEach((element) => {
    removeModalFrameElement(element);
  });
}

function removeTransientElementsForInstance(instanceId: string): void {
  const warm = warmedEmbedFrames.get(document);
  if (warm?.getAttribute(WIDGET_ID_ATTRIBUTE) === instanceId) {
    clearWarmedEmbedFrame(document);
  }

  document.querySelectorAll(`${DAO_TERM_POPOVER_TAG_NAME}, ${MODAL_FRAME_TAG}`).forEach((element) => {
    if (element.getAttribute(WIDGET_ID_ATTRIBUTE) !== instanceId) {
      return;
    }
    if (element.tagName.toLowerCase() === MODAL_FRAME_TAG) {
      removeModalFrameElement(element);
      return;
    }
    removeTermPopoverSurface(element as HTMLElement);
  });
}

function removeTermPopoverSurfacesForInstance(instanceId: string): void {
  const warm = warmedEmbedFrames.get(document);
  if (warm?.getAttribute(WIDGET_ID_ATTRIBUTE) === instanceId) {
    clearWarmedEmbedFrame(document);
  }

  document.querySelectorAll(`${MODAL_FRAME_TAG}[data-frame-warming="true"]`).forEach((element) => {
    if (element.getAttribute(WIDGET_ID_ATTRIBUTE) === instanceId) {
      removeModalFrameElement(element);
    }
  });

  document.querySelectorAll(DAO_TERM_POPOVER_TAG_NAME).forEach((element) => {
    if (element.getAttribute(WIDGET_ID_ATTRIBUTE) === instanceId) {
      removeTermPopoverSurface(element as HTMLElement);
    }
  });
}

function defaultTermIndexUrl(indexVersion: string, origin: string, hasExplicitOrigin: boolean): string {
  if (hasExplicitOrigin) {
    return `${origin}/scripts/prod/latest/term-index/${indexVersion}.json`;
  }
  return termIndexUrlFor(import.meta.url, indexVersion);
}

function copyOwnershipAttributes(source: Element, target: Element): void {
  for (const attribute of [WIDGET_ID_ATTRIBUTE, REGISTRY_KEY_ATTRIBUTE]) {
    const value = source.getAttribute(attribute);
    if (value) {
      target.setAttribute(attribute, value);
    }
  }
}

function sealTrustedEmbedOrigins(origins: ReadonlySet<string>): void {
  // Admission decisions live in embed-origin-policy. This function only shares
  // the resolved seal across module re-evaluation, HMR, and custom elements.
  const liveState = getWidgetState();
  for (const origin of origins) {
    liveState.sealedTrustedEmbedOrigins.add(origin);
  }
}

function getSealedTrustedEmbedOrigins(): ReadonlySet<string> {
  return getWidgetState().sealedTrustedEmbedOrigins;
}

/** Fail-closed embed URL check against the sealed install allowlist. */
function trustedEmbedSrc(value: string | undefined | null): string | undefined {
  const sealed = getSealedTrustedEmbedOrigins();
  if (sealed.size === 0) {
    return undefined;
  }
  return sanitizeHttpUrl(value ?? undefined, { allowedOrigins: sealed });
}

/** Wiki links are rebased from the canonical origin onto the app origin first. */
function sanitizeRecordLink(
  value: string | undefined,
  source: RegisteredTermRecord['source'],
  { allowedOrigins, canonicalOrigin, appOrigin }: RecordLinkPolicy,
): string | undefined {
  return sanitizeHttpUrl(
    source === 'wiki' ? rebaseCanonicalRecordUrl(value, appOrigin, canonicalOrigin) : value,
    { allowedOrigins },
  );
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

  try {
    const url = new URL(trimmed);
    if (url.origin !== canonicalOrigin || url.origin === origin) {
      return trimmed;
    }

    return `${origin}${url.pathname}${url.search}${url.hash}`;
  } catch {
    return trimmed;
  }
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

function isEmbedCloseSurfaceRoute(path: string): boolean {
  return path === WIKI_EMBED_NOT_FOUND_PATH
    || path === WIKI_EMBED_ERROR_PATH
    || path === WORKSHOP_EMBED_NOT_FOUND_PATH
    || path === WORKSHOP_EMBED_ERROR_PATH;
}

function supportsWidgetRuntime(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  return listMissingEmbedCapabilities(
    readEmbedCapabilities(window),
    TERM_WIDGET_REQUIRED_CAPABILITIES,
  ).length === 0;
}

function resolveConfiguredDefaultVersion(): string {
  if (!configuredDefaultVersion) {
    throw new Error('DaoYuanTermWidget runtime is not configured.');
  }
  return configuredDefaultVersion;
}

function getWidgetState(): WidgetState {
  const existingState = window[STATE_KEY];
  if (existingState) {
    // Migrate older state shapes (pre-sealed-allowlist) in place.
    if (!existingState.sealedTrustedEmbedOrigins) {
      existingState.sealedTrustedEmbedOrigins = new Set();
    }
    if (!existingState.pendingInstalls) {
      existingState.pendingInstalls = new Set();
    }
    return existingState;
  }

  const nextState: WidgetState = {
    instances: new Map(),
    recordRegistry: new Map(),
    nextInstanceId: 0,
    sealedTrustedEmbedOrigins: new Set(),
    pendingInstalls: new Set(),
  };
  window[STATE_KEY] = nextState;
  return nextState;
}

defineElements();
window.DaoYuanTermWidget = { install, autoInstall, uninstall };
window[DEFAULT_OWNER_KEY] = { api: window.DaoYuanTermWidget, ownership: defaultOwnership, acquire: acquireDefaultOwner };

export {};
