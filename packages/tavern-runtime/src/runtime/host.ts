import { directoryUids } from '@daoyuan/card-data/bundles';
import { matchesDirectoryTitle, type WorkshopDirectory } from '@daoyuan/domain/tavern/directory-contract';
import { isHostRecord } from '../host-operations/values';
import { connectTavernFrame } from '../host-operations/tavern-frame';
import * as Data from 'effect/Data';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Result from 'effect/Result';

import { reportDefect } from '@daoyuan/effect-kit/defect';
import { createLifetime, type Lifetime, type TimerSlot } from '@daoyuan/effect-kit/lifetime';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { runnerTimers } from '@daoyuan/effect-kit/timers';

import { registerWorkshopSlashCommand, releaseWorkshopSlashCommand } from '../entrypoint/slash-command';
import { registerHostLifecycle } from './host-lifecycle';
import { createWorkshopTavernOwnerBridge } from '../entrypoint/owner-bridge';
import { tavernText } from '../messages';
import {
  isWorkshopTavernApplyPhaseDismissible,
  WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS,
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  isWorkshopTavernMutationTerminal,
  type WorkshopTavernMutationTerminal,
  WORKSHOP_TAVERN_STARTUP_TIMEOUT_MS,
  workshopTavernConnectionRequestCodec,
  workshopTavernStartupFailureCodec,
  type WorkshopTavernStartupFailureReason,
  workshopTavernFrameMessageCodec,
  workshopTavernImportSettledCodec,
  workshopTavernHostMessageCodec,
  WorkshopTavernUnsupportedPlanError,
  type WorkshopTavernHostMessage,
} from '@daoyuan/domain/tavern';
import {
  workshopTavernReportingMessageCodec,
} from '@daoyuan/domain/tavern/reporting';
import {
  withEmbedThemeQuery,
  type EmbedTheme,
} from '@daoyuan/embed/protocol/theme';
import {
  isRegionalDenialConfirmed, probeRegionalAvailability, recordRegionalAvailability,
} from '@daoyuan/embed/host/regional-availability';
import { decodeEmbedRegionUnavailableMessage } from '@daoyuan/embed/protocol/regional-denial';
import { createSillyTavernWorkshopAdapter } from '../adapters';
import { getHostLocale } from '@daoyuan/i18n/browser';
import { capturedContentStatus, projectWorkshopTavernRuntimeContent } from '../controller/inventory';
import {
  WorkshopTavernController,
  WorkshopTavernRuntimeEntitiesInvalidError,
  readWorkshopTavernRuntimeContent,
  type WorkshopDirectories,
  type WorkshopTavernArtifactVerifier,
  type WorkshopTavernCoreCardSource,
  type WorkshopTavernRuntimeContent,
} from '../controller';
import { createWorkshopCardOriginalsReader } from '@daoyuan/card-data/card-originals';
import { describeDirectoryInjection } from '@daoyuan/card-data/directory-injection/messages';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { createWorkshopTransportArtifactVerifier } from './artifact-verifier';
import { createPublishedWorkshopTavernCoreCardSource } from './core-card-source';
import {
  EMBED_FRAME_DIAGNOSTICS_STYLES,
  createEmbedFrameDiagnostics,
} from '@daoyuan/embed/host/frame-diagnostics';
import {
  getHostThemeObserver,
} from '@daoyuan/embed/protocol/host-theme';
import {
  listMissingEmbedCapabilities,
  readEmbedCapabilities,
  type EmbedCapabilities,
} from '@daoyuan/embed/host/capabilities';
import { WORKSHOP_TAVERN_REQUIRED_CAPABILITIES } from './browser-requirements';
import {
  resolveEmbedFrameCopy,
} from '@daoyuan/embed/host/frame-copy';
import {
  createExternalAuthHostBridge,
  type ExternalAuthHostBridge,
} from '@daoyuan/auth/external-auth-host';
import {
  IFRAME_LOCAL_NETWORK_PERMISSIONS,
} from '@daoyuan/embed/host/iframe-permissions';
import {
  WORKSHOP_TAVERN_BRIDGE_KEY,
  WORKSHOP_TAVERN_RUNTIME_KEY,
  DAOYUAN_WORKSHOP_PUBLIC_API_KEY,
  inspectDaoyuanWorkshopRuntime,
  normalizeWorkshopTavernRegistration,
  readWorkshopTavernGlobal,
  requireMatchingWorkshopRuntime,
  WorkshopRuntimeAdmissionError,
  type WorkshopRuntimeLifecycle,
  type DaoyuanWorkshopPublicApi,
  type DaoyuanWorkshopRuntime,
  type WorkshopTavernRuntimeRegistration,
} from './contracts';
import {
  createWorkshopContentRuntime,
  type WorkshopContentSnapshot,
  type WorkshopContentRuntime,
  type WorkshopCharacters,
} from './content';
import {
  connectCharacterPoolPreparation,
  CharacterPoolDegradedError,
  type CharacterPoolPreparation,
} from './character-pool-preparation';
import { createDegradationNotices, type DegradationNotices } from './degradation-notices';
import { notifyWorkshopEntryIndexStateChanged } from './entry-index-state';
import {
  DaoyuanWorkshopApiError,
} from './public-api';
import {
  copyWorkshopTavernFailureReport,
  formatWorkshopTavernFailureReport,
  presentWorkshopTavernFailure,
  workshopTavernFailureReporter,
  WorkshopTavernRuntimeError,
  type WorkshopTavernFailurePresentation,
  type WorkshopTavernFailureOperation,
} from './console-diagnostics';
import { isTransientHostReadFailure, readStatedFailureReason } from '../host-operations/errors';
import { readHostFailureReason } from '../host-operations/report';
import { createHostOperationScope, createRandomHexToken, type HostOperationScope } from '../host-operations/scope';
import { hostCall, thrownAsFailure, untilAborted } from '../shared/host-effect';
import {
  configureWorkshopTavernSentryReporter,
  removeWorkshopTavernSentryBridge,
  setWorkshopTavernReportingConsent,
} from './sentry-reporter';

const WORKSHOP_TAVERN_MODAL_ID = 'daoyuan-workshop-modal';
const WORKSHOP_TAVERN_STYLE_ID = 'daoyuan-workshop-host-styles';
const WORKSHOP_TAVERN_TERMINAL_RETRY_MS = 750;
const WORKSHOP_TAVERN_LEGACY_OFFER_RETRY_MS = 750;

/** A probe for regional availability that rejected; the probe is meant to settle every outcome itself. */
class RegionalProbeFailed extends Data.TaggedError('RegionalProbeFailed')<{ readonly cause: unknown }> {}

type ConnectionAttempt = {
  attemptId: string;
  channelId: string;
  sessionNonce: string;
  port: MessagePort;
  controller: WorkshopTavernController;
  stopCharacterChange: () => void;
  handshakeReceived: boolean;
  /** This attempt's port, its listeners, its character-change subscription and its re-offer. */
  transport: Lifetime;
  /** Shipped pages cannot request an offer; this attempt offers again until they answer. */
  reoffer: TimerSlot;
  /** The controller's lifetime; a terminal replay keeps it with a new transport. */
  owner: Lifetime;
};

type SessionDeadline = 'frame loading' | 'frame startup' | 'connection deadline';

type ActiveSession = {
  generation: number;
  iframe: HTMLIFrameElement;
  phase:
    | 'frame-loading'
    | 'offer-sent'
    | 'handshake-confirmed'
    | 'mutation-settling'
    | 'failed';
  attempt: ConnectionAttempt | null;
  /**
   * The accepted discovery request. A same-origin replacement keeps the frame
   * window and origin, so only its `documentId` tells a replacement document
   * from a repeat of the first; shipped pages send none.
   */
  connectionRequest: Readonly<{ documentId: string | null }> | null;
  /** A startup failure the frame reported before load, applied at load. */
  startupFailure: WorkshopTavernStartupFailureReason | null;
  externalAuthBridge: ExternalAuthHostBridge | undefined;
  recovery: SessionRecovery | null;
  /**
   * Everything the session holds: the iframe, its listeners, the connection
   * attempts and every timer. Disposing the session closes it.
   */
  lifetime: Lifetime;
  /** One slot per deadline stage; arming a stage clears the others. */
  deadlines: Readonly<Record<SessionDeadline, TimerSlot>>;
  /** Redelivers a mutation terminal until the frame acknowledges it. */
  terminalReplay: TimerSlot;
  /** Reports the connection's first failure; later failures are its consequences. */
  connection: HostOperationScope;
};

type SessionRecovery = Readonly<{
  message: string;
  reloadLabel: string;
}>;

type MutationLatch = Readonly<{
  session: ActiveSession;
  bridge: unknown;
  actionId: string;
  terminal: (() => WorkshopTavernMutationTerminal) | null;
  acknowledged: boolean;
  contentSeeded: boolean;
}>;

type DeferredBridge = Readonly<{ bridge: unknown }>;

type ContentRuntimeAttemptResult =
  | Readonly<{
      status: 'available';
      snapshot: WorkshopContentSnapshot;
      primary: string | null;
    }> & Pick<WorkshopTavernRuntimeContent, 'directories' | 'worldbookNames'>
  | Readonly<{ status: 'invalid' | 'read-failed'; error: unknown }>
  | Readonly<{ status: 'superseded' | 'api-stale' }>;

type ContentRuntimeAttempt = {
  /** Waits for the attempt's result; never fails. */
  readonly completion: Deferred.Deferred<ContentRuntimeAttemptResult>;
  /** Owns the attempt's reads; superseding the attempt ends it. */
  readonly operation: HostOperationScope;
  /** An attempt that reads content; an invalidation placeholder does not. */
  readonly reads: boolean;
  /** One comparison per pending read. Each Reread replaces the previous evidence. */
  pendingCapture?: ReturnType<typeof capturedContentStatus>;
};

type ModalElements = Readonly<{
  root: HTMLDivElement;
  dialog: HTMLDivElement;
  recovery: HTMLDivElement;
  closeButton: HTMLButtonElement;
  status: HTMLParagraphElement;
  failureDetails: HTMLDListElement;
  failureReference: HTMLElement;
  failureCode: HTMLElement;
  failureOperation: HTMLElement;
  failureContent: HTMLElement;
  failureCapabilities: HTMLElement;
  failureBrowser: HTMLElement;
  diagnostics: HTMLDivElement;
  frameSlot: HTMLDivElement;
  reloadButton: HTMLButtonElement;
  /** Shows the copy action for this report, or hides it when null. */
  setFailureReport(report: string | null): void;
  dispose(): void;
}>;

type HostState = {
  runner: EffectRunner;
  /** The runner's clock for the Effect-free host operations the controller runs. */
  timers: TimerPort;
  registration: WorkshopTavernRuntimeRegistration;
  artifactVerifier(): WorkshopTavernArtifactVerifier;
  /** The registered cards and their verified originals, kept across sessions of this runtime. */
  coreCardSource: WorkshopTavernCoreCardSource;
  generation: number;
  active: ActiveSession | null;
  modal: ModalElements | null;
  opener: HTMLElement | null;
  /** The lifetime of a session that still waits for the regional probe. */
  regionalProbe: Lifetime | null;
  dismissible: boolean;
  mutation: MutationLatch | null;
  bridge: unknown;
  deferredBridge: DeferredBridge | null;
  /** The runtime's own listeners and observers; uninstall closes it. */
  listeners: Lifetime;
  lifecycleListening: boolean;
  theme: EmbedTheme;
  themeObserved: boolean;
  contentRuntime: WorkshopContentRuntime;
  notices: DegradationNotices;
  runtime: DaoyuanWorkshopRuntime | null;
  publicApi: DaoyuanWorkshopPublicApi;
  contentRuntimeAttempt: ContentRuntimeAttempt;
  entryIndexStateKey: string | null;
  contentRefreshPending: boolean;
  contentWorldbookNames: ReadonlySet<string> | null;
  bindingKey: string | null | undefined;
  stopCharacterRefresh: (() => void) | null;
  characterPoolPreparation: CharacterPoolPreparation | null;
  disposed: boolean;
};

type WorkshopTavernLifecycleBridge = Readonly<{
  onChatChanged(listener: () => void): Readonly<{ stop(): void }>;
  readCurrentBindingIdentity?(): WorkshopTavernRuntimeContent['binding'] | null;
  onBindingCandidatesChanged?(listener: () => void): Readonly<{ stop(): void }>;
  // Older bootstraps can still register their chat-only lifecycle bridge.
  onWorldInfoEntriesLoaded?(listener: (lore: unknown) => void | Promise<void>): Readonly<{ stop(): void }>;
  onWorldbookChanged?(listener: (name: unknown) => void): Readonly<{ stop(): void }>;
}>;

