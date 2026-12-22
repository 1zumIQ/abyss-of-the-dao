import {
  AUTH_BROWSER_SCHEMA_VERSION,
  readAuthFailureId,
  AUTH_PENDING_REDIRECT_STORAGE_KEY,
  AUTH_RESULT_CHANNEL_NAME,
  AUTH_SESSION_CHANNEL_NAME,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  EXTERNAL_AUTH_FRAME_SOURCE,
  EXTERNAL_AUTH_SCHEMA_VERSION,
  EMBED_COOKIE_PROBE_SCHEMA_VERSION,
  DPOP_CONSUMER_SCHEMA_VERSION,
  decodeAuthResultChannelMessage,
  decodeAuthSessionBroadcast,
  authSessionResponseCodec,
  externalAuthAttemptCreateResponseCodec,
  externalAuthAttemptResultResponseCodec,
  decodeExternalAuthHostCapability,
  embedCookieProbeResponseCodec,
  dpopAttemptCreateResponseCodec,
  dpopAttemptResultResponseCodec,
  dpopTokenExchangeErrorCodec,
  dpopTokenExchangeSuccessCodec,
  decodePendingAuthRedirect,
  encodeAuthSessionBroadcast,
  encodeEmbedBootstrapRequest,
  encodeEmbedCookieProbeRequest,
  encodeDpopAttemptResultRequest,
  encodeDpopTokenExchangeRequest,
  encodeDiscordAuthStartRequest,
  encodeExternalAuthAttemptCreateRequest,
  encodeExternalAuthAttemptResultRequest,
  encodeExternalAuthCapabilityRequest,
  encodeExternalAuthOpenRequest,
  decodeExternalAuthOpenFailure,
  encodePendingAuthRedirect,
  normalizeAuthReturnToLocation,
  resolveAuthResultMessage,
  workshopAuthRecoveryCodec,
  type AuthSessionResponse,
  type ExternalAuthAttemptCreateResponse,
  type ExternalAuthAttemptResultResponse,
  type EmbedCookieProbeResponse,
  type BoundDpopAttemptEnvelope,
  type DpopAttemptCreateResponse,
  type DpopAttemptResultResponse,
  type DpopTokenExchangeError,
  type DpopTokenExchangeRequest,
  type DpopTokenExchangeSuccess,
  type PendingAuthRedirect,
  type ResolvedAuthResultMessage,
} from '@daoyuan/auth/contracts';
import { readResponseJson } from '@daoyuan/monitoring/request-failure';
import { observeRequestLifetime } from '@daoyuan/monitoring/request-lifetime';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { createDefaultDpopConsumerPort } from './dpop-adapter';
import { createDefaultDpopStoragePort } from './dpop-persistence';
import type {
  AuthAdapterFailure,
  AuthFailureStage,
} from './types';
import type {
  AuthClockPort,
  AuthExternalBrowserPort,
  AuthHttpPort,
  AuthHttpResult,
  AuthDpopTokenExchangeResult,
  AuthLifecyclePort,
  AuthNavigationPort,
  AuthSessionBroadcastPort,
  AuthStorageAccessPort,
  BrowserAuthPorts,
  ExternalAuthBridge,
  StorageAccessResult,
} from './ports';

const envelopeVersionSchema = z.object({
  schemaVersion: z.number().int().positive(),
});

/** All Auth HTTP entry points are same-origin; never accept correlation from a redirect elsewhere. */
function responseFailureId(response: Response): string | undefined {
  if (response.url && new URL(response.url).origin !== globalThis.location?.origin) return undefined;
  return readAuthFailureId(response.headers) ?? undefined;
}

function mapHttpFailure(stage: AuthFailureStage, status: number, failureId?: string): AuthAdapterFailure {
  if (status === 400) return { kind: 'terminal', stage, reason: 'invalid-request' };
  if (status === 401) return { kind: 'terminal', stage, reason: 'unauthorized' };
  if (status === 403) return { kind: 'terminal', stage, reason: 'forbidden' };
  if (status >= 500) return {
    kind: 'retryable', stage, reason: 'server-unavailable',
    diagnostics: { error: new Error(`Auth service returned HTTP ${status}`), status, failureId },
  };
  return {
    kind: 'terminal', stage, reason: 'unexpected-http-status', status,
    diagnostics: { error: new Error(`Auth service returned HTTP ${status}`), status, failureId },
  };
}

