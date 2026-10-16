import { v4 as uuidv4 } from 'uuid';
import { createExternalAuthHostBridge, type ExternalAuthHostBridge } from '@/platform/embedded';
import { ccText, CreatorError, type CreatorMessageKey } from '../i18n';
import {
  encodeOpeningDirectoryBridgeMessage,
  openingDirectoryBridgeMessageSchemaV1,
  type OpeningDirectoryErrorCode,
} from '@daoyuan/catalog/opening/bridge';
import {
  openingDirectorySchemaV1,
  type OpeningDirectoryV1,
} from '@daoyuan/catalog/opening/directory';

export type OpeningDirectoryClientState = Readonly<{
  status: 'idle' | 'loading' | 'ready' | 'access-required' | 'error';
  directory: OpeningDirectoryV1 | null;
  error: Readonly<{ code: OpeningDirectoryErrorCode; key: CreatorMessageKey }> | null;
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

/** One origin-bound read bridge and one directory per creator instance. */
export function createOpeningDirectoryClient({
  workshopOrigin,
  frameWindow,
}: Readonly<{ workshopOrigin: string; frameWindow: Window }>): OpeningDirectoryClient {
  const originUrl = new URL(workshopOrigin);
  if (!['https:', 'http:'].includes(originUrl.protocol)
    || originUrl.origin !== workshopOrigin || originUrl.username || originUrl.password) {
    throw new TypeError('Workshop origin is invalid');
  }
  const frame = frameWindow.document.createElement('iframe');
  frame.title = ccText('Workshop preset access');
  frame.src = new URL('/workshop/embed/opening-presets', workshopOrigin).href;
  frame.hidden = true;
  frame.style.cssText = 'width:100%;height:100%;border:0;color-scheme:dark;';
  let state: OpeningDirectoryClientState = { status: 'idle', directory: null, error: null };
  let nonce = uuidv4();
  let ready = false;
  let disposed = false;
  let mounted = false;
  let externalAuthBridge: ExternalAuthHostBridge | undefined;
  function disposeExternalAuthBridge() {
    externalAuthBridge?.dispose();
    externalAuthBridge = undefined;
  }
  let pending: {
    requestId: string;
    sent: boolean;
    promise: Promise<OpeningDirectoryV1>;
    resolve: (directory: OpeningDirectoryV1) => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  } | null = null;
  const listeners = new Set<(value: OpeningDirectoryClientState) => void>();

  function publish(next: OpeningDirectoryClientState) {
    state = Object.freeze(next);
    frame.hidden = next.status !== 'access-required';
    for (const listener of listeners) listener(state);
  }
  function fail(code: OpeningDirectoryErrorCode) {
    const request = pending;
    pending = null;
    if (request) clearTimeout(request.timeout);
    const accessRequired = code === 'unauthenticated' || code === 'forbidden';
    const key = errorMessages[code];
    publish({ ...state, status: accessRequired ? 'access-required' : 'error', error: { code, key } });
    request?.reject(new CreatorError(key, undefined, code === 'unavailable'
      ? `The preset directory is unavailable (${workshopOrigin}). Check the Workshop address or try again later.` : undefined));
  }
  function send() {
    if (!pending || pending.sent || !ready || !frame.contentWindow || !mounted) return;
    pending.sent = true;
    frame.contentWindow.postMessage(encodeOpeningDirectoryBridgeMessage({
      type: 'load', nonce, requestId: pending.requestId,
    }), workshopOrigin);
  }
  function requestDirectory(force = false): Promise<OpeningDirectoryV1> {
    if (disposed) return Promise.reject(new CreatorError('The preset directory reader is closed.'));
    if (pending) return pending.promise;
    if (!force && state.directory) return Promise.resolve(state.directory);
    let resolve!: (directory: OpeningDirectoryV1) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<OpeningDirectoryV1>((yes, no) => { resolve = yes; reject = no; });
    pending = {
      requestId: uuidv4(), sent: false, promise, resolve, reject,
      timeout: setTimeout(() => fail('unavailable'), 45_000),
    };
    publish({ ...state, status: 'loading', error: null });
    send();
    return promise;
  }
  function onMessage(event: MessageEvent<unknown>) {
    if (disposed || !mounted || event.origin !== workshopOrigin || event.source !== frame.contentWindow) return;
    const message = openingDirectoryBridgeMessageSchemaV1.safeParse(event.data);
    if (!message.success) return;
    const data = message.data.data;
    if (data.type === 'ready') {
      externalAuthBridge ??= createExternalAuthHostBridge({
        surfaceWindow: frameWindow, frameWindow: frame.contentWindow!, appOrigin: workshopOrigin,
      });
      externalAuthBridge?.announce();
      // Auth navigation replaces the bridge document; the next request binds it
      // with a new nonce instead of accepting any earlier response.
      nonce = uuidv4();
      ready = true;
      if (pending) pending.sent = false;
      send();
      if (!pending && state.status === 'access-required') void requestDirectory(true).catch(() => undefined);
      return;
    }
    if (!pending || data.type === 'load' || data.nonce !== nonce || data.requestId !== pending.requestId) return;
    if (data.type === 'error') { fail(data.code); return; }
    let directory: OpeningDirectoryV1;
    try { directory = openingDirectorySchemaV1.parse(JSON.parse(data.directoryBytes)); }
    catch { fail('invalid-directory'); return; }
    const request = pending;
    pending = null;
    clearTimeout(request.timeout);
    publish({ status: 'ready', directory, error: null });
    request.resolve(directory);
  }
  function onLoad() {
    // The document announces readiness after installing its message listener.
    // Keep a readiness event that arrived before iframe.onload usable.
    send();
  }
  frameWindow.addEventListener('message', onMessage);
  frame.addEventListener('load', onLoad);

  return Object.freeze({
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    mountAccess(container) {
      if (disposed) return () => undefined;
      container.append(frame);
      mounted = true;
      send();
      return () => { disposeExternalAuthBridge(); frame.remove(); mounted = false; ready = false; };
    },
    load: () => requestDirectory(),
    refresh: () => {
      if (!pending && (state.status === 'error' || state.status === 'access-required')) {
        ready = false;
        nonce = uuidv4();
        disposeExternalAuthBridge();
        frame.src = new URL('/workshop/embed/opening-presets', workshopOrigin).href;
      }
      return requestDirectory(true);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      disposeExternalAuthBridge();
      const request = pending;
      pending = null;
      if (request) { clearTimeout(request.timeout); request.reject(new CreatorError('The preset directory reader is closed.')); }
      frameWindow.removeEventListener('message', onMessage);
      frame.removeEventListener('load', onLoad);
      frame.remove();
      listeners.clear();
    },
  });
}