function lifecycleBridge(value: unknown): WorkshopTavernLifecycleBridge {
  if (
    typeof value !== 'object'
    || value === null
    || typeof (value as { onChatChanged?: unknown }).onChatChanged !== 'function'
  ) {
    throw new TypeError('Workshop Tavern lifecycle bridge is incompatible');
  }
  return value as WorkshopTavernLifecycleBridge;
}

function randomToken(prefix: string): string {
  return `${prefix}_${createRandomHexToken(18)}`;
}

function ensureStyles(document: Document): void {
  if (document.getElementById(WORKSHOP_TAVERN_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = WORKSHOP_TAVERN_STYLE_ID;
  style.textContent = `
    .daoyuan-workshop-host-modal[data-theme='light'] {
      color-scheme: light;
    }
    .daoyuan-workshop-host-modal[data-theme='dark'] {
      color-scheme: dark;
    }
    .daoyuan-workshop-host-modal {
      box-sizing: border-box;
      position: fixed;
      --daoyuan-workshop-inset-top: var(--tt-inset-top, env(safe-area-inset-top, 0px));
      --daoyuan-workshop-inset-bottom: var(--tt-viewport-bottom-inset, var(--tt-inset-bottom, env(safe-area-inset-bottom, 0px)));
      top: var(--daoyuan-workshop-inset-top);
      right: var(--tt-inset-right, env(safe-area-inset-right, 0px));
      bottom: var(--daoyuan-workshop-inset-bottom);
      left: var(--tt-inset-left, env(safe-area-inset-left, 0px));
      /* Tavern's transformed html can have zero height around its fixed body. */
      height: max(0px, calc(100dvh - var(--daoyuan-workshop-inset-top) - var(--daoyuan-workshop-inset-bottom)));
      z-index: 2147483001;
      display: grid;
      /* The host may inset this surface for safe areas or the keyboard. */
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
      place-items: center;
      /* Preferred dialog height supplies vertical breathing room when it fits. */
      padding: 0 clamp(0.5rem, 2vw, 1.5rem);
      background: rgb(0 0 0 / 56%);
    }
    .daoyuan-workshop-host-modal[hidden] { display: none; }
    .daoyuan-workshop-host-dialog {
      box-sizing: border-box;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
      width: min(96vw, 90rem);
      height: min(94dvh, 70rem);
      max-width: 100%;
      max-height: 100%;
      overflow: hidden;
      border: 0.0625rem solid color-mix(in srgb, currentColor 20%, transparent);
      border-radius: clamp(0.75rem, 2vw, 1.25rem);
      color: CanvasText;
      background: Canvas;
      box-shadow: 0 1rem 4rem rgb(0 0 0 / 35%);
    }
    .daoyuan-workshop-host-recovery {
      box-sizing: border-box;
      display: grid;
      place-self: center;
      width: min(calc(100% - 2rem), 36rem);
      max-height: calc(100% - 2rem);
      overflow: auto;
      gap: 1rem;
      padding: clamp(1rem, 4vw, 1.5rem);
      border: 0.0625rem solid color-mix(in srgb, currentColor 18%, transparent);
      border-radius: 0.875rem;
      background: Canvas;
      box-shadow: 0 0.75rem 2.5rem rgb(0 0 0 / 18%);
    }
    .daoyuan-workshop-host-recovery[hidden] { display: none; }
    .daoyuan-workshop-host-status {
      margin: 0;
      text-align: center;
      font: 0.9375rem/1.5 system-ui;
    }
    /* The empty live region stays in the accessibility tree but out of the grid. */
    .daoyuan-workshop-host-copy-status:empty {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .daoyuan-workshop-host-failure-details {
      display: grid;
      gap: 0.75rem;
      margin: 0;
    }
    .daoyuan-workshop-host-failure-details[hidden],
    .daoyuan-workshop-host-diagnostics[hidden] { display: none; }
    .daoyuan-workshop-host-failure-field {
      display: grid;
      gap: 0.25rem;
    }
    .daoyuan-workshop-host-failure-label {
      font: 600 0.8125rem/1.4 system-ui;
      opacity: 0.72;
    }
    .daoyuan-workshop-host-failure-value {
      margin: 0;
      overflow-wrap: anywhere;
      user-select: text;
      white-space: pre-wrap;
      font: 0.8125rem/1.5 ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    .daoyuan-workshop-host-diagnostics {
      display: grid;
      justify-items: center;
    }
    ${EMBED_FRAME_DIAGNOSTICS_STYLES}
    .daoyuan-workshop-host-recovery-actions {
      display: flex;
      justify-content: center;
      gap: 0.5rem;
    }
    .daoyuan-workshop-host-control {
      min-height: 2.25rem;
      padding: 0.375rem 0.75rem;
      border: 0.0625rem solid color-mix(in srgb, currentColor 24%, transparent);
      border-radius: 0.5rem;
      color: inherit;
      background: transparent;
      cursor: pointer;
      font: inherit;
    }
    .daoyuan-workshop-host-control:disabled { cursor: not-allowed; opacity: 0.5; }
    .daoyuan-workshop-host-frame-slot {
      width: 100%;
      min-height: 0;
    }
    .daoyuan-workshop-host-frame-slot[hidden],
    .daoyuan-workshop-host-frame[hidden] { display: none; }
    .daoyuan-workshop-host-frame {
      display: block;
      width: 100%;
      height: 100%;
      border: 0;
      background: Canvas;
    }
    @media (max-width: 42rem) {
      .daoyuan-workshop-host-modal { padding: 0; }
      .daoyuan-workshop-host-dialog {
        width: 100%;
        height: 100%;
        border: 0;
        border-radius: 0;
      }
    }
  `;
  document.head.append(style);
}

function createModal(document: Document, state: HostState): ModalElements {
  const root = document.createElement('div');
  root.id = WORKSHOP_TAVERN_MODAL_ID;
  root.className = 'daoyuan-workshop-host-modal';
  root.setAttribute('data-tt-mobile-surface', 'fullscreen-window');
  root.dataset.theme = state.theme;
  root.hidden = true;
  // The modal's document and viewport listeners live until it is disposed.
  const lifetime = createLifetime(state.runner);

  const viewport = document.defaultView?.visualViewport;
  const updateVisibleHeight = (): void => {
    if (!viewport) return;
    // iOS can shrink only the parent's visual viewport for the keyboard; the
    // cross-origin iframe keeps its layout height. Preserve native insets while
    // capping its bottom at the visible edge (offsetTop is layout-relative).
    root.style.setProperty(
      'max-height',
      `max(0px, calc(${viewport.offsetTop + viewport.height}px - var(--daoyuan-workshop-inset-top)))`,
      // Tauri's fullscreen-window ABI resets max-height with !important.
      'important',
    );
  };
  updateVisibleHeight();
  if (viewport) {
    lifetime.listen(viewport, 'resize', updateVisibleHeight);
    lifetime.listen(viewport, 'scroll', updateVisibleHeight);
  }

  const dialog = document.createElement('div');
  dialog.className = 'daoyuan-workshop-host-dialog';
  dialog.role = 'dialog';
  dialog.ariaModal = 'true';
  dialog.setAttribute('aria-label', tavernText("DaoYuan Workshop"));

  const recovery = document.createElement('div');
  recovery.className = 'daoyuan-workshop-host-recovery';
  const status = document.createElement('p');
  status.className = 'daoyuan-workshop-host-status';
  status.role = 'status';
  status.setAttribute('aria-live', 'polite');
  status.textContent = tavernText("Connecting to the local controller");

  const failureDetails = document.createElement('dl');
  failureDetails.className = 'daoyuan-workshop-host-failure-details';
  failureDetails.hidden = true;
  const createFailureField = (label: string) => {
    const field = document.createElement('div');
    field.className = 'daoyuan-workshop-host-failure-field';
    const term = document.createElement('dt');
    term.className = 'daoyuan-workshop-host-failure-label';
    term.textContent = label;
    const value = document.createElement('dd');
    value.className = 'daoyuan-workshop-host-failure-value';
    field.append(term, value);
    failureDetails.append(field);
    return value;
  };
  const failureReference = createFailureField(tavernText("Failure ID"));
  const failureCode = createFailureField(tavernText("Error code"));
  const failureOperation = createFailureField(tavernText("Failed stage"));
  const failureContent = createFailureField(tavernText("Error details"));
  const failureCapabilities = createFailureField(tavernText("Runtime capabilities"));
  const failureBrowser = createFailureField(tavernText("Browser"));

  const diagnostics = document.createElement('div');
  diagnostics.className = 'daoyuan-workshop-host-diagnostics';
  diagnostics.hidden = true;

  const actions = document.createElement('div');
  actions.className = 'daoyuan-workshop-host-recovery-actions';
  let failureReport: string | null = null;
  // A polite live region beside the one status the recovery view announces.
  // It is always rendered so screen readers track it before its first message.
  const copyStatus = document.createElement('p');
  copyStatus.className = 'daoyuan-workshop-host-status daoyuan-workshop-host-copy-status';
  copyStatus.setAttribute('aria-live', 'polite');
  const copyButton = document.createElement('button');
  copyButton.type = 'button';
  copyButton.className = 'daoyuan-workshop-host-control';
  copyButton.textContent = tavernText("Copy details");
  copyButton.hidden = true;
  copyButton.addEventListener('click', () => {
    const report = failureReport;
    if (report === null) return;
    const view = document.defaultView ?? window;
    // The copy settles every outcome itself; it never fails.
    fork(hostCall(() => copyWorkshopTavernFailureReport(view, report)).pipe(Effect.map((copied) => {
      if (failureReport !== report) return;
      // Clearing first and writing on the next frame makes a repeated message
      // a change the live region announces.
      copyStatus.textContent = '';
      view.requestAnimationFrame(() => {
        if (failureReport !== report) return;
        copyStatus.textContent = copied
          ? tavernText("Details copied.")
          // Tavern pages can deny the clipboard; the shown details stay selectable.
          : tavernText("Copying is unavailable. Select the text to copy it.");
      });
      if (!copied) document.getSelection()?.selectAllChildren(failureDetails);
    })), { runner: state.runner });
  });
  const reloadButton = document.createElement('button');
  reloadButton.type = 'button';
  reloadButton.className = 'daoyuan-workshop-host-control';
  reloadButton.textContent = tavernText("Reload");
  reloadButton.hidden = true;
  reloadButton.addEventListener('click', () => startSession(state, true));
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'daoyuan-workshop-host-control';
  closeButton.textContent = tavernText("Close");
  closeButton.addEventListener('click', () => closeModal(state));
  actions.append(copyButton, reloadButton, closeButton);
  recovery.append(status, failureDetails, copyStatus, diagnostics, actions);

  const frameSlot = document.createElement('div');
  frameSlot.className = 'daoyuan-workshop-host-frame-slot';
  frameSlot.hidden = true;
  dialog.append(recovery, frameSlot);
  root.append(dialog);
  document.body.append(root);

  root.addEventListener('click', (event) => {
    if (event.target === root) closeModal(state);
  });
  lifetime.listen<KeyboardEvent>(document, 'keydown', (event) => {
    if (event.key === 'Escape' && !root.hidden) closeModal(state);
  });
  return {
    root,
    dialog,
    recovery,
    closeButton,
    status,
    failureDetails,
    failureReference,
    failureCode,
    failureOperation,
    failureContent,
    failureCapabilities,
    failureBrowser,
    diagnostics,
    frameSlot,
    reloadButton,
    setFailureReport: (report) => {
      failureReport = report;
      copyButton.hidden = report === null;
      copyStatus.textContent = '';
    },
    dispose: () => { lifetime.close(); },
  };
}

function isolateFrame(iframe: HTMLIFrameElement): void {
  iframe.hidden = true;
  iframe.setAttribute('inert', '');
  iframe.tabIndex = -1;
}

function showRecovery(
  modal: ModalElements,
  message: string,
  reloadLabel?: string,
): void {
  modal.status.textContent = message;
  modal.status.hidden = false;
  modal.failureDetails.hidden = true;
  modal.setFailureReport(null);
  modal.diagnostics.replaceChildren();
  modal.diagnostics.hidden = true;
  modal.recovery.hidden = false;
  modal.frameSlot.hidden = true;
  if (reloadLabel) {
    modal.reloadButton.textContent = reloadLabel;
    modal.reloadButton.hidden = false;
    if (!modal.root.hidden && !modal.reloadButton.disabled) {
      modal.reloadButton.focus({ preventScroll: true });
    }
  } else {
    modal.reloadButton.hidden = true;
  }
}

function describeWorkshopBrowserCapabilities(capabilities: EmbedCapabilities): string {
  const missing = listMissingEmbedCapabilities(capabilities, WORKSHOP_TAVERN_REQUIRED_CAPABILITIES);
  return missing.length === 0 ? tavernText("All available") : tavernText("Missing {capabilities}", { capabilities: missing.join(', ') });
}

/** Only a page that never finished loading points at the network. */
function connectionFailureText({ code, reason }: WorkshopTavernFailurePresentation): string {
  if (code !== 'frame-startup-failed') return tavernText("The local controller connection failed. Please reload.");
  return reason === 'bridge-activation-failed'
    ? tavernText("Workshop loaded but could not start its Tavern connection. Please reload.")
    : tavernText("Workshop did not finish loading. Check your connection, then reload.");
}

function showConnectionFailure(
  modal: ModalElements,
  failure: WorkshopTavernFailurePresentation,
  releaseId: string,
): void {
  showRecovery(
    modal,
    connectionFailureText(failure),
    tavernText("Reload"),
  );
  const capabilities = describeWorkshopBrowserCapabilities(
    readEmbedCapabilities(document.defaultView ?? undefined),
  );
  const browser = document.defaultView?.navigator?.userAgent ?? tavernText("Unknown");
  modal.failureReference.textContent = failure.failureId;
  modal.failureCode.textContent = failure.code;
  modal.failureOperation.textContent = failure.operation;
  modal.failureContent.textContent = failure.details;
  modal.failureCapabilities.textContent = capabilities;
  modal.failureBrowser.textContent = browser;
  modal.failureDetails.hidden = false;
  modal.setFailureReport(formatWorkshopTavernFailureReport(failure, releaseId, {
    'Runtime capabilities': capabilities,
    Browser: browser,
  }));
  modal.diagnostics.append(createEmbedFrameDiagnostics(
    document,
    resolveEmbedFrameCopy(document.documentElement.lang),
  ));
  modal.diagnostics.hidden = false;
}

function revealFrame(
  modal: ModalElements,
  iframe: HTMLIFrameElement,
): void {
  modal.diagnostics.replaceChildren();
  modal.recovery.hidden = true;
  modal.status.hidden = true;
  modal.frameSlot.hidden = false;
  iframe.hidden = false;
  iframe.removeAttribute('inert');
  iframe.removeAttribute('tabindex');
  iframe.focus({ preventScroll: true });
}

function stopAttemptCharacterChange(attempt: ConnectionAttempt | null): void {
  if (!attempt) return;
  try {
    attempt.stopCharacterChange();
  } catch (error) {
    // Cleanup continues; a bridge that cannot unsubscribe may keep calling a closed attempt.
    failHostOperation('lifecycle unsubscription', error);
  }
  attempt.stopCharacterChange = () => undefined;
}

/**
 * Opens an attempt's transport in `owner`: its port closes, its character
 * subscription stops and its re-offer is interrupted when the transport closes.
 */
function openAttemptTransport(
  session: ActiveSession,
  port: MessagePort,
): Readonly<{ transport: Lifetime; reoffer: TimerSlot }> {
  const transport = session.lifetime.child();
  transport.defer(() => {
    try {
      port.close();
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Closing a port whose peer was transferred or already closed is the expected end of a transport, not a failure.
    } catch {
      // The transferred peer may already have invalidated this channel.
    }
  });
  return { transport, reoffer: transport.slot() };
}

function closeAttemptTransport(attempt: ConnectionAttempt | null): void {
  if (!attempt) return;
  stopAttemptCharacterChange(attempt);
  attempt.transport.close();
}

function disposeAttempt(attempt: ConnectionAttempt | null): void {
  if (!attempt) return;
  closeAttemptTransport(attempt);
  attempt.owner.close();
}

function disposeExternalAuthBridge(session: ActiveSession): void {
  session.externalAuthBridge?.dispose();
  session.externalAuthBridge = undefined;
}

function clearSessionDeadlines(session: ActiveSession): void {
  for (const deadline of Object.values(session.deadlines)) deadline.clear();
}

/** Closing the session's lifetime interrupts its timers and releases its frame and transports. */
function disposeSession(session: ActiveSession): void {
  setWorkshopTavernReportingConsent(false);
  session.connection.end('disposed');
  disposeExternalAuthBridge(session);
  disposeAttempt(session.attempt);
  session.attempt = null;
  session.lifetime.close();
}

function terminateSession(state: HostState, reason: 'closed' | 'reloaded'): void {
  if (state.mutation !== null) return;
  if (!state.active && !state.regionalProbe) return;
  // Closing a probing session's lifetime aborts its probe.
  state.regionalProbe?.close();
  state.regionalProbe = null;
  if (state.active) disposeSession(state.active);
  state.active = null;
  if (reason === 'reloaded' && state.modal) {
    showRecovery(
      state.modal,
      tavernText("The controller reloaded. Reload this session to continue."),
      tavernText("Reload"),
    );
  }
}

function closeModal(state: HostState): void {
  if (!state.modal || !state.dismissible) return;
  if (state.active?.recovery === null) state.active.attempt?.controller.onModalDismissed();
  // An acknowledged failure may be hidden while its host call still settles.
  // Keep that session and writer alive; reopening cannot start a second one.
  if (state.mutation === null) terminateSession(state, 'closed');
  state.modal.diagnostics.replaceChildren();
  state.modal.root.hidden = true;
  state.opener?.focus();
  state.opener = null;
}

function openModal(state: HostState): void {
  state.modal ??= createModal(document, state);
  state.modal.root.hidden = false;
  if (state.active?.phase === 'handshake-confirmed' && !state.active.recovery) {
    state.active.iframe.focus();
    return;
  }
  state.modal.closeButton.focus();
  if (state.regionalProbe || (state.active && !state.active.recovery)) return;
  startSession(state);
}

function postModalState(state: HostState): void {
  const session = state.active;
  const attempt = session?.attempt;
  const frameWindow = session?.iframe.contentWindow;
  if (
    !session
    || !attempt
    || session.phase !== 'handshake-confirmed'
    || frameWindow === null
    || frameWindow === undefined
  ) {
    return;
  }
  try {
    frameWindow.postMessage(
      workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId: attempt.channelId,
        sessionNonce: attempt.sessionNonce,
        type: 'modal-state',
        actionId: attempt.attemptId,
        dismissible: state.dismissible,
      }),
      state.registration.workshopOrigin,
    );
  } catch (error) {
    failConnection(state, session, 'modal state delivery', error);
  }
}