function classifyDecodedFailure(
  stage: AuthFailureStage,
  value: unknown,
  currentSchemaVersion: number,
  error: unknown,
  status: number,
  failureId?: string,
): AuthAdapterFailure {
  const envelope = envelopeVersionSchema.safeParse(value);
  return envelope.success && envelope.data.schemaVersion > currentSchemaVersion
    ? { kind: 'terminal', stage, reason: 'unsupported-schema', diagnostics: { error, status, failureId } }
    : { kind: 'terminal', stage, reason: 'invalid-schema', diagnostics: { error, status, failureId } };
}

/**
 * Fetches a same-origin Auth path. A rejection keeps the original error with
 * the endpoint (pathname only), time to rejection and whether `pagehide` fired
 * while pending, which separates document teardown from transport loss.
 */
const fetchAuthEndpoint = Effect.fn('auth.browser.fetch-auth-endpoint')(function* (
  path: string,
  init: RequestInit,
  stage: AuthFailureStage,
): Effect.fn.Return<Readonly<{ kind: 'response'; response: Response } | { kind: 'failure'; failure: AuthAdapterFailure }>, unknown> {
  const observed = yield* portStep(() => observeRequestLifetime(() => fetch(path, init)));
  if (observed.status === 'fulfilled') return { kind: 'response', response: observed.value };
  const error = observed.reason;
  if (init.signal?.aborted) return yield* Effect.fail(error);
  // A configured fallback path may carry a query or fragment. Sentry's
  // server-side scrubbing replaces values that contain "auth".
  const endpoint = path.split(/[?#]/, 1)[0]!.replace('/api/auth/', '/');
  const request = { endpoint, ...observed.lifetime };
  return { kind: 'failure', failure: { kind: 'retryable', stage, reason: 'network', diagnostics: { error, request } } };
});

/** The response's JSON as an Auth result. An aborted read keeps its own rejection. */
function readJsonBody(
  response: Response,
  stage: AuthFailureStage,
  signal: RequestInit['signal'],
): Effect.Effect<AuthHttpResult<unknown>, unknown> {
  return readResponseJson(response).pipe(
    Effect.map((value): AuthHttpResult<unknown> => ({ kind: 'success', value })),
    Effect.catch(({ reason, cause }): Effect.Effect<AuthHttpResult<unknown>, unknown> => {
      if (reason === 'response-interrupted' && signal?.aborted) return Effect.fail(cause);
      const diagnostics = { error: cause, status: response.status, failureId: responseFailureId(response) };
      return Effect.succeed({
        kind: 'failure',
        failure: reason === 'response-interrupted'
          ? { kind: 'retryable', stage, reason, diagnostics }
          : { kind: 'terminal', stage, reason, diagnostics },
      });
    }),
  );
}

/** Frees an unread body without waiting; the HTTP status is the failure the caller returns. */
function discardBody(response: Response): void {
  // Cancelling only frees the stream, so a cancellation that fails changes nothing.
  fork(portStep(() => response.body?.cancel()).pipe(Effect.ignore));
}

function requestJson<Value>(
  path: string,
  init: RequestInit,
  stage: AuthFailureStage,
  currentSchemaVersion: number,
  decode: (value: unknown) => Value,
): Effect.Effect<AuthHttpResult<Value>, unknown> {
  return Effect.gen(function* () {
    const fetched = yield* fetchAuthEndpoint(path, init, stage);
    if (fetched.kind === 'failure') return fetched;
    const { response } = fetched;
    if (!response.ok) {
      discardBody(response);
      return { kind: 'failure', failure: mapHttpFailure(stage, response.status, responseFailureId(response)) } as const;
    }

    const body = yield* readJsonBody(response, stage, init.signal);
    if (body.kind === 'failure') return body;
    const { value } = body;
    try {
      return { kind: 'success', value: decode(value) } as const;
    } catch (error) {
      return {
        kind: 'failure',
        failure: classifyDecodedFailure(stage, value, currentSchemaVersion, error, response.status, responseFailureId(response)),
      } as const;
    }
  }).pipe(Effect.withSpan('auth.browser.request-json'));
}

const requestEmpty = Effect.fn('auth.browser.request-empty')(function* (
  path: string,
  init: RequestInit,
  stage: AuthFailureStage,
): Effect.fn.Return<AuthHttpResult<undefined>, unknown> {
  const fetched = yield* fetchAuthEndpoint(path, init, stage);
  if (fetched.kind === 'failure') return fetched;
  const { response } = fetched;
  if (response.status !== 204) discardBody(response);
  return response.status === 204
    ? { kind: 'success', value: undefined }
    : { kind: 'failure', failure: mapHttpFailure(stage, response.status, responseFailureId(response)) };
});

export type DefaultBrowserAuthPortsOptions = Readonly<{
  sessionFallbackPath?: string;
  runner?: EffectRunner;
}>;

/**
 * Retries a session read up to three times, after about 0.5, 1 and 2 seconds.
 * A page often returns before its device has reconnected, and that first read
 * is rejected at once. The delays end well inside the facade's ten-second
 * sign-in deadlines.
 */
const sessionReadBackoff = Schedule.max([Schedule.exponential('500 millis'), Schedule.recurs(3)]).pipe(
  Schedule.jittered,
);

function isRetryableFailure(result: AuthHttpResult<unknown>): boolean {
  return result.kind === 'failure' && result.failure.kind === 'retryable';
}

/** Says how many reads were made, so a report tells a failed recovery from a first failure. */
function withAttempts<Value>(result: AuthHttpResult<Value>, attempts: number): AuthHttpResult<Value> {
  return result.kind === 'failure' && result.failure.diagnostics !== undefined
    ? { kind: 'failure', failure: { ...result.failure, diagnostics: { ...result.failure.diagnostics, attempts } } }
    : result;
}

function requireSameOriginSessionPath(value: string): string {
  const base = new URL('https://auth.daoyuan.invalid');
  const resolved = new URL(value, base);
  if (
    !value.startsWith('/')
    || value.startsWith('//')
    || resolved.origin !== base.origin
    || `${resolved.pathname}${resolved.search}${resolved.hash}` !== value
  ) {
    throw new TypeError('sessionFallbackPath must be a same-origin absolute path');
  }
  return value;
}

function isMissingSessionEndpoint(
  result: AuthHttpResult<AuthSessionResponse>,
): boolean {
  return result.kind === 'failure'
    && result.failure.kind === 'terminal'
    && result.failure.reason === 'unexpected-http-status'
    && result.failure.status === 404;
}

function createHttpPort(
  options: DefaultBrowserAuthPortsOptions = {},
): AuthHttpPort {
  const sessionFallbackPath = options.sessionFallbackPath === undefined
    ? undefined
    : requireSameOriginSessionPath(options.sessionFallbackPath);
  return Object.freeze({
    readSession(signal) {
      let attempts = 0;
      return runPromise(Effect.gen(function* () {
        attempts += 1;
        const requestOptions: RequestInit = {
          credentials: 'include',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          ...(signal ? { signal } : {}),
        };
        const primary = yield* requestJson<AuthSessionResponse>(
          '/api/auth/session',
          requestOptions,
          'session-confirmation',
          AUTH_BROWSER_SCHEMA_VERSION,
          (value) => authSessionResponseCodec.decode(value).data,
        );
        return sessionFallbackPath && isMissingSessionEndpoint(primary) ? (yield* requestJson<AuthSessionResponse>(
              sessionFallbackPath,
              requestOptions,
              'session-confirmation',
              AUTH_BROWSER_SCHEMA_VERSION,
              (value) => authSessionResponseCodec.decode(value).data,
            )) : primary;
      }).pipe(
        Effect.repeat({ schedule: sessionReadBackoff, while: isRetryableFailure }),
        Effect.map((result) => withAttempts(result, attempts)),
      ), { runner: options.runner, signal });
    },
    probeEmbedCookie(signal) {
      return runPromise(Effect.gen(function* () {
        const issued = yield* requestJson<EmbedCookieProbeResponse>(
          '/api/auth/embed/cookie-probe',
          {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(encodeEmbedCookieProbeRequest({
              operation: 'issue',
            })),
            signal,
          },
          'capability-probe',
          EMBED_COOKIE_PROBE_SCHEMA_VERSION,
          (value) => embedCookieProbeResponseCodec.decode(value).data,
        );
        if (issued.kind === 'failure') return issued;
        if (issued.value.operation !== 'issued') {
          return {
            kind: 'failure',
            failure: {
              kind: 'terminal',
              stage: 'capability-probe',
              reason: 'invalid-schema',
              diagnostics: { error: new Error('Cookie probe response has an unexpected operation') },
            },
          };
        }
        const confirmed = yield* requestJson<EmbedCookieProbeResponse>(
          '/api/auth/embed/cookie-probe',
          {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(encodeEmbedCookieProbeRequest({
              operation: 'confirm',
              challenge: issued.value.challenge,
            })),
            signal,
          },
          'capability-probe',
          EMBED_COOKIE_PROBE_SCHEMA_VERSION,
          (value) => embedCookieProbeResponseCodec.decode(value).data,
        );
        if (confirmed.kind === 'failure') return confirmed;
        if (confirmed.value.operation !== 'confirmed') {
          return {
            kind: 'failure',
            failure: {
              kind: 'terminal',
              stage: 'capability-probe',
              reason: 'invalid-schema',
              diagnostics: { error: new Error('Cookie probe response has an unexpected operation') },
            },
          };
        }
        return confirmed.value.cookieRoundTrip === 'available'
          ? { kind: 'success', value: 'available' }
          : {
              kind: 'failure',
              failure: {
                kind: 'capability-unavailable',
                reason: 'cookie-roundtrip-missed',
              },
            };
      }));
    },
    bootstrapEmbedSession(grant, signal) {
      return runPromise(requestEmpty('/api/auth/embed/bootstrap', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(encodeEmbedBootstrapRequest({ grant })),
        signal,
      }, 'credential-establishment'));
    },
    synchronizeEmbedFallback(signal) {
      return runPromise(requestEmpty('/api/auth/embed/fallback', {
        method: 'PUT',
        credentials: 'include',
        signal,
      }, 'credential-establishment'));
    },
    logout(signal) {
      return runPromise(requestEmpty('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        signal,
      }, 'credential-establishment'));
    },
    createExternalAttempt(returnTo, legalVersion, signal) {
      return runPromise(requestJson<ExternalAuthAttemptCreateResponse>(
        '/api/auth/embed/external/attempt',
        {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(encodeExternalAuthAttemptCreateRequest({
            returnTo,
            legalVersion,
          })),
          signal,
        },
        'attempt-create',
        EXTERNAL_AUTH_SCHEMA_VERSION,
        (value) => externalAuthAttemptCreateResponseCodec.decode(value).data,
      ));
    },
    pollExternalAttempt(attemptId, pollSecret, signal) {
      return runPromise(requestJson<ExternalAuthAttemptResultResponse>(
        '/api/auth/embed/external/attempt/result',
        {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(encodeExternalAuthAttemptResultRequest({
            attemptId,
            pollSecret,
          })),
          signal,
        },
        'result-poll',
        EXTERNAL_AUTH_SCHEMA_VERSION,
        (value) => externalAuthAttemptResultResponseCodec.decode(value).data,
      ));
    },
    createDpopAttempt(attempt: BoundDpopAttemptEnvelope, signal) {
      return runPromise(requestJson<DpopAttemptCreateResponse>(
        '/api/auth/dpop/attempt',
        {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(attempt),
          signal,
        },
        'attempt-create',
        DPOP_CONSUMER_SCHEMA_VERSION,
        (value) => dpopAttemptCreateResponseCodec.decode(value).data,
      ));
    },
    pollDpopAttempt(attempt, pollSecret, signal) {
      return runPromise(requestJson<DpopAttemptResultResponse>(
        '/api/auth/dpop/attempt/result',
        {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(encodeDpopAttemptResultRequest({
            attempt,
            pollSecret,
          })),
          signal,
        },
        'result-poll',
        DPOP_CONSUMER_SCHEMA_VERSION,
        (value) => dpopAttemptResultResponseCodec.decode(value).data,
      ));
    },
    exchangeDpopToken(
      request: DpopTokenExchangeRequest,
      proof: string,
      signal?: AbortSignal,
    ): Promise<AuthDpopTokenExchangeResult> {
      return runPromise(Effect.gen(function* () {
        const fetched = yield* fetchAuthEndpoint('/api/auth/dpop/token', {
          method: 'POST',
          credentials: 'omit',
          cache: 'no-store',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            DPoP: proof,
          },
          body: JSON.stringify(encodeDpopTokenExchangeRequest(request)),
          ...(signal ? { signal } : {}),
        }, 'grant-exchange');
        if (fetched.kind === 'failure') return fetched;
        const { response } = fetched;
        const body = yield* readJsonBody(response, 'grant-exchange', signal);
        if (body.kind === 'failure') return body;
        const { value } = body;
        let decoded: { error: DpopTokenExchangeError };
        try {
          if (response.ok) {
            const decoded: DpopTokenExchangeSuccess = dpopTokenExchangeSuccessCodec.decode(value).data;
            return { kind: 'success', value: decoded };
          }
          decoded = dpopTokenExchangeErrorCodec.decode(value).data;
        } catch (error) {
          return {
            kind: 'failure',
            failure: classifyDecodedFailure(
              'grant-exchange', value, DPOP_CONSUMER_SCHEMA_VERSION, error, response.status, responseFailureId(response),
            ),
          };
        }
        const expectedStatus: Readonly<Record<DpopTokenExchangeError, number>> = {
          'invalid-request': 400,
          'invalid-dpop-proof': 400,
          'reauth-required': 401,
          'consumer-not-authorized': 403,
          'rate-limited': 429,
          'service-unavailable': 503,
        };
        if (response.status !== expectedStatus[decoded.error]) {
          return {
            kind: 'failure',
            failure: {
              kind: 'terminal',
              stage: 'grant-exchange',
              reason: 'unexpected-http-status',
              status: response.status,
              diagnostics: { error: new Error('Auth token exchange returned an unexpected HTTP status'), status: response.status, failureId: responseFailureId(response) },
            },
          };
        }
        const retryAfter = Number.parseInt(response.headers.get('retry-after') ?? '', 10);
        return {
          kind: 'error',
          status: response.status,
          error: decoded.error,
          ...(decoded.error === 'service-unavailable'
            ? { diagnostics: { error: new Error('Auth service returned HTTP 503'), status: response.status, failureId: responseFailureId(response) } }
            : {}),
          ...(decoded.error === 'rate-limited' && Number.isSafeInteger(retryAfter)
            && retryAfter > 0
            ? { retryAfterSeconds: retryAfter }
            : {}),
        };
      }));
    },
  });
}

