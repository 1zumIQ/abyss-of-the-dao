import {
  EXTERNAL_AUTH_HOST_SOURCE,
  decodeExternalAuthCapabilityRequest,
  decodeExternalAuthOpenRequest,
  dpopAttemptIdSchema,
  encodeExternalAuthHostCapability,
  encodeExternalAuthOpenFailure,
  isExternalAuthAttemptId,
  isExternalAuthEmbedReturnTo,
  workshopAuthRecoveryCodec,
  type ExternalAuthNavigator,
} from '@daoyuan/auth/contracts';

import { findAccessibleParentWindow } from '@daoyuan/embed/host/parent-window';

export type ExternalAuthHostBridge = {
  announce(): void;
  dispose(): void;
};

export type ExternalAuthHostBridgeOptions = {
  surfaceWindow: Window;
  frameWindow: Window;
  appOrigin: string;
  navigator?: ExternalAuthNavigator;
};

type TauriTavernHostAbi = {
  abiVersion?: unknown;
  invoke?: { safeInvoke?: unknown };
};

type TauriTavernWindow = Window & {
  __TAURITAVERN__?: TauriTavernHostAbi;
};

/** The origin of an `http:`/`https:` URL, or null for anything else. */
export function normalizeHttpOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isTauriTavernHost(surfaceWindow: Window): boolean {
  const host = (surfaceWindow as TauriTavernWindow).__TAURITAVERN__;
  return Boolean(
    host
    && typeof host === 'object'
    && Number.isSafeInteger(host.abiVersion)
    && Number(host.abiVersion) >= 1
    && typeof host.invoke?.safeInvoke === 'function',
  );
}