function postTheme(state: HostState): void {
  const session = state.active;
  const attempt = session?.attempt;
  if (!session || !attempt || session.phase !== 'handshake-confirmed') return;
  try {
    attempt.port.postMessage(workshopTavernHostMessageCodec.encode({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId: attempt.channelId,
      sessionNonce: attempt.sessionNonce,
      type: 'theme',
      actionId: attempt.attemptId,
      theme: state.theme,
    }));
  } catch (error) {
    failConnection(state, session, 'theme delivery', error);
  }
}

function applyHostTheme(state: HostState, theme: EmbedTheme): void {
  state.theme = theme;
  state.modal?.root.setAttribute('data-theme', theme);
  state.active?.iframe.setAttribute('data-theme', theme);
  postTheme(state);
}

function updateDismissibilityControls(
  state: HostState,
  dismissible: boolean,
): void {
  state.dismissible = dismissible;
  if (!state.modal) return;
  state.modal.closeButton.disabled = !dismissible;
  state.modal.reloadButton.disabled = !dismissible || state.mutation !== null;
}

function setDismissible(state: HostState, dismissible: boolean): void {
  updateDismissibilityControls(
    state,
    dismissible && (state.mutation === null || state.mutation.acknowledged),
  );
  postModalState(state);
}

function receiveLifecycleMessage(
  state: HostState,
  event: MessageEvent<unknown>,
): void {
  const session = state.active;
  if (
    !session
    || state.disposed
    || session.generation !== state.generation
    || session.recovery !== null
    || event.source !== session.iframe.contentWindow
    || event.origin !== state.registration.workshopOrigin
  ) {
    return;
  }
  if ((session.phase === 'frame-loading' || session.phase === 'offer-sent')
    && decodeEmbedRegionUnavailableMessage(event.data)?.route === 'workshop-configurations') {
    recordRegionalAvailability(window, state.registration.workshopOrigin, 'restricted');
    terminateSession(state, 'closed');
    if (state.modal) showRegionalRestriction(state.modal);
    return;
  }
  const requested = workshopTavernConnectionRequestCodec.safeDecode(event.data);
  if (requested.success) {
    const documentId = requested.data.data.documentId ?? null;
    const accepted = session.connectionRequest;
    if (
      event.ports.length !== 0
      || state.mutation !== null
      || session.attempt?.handshakeReceived
      || (session.phase !== 'frame-loading' && session.phase !== 'offer-sent')
      // Repeats keep their document's offer. Only a request naming another
      // document, sent after its predecessor was replaced, needs a new one.
      || (accepted !== null && (documentId === null || documentId === accepted.documentId))
    ) return;
    session.connectionRequest = Object.freeze({ documentId });
    // A page whose startup failed never requests afterwards: this one is newer.
    session.startupFailure = null;
    // A listener may start before load. The initial document's load still owns
    // navigation completion; a request can only accelerate an already loaded frame.
    if (session.phase === 'offer-sent') startConnectionAttempt(state, session);
    return;
  }
  const startupFailure = workshopTavernStartupFailureCodec.safeDecode(event.data);
  if (startupFailure.success) {
    if (
      event.ports.length !== 0
      || state.mutation !== null
      || session.attempt?.handshakeReceived
      || (session.phase !== 'frame-loading' && session.phase !== 'offer-sent')
    ) return;
    const { reason } = startupFailure.data.data;
    // Like a request, a report before load may come from a document that is
    // still replaced; load applies it unless a newer document requests first.
    if (session.phase === 'frame-loading') session.startupFailure = reason;
    else failFrameStartup(state, session, reason);
    return;
  }
  const attempt = session.attempt;
  if (!attempt || session.phase !== 'handshake-confirmed') return;
  const reporting = workshopTavernReportingMessageCodec.safeDecode(event.data);
  if (reporting.success) {
    const message = reporting.data.data;
    if (
      message.connectionActionId === attempt.attemptId
      && message.channelId === attempt.channelId
      && message.sessionNonce === attempt.sessionNonce
    ) {
      setWorkshopTavernReportingConsent(message.enabled);
    }
    return;
  }
  const decoded = workshopTavernFrameMessageCodec.safeDecode(event.data);
  if (!decoded.success || decoded.data.data.type !== 'dismiss-modal') return;
  const message = decoded.data.data;
  if (
    message.actionId !== attempt.attemptId
    || message.channelId !== attempt.channelId
    || message.sessionNonce !== attempt.sessionNonce
  ) {
    return;
  }
  closeModal(state);
}

function ensureLifecycleListener(state: HostState): void {
  if (state.lifecycleListening) return;
  state.lifecycleListening = true;
  state.listeners.listen<MessageEvent<unknown>>(window, 'message', (event) => {
    receiveLifecycleMessage(state, event);
  });
}

type ApplyStateUpdate = 'none' | 'mutation-terminal';

/** Only a Regex refresh takes ownership of the optional, per-apply port. */
function importCompletion(port: MessagePort) {
  let claimed = false;
  return {
    claim(signal: AbortSignal): Effect.Effect<void> {
      claimed = true;
      let finish: () => void;
      return Effect.callback<void>((resume) => {
        finish = () => resume(Effect.void);
        if (signal.aborted) return finish();
        signal.addEventListener('abort', finish, { once: true });
        port.onmessage = (notice: MessageEvent<unknown>) => {
          if (workshopTavernImportSettledCodec.safeDecode(notice.data).success) finish();
        };
      }).pipe(
        // A vanished frame must not leave a detached listener alive indefinitely.
        Effect.timeoutOrElse({ duration: '30 seconds', orElse: () => Effect.void }),
        Effect.ensuring(Effect.sync(() => {
          signal.removeEventListener('abort', finish);
          port.close();
        })),
      );
    },
    closeUnused() { if (!claimed) port.close(); },
  };
}

function preserveApplyTerminal(message: WorkshopTavernMutationTerminal, controller: WorkshopTavernController): () => WorkshopTavernMutationTerminal {
  if (message.type !== 'result') return () => message;
  const encodeSnapshot = controller.resultWriter(message.actionId);
  const { snapshotBytes: _bytes, ...metadata } = message;
  return () => ({ ...metadata, snapshotBytes: encodeSnapshot() });
}

