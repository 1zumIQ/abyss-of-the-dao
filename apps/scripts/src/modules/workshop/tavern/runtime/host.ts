import {
  WORKSHOP_TAVERN_HOST_MESSAGE_SOURCE,
  workshopTavernFrameMessageCodec,
  workshopTavernHostMessageCodec,
  type WorkshopTavernHostMessage,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import { createSillyTavernWorkshopAdapter } from '../adapters';
import { WorkshopTavernController } from '../controller';
import { createWorkshopTransportArtifactVerifier } from './artifact-verifier';
import {
  WORKSHOP_TAVERN_BRIDGE_KEY,
  WORKSHOP_TAVERN_HOST_API_KEY,
  type WorkshopTavernHostApi,
  type WorkshopTavernRuntimeRegistration,
} from './contracts';

const WORKSHOP_TAVERN_BUTTON_ID = 'daoyuan-workshop-open-button';
const WORKSHOP_TAVERN_MODAL_ID = 'daoyuan-workshop-modal';
const WORKSHOP_TAVERN_STYLE_ID = 'daoyuan-workshop-host-styles';
const WORKSHOP_TAVERN_CONNECTION_DEADLINE_MS = 5_000;
const WORKSHOP_TAVERN_OFFER_RETRY_MS = 750;

type ConnectionAttempt = {
  attemptId: string;
  channelId: string;
  sessionNonce: string;
  port: MessagePort;
  controller: WorkshopTavernController;
  stopCharacterChange: () => void;
  handshakeReceived: boolean;
};

type ActiveSession = {
  generation: number;
  iframe: HTMLIFrameElement;
  phase:
    | 'frame-loading'
    | 'offer-sent'
    | 'handshake-confirmed'
    | 'failed';
  attempt: ConnectionAttempt | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  deadlineTimer: ReturnType<typeof setTimeout> | null;
};

type ModalElements = Readonly<{
  root: HTMLDivElement;
  dialog: HTMLDivElement;
  closeButton: HTMLButtonElement;
  status: HTMLParagraphElement;
  frameSlot: HTMLDivElement;
  reloadButton: HTMLButtonElement;
  dispose(): void;
}>;

type HostState = {
  registration: WorkshopTavernRuntimeRegistration;
  publicKeyRegistry: unknown;
  generation: number;
  active: ActiveSession | null;
  modal: ModalElements | null;
  opener: HTMLElement | null;
  dismissible: boolean;
  bridge: unknown;
};

type WorkshopTavernLifecycleBridge = Readonly<{
  onChatChanged(listener: () => void): Readonly<{ stop(): void }>;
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
  const bytes = new Uint8Array(18);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}_${[...bytes]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
}

function exactOrigin(value: string): string {
  const parsed = new URL(value);
  if (
    parsed.protocol !== 'https:'
    && parsed.protocol !== 'http:'
  ) {
    throw new TypeError('Workshop origin must use HTTP(S)');
  }
  if (
    parsed.origin !== value
    || parsed.username !== ''
    || parsed.password !== ''
    || parsed.pathname !== '/'
    || parsed.search !== ''
    || parsed.hash !== ''
  ) {
    throw new TypeError('Workshop origin must be exact');
  }
  return parsed.origin;
}

function normalizeRegistration(
  input: WorkshopTavernRuntimeRegistration,
): WorkshopTavernRuntimeRegistration {
  if (
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(input.releaseId)
    || (input.channel !== 'prod' && input.channel !== 'preview')
  ) {
    throw new TypeError('Workshop controller registration is invalid');
  }
  return Object.freeze({
    releaseId: input.releaseId,
    channel: input.channel,
    workshopOrigin: exactOrigin(input.workshopOrigin),
  });
}

function ensureStyles(document: Document): void {
  if (document.getElementById(WORKSHOP_TAVERN_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = WORKSHOP_TAVERN_STYLE_ID;
  style.textContent = `
    .daoyuan-workshop-host-button {
      position: fixed;
      right: clamp(0.75rem, 2vw, 1.5rem);
      bottom: clamp(0.75rem, 2vw, 1.5rem);
      z-index: 2147483000;
      min-height: 2.75rem;
      padding: 0.625rem 1rem;
      border: 0.0625rem solid color-mix(in srgb, currentColor 30%, transparent);
      border-radius: 999rem;
      color: inherit;
      background: Canvas;
      box-shadow: 0 0.5rem 2rem rgb(0 0 0 / 25%);
      cursor: pointer;
      font: inherit;
    }
    .daoyuan-workshop-host-modal {
      position: fixed;
      inset: 0;
      z-index: 2147483001;
      display: grid;
      place-items: center;
      padding: clamp(0.5rem, 2vw, 1.5rem);
      background: rgb(0 0 0 / 56%);
    }
    .daoyuan-workshop-host-modal[hidden] { display: none; }
    .daoyuan-workshop-host-dialog {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr);
      width: min(96vw, 90rem);
      height: min(94dvh, 70rem);
      overflow: hidden;
      border: 0.0625rem solid color-mix(in srgb, currentColor 20%, transparent);
      border-radius: clamp(0.75rem, 2vw, 1.25rem);
      color: CanvasText;
      background: Canvas;
      box-shadow: 0 1rem 4rem rgb(0 0 0 / 35%);
    }
    .daoyuan-workshop-host-header {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      min-height: 3.25rem;
      padding: 0.5rem 0.75rem;
      border-bottom: 0.0625rem solid color-mix(in srgb, currentColor 18%, transparent);
    }
    .daoyuan-workshop-host-title { margin: 0; font: 600 1rem/1.25 system-ui; }
    .daoyuan-workshop-host-status {
      min-width: 0;
      margin: 0;
      opacity: 0.72;
      font: 0.875rem/1.25 system-ui;
    }
    .daoyuan-workshop-host-header-actions {
      display: flex;
      gap: 0.5rem;
      margin-inline-start: auto;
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
    .daoyuan-workshop-host-frame-slot { min-height: 0; }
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
        width: 100vw;
        height: 100dvh;
        border: 0;
        border-radius: 0;
      }
      .daoyuan-workshop-host-status { display: none; }
    }
  `;
  document.head.append(style);
}

function createModal(document: Document, state: HostState): ModalElements {
  const root = document.createElement('div');
  root.id = WORKSHOP_TAVERN_MODAL_ID;
  root.className = 'daoyuan-workshop-host-modal';
  root.hidden = true;

  const dialog = document.createElement('div');
  dialog.className = 'daoyuan-workshop-host-dialog';
  dialog.role = 'dialog';
  dialog.ariaModal = 'true';
  dialog.setAttribute('aria-labelledby', `${WORKSHOP_TAVERN_MODAL_ID}-title`);

  const header = document.createElement('header');
  header.className = 'daoyuan-workshop-host-header';
  const title = document.createElement('h2');
  title.id = `${WORKSHOP_TAVERN_MODAL_ID}-title`;
  title.className = 'daoyuan-workshop-host-title';
  title.textContent = 'DaoYuan Workshop';
  const status = document.createElement('p');
  status.className = 'daoyuan-workshop-host-status';
  status.setAttribute('aria-live', 'polite');
  status.textContent = '正在连接本地控制器';

  const actions = document.createElement('div');
  actions.className = 'daoyuan-workshop-host-header-actions';
  const reloadButton = document.createElement('button');
  reloadButton.type = 'button';
  reloadButton.className = 'daoyuan-workshop-host-control';
  reloadButton.textContent = '重新加载';
  reloadButton.hidden = true;
  reloadButton.addEventListener('click', () => startSession(state));
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'daoyuan-workshop-host-control';
  closeButton.textContent = '关闭';
  closeButton.addEventListener('click', () => closeModal(state));
  actions.append(reloadButton, closeButton);
  header.append(title, status, actions);

  const frameSlot = document.createElement('div');
  frameSlot.className = 'daoyuan-workshop-host-frame-slot';
  dialog.append(header, frameSlot);
  root.append(dialog);
  document.body.append(root);

  root.addEventListener('click', (event) => {
    if (event.target === root) closeModal(state);
  });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !root.hidden) closeModal(state);
  };
  document.addEventListener('keydown', onKeyDown);
  return {
    root,
    dialog,
    closeButton,
    status,
    frameSlot,
    reloadButton,
    dispose: () => document.removeEventListener('keydown', onKeyDown),
  };
}

function ensureButton(document: Document, state: HostState): HTMLButtonElement {
  const existing = document.getElementById(WORKSHOP_TAVERN_BUTTON_ID);
  if (existing instanceof HTMLButtonElement) return existing;
  const button = document.createElement('button');
  button.id = WORKSHOP_TAVERN_BUTTON_ID;
  button.type = 'button';
  button.className = 'daoyuan-workshop-host-button';
  button.textContent = 'Workshop';
  button.addEventListener('click', () => {
    state.opener = button;
    openModal(state);
  });
  document.body.append(button);
  return button;
}

function disposeAttempt(attempt: ConnectionAttempt | null): void {
  if (!attempt) return;
  try {
    attempt.stopCharacterChange();
  } catch {
    // Lifecycle cleanup is best-effort per resource; never expose host errors.
  }
  try {
    attempt.controller.invalidate();
  } catch {
    // Continue closing the transport even if a host adapter misbehaves.
  }
  try {
    attempt.port.close();
  } catch {
    // The transferred peer may already have invalidated this channel.
  }
}

function disposeSession(session: ActiveSession): void {
  if (session.retryTimer !== null) clearTimeout(session.retryTimer);
  if (session.deadlineTimer !== null) clearTimeout(session.deadlineTimer);
  disposeAttempt(session.attempt);
  session.attempt = null;
  session.iframe.remove();
}

function terminateSession(state: HostState, reason: 'closed' | 'reloaded'): void {
  const session = state.active;
  if (!session) return;
  disposeSession(session);
  state.active = null;
  if (reason === 'reloaded' && state.modal) {
    state.modal.status.textContent = '控制器已重新加载，请显式重新加载会话';
    state.modal.reloadButton.hidden = false;
  }
}

function closeModal(state: HostState): void {
  if (!state.modal || !state.dismissible) return;
  terminateSession(state, 'closed');
  state.modal.root.hidden = true;
  state.opener?.focus();
  state.opener = null;
}

function openModal(state: HostState): void {
  state.modal ??= createModal(document, state);
  state.modal.root.hidden = false;
  state.modal.closeButton.focus();
  startSession(state);
}

function updateApplyState(
  state: HostState,
  message: WorkshopTavernHostMessage,
): void {
  const modal = state.modal;
  if (!modal) return;
  if (message.type === 'apply-state') {
    state.dismissible = message.dismissible;
    modal.closeButton.disabled = !message.dismissible;
    modal.status.textContent = message.state === 'mutating'
      ? '正在应用更改'
      : message.state === 'verifying'
        ? '正在核对本地结果'
        : '正在检查本地状态';
  } else if (message.type === 'result' || message.type === 'failure') {
    state.dismissible = true;
    modal.closeButton.disabled = false;
    modal.status.textContent = message.type === 'result'
      ? '本地更改已完成'
      : message.partial
        ? '操作失败，本地状态可能已部分改变'
        : '操作未完成';
  } else if (message.type === 'session-invalidated') {
    state.dismissible = true;
    modal.closeButton.disabled = false;
    modal.status.textContent = message.reason === 'character-changed'
      ? '当前角色已切换，请显式加载当前角色'
      : '当前本地会话已失效';
    modal.reloadButton.textContent = message.reason === 'character-changed'
      ? '加载当前角色'
      : '重新加载会话';
    modal.reloadButton.hidden = false;
  }
}

function failConnection(state: HostState, session: ActiveSession): void {
  if (state.active !== session) return;
  session.phase = 'failed';
  disposeSession(session);
  state.active = null;
  state.dismissible = true;
  const modal = state.modal;
  if (!modal) return;
  modal.closeButton.disabled = false;
  modal.status.textContent = '本地控制器连接失败，请重新加载';
  modal.reloadButton.textContent = '重新加载';
  modal.reloadButton.hidden = false;
}

function startConnectionAttempt(state: HostState, session: ActiveSession): void {
  if (
    state.active !== session
    || session.generation !== state.generation
    || session.phase === 'handshake-confirmed'
    || session.phase === 'failed'
    || session.iframe.contentWindow === null
  ) {
    return;
  }

  if (session.retryTimer !== null) {
    clearTimeout(session.retryTimer);
    session.retryTimer = null;
  }
  disposeAttempt(session.attempt);
  session.attempt = null;

  const attemptId = randomToken('connect');
  const channelId = randomToken('channel');
  const sessionNonce = randomToken('session');
  const portChannel = new MessageChannel();
  let controller: WorkshopTavernController;
  try {
    controller = new WorkshopTavernController({
      adapter: createSillyTavernWorkshopAdapter(state.bridge),
      artifactVerifier: createWorkshopTransportArtifactVerifier(
        state.publicKeyRegistry,
      ),
      channelId,
      sessionNonce,
      releaseId: state.registration.releaseId,
      generation: state.generation,
    });
  } catch {
    portChannel.port1.close();
    portChannel.port2.close();
    failConnection(state, session);
    return;
  }

  const attempt: ConnectionAttempt = {
    attemptId,
    channelId,
    sessionNonce,
    port: portChannel.port1,
    controller,
    stopCharacterChange: () => undefined,
    handshakeReceived: false,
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
    if (session.phase !== 'handshake-confirmed') {
      if (
        message.type !== 'ready'
        || message.actionId !== attempt.attemptId
        || message.channelId !== attempt.channelId
        || message.sessionNonce !== attempt.sessionNonce
      ) {
        failConnection(state, session);
        return;
      }
    }
    try {
      const encoded = workshopTavernHostMessageCodec.encode(message);
      const transfer = message.type === 'snapshot'
        && message.snapshotBytes.buffer instanceof ArrayBuffer
        ? [message.snapshotBytes.buffer]
        : [];
      attempt.port.postMessage(encoded, transfer);
    } catch {
      failConnection(state, session);
      return;
    }
    if (message.type === 'ready') {
      session.phase = 'handshake-confirmed';
      if (session.retryTimer !== null) clearTimeout(session.retryTimer);
      if (session.deadlineTimer !== null) clearTimeout(session.deadlineTimer);
      session.retryTimer = null;
      session.deadlineTimer = null;
      if (state.modal) state.modal.status.textContent = '本地控制器已连接';
      return;
    }
    updateApplyState(state, message);
  };

  const onMessage = (event: MessageEvent<unknown>): void => {
    if (
      state.active !== session
      || session.attempt !== attempt
      || session.generation !== state.generation
    ) {
      return;
    }
    const decoded = workshopTavernFrameMessageCodec.safeDecode(event.data);
    if (!decoded.success) {
      failConnection(state, session);
      return;
    }
    const message = decoded.data.data;
    if (
      message.channelId !== attempt.channelId
      || message.sessionNonce !== attempt.sessionNonce
    ) {
      failConnection(state, session);
      return;
    }
    if (session.phase === 'offer-sent') {
      if (
        message.type !== 'handshake'
        || message.actionId !== attempt.attemptId
        || attempt.handshakeReceived
      ) {
        failConnection(state, session);
        return;
      }
      attempt.handshakeReceived = true;
      if (session.retryTimer !== null) {
        clearTimeout(session.retryTimer);
        session.retryTimer = null;
      }
      try {
        const subscription = lifecycleBridge(state.bridge).onChatChanged(() => {
          if (
            state.active !== session
            || session.attempt !== attempt
            || session.phase !== 'handshake-confirmed'
          ) {
            return;
          }
          void controller.handleCharacterChange(postControllerMessage).catch(
            () => failConnection(state, session),
          );
        });
        attempt.stopCharacterChange = () => subscription.stop();
      } catch {
        failConnection(state, session);
        return;
      }
    } else if (message.type === 'handshake') {
      failConnection(state, session);
      return;
    }
    void controller.handle(message, postControllerMessage).catch(
      () => failConnection(state, session),
    );
  };
  portChannel.port1.addEventListener('message', onMessage);
  portChannel.port1.addEventListener('messageerror', () => {
    if (session.attempt === attempt) failConnection(state, session);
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
    capabilities: {
      captureSnapshot: true,
      prepareApply: true,
      applyPrepared: true,
      transferableArtifacts: true,
      transferableSnapshots: true,
    },
  });
  try {
    session.iframe.contentWindow.postMessage(
      offer,
      state.registration.workshopOrigin,
      [portChannel.port2],
    );
  } catch {
    failConnection(state, session);
    return;
  }
  session.retryTimer = setTimeout(() => {
    startConnectionAttempt(state, session);
  }, WORKSHOP_TAVERN_OFFER_RETRY_MS);
}

function startSession(state: HostState): void {
  const modal = state.modal;
  if (!modal || modal.root.hidden) return;
  terminateSession(state, 'closed');
  modal.reloadButton.hidden = true;
  modal.reloadButton.textContent = '重新加载';
  modal.status.textContent = '正在连接本地控制器';
  state.dismissible = true;
  modal.closeButton.disabled = false;

  const iframe = document.createElement('iframe');
  iframe.className = 'daoyuan-workshop-host-frame';
  iframe.title = 'DaoYuan Workshop';
  iframe.referrerPolicy = 'no-referrer';
  iframe.allow = 'clipboard-write; storage-access';

  const session: ActiveSession = {
    generation: state.generation,
    iframe,
    phase: 'frame-loading',
    attempt: null,
    retryTimer: null,
    deadlineTimer: null,
  };
  state.active = session;
  session.deadlineTimer = setTimeout(() => {
    failConnection(state, session);
  }, WORKSHOP_TAVERN_CONNECTION_DEADLINE_MS);

  iframe.addEventListener('load', () => {
    if (state.active !== session || iframe.contentWindow === null) return;
    if (session.phase !== 'frame-loading') {
      failConnection(state, session);
      return;
    }
    startConnectionAttempt(state, session);
  });
  iframe.addEventListener('error', () => failConnection(state, session), {
    once: true,
  });
  iframe.src = `${state.registration.workshopOrigin}`
    + '/workshop/configurations?tavernSurface=1';
  modal.frameSlot.replaceChildren(iframe);
}

function createApi(
  initial: WorkshopTavernRuntimeRegistration,
  publicKeyRegistry: unknown,
): WorkshopTavernHostApi {
  const state: HostState = {
    registration: normalizeRegistration(initial),
    publicKeyRegistry,
    generation: 0,
    active: null,
    modal: null,
    opener: null,
    dismissible: true,
    bridge: undefined,
  };
  ensureStyles(document);
  ensureButton(document, state);

  return Object.freeze({
    registerBridge(registration: WorkshopTavernRuntimeRegistration): void {
      const bridge = (window as unknown as Window & Record<string, unknown>)[
        WORKSHOP_TAVERN_BRIDGE_KEY
      ];
      if (bridge === undefined) throw new TypeError('Workshop Tavern bridge is absent');
      const normalized = normalizeRegistration(registration);
      if (
        normalized.channel !== state.registration.channel
        || normalized.workshopOrigin !== state.registration.workshopOrigin
      ) {
        throw new TypeError(
          'Workshop bootstrap does not match the loaded controller',
        );
      }
      state.registration = normalized;
      state.bridge = bridge;
      state.generation += 1;
      ensureStyles(document);
      ensureButton(document, state);
      if (state.active) terminateSession(state, 'reloaded');
    },
    open(): void {
      state.opener = document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
      openModal(state);
    },
    close(): void {
      closeModal(state);
    },
    uninstall(): void {
      if (!state.dismissible) return;
      terminateSession(state, 'closed');
      state.modal?.dispose();
      state.modal?.root.remove();
      state.modal = null;
      document.getElementById(WORKSHOP_TAVERN_BUTTON_ID)?.remove();
      document.getElementById(WORKSHOP_TAVERN_STYLE_ID)?.remove();
    },
  });
}

export function installWorkshopTavernHost(
  registration: WorkshopTavernRuntimeRegistration,
  targetWindow: Window = window,
  publicKeyRegistry: unknown = null,
): WorkshopTavernHostApi {
  const target = targetWindow as Window & {
    [WORKSHOP_TAVERN_HOST_API_KEY]?: WorkshopTavernHostApi;
  };
  const existing = target[WORKSHOP_TAVERN_HOST_API_KEY];
  if (existing) {
    existing.registerBridge(registration);
    return existing;
  }
  if (targetWindow !== window) {
    throw new TypeError('Workshop controller must execute in the target window');
  }
  const api = createApi(registration, publicKeyRegistry);
  target[WORKSHOP_TAVERN_HOST_API_KEY] = api;
  api.registerBridge(registration);
  return api;
}