function createBridgeId(surfaceWindow: Window): string {
  const bytes = new Uint8Array(16);
  surfaceWindow.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hasExactQuery(url: URL, expectedKeys: readonly string[]): boolean {
  const keys = [...url.searchParams.keys()];
  if (keys.length !== expectedKeys.length) return false;
  const expected = new Set(expectedKeys);
  return keys.every((key) => (
    expected.has(key) && url.searchParams.getAll(key).length === 1
  ));
}

export function isAllowedExternalAuthStartUrl(href: string, appOrigin: string): boolean {
  const normalizedOrigin = normalizeHttpOrigin(appOrigin);
  if (!normalizedOrigin) return false;
  try {
    const url = new URL(href);
    if (
      url.origin !== normalizedOrigin
      || url.username
      || url.password
      || url.pathname !== '/api/auth/discord/start'
      || url.hash
    ) return false;

    if (url.searchParams.get('mode') === 'dpop') {
      return hasExactQuery(url, ['mode', 'attemptId'])
        && dpopAttemptIdSchema.safeParse(url.searchParams.get('attemptId')).success;
    }
    if (
      !hasExactQuery(url, ['surface', 'mode', 'returnTo', 'attemptId'])
      || url.searchParams.get('surface') !== 'embed'
      || url.searchParams.get('mode') !== 'external'
    ) return false;
    const attemptId = url.searchParams.get('attemptId');
    const returnTo = url.searchParams.get('returnTo');
    if (!isExternalAuthAttemptId(attemptId) || !isExternalAuthEmbedReturnTo(returnTo)) {
      return false;
    }
    const returnUrl = new URL(returnTo, normalizedOrigin);
    return returnUrl.origin === normalizedOrigin
      && `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}` === returnTo;
  } catch {
    return false;
  }
}

function defaultNavigator(surfaceWindow: Window): ExternalAuthNavigator {
  return {
    openExternalAuth(href) {
      surfaceWindow.open(href, '_blank');
    },
  };
}

export function createExternalAuthHostBridge({
  surfaceWindow,
  frameWindow,
  appOrigin,
  navigator,
}: ExternalAuthHostBridgeOptions): ExternalAuthHostBridge | undefined {
  const normalizedOrigin = normalizeHttpOrigin(appOrigin);
  if (!normalizedOrigin) return undefined;
  // A creator may itself live in a same-origin message iframe. Keep messages
  // bound to that direct parent; only navigation uses the accessible host ABI.
  const navigationWindow = isTauriTavernHost(surfaceWindow)
    ? surfaceWindow
    : findAccessibleParentWindow(surfaceWindow, isTauriTavernHost);
  if (!navigationWindow) return undefined;
  const externalNavigator = navigator ?? defaultNavigator(navigationWindow);

  const bridgeId = createBridgeId(surfaceWindow);
  const capability = encodeExternalAuthHostCapability({
    source: EXTERNAL_AUTH_HOST_SOURCE,
    type: 'external-auth-capability',
    bridgeId,
  });
  const recoveryCapability = workshopAuthRecoveryCodec.encode({
    source: EXTERNAL_AUTH_HOST_SOURCE,
    type: 'workshop-recovery-capability',
    bridgeId,
  });
  let disposed = false;
  const postCapability = () => {
    if (disposed) return;
    try {
      frameWindow.postMessage(capability, normalizedOrigin);
      frameWindow.postMessage(recoveryCapability, normalizedOrigin);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- postMessage throws once the frame is detached or replaced between ready and announce; a replacement frame asks again.
    } catch {
      // A detached or replaced frame can disappear between ready and announce.
    }
  };
  const onMessage = (event: MessageEvent<unknown>) => {
    if (disposed || event.source !== frameWindow || event.origin !== normalizedOrigin) return;
    if (decodeExternalAuthCapabilityRequest(event.data)) {
      postCapability();
      return;
    }
    const recovery = workshopAuthRecoveryCodec.safeDecode(event.data);
    if (recovery.success && recovery.data.data.type === 'open-workshop') {
      const request = recovery.data.data;
      if (request.bridgeId !== bridgeId) return;
      try {
        externalNavigator.openExternalAuth(new URL(request.returnTo, normalizedOrigin).href);
      } catch (error) {
        // The recovery UI also exposes a copyable URL for unavailable openers.
        // The frame cannot learn why, so keep the host's reason locally.
        console.warn('[daoyuan-external-auth] The host could not open the Workshop recovery URL.', error);
      }
      return;
    }
    const message = decodeExternalAuthOpenRequest(event.data);
    if (
      !message
      || message.bridgeId !== bridgeId
      || !isAllowedExternalAuthStartUrl(message.href, normalizedOrigin)
    ) return;
    try {
      externalNavigator.openExternalAuth(message.href);
    } catch (error) {
      // The reason stays local; the frame learns only that the opener failed,
      // so it can stop waiting. An opener that returns normally proves nothing
      // either way: TauriTavern hands the URL to the system browser.
      console.warn('[daoyuan-external-auth] The host could not open the external Auth URL.', error);
      try {
        frameWindow.postMessage(encodeExternalAuthOpenFailure({
          source: EXTERNAL_AUTH_HOST_SOURCE,
          type: 'external-auth-open-failed',
          bridgeId,
        }), normalizedOrigin);
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The opener failure was already warned above; a detached frame cannot receive the notice and ends on its bounded timeout.
      } catch {
        // A detached frame keeps its bounded timeout.
      }
    }
  };
  let deferredAnnouncement: number | undefined;
  return {
    announce() {
      if (disposed) return;
      // Discovery can repeat an announced capability, never bypass the owning
      // widget/controller's ready handshake. Re-adding this listener is idempotent.
      surfaceWindow.addEventListener('message', onMessage);
      postCapability();
      if (deferredAnnouncement !== undefined) return;
      // Embed children can publish their ready event before a parent AuthProvider
      // effect subscribes. Repeat once in the next task after the mount commit.
      deferredAnnouncement = surfaceWindow.setTimeout(() => {
        deferredAnnouncement = undefined;
        postCapability();
      }, 0);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (deferredAnnouncement !== undefined) {
        surfaceWindow.clearTimeout(deferredAnnouncement);
        deferredAnnouncement = undefined;
      }
      surfaceWindow.removeEventListener('message', onMessage);
    },
  };
}