function enterSessionRecovery(
  state: HostState,
  session: ActiveSession,
  recovery: SessionRecovery,
): void {
  setWorkshopTavernReportingConsent(false);
  session.recovery = recovery;
  stopAttemptCharacterChange(session.attempt);
  disposeExternalAuthBridge(session);
  isolateFrame(session.iframe);
  setDismissible(state, true);
  if (state.modal) {
    showRecovery(state.modal, recovery.message, recovery.reloadLabel);
  }
}

function createContentRuntimeAttempt(reads = false): ContentRuntimeAttempt {
  return {
    completion: Deferred.makeUnsafe<ContentRuntimeAttemptResult>(),
    operation: createHostOperationScope({
      operation: 'content runtime refresh',
      reporter: workshopTavernFailureReporter,
    }),
    reads,
  };
}

function entryIndexStateKey(result: ContentRuntimeAttemptResult): string | null {
  if (result.status === 'available') {
    return `available:${result.snapshot.entries.data.revision}`;
  }
  if (
    result.status === 'invalid'
    || result.status === 'read-failed'
    || result.status === 'api-stale'
  ) {
    return result.status;
  }
  return null;
}

function settleContentRuntimeAttempt(
  state: HostState,
  attempt: ContentRuntimeAttempt,
  result: ContentRuntimeAttemptResult,
): void {
  if (!Deferred.doneUnsafe(attempt.completion, Effect.succeed(result))) return;
  if (attempt !== state.contentRuntimeAttempt) return;
  const nextKey = entryIndexStateKey(result);
  if (nextKey === null || nextKey === state.entryIndexStateKey) return;
  state.entryIndexStateKey = nextKey;
  notifyWorkshopEntryIndexStateChanged();
}

function beginContentRuntimeAttempt(state: HostState, reads = false): ContentRuntimeAttempt {
  const previous = state.contentRuntimeAttempt;
  const attempt = createContentRuntimeAttempt(reads);
  state.contentRuntimeAttempt = attempt;
  state.contentRuntime.clear();
  // A superseded read must not keep its HTTP requests alive beside the new one.
  previous.operation.end('superseded');
  settleContentRuntimeAttempt(state, previous, { status: 'superseded' });
  return attempt;
}

/** The attempt whose read is still running, which a refresh for the same target joins. */
function runningContentRead(state: HostState): ContentRuntimeAttempt | null {
  const attempt = state.contentRuntimeAttempt;
  return attempt.reads && !Deferred.isDoneUnsafe(attempt.completion) && !attempt.operation.ended ? attempt : null;
}

function stopContentRuntimeRefresh(state: HostState): void {
  try {
    state.stopCharacterRefresh?.();
  } catch (error) {
    // Publishing must still fail closed if a stale bridge cannot unsubscribe.
    failHostOperation('content runtime lifecycle unsubscription', error);
  }
  state.stopCharacterRefresh = null;
  state.characterPoolPreparation?.stop();
  state.characterPoolPreparation = null;
}

function clearContentRuntimeSnapshot(state: HostState): void {
  stopContentRuntimeRefresh(state);
  beginContentRuntimeAttempt(state);
}

function invalidateContentRuntimeSnapshot(state: HostState): void {
  beginContentRuntimeAttempt(state);
}

function bindingKey(binding: WorkshopTavernRuntimeContent['binding'] | null | undefined): string | null | undefined {
  return binding && JSON.stringify([binding.characterId, binding.primary, binding.additional]);
}

/** Starts a refresh, or leaves it to the release of a running mutation. */
function requestContentRefresh(state: HostState, target: ContentRefreshTarget): void {
  const mutation = state.mutation;
  if (mutation === null) {
    refreshContentRuntimeInBackground(state, target);
    return;
  }
  // A template lookup must never invalidate the verified result of an apply.
  if (target === 'directory' || state.contentRefreshPending) return;
  state.contentRefreshPending = true;
  if ((mutation.terminal !== null || mutation.contentSeeded) && state.deferredBridge === null) {
    invalidateContentRuntimeSnapshot(state);
  }
}

/** Reading the books can repair a content failure, never a broken subscription or a defect. */
function canRecheckContent(attempt: ContentRuntimeAttempt, result: ContentRuntimeAttemptResult): boolean {
  switch (result.status) {
    case 'available': return true;
    case 'read-failed': return attempt.reads && readStatedFailureReason(result.error) !== null;
    case 'invalid': return result.error instanceof WorkshopTavernRuntimeEntitiesInvalidError;
    default: return false;
  }
}

/** Compare the latest snapshot after this read settles. A newer attempt reads for itself. */
const restoreCapturedContent = Effect.fn('tavern.runtime.restore-captured-content')(function* (
  state: HostState,
  attempt: ContentRuntimeAttempt,
): Effect.fn.Return<void> {
  const result = yield* Deferred.await(attempt.completion);
  const captured = attempt.pendingCapture!;
  attempt.pendingCapture = undefined;
  if (attempt !== state.contentRuntimeAttempt || !canRecheckContent(attempt, result)) return;
  if (result.status === 'invalid' && !captured.passesChecks) return;
  // Isolation and diagnostics can change even when both templates still fall back.
  if (result.status === 'available'
    && captured.worldbookNames.every(name => result.worldbookNames.includes(name))
    && (!captured.passesChecks || Equal.equals(captured.directories, result.directories))) return;
  requestContentRefresh(state, 'same');
});

function activateBridge(state: HostState, bridge: unknown): void {
  stopContentRuntimeRefresh(state);
  state.contentRefreshPending = false;
  state.contentWorldbookNames = null;
  state.bridge = bridge;
  state.generation += 1;
  try {
    const lifecycle = lifecycleBridge(bridge);
    const bindingIdentity = () => {
      try {
        return bindingKey(lifecycle.readCurrentBindingIdentity?.());
      } catch {
        // A failed identity probe must allow a fresh capture to report the host error.
        return undefined;
      }
    };
    state.bindingKey = bindingIdentity();
    const followBinding = (next: HostState['bindingKey']) => {
      // Another character's unfiltered directories are another outage, even for the same reason.
      if (next !== state.bindingKey) state.notices.changed(unfilteredDirectoriesTopic, null);
      state.bindingKey = next;
      state.contentWorldbookNames = null;
      requestContentRefresh(state, 'changed');
    };
    const subscriptions = [lifecycle.onChatChanged(() => { followBinding(bindingIdentity()); })];
    state.stopCharacterRefresh = () => subscriptions.forEach((subscription) => subscription.stop());
    if (lifecycle.onBindingCandidatesChanged && lifecycle.readCurrentBindingIdentity) {
      subscriptions.push(lifecycle.onBindingCandidatesChanged(() => {
        const next = bindingIdentity();
        if (next === undefined || next !== state.bindingKey) followBinding(next);
      }));
    }
    if (lifecycle.onWorldInfoEntriesLoaded) {
      subscriptions.push(lifecycle.onWorldInfoEntriesLoaded((lore) => {
        const candidates = directoryScanRows(lore);
        if (!candidates.length) return;
        return runPromise(Effect.map(awaitCurrentContentRuntimeResult(state), result => {
          if (result.status !== 'available' || !result.primary || bridge !== state.bridge) return;
          // Disable scan-local copies. The native cache and getwi still see the original records.
          for (const { kind, entries, index, entry } of candidates) {
            if (!readsRuntime(result.directories, kind)) continue;
            if (entry.world === result.primary && entries[index] === entry) entries[index] = { ...entry, disable: true };
          }
        }), { runner: state.runner });
      }));
    }
    if (lifecycle.onWorldbookChanged) {
      subscriptions.push(lifecycle.onWorldbookChanged((name) => {
        if (typeof name !== 'string') return;
        if (state.contentWorldbookNames?.has(name) === false) return;
        requestContentRefresh(state, 'same');
      }));
    }
  } catch (error) {
    stopContentRuntimeRefresh(state);
    failHostOperation('content runtime lifecycle subscription', error);
    const attempt = beginContentRuntimeAttempt(state);
    settleContentRuntimeAttempt(
      state,
      attempt,
      Object.freeze({ status: 'read-failed', error }),
    );
    return;
  }
  try {
    state.characterPoolPreparation = connectCharacterPoolPreparation(
      bridge,
      (seed) => selectCharacters(
        state,
        () => state.contentRuntime.characters.randLegacy(seed),
      ),
      state.contentRuntime.scanTerms,
      (error, operation) => {
        if (error instanceof CharacterPoolDegradedError) {
          state.notices.warn(
            `character pool ${error.reason}`, 'The character pool is not prepared', { reason: error.reason, ...error.facts },
          );
        } else failHostOperation(operation ?? 'character pool preparation', error);
      },
      (names) => state.contentRuntime.characterEntries(names),
      state.runner,
    );
  } catch (error) {
    // Generations keep the unprepared behavior; content remains available.
    failHostOperation('character pool preparation', error);
  }
  refreshContentRuntimeInBackground(state, 'changed');
}

/** A failure outside any longer-lived operation: it is its own root, reported once. */
function failHostOperation(operation: WorkshopTavernFailureOperation, error: unknown): void {
  createHostOperationScope({ operation, reporter: workshopTavernFailureReporter }).fail(error);
}

/**
 * `same` asks for fresh content of the current chat; it joins a read already
 * running, which settles with what the host held when it read, and schedules
 * no follow-up. `changed` means the chat or bridge changed, which makes any
 * running read obsolete, so it is superseded. A directory fallback gets one
 * fresh read of the same chat without a second transfer retry.
 */
type ContentRefreshTarget = 'same' | 'changed' | 'directory';

const refreshContentRuntime = Effect.fn('tavern.runtime.refresh-content')(function* (
  state: HostState,
  target: ContentRefreshTarget,
): Effect.fn.Return<void> {
  if (state.disposed || state.bridge === undefined) return;
  if (target !== 'changed' && runningContentRead(state) !== null) return;
  const attempt = beginContentRuntimeAttempt(state, true);
  const { operation } = attempt;
  const { bridge } = state;
  // Each run opens its own read scope: a failed request stays failed for its scope.
  // Ending the operation, as a newer attempt does, stops the read.
  const readContent = Effect.result(thrownAsFailure(Effect.suspend(() => untilAborted(
    readWorkshopTavernRuntimeContent(createSillyTavernWorkshopAdapter(bridge, { timers: state.timers })),
    operation.signal,
  ))));
  const first = yield* readContent;
  // Without an event after the host recovers, a passing stall would keep chat on this outcome.
  const stall = target !== 'directory' && Result.isFailure(first) && isTransientHostReadFailure(first.failure) ? first.failure : null;
  const read = stall === null ? first : yield* readContent;
  // A superseded attempt ended its operation; its interrupted reads are expected.
  if (attempt !== state.contentRuntimeAttempt) return;
  if (stall !== null) {
    // The attempt's operation reports one failure class once, so a second stall adds no report.
    operation.child(operation.operation).fail(stall, Result.isSuccess(read) ? { recovery: 'read-recovered' } : undefined);
  }
  if (Result.isFailure(read)) {
    const error = read.failure;
    state.contentRuntime.clear();
    const invalid = error instanceof WorkshopTavernRuntimeEntitiesInvalidError;
    // The same installation stays invalid on every refresh until the user repairs it.
    if (invalid) noteDirectories(state, { builtins: new Map(), directories: error.directories });
    if (invalid && !state.notices.changed('content', { reason: error.reason, ...error.ownership })) operation.end();
    else operation.fail(error);
    // Settling comes last: it may start the next attempt at once, which ends this operation as superseded.
    settleContentRuntimeAttempt(
      state,
      attempt,
      Object.freeze({ status: invalid ? 'invalid' : 'read-failed', error }),
    );
    return;
  }
  publishContentRuntime(state, attempt, read.success);
});

const directoryKinds = Object.keys(directoryUids) as WorkshopDirectory[];
const unfilteredDirectoriesTopic = "The card's directories cannot be filtered.";

// Ordinary cards and the stock disabled directories never need to wait for a runtime read.
function directoryScanRows(lore: unknown) {
  const rows: { kind: WorkshopDirectory; entries: unknown[]; index: number; entry: Record<string, unknown> }[] = [];
  if (!isHostRecord(lore)) return rows;
  for (const key of ['characterLore', 'globalLore', 'chatLore', 'personaLore']) {
    const entries = lore[key];
    if (!Array.isArray(entries)) continue;
    for (const [index, entry] of entries.entries()) {
      if (!isHostRecord(entry) || entry.disable || typeof entry.comment !== 'string') continue;
      const kind = directoryKinds.find(key => entry.uid === directoryUids[key]);
      if (kind && matchesDirectoryTitle(kind, entry.comment)) {
        rows.push({ kind, entries, index, entry });
      }
    }
  }
  return rows;
}

