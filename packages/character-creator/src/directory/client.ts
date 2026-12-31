import { v4 as uuidv4 } from 'uuid';
import * as z from 'zod';
import { systemTimers, type TimerHandle, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import { createExternalAuthHostBridge, type ExternalAuthHostBridge } from '@daoyuan/auth/external-auth-host';
import { isRegionalDenialConfirmed, probeRegionalAvailability, recordRegionalAvailability } from '@daoyuan/embed/host/regional-availability';
import { decodeEmbedRegionUnavailableMessage } from '@daoyuan/embed/protocol/regional-denial';
import { ccText, CreatorError, type CreatorMessageKey } from '../i18n';
import { creatorFailureOf, type CreatorFailure } from '../diagnostics';
import { OpeningDirectoryError } from './failure';
import { WORKSHOP_OPENING_PRESETS_EMBED_PATH } from '@daoyuan/content/workshop-identity';
import {
  encodeOpeningDirectoryBridgeMessage,
  openingDirectoryBridgeMessageSchemaV1,
  type OpeningDirectoryErrorCode,
  type OpeningDirectoryErrorEvidence,
} from '@daoyuan/domain/opening/bridge';
import {
  openingDirectorySchemaV1,
  type OpeningDirectoryV1,
} from '@daoyuan/domain/opening/directory';
import { parseHttpOrigin } from '@daoyuan/schema/origin';

export type OpeningDirectoryClientState = Readonly<{
  status: 'idle' | 'loading' | 'ready' | 'access-required' | 'error';
  directory: OpeningDirectoryV1 | null;
  error: Readonly<{ code: OpeningDirectoryErrorCode; key: CreatorMessageKey; failure?: CreatorFailure }> | null;
}>;
export type OpeningDirectoryClient = Readonly<{
  getSnapshot(): OpeningDirectoryClientState;
  subscribe(listener: (state: OpeningDirectoryClientState) => void): () => void;
  mountAccess(container: HTMLElement): () => void;
  load(): Promise<OpeningDirectoryV1>;
  refresh(): Promise<OpeningDirectoryV1>;
  dispose(): void;
}>;

const errorMessages: Record<OpeningDirectoryErrorCode, CreatorMessageKey> = {
  unauthenticated: 'Sign in to Workshop to browse presets. Current content is preserved.',
  forbidden: 'This account has no Workshop access. Switch accounts and retry.',
  unavailable: 'The preset directory is temporarily unavailable. Try again later.',
  incompatible: 'The preset directory version is incompatible. Update the creator and retry.',
  'invalid-directory': 'Preset directory validation failed. Current content is unchanged.',
};

const HANDSHAKE_TIMEOUT_MS = 12_000;
const DIRECTORY_TIMEOUT_MS = 45_000;
const restrictedMessage: CreatorMessageKey = 'Workshop presets are unavailable on this network. Switch networks and retry.';

/** What every bridge version says about the request it answers. */
const bridgeAnswerSchema = z.object({ data: z.object({ nonce: z.string(), requestId: z.string() }) });

type PendingRequest = {
  requestId: string;
  sentNonce?: string;
  probe?: AbortController;
  promise: Promise<OpeningDirectoryV1>;
  resolve: (directory: OpeningDirectoryV1) => void;
  reject: (error: Error) => void;
  timeout: TimerHandle;
};

/** One origin-bound read bridge and one directory per creator instance. */
export function createOpeningDirectoryClient({
  workshopOrigin,
  frameWindow,
  timers: chosenTimers,
}: Readonly<{
  workshopOrigin: string;
  frameWindow: Window;
  /**
   * The handshake and directory deadlines' clock; tests pass virtual timers.
   * Defaults to the system's. Only timers chosen here also time the shared
   * regional probe, which otherwise keeps the timers of the window that owns
   * it, so its deadline outlives this frame.
   */
  timers?: TimerPort;
}>): OpeningDirectoryClient {
  const timers = chosenTimers ?? systemTimers;
  const probeTimers = chosenTimers === undefined ? {} : { timers: chosenTimers };
  if (parseHttpOrigin(workshopOrigin) === null) throw new TypeError('Workshop origin is invalid');
  let container: HTMLElement | undefined;
  let frame: HTMLIFrameElement | undefined;
  let nonce: string | undefined;
  let externalAuthBridge: ExternalAuthHostBridge | undefined;
  let state: OpeningDirectoryClientState = { status: 'idle', directory: null, error: null };
  let pending: PendingRequest | null = null;
  let disposed = false;
  const listeners = new Set<(value: OpeningDirectoryClientState) => void>();

  function publish(next: OpeningDirectoryClientState) {
    state = Object.freeze(next);
    if (frame) frame.hidden = next.status !== 'access-required';
    for (const listener of listeners) listener(state);
  }
  function removeFrame() {
    frameWindow.removeEventListener('message', onMessage);
    externalAuthBridge?.dispose();
    externalAuthBridge = undefined;
    frame?.removeEventListener('error', onFrameError);
    frame?.remove();
    frame = undefined;
    nonce = undefined;
  }

  function takePending() {
    const request = pending;
    pending = null;
    if (request) {
      timers.clearTimeout(request.timeout);
      request.probe?.abort();
    }
    return request;
  }

  /**
   * `evidence` is what the Workshop bridge reported, or what this side observed
   * when no reply arrived; an older bridge reports only the code.
   */
  function fail(code: OpeningDirectoryErrorCode, evidence: OpeningDirectoryErrorEvidence & {
    handshake?: 'ready' | 'not-ready'; regionalDenial?: 'earlier iframe' | 'iframe';
  }, cause?: unknown) {
    const request = takePending();
    const accessRequired = code === 'unauthenticated' || code === 'forbidden';
    if (!accessRequired) removeFrame();
    const key = evidence.regionalDenial ? restrictedMessage : errorMessages[code];
    const facts = [`code ${code}`, evidence.regionalDenial
      ? `regional denial from ${evidence.regionalDenial}` : `bridge reason ${evidence.reason ?? 'unavailable'}`,
      ...(evidence.handshake ? [`handshake ${evidence.handshake}`] : []),
      ...(evidence.httpStatus === undefined ? [] : [`HTTP ${evidence.httpStatus}`]),
      ...(evidence.failureId ? [`Workshop failure ID ${evidence.failureId}`] : []),
      ...(evidence.retryAfterSeconds === undefined ? [] : [`retry after ${evidence.retryAfterSeconds}s`])];
    const diagnostic = `${code === 'unavailable'
      ? `The preset directory is unavailable (${workshopOrigin}). Check the Workshop address or try again later.` : key} Evidence: ${facts.join(', ')}.`;
    // Access prompts and a denied region are expected outcomes the user settles.
    const error = accessRequired || evidence.regionalDenial
      ? new CreatorError(key, undefined, diagnostic)
      : new OpeningDirectoryError(code, key, diagnostic, { cause, failureId: evidence.failureId });
    const failure = accessRequired ? undefined
      : creatorFailureOf(error, key, { operation: 'load-directory', outcome: 'draft-unchanged', subject: { workshopOrigin } });
    publish({ directory: accessRequired || evidence.regionalDenial ? null : state.directory,
      status: accessRequired ? 'access-required' : 'error', error: { code, key, ...(failure ? { failure } : {}) } });
    request?.reject(error);
  }
  function onFrameError() {
    fail('unavailable', { reason: 'transport', handshake: nonce ? 'ready' : 'not-ready' });
  }

  function connect() {
    if (!pending || pending.probe || !container) return;
    if (!frame) {
      frame = frameWindow.document.createElement('iframe');
      frame.title = ccText('Workshop preset access');
      frame.hidden = true;
      frame.style.cssText = 'width:100%;height:100%;border:0;color-scheme:dark;';
      frameWindow.addEventListener('message', onMessage);
      frame.addEventListener('error', onFrameError);
      frame.src = new URL(WORKSHOP_OPENING_PRESETS_EMBED_PATH, workshopOrigin).href;
      container.append(frame);
    }
    if (!nonce || pending.sentNonce === nonce || !frame.contentWindow) return;
    if (!pending.sentNonce) {
      timers.clearTimeout(pending.timeout);
      pending.timeout = timers.setTimeout(() => { fail('unavailable', { reason: 'timeout', handshake: 'ready' }); }, DIRECTORY_TIMEOUT_MS);
    }
    pending.sentNonce = nonce;
    frame.contentWindow.postMessage(encodeOpeningDirectoryBridgeMessage({
      type: 'load', nonce, requestId: pending.requestId,
    }), workshopOrigin);
  }

  function requestDirectory(mode: 'load' | 'refresh' | 'after-login'): Promise<OpeningDirectoryV1> {
    if (disposed) return Promise.reject(new CreatorError('The preset directory reader is closed.'));
    if (pending) return pending.promise;
    if (mode === 'load' && state.directory && (state.status === 'ready' || state.error?.code === 'invalid-directory')) {
      return Promise.resolve(state.directory);
    }
    if (state.status === 'access-required' && mode !== 'after-login') removeFrame();
    let resolve!: (directory: OpeningDirectoryV1) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<OpeningDirectoryV1>((yes, no) => { resolve = yes; reject = no; });
    const probe = mode === 'after-login' ? undefined : new AbortController();
    const request: PendingRequest = {
      requestId: uuidv4(), promise, resolve, reject, probe,
      timeout: timers.setTimeout(() => { fail('unavailable', { reason: 'timeout', handshake: 'not-ready' }); }, HANDSHAKE_TIMEOUT_MS),
    };
    pending = request;
    publish({ ...state, status: 'loading', error: null });
    if (probe) {
      void probeRegionalAvailability(frameWindow, workshopOrigin, { signal: probe.signal, forceRefresh: mode === 'refresh', ...probeTimers }).then(() => {
        if (pending !== request) return;
        request.probe = undefined;
        // The CDN marker is advisory: only the preset document's own denial, still
        // remembered from an earlier attempt, skips contacting Workshop.
        if (isRegionalDenialConfirmed(frameWindow, workshopOrigin)) fail('unavailable', { regionalDenial: 'earlier iframe' });
        else connect();
      });
    } else {
      connect();
    }
    return promise;
  }

  /** Whether a message this version cannot read is still the frame's answer to the current request. */
  function answersPending(message: unknown): boolean {
    const answer = bridgeAnswerSchema.safeParse(message);
    return answer.success && pending !== null
      && answer.data.data.nonce === pending.sentNonce && answer.data.data.requestId === pending.requestId;
  }

  function onMessage(event: MessageEvent<unknown>) {
    if (!frame?.contentWindow || event.origin !== workshopOrigin || event.source !== frame.contentWindow) return;
    if (decodeEmbedRegionUnavailableMessage(event.data)?.route === 'opening-presets') {
      recordRegionalAvailability(frameWindow, workshopOrigin, 'restricted');
      fail('unavailable', { regionalDenial: 'iframe', handshake: nonce ? 'ready' : 'not-ready' });
      return;
    }
    const message = openingDirectoryBridgeMessageSchemaV1.safeParse(event.data);
    if (!message.success) {
      // The frame also speaks the authentication protocol, so only an answer to this request fails it.
      if (answersPending(event.data)) fail('incompatible', { reason: 'response-body', handshake: 'ready' }, message.error);
      return;
    }
    const data = message.data.data;
    if (data.type === 'ready') {
      externalAuthBridge ??= createExternalAuthHostBridge({
        surfaceWindow: frameWindow, frameWindow: frame.contentWindow, appOrigin: workshopOrigin,
      });
      externalAuthBridge?.announce();
      // Auth navigation replaces the bridge document; the next request binds it
      // with a new nonce instead of accepting any earlier response.
      nonce = uuidv4();
      if (state.status === 'access-required') {
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- fail() publishes every failure of this load to the snapshot the UI shows; no caller awaits it.
        void requestDirectory('after-login').catch(() => undefined);
      } else connect();
      return;
    }
    if (!pending || data.type === 'load' || data.nonce !== pending.sentNonce || data.requestId !== pending.requestId) return;
    if (data.type === 'error') {
      const { code, reason, httpStatus, failureId, retryAfterSeconds } = data;
      fail(code, { reason, httpStatus, failureId, retryAfterSeconds });
      return;
    }
    let directory: OpeningDirectoryV1;
    try { directory = openingDirectorySchemaV1.parse(JSON.parse(data.directoryBytes)); }
    catch (error) { fail('invalid-directory', { reason: 'response-body' }, error); return; }
    const request = takePending()!;
    publish({ status: 'ready', directory, error: null });
    request.resolve(directory);
  }
  function unmount() {
    container = undefined;
    removeFrame();
    takePending()?.reject(new CreatorError('The preset directory reader is closed.'));
  }

  return Object.freeze({
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    mountAccess(element) {
      if (disposed) return () => undefined;
      container = element;
      connect();
      return () => {
        if (container !== element) return;
        unmount();
        publish({ status: 'idle', directory: null, error: null });
      };
    },
    load: () => requestDirectory('load'),
    refresh: () => requestDirectory('refresh'),
    dispose() {
      disposed = true;
      unmount();
      listeners.clear();
    },
  });
}