function currentReturnTo(): string {
  return normalizeAuthReturnToLocation(window.location) ?? '/';
}

function isMobileOrEmbeddedBrowser(): boolean {
  const userAgent = navigator.userAgent;
  const ipadDesktopMode = /Macintosh/iu.test(userAgent) && navigator.maxTouchPoints > 1;
  return ipadDesktopMode
    || /Android|iPhone|iPad|iPod|Mobile|; wv\)|WebView|FBAN|FBAV|Instagram|Line\//iu.test(userAgent)
    || (
      typeof window.matchMedia === 'function'
      && window.matchMedia('(pointer: coarse)').matches
      && window.innerWidth < 768
    );
}

function storePendingRedirect(pending: PendingAuthRedirect): void {
  const encoded = JSON.stringify(encodePendingAuthRedirect(pending));
  try {
    window.sessionStorage.setItem(AUTH_PENDING_REDIRECT_STORAGE_KEY, encoded);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Session Storage refuses writes in private mode, storage-partitioned frames and at quota; the validated server state still completes the redirect.
  } catch {
    // The validated server state still handles the normal redirect flow.
  }
}

function readPendingRedirect(): PendingAuthRedirect | undefined {
  try {
    const raw = window.sessionStorage.getItem(AUTH_PENDING_REDIRECT_STORAGE_KEY);
    if (!raw) return undefined;
    return decodePendingAuthRedirect(JSON.parse(raw) as unknown) ?? undefined;
  } catch {
    return undefined;
  }
}