/** A directory whose controller reads this runtime must leave the scan; any other is shown by the card itself. */
function readsRuntime(directories: WorkshopDirectories | undefined, kind: WorkshopDirectory): boolean {
  return directories !== undefined && directories.resolutions[kind].status !== 'not-injected';
}

/**
 * Says why disabled factions or characters may reach the prompt. A host
 * without the World Info hook cannot isolate the original directories; a
 * changed installation or directory entry cannot be filtered.
 */
function noteDirectories(
  state: HostState,
  { builtins, directories }: Pick<WorkshopTavernRuntimeContent, 'builtins' | 'directories'>,
): void {
  const isolated = lifecycleBridge(state.bridge).onWorldInfoEntriesLoaded !== undefined
    || !directoryKinds.some(kind => readsRuntime(directories, kind) && builtins.has(directoryUids[kind]));
  for (const [message, notice] of [
    ['The original directories cannot be isolated.', isolated ? null : {
      facts: { reason: 'isolation-hook-missing' },
      text: tavernText('The original directories cannot be isolated.'),
    }],
    [unfilteredDirectoriesTopic, unfilteredDirectories(directories)],
  ] as const) {
    if (!state.notices.changed(message, notice?.facts ?? null) || !notice) continue;
    console.warn(`[DaoYuan Workshop] ${message}`, notice.facts);
    try {
      connectTavernFrame(window).toast('warning', notice.text, tavernText('DaoYuan Workshop'), { preventDuplicates: true });
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Toastr is a host plugin that may be absent or broken; the Console line above says the same.
    } catch {
      // A page without toasts still has the Console line.
    }
  }
}

function unfilteredDirectories(directories: WorkshopDirectories | undefined) {
  const text = directories && describeDirectoryInjection(directories, getHostLocale());
  if (!directories?.reason || !text) return null;
  const { reason, resolutions } = directories;
  const unfiltered = Object.entries(resolutions).flatMap(([directory, resolution]) => {
    if (resolution.status === 'filtered') return [];
    if (resolution.status === 'partial') return [{ directory, reason: resolution.reason }];
    const { status: _status, ...facts } = resolution;
    return [{ directory, ...facts }];
  });
  return { facts: { reason, directories: unfiltered }, text };
}

function publishContentRuntime(
  state: HostState,
  attempt: ContentRuntimeAttempt,
  content: WorkshopTavernRuntimeContent,
): boolean {
  const { operation } = attempt;
  try {
    state.notices.changed('content', null);
    state.notices.changed('character pool content', null);
    noteDirectories(state, content);
    const snapshot = state.contentRuntime.replaceContent(
      content.entities,
      state.registration.workshopOrigin,
      content.builtins,
    );
    const { images } = snapshot;
    if (images.status === 'invalid') {
      state.notices.warn('images', 'The image index is unavailable', { reason: images.error.reason, fields: images.error.fields });
    } else state.notices.changed('images', null);
    const worldbookNames = new Set(content.worldbookNames);
    if (content.binding.primary) worldbookNames.add(content.binding.primary);
    state.contentWorldbookNames = worldbookNames;
    state.bindingKey = bindingKey(content.binding);
    settleContentRuntimeAttempt(
      state,
      attempt,
      Object.freeze({
        status: 'available',
        snapshot,
        primary: content.binding.primary,
        directories: content.directories,
        worldbookNames: content.worldbookNames,
      }),
    );
    operation.end();
    return true;
  } catch (error) {
    if (attempt !== state.contentRuntimeAttempt) return false;
    state.contentRuntime.clear();
    operation.fail(error);
    settleContentRuntimeAttempt(
      state,
      attempt,
      Object.freeze({ status: 'invalid', error }),
    );
    return false;
  }
}

function refreshContentRuntimeInBackground(
  state: HostState,
  target: ContentRefreshTarget = 'same',
): void {
  fork(refreshContentRuntime(state, target), {
    runner: state.runner,
    // Reached only by a failure outside the attempt's own handling.
    onFailure: (report) => { failHostOperation('content runtime refresh', report.primary?.error); },
  });
}

/** Runs a selection against the current available content snapshot. */
function selectCharacters<T>(
  state: HostState,
  select: () => Effect.Effect<T>,
): Effect.Effect<T | null> {
  return Effect.gen(function* () {
    for (;;) {
      if (state.disposed) return null;
      const attempt = state.contentRuntimeAttempt;
      const result = yield* Deferred.await(attempt.completion);
      if (attempt !== state.contentRuntimeAttempt) continue;
      if (result.status !== 'available') {
        if (result.status === 'invalid' || result.status === 'read-failed') {
          state.notices.warn('character pool content', 'The character pool has no content to select from', {
            reason: 'content-unavailable', content: result.status,
          });
        }
        return null;
      }
      const selected = yield* select();
      if (attempt === state.contentRuntimeAttempt) return selected;
    }
  });
}

const awaitCurrentContentRuntimeResult = Effect.fn('tavern.runtime.current-content')(function* (
  state: HostState,
): Effect.fn.Return<Exclude<ContentRuntimeAttemptResult, { status: 'superseded' }>> {
  for (;;) {
    if (state.disposed) return Object.freeze({ status: 'api-stale' });
    const attempt = state.contentRuntimeAttempt;
    const result = yield* Deferred.await(attempt.completion);
    if (attempt !== state.contentRuntimeAttempt) continue;
    if (result.status === 'superseded') continue;
    return result;
  }
});

function directoryText(result: ContentRuntimeAttemptResult, kind: WorkshopDirectory): string | null {
  const resolution = result.status === 'available' ? result.directories?.resolutions[kind] : undefined;
  return resolution && 'text' in resolution ? resolution.text : null;
}

/** The unfiltered text of a directory whose failure `noteDirectories` explained. Null leaves the read to the card's controller. */
function explainedOriginal(result: ContentRuntimeAttemptResult, kind: WorkshopDirectory): string | null {
  const directories = result.status === 'available' ? result.directories
    : result.status === 'invalid' && result.error instanceof WorkshopTavernRuntimeEntitiesInvalidError ? result.error.directories
      : undefined;
  return directories?.originals[kind] ?? null;
}

const readDirectory = Effect.fn('tavern.runtime.read-directory')(function* (
  state: HostState,
  kind: WorkshopDirectory,
): Effect.fn.Return<string | null> {
  const attempt = state.contentRuntimeAttempt;
  const cached = Deferred.isDoneUnsafe(attempt.completion);
  const result = yield* awaitCurrentContentRuntimeResult(state);
  const text = directoryText(result, kind);
  if (text !== null) return text;
  // A running read already gave this generation a fresh answer, even if it failed.
  const recheck = attempt === state.contentRuntimeAttempt && canRecheckContent(attempt, result)
    && state.characterPoolPreparation?.claimDirectoryRefresh() !== false && cached;
  if (!recheck) return explainedOriginal(result, kind);
  requestContentRefresh(state, 'directory');
  const latest = yield* awaitCurrentContentRuntimeResult(state);
  return directoryText(latest, kind) ?? explainedOriginal(latest, kind);
});

function removeOwnedGlobal(key: PropertyKey, ownedValue: unknown): void {
  if (ownedValue === undefined) return;
  const descriptor = Object.getOwnPropertyDescriptor(window, key);
  if (descriptor && 'value' in descriptor && descriptor.value === ownedValue) {
    Reflect.deleteProperty(window, key);
  }
}

function uninstallRuntimeMounts(state: HostState): void {
  removeOwnedGlobal(WORKSHOP_TAVERN_RUNTIME_KEY, state.runtime);
  removeOwnedGlobal(DAOYUAN_WORKSHOP_PUBLIC_API_KEY, state.publicApi);
  removeOwnedGlobal(WORKSHOP_TAVERN_BRIDGE_KEY, state.bridge);
  removeOwnedGlobal(WORKSHOP_TAVERN_BRIDGE_KEY, state.deferredBridge?.bridge);
}

function finishRuntimeDisposal(state: HostState): void {
  if (state.mutation !== null) return;
  const session = state.active;
  if (session !== null) {
    disposeSession(session);
    state.active = null;
  }
  state.modal?.dispose();
  state.modal?.root.remove();
  state.modal = null;
  uninstallRuntimeMounts(state);
  state.deferredBridge = null;
}

function ensureRuntimeMounts(state: HostState): void {
  if (state.runtime === null) {
    throw new WorkshopRuntimeAdmissionError('incomplete');
  }
  const target = window as unknown as Window & Record<string, unknown>;
  const runtime = readWorkshopTavernGlobal(target, WORKSHOP_TAVERN_RUNTIME_KEY);
  const publicApi = readWorkshopTavernGlobal(target, DAOYUAN_WORKSHOP_PUBLIC_API_KEY);
  if (
    runtime !== state.runtime
    || publicApi !== undefined && publicApi !== state.publicApi
  ) {
    throw new WorkshopRuntimeAdmissionError('foreign');
  }
}

function finishSessionRecovery(
  state: HostState,
  session: ActiveSession,
): void {
  const recovery = session.recovery;
  if (
    recovery === null
    || state.active !== session
    || state.mutation !== null
  ) {
    return;
  }
  terminateSession(state, 'closed');
  const deferredBridge = state.deferredBridge;
  if (deferredBridge !== null) {
    state.deferredBridge = null;
    if (deferredBridge.bridge !== undefined) activateBridge(state, deferredBridge.bridge);
  }
  setDismissible(state, true);
  if (state.modal) {
    showRecovery(state.modal, recovery.message, recovery.reloadLabel);
  }
}

function updateApplyState(
  state: HostState,
  session: ActiveSession,
  message: WorkshopTavernHostMessage,
): ApplyStateUpdate {
  const modal = state.modal;
  if (message.type === 'apply-state') {
    const dismissible = isWorkshopTavernApplyPhaseDismissible(message.state);
    if (!dismissible) {
      const mutation = state.mutation;
      if (mutation === null) {
        state.mutation = Object.freeze({
          session,
          bridge: state.bridge,
          actionId: message.actionId,
          terminal: null,
          acknowledged: false,
          contentSeeded: false,
        });
        if (message.state === 'mutating') {
          invalidateContentRuntimeSnapshot(state);
        }
      } else if (
        mutation.session !== session
        || mutation.actionId !== message.actionId
      ) {
        return 'none';
      }
    } else if (state.mutation !== null) {
      return 'none';
    }
    if (modal) {
      modal.status.textContent = message.state === 'mutating'
        ? tavernText("Applying changes")
        : message.state === 'verifying'
          ? tavernText("Verifying local results")
          : tavernText("Checking local state");
    }
    setDismissible(state, dismissible);
  } else if (isWorkshopTavernMutationTerminal(message)) {
    const mutation = state.mutation;
    if (mutation !== null && (
      mutation.session !== session
      || mutation.actionId !== message.actionId
    )) {
      return 'none';
    }
    if (modal) {
      modal.status.textContent = message.type !== 'failure'
        ? tavernText("Local changes completed")
        : message.partial
          ? tavernText("The operation failed. Local state may have partially changed.")
          : tavernText("The operation did not complete");
    }
    if (mutation !== null) {
      if (mutation.terminal === null) {
        state.mutation = Object.freeze({
          ...mutation,
          terminal: preserveApplyTerminal(message, session.attempt!.controller),
        });
        if (message.type === 'failure' && message.diagnostic?.stage === 'apply-write'
          && message.diagnostic.reason === 'host-operation-timeout') {
          state.contentRefreshPending = true;
        } else if (message.type === 'result' && state.contentRefreshPending) {
          // An event during/after durable readback is not covered by its seed.
          // Wait for the writer's idle/ACK release before reading again.
        } else if (state.deferredBridge === null && !(
          message.type === 'result' && mutation.contentSeeded
        )) {
          state.contentRefreshPending = false;
          refreshContentRuntimeInBackground(state, 'changed');
        }
      }
      setDismissible(state, true);
      return 'mutation-terminal';
    }
    setDismissible(state, true);
  } else if (message.type === 'session-invalidated') {
    enterSessionRecovery(state, session, {
      message: message.reason === 'character-changed'
        ? tavernText("The current character changed. Load the current character to continue.")
        : tavernText("The current local session is no longer valid"),
      reloadLabel: message.reason === 'character-changed'
        ? tavernText("Load current character")
        : tavernText("Reload session"),
    });
  }
  return 'none';
}

