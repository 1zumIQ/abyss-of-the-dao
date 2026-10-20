import { redactUrlQueries } from '@daoyuan/monitoring/redaction';

/** SDK normalization depth and exception message length shared by every Sentry client. */
export const SENTRY_NORMALIZE_DEPTH = 8;
export const SENTRY_MAX_VALUE_LENGTH = 16_384;

/** Canonical public HTTPS destination accepted by all Sentry reporting boundaries. */
export function parseSentryDsn(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    const projectId = url.pathname.split('/').filter(Boolean).at(-1);
    return url.protocol === 'https:'
      && /^[A-Za-z0-9_]+$/u.test(url.username)
      && url.password === ''
      && url.search === ''
      && url.hash === ''
      && !value.includes('?')
      && !value.includes('#')
      && url.toString() === value
      && projectId !== undefined
      && /^\d+$/u.test(projectId)
      ? value : null;
  } catch {
    return null;
  }
}

/** A deployment's browser reporter is configured only when its flag is exactly `true` and the DSN is valid. */
export function readBrowserSentryDsn(
  enabled: string | undefined,
  dsn: string | undefined,
): string | null {
  if (enabled !== 'true') return null;
  return parseSentryDsn(dsn);
}

/** Diagnostic facts for a consented error, without reading browser storage or page content. */
export function readBrowserDiagnosticContext(target: Window): Record<string, unknown> {
  const navigator = target.navigator;
  const userAgent = navigator.userAgent;
  const chromiumVersion = /(?:Chrome|Chromium)\/([\d.]+)/u.exec(userAgent)?.[1];
  const webkitVersion = /AppleWebKit\/([\d.]+)/u.exec(userAgent)?.[1];
  const androidWebview = /; wv\)/u.test(userAgent);
  return {
    userAgent,
    platform: navigator.platform,
    language: navigator.language,
    online: navigator.onLine,
    hardwareConcurrency: navigator.hardwareConcurrency,
    viewport: { width: target.innerWidth, height: target.innerHeight, pixelRatio: target.devicePixelRatio },
    embedded: target.parent !== target,
    secureContext: target.isSecureContext,
    crossOriginIsolated: target.crossOriginIsolated,
    engineVersion: chromiumVersion ?? webkitVersion,
    ...(androidWebview ? { webview: 'Android WebView', webviewVersion: chromiumVersion } : {}),
    capabilities: {
      worker: 'Worker' in target,
      webAssembly: 'WebAssembly' in target,
      sharedArrayBuffer: 'SharedArrayBuffer' in target,
      structuredClone: 'structuredClone' in target,
      messageChannel: 'MessageChannel' in target,
      cryptoSubtle: target.crypto?.subtle !== undefined,
    },
  };
}

/** The error text a Sentry event carries; stack frames hold code locations, not error text. */
export type SentryEventText = {
  message?: string;
  logentry?: object;
  exception?: { values?: ReadonlyArray<{ value?: string }> };
  breadcrumbs?: ReadonlyArray<{ message?: string; data?: object }>;
  extra?: object;
  contexts?: object;
};

const MAX_REDACTION_DEPTH = 16;

function redactValue(value: unknown, ancestors: readonly object[]): unknown {
  if (typeof value === 'string') return redactUrlQueries(value);
  if (typeof value !== 'object' || value === null || ancestors.includes(value)) return value;
  if (ancestors.length >= MAX_REDACTION_DEPTH) return '[Truncated]';
  const nested = [...ancestors, value];
  if (Array.isArray(value)) return value.map(item => redactValue(item, nested));
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactValue(item, nested)]));
}

function redacted<T>(value: T): T {
  return redactValue(value, []) as T;
}

/**
 * Replaces every http(s) URL query in an event's error text — messages, exception
 * values including linked causes, breadcrumbs, extra data and contexts — with
 * `?[Redacted]`, because signed URLs carry credentials there.
 */
export function redactSentryEventUrlQueries<T extends SentryEventText>(event: T): T {
  const values = event.exception?.values;
  return {
    ...event,
    ...(event.message === undefined ? {} : { message: redactUrlQueries(event.message) }),
    ...(event.logentry === undefined ? {} : { logentry: redacted(event.logentry) }),
    ...(values === undefined ? {} : {
      exception: {
        ...event.exception,
        values: values.map(exception => exception.value === undefined
          ? exception
          : { ...exception, value: redactUrlQueries(exception.value) }),
      },
    }),
    ...(event.breadcrumbs === undefined ? {} : {
      breadcrumbs: event.breadcrumbs.map(breadcrumb => ({
        ...breadcrumb,
        ...(breadcrumb.message === undefined ? {} : { message: redactUrlQueries(breadcrumb.message) }),
        ...(breadcrumb.data === undefined ? {} : { data: redacted(breadcrumb.data) }),
      })),
    }),
    ...(event.extra === undefined ? {} : { extra: redacted(event.extra) }),
    ...(event.contexts === undefined ? {} : { contexts: redacted(event.contexts) }),
  };
}
