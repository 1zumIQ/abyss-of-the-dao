import { hasNativeSubtleCrypto } from '@daoyuan/crypto/native';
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

/** A deployment's reporter is configured only when its flag is exactly `true` and the DSN is valid. */
export function readEnabledSentryDsn(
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
    pageOrigin: target.location.origin,
    // An HTTPS iframe can still lack a secure context beneath an HTTP host.
    // Keep origin evidence without collecting the host's path or query.
    referrerOrigin: target.document.referrer === ''
      ? undefined : new URL(target.document.referrer).origin,
    ancestorOrigins: Array.from(target.location.ancestorOrigins ?? []),
    documentVisibility: target.document.visibilityState,
    engineVersion: chromiumVersion ?? webkitVersion,
    ...(androidWebview ? { webview: 'Android WebView', webviewVersion: chromiumVersion } : {}),
    capabilities: {
      worker: 'Worker' in target,
      webAssembly: 'WebAssembly' in target,
      sharedArrayBuffer: 'SharedArrayBuffer' in target,
      structuredClone: 'structuredClone' in target,
      messageChannel: 'MessageChannel' in target,
      cryptoSubtle: hasNativeSubtleCrypto(target),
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

/** These runtime messages can share a renderer stack but describe different failures. */
export function sentryRuntimeFailureKind(
  event: SentryEventText,
): 'network-connection-lost' | 'render-aborted' | undefined {
  switch (event.exception?.values?.at(-1)?.value) {
    case 'Network connection lost.': return 'network-connection-lost';
    case 'The render was aborted by the server without a reason.': return 'render-aborted';
    default: return undefined;
  }
}

const MAX_REDACTION_DEPTH = 16;
const MAX_DIAGNOSTIC_TEXT_CHARS = 4_096;
const MAX_DIAGNOSTIC_TOTAL_TEXT_CHARS = 28_672;
const MAX_DIAGNOSTIC_LABEL_CHARS = 4_096;
const MAX_DIAGNOSTIC_COLLECTION_ITEMS = 50;
const MAX_DIAGNOSTIC_NODES = 512;
const MAX_DIAGNOSTIC_KEY_CHARS = 128;
const CREDENTIAL_PROPERTY = /(?:authorization|cookie|password|secret|token|apikey|credential|privatekey|sessionkey|signature)$/iu;

type DiagnosticBudget = { textChars: number; labelChars: number; nodes: number };

function redactValue(value: unknown, ancestors: readonly object[], budget: DiagnosticBudget): unknown {
  if (budget.nodes === 0) return '[Truncated: diagnostic node budget]';
  budget.nodes -= 1;
  if (typeof value === 'string') {
    const text = redactUrlQueries(value);
    // Reserve a bounded part of the budget for labels and identities so a large
    // failing input cannot consume their space. Both pools have a total limit.
    const pool = text.length <= 256 ? 'labelChars' : 'textChars';
    const retained = Math.min(text.length, MAX_DIAGNOSTIC_TEXT_CHARS, budget[pool]);
    budget[pool] -= retained;
    return retained === text.length ? text
      : `${text.slice(0, retained)} [Truncated: ${text.length} characters total]`;
  }
  if (typeof value !== 'object' || value === null) return value;
  if (ancestors.includes(value)) return '[Circular]';
  if (ancestors.length >= MAX_REDACTION_DEPTH) return '[Truncated]';
  const nested = [...ancestors, value];
  if (Array.isArray(value)) {
    const items: unknown[] = [];
    for (const item of value) {
      if (items.length === MAX_DIAGNOSTIC_COLLECTION_ITEMS || budget.nodes === 0) break;
      items.push(redactValue(item, nested, budget));
    }
    if (value.length > items.length) items.push({
      _diagnosticTruncation: { totalItems: value.length, omittedItems: value.length - items.length },
    });
    return items;
  }
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return value;
  const entries = Object.entries(value);
  const result: Record<string, unknown> = {};
  let includedFields = 0;
  for (const [key, item] of entries) {
    if (includedFields === MAX_DIAGNOSTIC_COLLECTION_ITEMS || budget.nodes === 0) break;
    if (key.length > MAX_DIAGNOSTIC_KEY_CHARS) continue;
    Object.defineProperty(result, key, { enumerable: true, configurable: true, writable: true,
      value: CREDENTIAL_PROPERTY.test(key.replaceAll(/[-_]/gu, ''))
        ? '[Redacted]' : redactValue(item, nested, budget),
    });
    includedFields += 1;
  }
  if (entries.length > includedFields) {
    result._diagnosticTruncation = {
      totalFields: entries.length, omittedFields: entries.length - includedFields,
    };
  }
  return result;
}

function redacted<T extends object>(value: T, budget: DiagnosticBudget): T {
  if (budget.nodes === 0) return { _diagnosticTruncation: { reason: 'event-node-budget' } } as T;
  return redactValue(value, [], budget) as T;
}

/**
 * Replaces every http(s) URL query in an event's error text — messages, exception
 * values including linked causes, breadcrumbs, extra data and contexts — with
 * `?[Redacted]`, because signed URLs carry credentials there. Credential-valued
 * properties are redacted by name; diagnostic fields such as token counts remain.
 * Context excerpts and collections are bounded with explicit truncation totals;
 * exception values and source frames retain the SDK's own limits.
 */
export function redactSentryEventUrlQueries<T extends SentryEventText>(event: T): T {
  const values = event.exception?.values;
  const budget = {
    textChars: MAX_DIAGNOSTIC_TOTAL_TEXT_CHARS,
    labelChars: MAX_DIAGNOSTIC_LABEL_CHARS,
    nodes: MAX_DIAGNOSTIC_NODES,
  };
  // Owner contexts (including workload summaries) precede incidental extra data.
  const contexts = event.contexts === undefined ? undefined : redacted(event.contexts, budget);
  const extra = event.extra === undefined ? undefined : redacted(event.extra, budget);
  return {
    ...event,
    ...(event.message === undefined ? {} : { message: redactUrlQueries(event.message) }),
    ...(event.logentry === undefined ? {} : { logentry: redacted(event.logentry, budget) }),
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
        ...(breadcrumb.data === undefined ? {} : { data: redacted(breadcrumb.data, budget) }),
      })),
    }),
    ...(event.extra === undefined ? {} : { extra }),
    ...(event.contexts === undefined ? {} : { contexts }),
  };
}