function finishMutationTerminal(
  state: HostState,
  session: ActiveSession,
  actionId: string,
): void {
  const mutation = state.mutation;
  if (
    mutation === null
    || mutation.session !== session
    || mutation.actionId !== actionId
    || mutation.terminal === null
    || mutation.acknowledged
  ) {
    return;
  }
  // ACK ends presentation, not the lifetime of an unconfirmed host write.
  // Closing only hides the frame until the owning controller queue settles.
  const acknowledged = Object.freeze({ ...mutation, acknowledged: true });
  state.mutation = acknowledged;
  setDismissible(state, true);
  session.terminalReplay.clear();
  const { controller } = session.attempt!;
  controller.acknowledgeResult(actionId);
  // Waits past the session's own lifetime: the runtime's disposal can wait for this release.
  fork(hostCall(() => controller.whenIdle()).pipe(Effect.map(() => {
    if (state.mutation !== acknowledged) return;
    releaseMutationTerminal(state, session);
  })), { runner: state.runner });
}

function releaseMutationTerminal(state: HostState, session: ActiveSession): void {
  state.mutation = null;
  const contentRefreshPending = state.contentRefreshPending;
  state.contentRefreshPending = false;
  if (state.disposed) {
    finishRuntimeDisposal(state);
    return;
  }
  if (session.recovery !== null) {
    const refreshCoveredByDeferredBridge = state.deferredBridge !== null;
    updateDismissibilityControls(state, true);
    finishSessionRecovery(state, session);
    if (contentRefreshPending && !refreshCoveredByDeferredBridge) {
      refreshContentRuntimeInBackground(state, 'changed');
    }
    return;
  }
  setDismissible(state, true);
  if (state.modal?.root.hidden) terminateSession(state, 'closed');
  if (contentRefreshPending) {
    refreshContentRuntimeInBackground(state, 'changed');
  }
}

function postPreservedTerminal(
  state: HostState,
  session: ActiveSession,
  attempt: ConnectionAttempt,
): boolean {
  const mutation = state.mutation;
  const terminal = mutation?.terminal;
  if (
    mutation?.session !== session
    || terminal === null
    || terminal === undefined
    || session.attempt !== attempt
  ) {
    return false;
  }
  try {
    const outbound = terminal();
    const encoded = workshopTavernHostMessageCodec.encode(outbound);
    const transfer = outbound.type === 'result'
      && outbound.snapshotBytes.buffer instanceof ArrayBuffer
      ? [outbound.snapshotBytes.buffer]
      : [];
    attempt.port.postMessage(encoded, transfer);
    return true;
  } catch (error) {
    failConnection(state, session, 'controller result delivery', error);
    return false;
  }
}

function scheduleTerminalReplay(
  state: HostState,
  session: ActiveSession,
  delay = WORKSHOP_TAVERN_TERMINAL_RETRY_MS,
): void {
  const mutation = state.mutation;
  if (
    state.active !== session
    || mutation?.session !== session
    || mutation.terminal === null
    || mutation.acknowledged
  ) {
    return;
  }
  // A replay supersedes any offer of the current transport.
  session.attempt?.reoffer.clear();
  session.terminalReplay.arm(delay, () => {
    startTerminalReplayAttempt(state, session);
  });
}

/** Both the live attempt and terminal replay authenticate their own port messages. */
function decodeAttemptMessage(
  state: HostState,
  session: ActiveSession,
  attempt: ConnectionAttempt,
  data: unknown,
  postControllerMessage?: (message: WorkshopTavernHostMessage) => void,
) {
  let decoded: ReturnType<typeof workshopTavernFrameMessageCodec.safeDecode>;
  try {
    decoded = workshopTavernFrameMessageCodec.safeDecode(data);
  } catch (error) {
    // An earlier page's plan that switches or upgrades the character-pool
    // implementation has no plan V3; refuse that one action, before any read.
    const refused = error instanceof WorkshopTavernUnsupportedPlanError
      && postControllerMessage && session.phase === 'handshake-confirmed'
      ? unsupportedPlanAction(data, attempt)
      : null;
    if (refused === null || !postControllerMessage) {
      failConnection(
        state,
        session,
        'frame message decoding',
        new WorkshopTavernRuntimeError('frame-message-invalid', { cause: error }),
      );
      return null;
    }
    postControllerMessage({
      source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
      channelId: attempt.channelId,
      sessionNonce: attempt.sessionNonce,
      type: 'failure',
      actionId: refused,
      code: 'verification-failed',
      partial: false,
      diagnostic: { stage: 'plan-validation', field: 'plan', reason: 'plan-unsupported' },
      evidence: {},
    });
    return null;
  }
  if (!decoded.success) {
    failConnection(
      state,
      session,
      'frame message decoding',
      new WorkshopTavernRuntimeError('frame-message-invalid', { cause: decoded.error }),
    );
    return null;
  }
  const message = decoded.data.data;
  if (
    message.channelId !== attempt.channelId
    || message.sessionNonce !== attempt.sessionNonce
  ) {
    failConnection(
      state,
      session,
      'frame message identity',
      new WorkshopTavernRuntimeError('frame-message-mismatched'),
    );
    return null;
  }
  return message;
}

function startTerminalReplayAttempt(
  state: HostState,
  session: ActiveSession,
): void {
  const mutation = state.mutation;
  const previous = session.attempt;
  if (
    state.active !== session
    || mutation?.session !== session
    || mutation.terminal === null
    || previous === null
    || session.iframe.contentWindow === null
  ) {
    return;
  }
  setWorkshopTavernReportingConsent(false);
  const terminalActionId = mutation.actionId;

  enterSessionRecovery(state, session, {
    message: tavernText("Recovering local result verification"),
    reloadLabel: tavernText("Reload"),
  });
  closeAttemptTransport(previous);

  const portChannel = new MessageChannel();
  const attempt: ConnectionAttempt = {
    attemptId: previous.attemptId,
    channelId: previous.channelId,
    sessionNonce: previous.sessionNonce,
    port: portChannel.port1,
    controller: previous.controller,
    stopCharacterChange: () => undefined,
    handshakeReceived: false,
    ...openAttemptTransport(session, portChannel.port1),
    owner: previous.owner,
  };
  session.attempt = attempt;
  session.phase = 'offer-sent';

  const onMessage = (event: MessageEvent<unknown>): void => {
    for (const port of event.ports ?? []) port.close();
    if (
      state.active !== session
      || session.attempt !== attempt
      || state.mutation?.session !== session
    ) {
      return;
    }
    const message = decodeAttemptMessage(state, session, attempt, event.data);
    if (!message) return;
    if (!attempt.handshakeReceived) {
      if (
        message.type !== 'handshake'
        || message.actionId !== attempt.attemptId
      ) {
        failConnection(
          state,
          session,
          'frame message sequencing',
          new WorkshopTavernRuntimeError('frame-message-out-of-order'),
        );
        return;
      }
      attempt.handshakeReceived = true;
      session.phase = 'handshake-confirmed';
      session.terminalReplay.clear();
      try {
        attempt.port.postMessage(workshopTavernHostMessageCodec.encode({
          source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
          channelId: attempt.channelId,
          sessionNonce: attempt.sessionNonce,
          type: 'terminal-ready',
          actionId: attempt.attemptId,
          releaseId: state.registration.releaseId,
          generation: state.generation,
          terminalActionId,
        }));
      } catch (error) {
        failConnection(state, session, 'controller result delivery', error);
        scheduleTerminalReplay(state, session);
        return;
      }
      if (postPreservedTerminal(state, session, attempt)) {
        scheduleTerminalReplay(state, session);
      }
      return;
    }
    if (message.type === 'terminal-ack') {
      finishMutationTerminal(state, session, message.actionId);
    }
    // Like a business port in recovery, this port resumes no capability. A
    // shipped page may still send a business request on it after replay
    // reports ready; dropping that request keeps the terminal and its ACK on
    // this port instead of interrupting delivery for another replay round.
  };
  attempt.transport.listen<MessageEvent<unknown>>(portChannel.port1, 'message', onMessage);
  attempt.transport.listen(portChannel.port1, 'messageerror', () => {
    if (session.attempt !== attempt) return;
    failConnection(
      state,
      session,
      'port message transport',
      new WorkshopTavernRuntimeError('port-messageerror'),
    );
    scheduleTerminalReplay(state, session);
  });
  portChannel.port1.start();

  try {
    session.iframe.contentWindow.postMessage(
      workshopTavernHostMessageCodec.encode({
        source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
        channelId: attempt.channelId,
        sessionNonce: attempt.sessionNonce,
        type: 'terminal-ready',
        actionId: attempt.attemptId,
        releaseId: state.registration.releaseId,
        generation: state.generation,
        terminalActionId,
      }),
      state.registration.workshopOrigin,
      [portChannel.port2],
    );
  } catch (error) {
    failConnection(state, session, 'session offer delivery', error);
  }
  scheduleTerminalReplay(state, session);
}


/**
 * The action ID of a `prepare-apply` from this connection whose plan the
 * frame codec refused as unsupported, or null when the message is anything
 * else. Only the identity fields are read; the plan itself is never used.
 */
function unsupportedPlanAction(
  raw: unknown,
  attempt: Readonly<{ channelId: string; sessionNonce: string }>,
): string | null {
  const data = typeof raw === 'object' && raw !== null ? (raw as Readonly<{ data?: unknown }>).data : undefined;
  if (typeof data !== 'object' || data === null) return null;
  const { type, channelId, sessionNonce, actionId } = data as Readonly<Record<string, unknown>>;
  return type === 'prepare-apply'
    && channelId === attempt.channelId
    && sessionNonce === attempt.sessionNonce
    && typeof actionId === 'string'
    ? actionId
    : null;
}

function failConnection(
  state: HostState,
  session: ActiveSession,
  operation: WorkshopTavernFailureOperation,
  error: unknown,
): void {
  if (state.active !== session) return;
  if (!session.connection.ended) {
    session.connection.child(operation).fail(error);
    session.connection.end('completed');
  }
  if (state.mutation?.session === session) {
    session.phase = 'mutation-settling';
    session.terminalReplay.clear();
    clearSessionDeadlines(session);
    closeAttemptTransport(session.attempt);
    enterSessionRecovery(state, session, {
      message: tavernText("The connection was interrupted. Waiting for the current changes to finish."),
      reloadLabel: tavernText("Reload"),
    });
    if (state.mutation.terminal !== null) {
      scheduleTerminalReplay(state, session);
    }
    return;
  }
  session.phase = 'failed';
  disposeSession(session);
  state.active = null;
  updateDismissibilityControls(state, true);
  const modal = state.modal;
  if (!modal) return;
  showConnectionFailure(
    modal,
    presentWorkshopTavernFailure(operation, error, session.connection.traceId),
    state.registration.releaseId,
  );
}

/** The frame reported why its bridge cannot start; waiting longer cannot help. */
function failFrameStartup(
  state: HostState,
  session: ActiveSession,
  reason: WorkshopTavernStartupFailureReason,
): void {
  failConnection(
    state,
    session,
    'frame startup',
    new WorkshopTavernRuntimeError('frame-startup-failed', { cause: reason, reason }),
  );
}

/** Arms the deadline of the stage the connection entered; an earlier stage's deadline no longer applies. */
function startSessionDeadline(
  state: HostState,
  session: ActiveSession,
  operation: SessionDeadline,
): void {
  clearSessionDeadlines(session);
  session.deadlines[operation].arm(
    operation === 'connection deadline' ? WORKSHOP_TAVERN_HANDSHAKE_TIMEOUT_MS : WORKSHOP_TAVERN_STARTUP_TIMEOUT_MS,
    () => { failConnection(state, session, operation, new WorkshopTavernRuntimeError('connection-timeout')); },
  );
}