function readStoredRedirectResult(): ResolvedAuthResultMessage | null {
  // Only Session Storage access may fail here: it is refused in private mode
  // and storage-partitioned frames, and the HttpOnly session remains available
  // to a later explicit session read. Decoding never throws.
  const pending = readPendingRedirect();
  let raw: string | null;
  try {
    raw = window.sessionStorage.getItem(AUTH_SESSION_STORAGE_RESULT_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = resolveAuthResultMessage(value, pending?.surface);
  if (!result) return null;
  try {
    window.sessionStorage.removeItem(AUTH_SESSION_STORAGE_RESULT_KEY);
    window.sessionStorage.removeItem(AUTH_PENDING_REDIRECT_STORAGE_KEY);
  } catch {
    // A result that cannot be consumed would be restored again on every load.
    return null;
  }
  return result;
}

function createNavigationPort(): AuthNavigationPort {
  return Object.freeze({
    currentOrigin: () => window.location.origin,
    currentReturnTo,
    prefersRedirect: isMobileOrEmbeddedBrowser,
    createRequestId() {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    },
    submitLoginForm(request) {
      let form: HTMLFormElement | undefined;
      try {
        const encoded = JSON.stringify(encodeDiscordAuthStartRequest(request));
        form = document.createElement('form');
        form.method = 'post';
        form.action = new URL('/api/auth/discord/start', window.location.origin).href;
        form.enctype = 'application/x-www-form-urlencoded';
        form.target = request.mode === 'popup' ? '_blank' : '_self';
        if (request.mode === 'popup') form.rel = 'opener';
        form.hidden = true;
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = 'request';
        input.value = encoded;
        form.appendChild(input);
        document.body.appendChild(form);
        form.submit();
        // Navigation is queued by the browser; removing the form synchronously
        // can cancel it before the browser has processed the submission.
        // The platform's own timer task is what orders the removal after the navigation task.
        const submittedForm = form;
        window.setTimeout(() => submittedForm.remove(), 0);
        return true;
      } catch {
        form?.remove();
        return false;
      }
    },
    submitAuthAttempt(href) {
      let link: HTMLAnchorElement | undefined;
      try {
        // The facade has verified the exact origin, path and bound attempt ID.
        // Polling owns completion, so neither an opener nor a WindowProxy is needed.
        link = document.createElement('a');
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.hidden = true;
        document.body.appendChild(link);
        link.click();
        // As for the form: the platform's own timer task orders the removal after the navigation.
        const submittedLink = link;
        window.setTimeout(() => submittedLink.remove(), 0);
        return true;
      } catch {
        link?.remove();
        return false;
      }
    },
    popupSource(source) {
      if (typeof source !== 'object' || source === null) return null;
      try {
        if (source === window || source === window.parent) return null;
        const candidate = source as { window?: unknown; postMessage?: unknown };
        return candidate.window === source && typeof candidate.postMessage === 'function'
          ? source
          : null;
      } catch {
        return null;
      }
    },
    closePopup(popup) {
      try {
        (popup as Window).close();
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A popup that navigated cross-origin or was severed may refuse close(); the generation is cancelled either way.
      } catch {
        // The generation is still cancelled even if the popup rejects access.
      }
    },
    isPopupClosed(popup) {
      if (!popup) return true;
      try {
        return (popup as Window).closed;
      } catch {
        return false;
      }
    },
    isPopupSource(popup, source) {
      return source === popup;
    },
    storePendingRedirect,
    readStoredRedirectResult,
    subscribeWindowMessages(listener) {
      const onMessage = (event: MessageEvent<unknown>) => {
        listener({ data: event.data, origin: event.origin, source: event.source });
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
    },
    subscribeResultChannel(listener) {
      const onMessage = (event: MessageEvent<unknown>) => {
        const decoded = decodeAuthResultChannelMessage(event.data);
        if (decoded) listener(decoded);
      };
      let channel: BroadcastChannel;
      try {
        channel = new BroadcastChannel(AUTH_RESULT_CHANNEL_NAME);
      } catch {
        // The opener transport can still deliver the callback result.
        return () => undefined;
      }
      channel.addEventListener('message', onMessage);
      return () => {
        channel.removeEventListener('message', onMessage);
        channel.close();
      };
    },
  });
}

function createStorageAccessPort(): AuthStorageAccessPort {
  let granted = false;
  return Object.freeze({
    query() {
      if (granted) return Promise.resolve(true);
      if (typeof document.hasStorageAccess !== 'function') return Promise.resolve(false);
      return runPromise(portStep(() => document.hasStorageAccess()).pipe(
        Effect.tap((access) => Effect.sync(() => { granted = access; })),
        // A query the browser refuses reads as no access; a later request asks again.
        Effect.orElseSucceed(() => false),
      ));
    },
    request(onResult) {
      const report = (result: StorageAccessResult): StorageAccessResult => {
        onResult?.(result);
        return result;
      };
      if (granted) return Promise.resolve(report({ attempted: false, granted: true }));
      if (typeof document.requestStorageAccess !== 'function') {
        return Promise.resolve(report({ attempted: false, granted: false }));
      }
      let nativeRequest: Promise<void>;
      try {
        nativeRequest = document.requestStorageAccess();
      } catch {
        return Promise.resolve(report({ attempted: true, granted: false }));
      }
      // WebKit associates the granted gesture with this native fulfillment
      // handler; an outer async continuation can lose it before navigation.
      // oxlint-disable-next-line daoyuan-effect/no-promise-plumbing -- the continuation must run in the native fulfillment handler, which an Effect step would leave
      return nativeRequest.then(() => {
        granted = true;
        return report({ attempted: true, granted: true });
      }, () => report({ attempted: true, granted: false }));
    },
  });
}

function createExternalBrowserPort(): AuthExternalBrowserPort {
  let activeBridge: ExternalAuthBridge | null = null;
  let recoveryEnabled = false;
  const listeners = new Set<(bridge: ExternalAuthBridge) => void>();
  const openFailureListeners = new Set<Readonly<{ bridge: ExternalAuthBridge; listener: () => void }>>();
  let listening = false;
  const parent = (): Window => window.parent;
  const onMessage = (event: MessageEvent<unknown>) => {
    if (event.source !== parent() || event.origin.length === 0) return;
    const targetOrigin = event.origin === 'null' ? '*' : event.origin;
    const fromActiveParent = activeBridge?.parent === event.source
      && activeBridge?.targetOrigin === targetOrigin;
    const openFailure = decodeExternalAuthOpenFailure(event.data);
    if (openFailure) {
      if (!fromActiveParent) return;
      for (const subscription of [...openFailureListeners]) {
        if (subscription.bridge.bridgeId === openFailure.bridgeId) subscription.listener();
      }
      return;
    }
    const recovery = workshopAuthRecoveryCodec.safeDecode(event.data);
    if (recovery.success && recovery.data.data.type === 'workshop-recovery-capability') {
      if (fromActiveParent && activeBridge?.bridgeId === recovery.data.data.bridgeId) {
        recoveryEnabled = true;
      }
      return;
    }
    const capability = decodeExternalAuthHostCapability(event.data);
    if (!capability) return;
    if (!fromActiveParent || activeBridge?.bridgeId !== capability.bridgeId) {
      recoveryEnabled = false;
    }
    const bridge: ExternalAuthBridge = Object.freeze({
      bridgeId: capability.bridgeId,
      parent: event.source as object,
      targetOrigin,
    });
    activeBridge = bridge;
    for (const listener of listeners) listener(bridge);
  };
  return Object.freeze({
    currentCapability: () => activeBridge,
    openWorkshop(returnTo) {
      const bridge = activeBridge;
      if (!recoveryEnabled || !bridge || parent() !== bridge.parent) return false;
      try {
        parent().postMessage(workshopAuthRecoveryCodec.encode({
          source: EXTERNAL_AUTH_FRAME_SOURCE,
          type: 'open-workshop',
          bridgeId: bridge.bridgeId,
          returnTo,
        }), bridge.targetOrigin);
        return true;
      } catch {
        return false;
      }
    },
    open(bridge, href) {
      if (parent() !== bridge.parent) return false;
      try {
        parent().postMessage(encodeExternalAuthOpenRequest({
          source: EXTERNAL_AUTH_FRAME_SOURCE,
          type: 'open-external-auth',
          bridgeId: bridge.bridgeId,
          href,
        }), bridge.targetOrigin);
        return true;
      } catch {
        return false;
      }
    },
    subscribeOpenFailure(bridge, listener) {
      // A bridge exists only while a capability subscription listens for messages.
      const subscription = Object.freeze({ bridge, listener });
      openFailureListeners.add(subscription);
      return () => {
        openFailureListeners.delete(subscription);
      };
    },
    subscribeCapability(listener) {
      listeners.add(listener);
      if (!listening) {
        listening = true;
        window.addEventListener('message', onMessage);
        if (parent() !== window) {
          try {
            // Announcements may predate hydration. Ask only the actual parent;
            // old hosts ignore this additive message and keep their ready path.
            parent().postMessage(encodeExternalAuthCapabilityRequest({
              source: EXTERNAL_AUTH_FRAME_SOURCE,
              type: 'request-external-auth-capability',
            }), '*');
            // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- postMessage to a detached parent throws; such a parent cannot provide a capability and the frame keeps waiting for an announcement.
          } catch {
            // A detached parent cannot provide a capability.
          }
        }
      }
      return () => {
        listeners.delete(listener);
        if (listening && listeners.size === 0) {
          listening = false;
          window.removeEventListener('message', onMessage);
          activeBridge = null;
          recoveryEnabled = false;
        }
      };
    },
  });
}

function createSessionBroadcastPort(): AuthSessionBroadcastPort {
  let activeChannel: BroadcastChannel | undefined;
  return Object.freeze({
    broadcast() {
      try {
        if (activeChannel) {
          activeChannel.postMessage(encodeAuthSessionBroadcast());
          return;
        }
        const channel = new BroadcastChannel(AUTH_SESSION_CHANNEL_NAME);
        channel.postMessage(encodeAuthSessionBroadcast());
        channel.close();
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- BroadcastChannel is missing in older WebViews and refused in some sandboxed frames; other documents re-check the session on their next read.
      } catch {
        // Other documents will lazily re-check without BroadcastChannel.
      }
    },
    subscribe(listener) {
      const onMessage = (event: MessageEvent<unknown>) => {
        if (decodeAuthSessionBroadcast(event.data)) listener();
      };
      let channel: BroadcastChannel;
      try {
        channel = new BroadcastChannel(AUTH_SESSION_CHANNEL_NAME);
      } catch {
        // An explicit session read still works without cross-document refresh.
        return () => undefined;
      }
      channel.addEventListener('message', onMessage);
      activeChannel = channel;
      return () => {
        if (activeChannel === channel) activeChannel = undefined;
        channel.removeEventListener('message', onMessage);
        channel.close();
      };
    },
  });
}

function createLifecyclePort(): AuthLifecyclePort {
  return Object.freeze({
    isVisible: () => document.visibilityState !== 'hidden',
    subscribeVisible(listener) {
      const onVisible = () => {
        if (document.visibilityState !== 'hidden') listener();
      };
      window.addEventListener('focus', onVisible);
      document.addEventListener('visibilitychange', onVisible);
      return () => {
        window.removeEventListener('focus', onVisible);
        document.removeEventListener('visibilitychange', onVisible);
      };
    },
  });
}

function createClockPort(): AuthClockPort {
  return Object.freeze({ now: Date.now });
}

export function createDefaultBrowserAuthPorts(
  options: DefaultBrowserAuthPortsOptions = {},
): BrowserAuthPorts {
  return Object.freeze({
    dpop: createDefaultDpopConsumerPort(),
    dpopStorage: createDefaultDpopStoragePort(),
    http: createHttpPort(options),
    navigation: createNavigationPort(),
    storageAccess: createStorageAccessPort(),
    externalBrowser: createExternalBrowserPort(),
    sessionBroadcast: createSessionBroadcastPort(),
    lifecycle: createLifecyclePort(),
    clock: createClockPort(),
  });
}