function startConnectionAttempt(state: HostState, session: ActiveSession): void {
  if (
    state.active !== session
    || session.generation !== state.generation
    || session.phase === 'handshake-confirmed'
    || session.phase === 'mutation-settling'
    || session.phase === 'failed'
    || session.iframe.contentWindow === null
  ) {
    return;
  }
  setWorkshopTavernReportingConsent(false);

  session.terminalReplay.clear();
  disposeAttempt(session.attempt);
  session.attempt = null;

  const attemptId = randomToken('connect');
  const channelId = randomToken('channel');
  const sessionNonce = randomToken('session');
  const portChannel = new MessageChannel();
  let controller: WorkshopTavernController;
  /** Whether this controller still speaks for the content the runtime publishes. */
  const ownsContent = () => (
    !state.disposed && state.active === session
    && session.generation === state.generation
    && session.attempt?.controller === controller
    && state.deferredBridge === null
  );
  try {
    controller = new WorkshopTavernController({
      adapter: createSillyTavernWorkshopAdapter(state.bridge, { timers: state.timers }),
      artifactVerifier: state.artifactVerifier(),
      coreCardSource: state.coreCardSource,
      channelId,
      sessionNonce,
      releaseId: state.registration.releaseId,
      generation: state.generation,
      runner: state.runner,
      timers: state.timers,
      onApplyReadbackStarted: () => {
        const mutation = state.mutation;
        if (!ownsContent() || mutation?.session !== session || mutation.terminal !== null) return;
        // The new durable scope covers saves that happened before it began.
        state.contentRefreshPending = false;
        // Readback may discover a newly created/bound book. Until publication,
        // saves of that book must not be filtered against the previous bindings.
        state.contentWorldbookNames = null;
        state.mutation = Object.freeze({ ...mutation, contentSeeded: false });
      },
      onApplySucceeded: (capture) => Effect.sync(() => {
        const mutation = state.mutation;
        if (
          !ownsContent() || mutation?.session !== session || mutation.terminal !== null
          || state.contentRefreshPending
        ) return;
        // Keep projection/publication synchronous: result delivery uses this flag.
        const content = projectWorkshopTavernRuntimeContent(capture);
        const attempt = beginContentRuntimeAttempt(state);
        if (publishContentRuntime(state, attempt, content) && state.mutation === mutation) {
          if (state.contentRefreshPending) {
            // Entry-index listeners may synchronously invalidate publication.
            invalidateContentRuntimeSnapshot(state);
          } else {
            state.mutation = Object.freeze({ ...mutation, contentSeeded: true });
          }
        }
      }),
      onSnapshotCaptured: (capture) => {
        if (!ownsContent()) return;
        const attempt = state.contentRuntimeAttempt;
        const waiting = attempt.pendingCapture !== undefined;
        attempt.pendingCapture = capturedContentStatus(capture);
        if (!waiting) fork(restoreCapturedContent(state, attempt), { runner: state.runner });
      },
    });
  } catch (error) {
    portChannel.port1.close();
    portChannel.port2.close();
    failConnection(state, session, 'controller construction', error);
    return;
  }

  const owner = session.lifetime.child();
  owner.defer(() => {
    try {
      controller.invalidate();
    } catch (error) {
      // Continue disposing the session; actions it failed to end may still run.
      failHostOperation('controller invalidation', error);
    }
  });
  const attempt: ConnectionAttempt = {
    attemptId,
    channelId,
    sessionNonce,
    port: portChannel.port1,
    controller,
    stopCharacterChange: () => undefined,
    handshakeReceived: false,
    ...openAttemptTransport(session, portChannel.port1),
    owner,
  };
  session.attempt = attempt;
  session.phase = 'offer-sent';

  const postControllerMessage = (message: WorkshopTavernHostMessage): void => {
    if (
      state.active !== session
      || session.attempt !== attempt
      || session.generation !== state.generation
    ) {
      return;
    }
    if (session.phase === 'mutation-settling') {
      const mutation = state.mutation;
      if (
        mutation?.session !== session
        || mutation.actionId !== message.actionId
        || (message.type !== 'apply-state' && !isWorkshopTavernMutationTerminal(message))
      ) {
        return;
      }
      const update = updateApplyState(state, session, message);
      if (update === 'mutation-terminal') {
        scheduleTerminalReplay(state, session, 0);
      }
      return;
    }
    if (session.phase !== 'handshake-confirmed') {
      if (
        message.type !== 'ready'
        || message.actionId !== attempt.attemptId
        || message.channelId !== attempt.channelId
        || message.sessionNonce !== attempt.sessionNonce
      ) {
        failConnection(
          state,
          session,
          'controller result validation',
          new WorkshopTavernRuntimeError('controller-result-invalid'),
        );
        return;
      }
    } else if (message.type === 'modal-state') {
      failConnection(
        state,
        session,
        'controller result validation',
        new WorkshopTavernRuntimeError('controller-result-invalid'),
      );
      return;
    }

    const update = message.type === 'ready'
      ? 'none'
      : updateApplyState(state, session, message);
    if (state.active !== session || session.attempt !== attempt) return;
    try {
      const encoded = workshopTavernHostMessageCodec.encode(message);
      const transfer = (message.type === 'snapshot' || message.type === 'result')
        && message.snapshotBytes.buffer instanceof ArrayBuffer
        ? [message.snapshotBytes.buffer]
        : [];
      attempt.port.postMessage(encoded, transfer);
    } catch (error) {
      failConnection(state, session, 'controller result delivery', error);
      return;
    }
    if (message.type === 'ready') {
      session.phase = 'handshake-confirmed';
      attempt.reoffer.clear();
      session.terminalReplay.clear();
      clearSessionDeadlines(session);
      if (state.modal) revealFrame(state.modal, session.iframe);
      session.externalAuthBridge?.announce();
      postModalState(state);
      postTheme(state);
      return;
    }
    if (update === 'mutation-terminal') {
      scheduleTerminalReplay(state, session);
    }
  };

  const receive = (event: MessageEvent<unknown>, ports?: MessagePort[]): void => {
    if (
      state.active !== session
      || session.attempt !== attempt
      || session.generation !== state.generation
    ) {
      return;
    }
    const message = decodeAttemptMessage(state, session, attempt, event.data, postControllerMessage);
    if (!message) return;
    if (message.type === 'terminal-ack') {
      finishMutationTerminal(state, session, message.actionId);
      return;
    }
    if (
      session.phase === 'mutation-settling'
      || session.recovery !== null
    ) {
      return;
    }
    if (session.phase === 'offer-sent') {
      if (
        message.type !== 'handshake'
        || message.actionId !== attempt.attemptId
        || attempt.handshakeReceived
      ) {
        failConnection(
          state,
          session,
          'frame message sequencing',
          new WorkshopTavernRuntimeError('frame-message-out-of-order'),
        );
        return;
      }
      attempt.handshakeReceived = true;
      startSessionDeadline(state, session, 'connection deadline');
      attempt.reoffer.clear();
      session.terminalReplay.clear();
      try {
        const subscription = lifecycleBridge(state.bridge).onChatChanged(() => {
          if (
            state.active !== session
            || session.attempt !== attempt
            || session.phase !== 'handshake-confirmed'
          ) {
            return;
          }
          fork(hostCall(() => controller.handleCharacterChange(postControllerMessage)), {
            runner: state.runner,
            onFailure: (report) => {
              failConnection(state, session, 'character change handling', report.primary?.error);
            },
          });
        });
        attempt.stopCharacterChange = () => subscription.stop();
      } catch (error) {
        failConnection(state, session, 'lifecycle subscription', error);
        return;
      }
    } else if (
      message.type === 'handshake'
      || message.type === 'dismiss-modal'
    ) {
      failConnection(
        state,
        session,
        'frame message sequencing',
        new WorkshopTavernRuntimeError('frame-message-out-of-order'),
      );
      return;
    }
    const port = message.type === 'apply-prepared' ? ports?.shift() : undefined;
    const wait = port && importCompletion(port);
    const handle = hostCall(() => controller.handle(message, postControllerMessage, wait?.claim));
    fork(wait ? handle.pipe(Effect.ensuring(Effect.sync(wait.closeUnused))) : handle, {
      runner: state.runner,
      onFailure: (report) => { failConnection(state, session, 'message handling', report.primary?.error); },
    });
  };
  const onMessage = (event: MessageEvent<unknown>): void => {
    if (!event.ports?.length) return receive(event);
    const ports = [...event.ports];
    try {
      receive(event, ports);
    } finally {
      for (const port of ports) port.close();
    }
  };
  attempt.transport.listen<MessageEvent<unknown>>(portChannel.port1, 'message', onMessage);
  attempt.transport.listen(portChannel.port1, 'messageerror', () => {
    if (session.attempt === attempt) {
      failConnection(
        state,
        session,
        'port message transport',
        new WorkshopTavernRuntimeError('port-messageerror'),
      );
    }
  });
  portChannel.port1.start();

  const offer = workshopTavernHostMessageCodec.encode({
    source: WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
    channelId,
    sessionNonce,
    type: 'ready',
    actionId: attemptId,
    releaseId: state.registration.releaseId,
    generation: state.generation,
    capabilities: controller.capabilities,
  });
  try {
    session.iframe.contentWindow.postMessage(
      offer,
      state.registration.workshopOrigin,
      [portChannel.port2],
    );
  } catch (error) {
    failConnection(state, session, 'session offer delivery', error);
    return;
  }
  if (session.connectionRequest === null) {
    // Shipped clients cannot request an offer; preserve their discovery cadence.
    // A requested offer is the final window message in this ordered stream and
    // remains usable until handshake or the document's bounded startup deadline.
    attempt.reoffer.arm(WORKSHOP_TAVERN_LEGACY_OFFER_RETRY_MS, () => {
      if (session.connectionRequest === null) startConnectionAttempt(state, session);
    });
  }
}

function showRegionalRestriction(modal: ModalElements): void {
  showRecovery(modal, tavernText("Workshop is unavailable in your region."), tavernText("Reload"));
}

function startSession(state: HostState, reload = false): void {
  const modal = state.modal;
  if (!modal || modal.root.hidden || state.mutation !== null) return;
  setWorkshopTavernReportingConsent(false);
  terminateSession(state, 'closed');
  showRecovery(modal, tavernText("Connecting to the local controller"));
  modal.reloadButton.textContent = tavernText("Reload");
  updateDismissibilityControls(state, true);

  if (state.bridge === undefined) {
    showRecovery(modal, tavernText("Enable the Workshop script to open Workshop."));
    return;
  }
  const origin = state.registration.workshopOrigin;
  // The session's lifetime starts with its probe: closing it aborts the probe.
  const lifetime = createLifetime(state.runner);
  state.regionalProbe = lifetime;
  // The shared probe's deadline stays on the timers of the window that owns
  // the probe, which outlive this script's frame; a test runner's clock
  // replaces them.
  const probeTimers = state.runner === liveRunner ? {} : { timers: state.timers };
  lifetime.await(
    Effect.tryPromise({
      try: (signal) => probeRegionalAvailability(window, origin, { forceRefresh: reload, signal, ...probeTimers }),
      catch: (cause) => new RegionalProbeFailed({ cause }),
    }).pipe(Effect.withSpan('tavern.regional-probe')),
    (outcome) => {
      if (state.regionalProbe !== lifetime) return;
      state.regionalProbe = null;
      // The probe settles its own outcomes; a rejection is a defect. It cannot
      // confirm a denial, so the open continues and the defect is reported.
      if (outcome.kind === 'failed') reportDefect(outcome.error);
      // The CDN marker is advisory: only Workshop's own denial ends an open here.
      if (isRegionalDenialConfirmed(window, origin)) {
        lifetime.close();
        showRegionalRestriction(modal);
      } else {
        loadSessionFrame(state, modal, lifetime);
      }
    },
  );
}

function loadSessionFrame(state: HostState, modal: ModalElements, lifetime: Lifetime): void {
  const iframe = lifetime.acquire(() => document.createElement('iframe'), (frame) => { frame.remove(); });
  iframe.className = 'daoyuan-workshop-host-frame';
  iframe.title = tavernText("DaoYuan Workshop");
  iframe.referrerPolicy = 'no-referrer';
  iframe.setAttribute('allow', [
    'clipboard-write',
    'storage-access',
    ...IFRAME_LOCAL_NETWORK_PERMISSIONS,
  ].join('; '));
  iframe.dataset.theme = state.theme;
  isolateFrame(iframe);

  const session: ActiveSession = {
    generation: state.generation,
    iframe,
    phase: 'frame-loading',
    attempt: null,
    connectionRequest: null,
    startupFailure: null,
    externalAuthBridge: undefined,
    recovery: null,
    lifetime,
    deadlines: {
      'frame loading': lifetime.slot(),
      'frame startup': lifetime.slot(),
      'connection deadline': lifetime.slot(),
    },
    terminalReplay: lifetime.slot(),
    connection: createHostOperationScope({
      operation: 'connection',
      reporter: workshopTavernFailureReporter,
    }),
  };
  lifetime.defer(() => { session.connection.end('disposed'); });
  lifetime.defer(() => { disposeExternalAuthBridge(session); });
  state.active = session;
  startSessionDeadline(state, session, 'frame loading');

  lifetime.listen(iframe, 'load', () => {
    if (state.active !== session || iframe.contentWindow === null) return;
    const isInitialDocumentLoad = session.phase === 'frame-loading'
      || (session.phase === 'offer-sent'
        && session.connectionRequest === null
        && !session.attempt?.handshakeReceived
        && state.mutation === null);
    if (!isInitialDocumentLoad) {
      failConnection(
        state,
        session,
        'frame loading',
        new WorkshopTavernRuntimeError('frame-load-invalid'),
      );
      return;
    }
    if (session.phase === 'frame-loading') {
      if (session.startupFailure !== null) {
        failFrameStartup(state, session, session.startupFailure);
        return;
      }
      // Load does not imply that hydration or the lazy bridge has finished.
      // Repeated loads cannot renew this document's finite startup budget.
      startSessionDeadline(state, session, 'frame startup');
    }
    disposeExternalAuthBridge(session);
    session.externalAuthBridge = createExternalAuthHostBridge({
      surfaceWindow: window,
      frameWindow: iframe.contentWindow,
      appOrigin: state.registration.workshopOrigin,
    });
    startConnectionAttempt(state, session);
  });
  lifetime.listen(iframe, 'error', (event) => {
    failConnection(state, session, 'frame loading', event);
  }, { once: true });
  iframe.src = withEmbedThemeQuery(
    `${state.registration.workshopOrigin}/workshop/configurations?tavernSurface=1&tavernSafeArea=host`,
    state.theme,
  );
  modal.frameSlot.replaceChildren(iframe);
}

function createRuntime(
  initial: WorkshopTavernRuntimeRegistration,
  publicKeyRegistry: unknown,
  runner: EffectRunner,
): DaoyuanWorkshopRuntime {
  const registration = normalizeWorkshopTavernRegistration(initial);
  const themeObserver = getHostThemeObserver(document);
  const notices = createDegradationNotices();
  const contentRuntime = createWorkshopContentRuntime((cause) => {
    notices.warn('character pool digest', 'The character pool cannot select', {
      reason: 'digest-failed', cause: readHostFailureReason(cause),
    });
  });
  function open(): void {
    if (state.disposed) return;
    if (!state.modal || state.modal.root.hidden) {
      state.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    openModal(state);
  }
  // The public API and the character API answer scripts with Promises.
  const run = <A>(effect: Effect.Effect<A, unknown>): Promise<A> => runPromise(effect, { runner });
  const failureCause = (result: object) => 'error' in result ? { cause: result.error } : undefined;
  const getEntry = () => run(awaitCurrentContentRuntimeResult(state).pipe(Effect.flatMap((result) => {
    if (result.status === 'available') return Effect.succeed(result.snapshot.entries);
    return Effect.fail(new DaoyuanWorkshopApiError(
      result.status === 'invalid'
        ? 'WORKSHOP_ENTRIES_INVALID'
        : result.status === 'read-failed' ? 'WORKSHOP_ENTRIES_READ_FAILED' : 'WORKSHOP_API_STALE',
      failureCause(result),
    ));
  })));
  const getImages = () => run(awaitCurrentContentRuntimeResult(state).pipe(Effect.flatMap((result) => {
    if (result.status === 'available') {
      const { images } = result.snapshot;
      if (images.status === 'available') return Effect.succeed(images.value);
      return Effect.fail(new DaoyuanWorkshopApiError(
        images.status === 'empty' ? 'WORKSHOP_IMAGES_EMPTY' : 'WORKSHOP_IMAGES_INVALID',
        failureCause(images),
      ));
    }
    return Effect.fail(new DaoyuanWorkshopApiError(
      result.status === 'invalid'
        ? 'WORKSHOP_IMAGES_INVALID'
        : result.status === 'read-failed' ? 'WORKSHOP_IMAGES_READ_FAILED' : 'WORKSHOP_API_STALE',
      failureCause(result),
    ));
  })));
  const directory = (kind: WorkshopDirectory) => run(readDirectory(state, kind));
  const characters: WorkshopCharacters = Object.freeze({
    rand: (seed) => run(selectCharacters(state, () => contentRuntime.characters.rand(seed))),
    // A prepared generation keeps the names its World Info scan already saw,
    // even when the turn or the content snapshot changes before replacement.
    randLegacy: (seed) => run(Effect.suspend(() => {
      const retained = state.characterPoolPreparation?.retained(seed);
      return retained === undefined
        ? selectCharacters(state, () => contentRuntime.characters.randLegacy(seed))
        : Effect.succeed(retained);
    })),
  });
  const publicApi: DaoyuanWorkshopPublicApi = Object.freeze({ open, getEntry, getImages });
  // Only a live connection needs to retain the decoded inventory. A quick
  // reopen can reuse it within this registration and its fixed trust root.
  let verifier: WeakRef<WorkshopTavernArtifactVerifier> | undefined;
  const state: HostState = {
    runner,
    timers: runnerTimers(runner),
    registration,
    artifactVerifier() {
      const existing = verifier?.deref();
      if (existing) return existing;
      const created = createWorkshopTransportArtifactVerifier(publicKeyRegistry);
      if (typeof WeakRef === 'function') verifier = new WeakRef(created);
      return created;
    },
    // Built-in originals come from the card originals document the Workshop
    // of this registration serves; each is verified against the manifest.
    coreCardSource: createPublishedWorkshopTavernCoreCardSource({
      originals: createWorkshopCardOriginalsReader({
        workshopOrigin: registration.workshopOrigin,
        fetch: (url, init) => globalThis.fetch(url, init),
        digestSha256Hex,
        timers: runnerTimers(runner),
      }),
    }),
    generation: 0,
    active: null,
    modal: null,
    opener: null,
    regionalProbe: null,
    dismissible: true,
    mutation: null,
    bridge: undefined,
    deferredBridge: null,
    listeners: createLifetime(runner),
    lifecycleListening: false,
    theme: themeObserver.getTheme(),
    themeObserved: false,
    contentRuntime,
    notices,
    runtime: null,
    publicApi,
    contentRuntimeAttempt: createContentRuntimeAttempt(),
    entryIndexStateKey: null,
    contentRefreshPending: false,
    contentWorldbookNames: null,
    bindingKey: undefined,
    stopCharacterRefresh: null,
    characterPoolPreparation: null,
    disposed: false,
  };
  const revokeOnPageHide = (): void => {
    setWorkshopTavernReportingConsent(false);
  };

  const ensureThemeObservation = (): void => {
    if (state.themeObserved) return;
    state.themeObserved = true;
    state.listeners.acquire(
      () => themeObserver.subscribe((theme) => { applyHostTheme(state, theme); }),
      (stop) => { stop(); },
    );
    applyHostTheme(state, themeObserver.getTheme());
  };

  const runtimeValue = {
    registerBridge(registration: WorkshopTavernRuntimeRegistration): void {
      requireMatchingWorkshopRuntime(runtime, registration);
      const bridge = readWorkshopTavernGlobal(window, WORKSHOP_TAVERN_BRIDGE_KEY);
      if (bridge === undefined) throw new WorkshopRuntimeAdmissionError('incomplete');
      ensureRuntimeMounts(state);
      ensureStyles(document);
      ensureLifecycleListener(state);
      ensureThemeObservation();
      const mutation = state.mutation;
      if (mutation !== null) {
        clearContentRuntimeSnapshot(state);
        state.deferredBridge = Object.freeze({ bridge });
        enterSessionRecovery(state, mutation.session, {
          message: tavernText("The controller reloaded. Waiting for the current changes to finish."),
          reloadLabel: tavernText("Reload"),
        });
        return;
      }
      const wasAbsent = state.bridge === undefined;
      state.deferredBridge = null;
      activateBridge(state, bridge);
      terminateSession(state, 'reloaded');
      if (wasAbsent && state.modal && !state.modal.root.hidden) {
        showRecovery(state.modal, tavernText("The controller reloaded. Reload this session to continue."), tavernText("Reload"));
      }
    },
    open,
    close(): void {
      closeModal(state);
    },
    uninstall(): void {
      if (state.disposed) return;
      state.disposed = true;
      removeHostLifecycle();
      releaseWorkshopSlashCommand(window, open);
      state.regionalProbe?.close();
      state.regionalProbe = null;
      state.modal?.diagnostics.replaceChildren();
      removeWorkshopTavernSentryBridge();
      stopContentRuntimeRefresh(state);
      const attempt = beginContentRuntimeAttempt(state);
      settleContentRuntimeAttempt(
        state,
        attempt,
        Object.freeze({ status: 'api-stale' }),
      );
      // Removes the window message and page-hide listeners and stops theme observation.
      state.listeners.close();
      document.getElementById(WORKSHOP_TAVERN_STYLE_ID)?.remove();
      state.contentRefreshPending = false;
      state.opener = null;
      if (state.mutation !== null) {
        state.mutation.session.attempt?.controller.invalidate();
        disposeExternalAuthBridge(state.mutation.session);
        if (state.modal !== null) {
          state.modal.root.hidden = true;
          state.modal.root.removeAttribute('id');
        }
        return;
      }
      finishRuntimeDisposal(state);
    },
    api: publicApi,
    lifecycle: Object.freeze({
      owner: 'daoyuan-workshop',
      version: 1,
      registration,
      getState: () => state.disposed
        ? state.mutation === null ? 'disposed' : 'disposing'
        : 'active',
    } satisfies WorkshopRuntimeLifecycle),
    characters,
    directories: Object.freeze({
      factions: () => directory('factions'),
      characters: () => directory('characters'),
      immortalCharacters: () => directory('immortalCharacters'),
    }),
  };
  const runtime = Object.freeze(runtimeValue) as DaoyuanWorkshopRuntime;
  state.runtime = runtime;
  const removeHostLifecycle = registerHostLifecycle(window, {
    runtime,
    createBridge: createWorkshopTavernOwnerBridge,
    retireBridge(bridge) {
      if (state.disposed) return;
      const mutation = state.mutation;
      if (mutation && mutation.bridge === bridge) {
        // The current write may settle. This runner may submit no subsequent write.
        mutation.session.attempt?.controller.invalidate();
      }
      if ((state.deferredBridge ?? state).bridge !== bridge) return;
      removeOwnedGlobal(WORKSHOP_TAVERN_BRIDGE_KEY, bridge);
      stopContentRuntimeRefresh(state);
      state.contentWorldbookNames = null;
      state.contentRefreshPending = false;
      state.bridge = undefined;
      const attempt = beginContentRuntimeAttempt(state);
      if (mutation) {
        // The writer keeps its adapter until terminal acknowledgement and idle.
        // A deferred absence also prevents its readback from publishing old data.
        state.deferredBridge = { bridge: undefined };
        enterSessionRecovery(state, mutation.session, {
          message: tavernText("Enable the Workshop script to open Workshop."),
          reloadLabel: tavernText("Reload"),
        });
      } else {
        state.deferredBridge = null;
        terminateSession(state, 'closed');
        if (state.modal) showRecovery(state.modal, tavernText("Enable the Workshop script to open Workshop."));
      }
      settleContentRuntimeAttempt(state, attempt, { status: 'api-stale' });
    },
    installSlashCommand() {
      registerWorkshopSlashCommand(window, open);
    },
  });

  ensureStyles(document);
  ensureLifecycleListener(state);
  ensureThemeObservation();
  state.listeners.listen(window, 'pagehide', revokeOnPageHide);

  return runtime;
}

export type WorkshopTavernHostOptions = Readonly<{
  /** Runs the runtime's timers and lifetimes; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

export function installWorkshopTavernHost(
  registration: WorkshopTavernRuntimeRegistration,
  targetWindow: Window = window,
  publicKeyRegistry: unknown = null,
  sentryDsn: unknown = null,
  options: WorkshopTavernHostOptions = {},
): DaoyuanWorkshopRuntime {
  const target = targetWindow as Window & Record<string, unknown>;
  if (targetWindow !== window) {
    throw new TypeError('Workshop controller must execute in the target window');
  }
  const existingRuntime = readWorkshopTavernGlobal(target, WORKSHOP_TAVERN_RUNTIME_KEY);
  const existingPublicApi = readWorkshopTavernGlobal(target, DAOYUAN_WORKSHOP_PUBLIC_API_KEY);
  const inspected = inspectDaoyuanWorkshopRuntime(existingRuntime, existingPublicApi);
  if (inspected.kind === 'current') {
    requireMatchingWorkshopRuntime(inspected.runtime, registration);
    inspected.runtime.registerBridge(registration);
    return inspected.runtime;
  }
  if (inspected.kind !== 'absent') {
    throw new WorkshopRuntimeAdmissionError(inspected.kind);
  }

  const runtime = createRuntime(registration, publicKeyRegistry, options.runner ?? liveRunner);
  configureWorkshopTavernSentryReporter(sentryDsn, runtime.lifecycle.registration);
  target[WORKSHOP_TAVERN_RUNTIME_KEY] = runtime;
  try {
    runtime.registerBridge(registration);
  } catch (error) {
    runtime.uninstall();
    throw error;
  }
  return runtime;
}
