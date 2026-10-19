import type {
  ErrorEvent,
  EventHint,
  StackFrame,
} from '@sentry/core';

import {
  sanitizedWorkshopFailureSchema,
  type SanitizedWorkshopFailure,
} from './contract';
import {
  projectWorkshopError,
  wasWorkshopErrorReported,
  workshopFailureFingerprint,
} from './sanitizer';

// Preserve the bounded failure cause chain and counters through SDK normalization.
export const WORKSHOP_SENTRY_NORMALIZE_DEPTH = 8;

const framePartPattern = /^[A-Za-z0-9._@+~-]{1,128}$/u;
const functionNamePattern = /^[A-Za-z0-9_$.[\]<>:+~ -]{1,160}$/u;
const operationalLabelPattern = /^[A-Za-z0-9_.:+-]{1,128}$/u;
const eventIdPattern = /^[a-f0-9]{32}$/iu;
const debugIdPattern = /^[a-f0-9-]{16,64}$/iu;
const windowsAbsolutePathPattern = /^[A-Za-z]:[\\/]/u;
const artifactRoots = new Set([
  '.next',
  '_next',
  'app',
  'assets',
  'chunks',
  'client',
  'dist',
  'node_modules',
  'server',
  'src',
  'static',
]);

function operationalLabel(value: unknown): string | undefined {
  return typeof value === 'string' && operationalLabelPattern.test(value)
    ? value
    : undefined;
}

function safeInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

function safeFrameFilename(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 1_024) return undefined;
  const candidate = value.split(/[?#]/u, 1)[0] ?? '';
  if (
    candidate.startsWith('/')
    || candidate.startsWith('\\')
    || windowsAbsolutePathPattern.test(candidate)
  ) return undefined;

  let pathname = candidate;
  try {
    const url = new URL(candidate);
    if (
      !['http:', 'https:', 'webpack:', 'webpack-internal:'].includes(url.protocol)
      || url.username !== ''
      || url.password !== ''
    ) return undefined;
    pathname = url.pathname;
  } catch {
    if (/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(candidate)) return undefined;
  }

  const rawParts = pathname.replaceAll('\\', '/').split('/');
  if (rawParts.includes('..')) return undefined;
  const parts = rawParts.filter(part => part !== '' && part !== '.');
  const rootIndex = parts.findIndex(part => artifactRoots.has(part));
  const artifactParts = rootIndex >= 0
    ? parts.slice(rootIndex, rootIndex + 8)
    : parts.length === 1
      ? parts
      : [];
  if (
    artifactParts.length === 0
    || artifactParts.some(part => !framePartPattern.test(part))
  ) {
    return undefined;
  }
  return artifactParts.join('/');
}

function sanitizeFrame(frame: StackFrame): StackFrame | null {
  const filename = safeFrameFilename(frame.filename ?? frame.abs_path);
  const functionName = typeof frame.function === 'string'
    && functionNamePattern.test(frame.function)
    ? frame.function
    : undefined;
  const lineno = safeInteger(frame.lineno);
  const colno = safeInteger(frame.colno);
  const debugId = typeof frame.debug_id === 'string'
    && debugIdPattern.test(frame.debug_id)
    ? frame.debug_id
    : undefined;
  if (
    filename === undefined
    && functionName === undefined
    && lineno === undefined
    && colno === undefined
    && debugId === undefined
  ) return null;
  return {
    ...(filename === undefined ? {} : { filename }),
    ...(functionName === undefined ? {} : { function: functionName }),
    ...(lineno === undefined ? {} : { lineno }),
    ...(colno === undefined ? {} : { colno }),
    ...(debugId === undefined ? {} : { debug_id: debugId }),
    in_app: frame.in_app === true,
  };
}

function originalErrorFrame(frame: StackFrame): StackFrame {
  return {
    ...(typeof frame.filename === 'string' ? { filename: frame.filename } : {}),
    ...(typeof frame.abs_path === 'string' ? { abs_path: frame.abs_path } : {}),
    ...(typeof frame.function === 'string' ? { function: frame.function } : {}),
    ...(typeof frame.module === 'string' ? { module: frame.module } : {}),
    ...(typeof frame.lineno === 'number' ? { lineno: frame.lineno } : {}),
    ...(typeof frame.colno === 'number' ? { colno: frame.colno } : {}),
    ...(typeof frame.in_app === 'boolean' ? { in_app: frame.in_app } : {}),
  };
}

function originalErrorException(event: ErrorEvent, error: Error): ErrorEvent['exception'] {
  const values = event.exception?.values?.slice(-6).flatMap((value) => {
    if (typeof value.type !== 'string' || typeof value.value !== 'string') return [];
    return [{
      type: value.type,
      value: value.value,
      ...(value.stacktrace?.frames === undefined
        ? {}
        : { stacktrace: { frames: value.stacktrace.frames.slice(-64).map(originalErrorFrame) } }),
    }];
  });
  return values === undefined || values.length === 0
    ? { values: [{ type: error.name, value: error.message }] }
    : { values };
}

function sanitizeDebugMeta(event: ErrorEvent): ErrorEvent['debug_meta'] {
  try {
    const images = event.debug_meta?.images?.flatMap((image) => {
      if (
        image.type !== 'sourcemap'
        || !debugIdPattern.test(image.debug_id)
      ) return [];
      const codeFile = safeFrameFilename(image.code_file);
      return codeFile === undefined
        ? []
        : [{ type: 'sourcemap' as const, code_file: codeFile, debug_id: image.debug_id }];
    }).slice(0, 64);
    return images === undefined || images.length === 0 ? undefined : { images };
  } catch {
    return undefined;
  }
}

function failureFromEvent(event: ErrorEvent): SanitizedWorkshopFailure | null {
  try {
    const candidate = event.extra?.failure ?? event.contexts?.workshop;
    const parsed = sanitizedWorkshopFailureSchema.safeParse(candidate);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function sanitizeWorkshopSentryEvent(
  event: ErrorEvent,
  hint: EventHint,
  options: Readonly<{ allowOriginalError?: boolean }> = {},
): ErrorEvent | null {
  try {
    const failure = failureFromEvent(event);
    if (failure === null && wasWorkshopErrorReported(hint.originalException)) {
      return null;
    }
    const projected = failure?.error ?? projectWorkshopError(hint.originalException);
    const frames = event.exception?.values?.flatMap(value => (
      value.stacktrace?.frames ?? []
    )).map(sanitizeFrame).filter((frame): frame is StackFrame => frame !== null)
      .slice(-64);
    const exception = event.exception === undefined
      ? undefined
      : {
          values: [{
            type: projected.kind,
            value: [projected.code ?? projected.kind, projected.reason].filter(Boolean).join(': '),
            ...(frames === undefined || frames.length === 0
              ? {}
              : { stacktrace: { frames } }),
          }],
        };
    const safeFailure = failure ?? null;
    const debugMeta = sanitizeDebugMeta(event);
    const eventId = typeof event.event_id === 'string'
      && eventIdPattern.test(event.event_id)
      ? event.event_id
      : undefined;
    const timestamp = typeof event.timestamp === 'number'
      && Number.isFinite(event.timestamp)
      ? event.timestamp
      : undefined;
    const release = operationalLabel(event.release);
    const dist = operationalLabel(event.dist);
    const environment = safeFailure !== null && safeFailure.environment !== 'unknown'
      ? safeFailure.environment : operationalLabel(event.environment);
    const sanitized: ErrorEvent = {
      type: undefined,
      ...(eventId === undefined ? {} : { event_id: eventId }),
      ...(timestamp === undefined ? {} : { timestamp }),
      level: safeFailure?.level ?? 'error',
      platform: 'javascript',
      ...(release === undefined ? {} : { release }),
      ...(dist === undefined ? {} : { dist }),
      ...(environment === undefined ? {} : { environment }),
      ...(exception === undefined ? {} : { exception }),
      ...(debugMeta === undefined ? {} : { debug_meta: debugMeta }),
      message: exception === undefined ? 'Workshop failure' : undefined,
      ...(safeFailure === null
        ? {} : { fingerprint: workshopFailureFingerprint(safeFailure) }),
      tags: {
        'workshop.failure_id': safeFailure?.failureId ?? 'framework-owned',
        'workshop.subsystem': safeFailure?.subsystem ?? 'framework',
        'workshop.operation': safeFailure?.operation ?? 'uncaught',
        ...(safeFailure?.actionId === undefined ? {} : { 'workshop.action_id': safeFailure.actionId }),
        ...(projected.code === undefined ? {} : { 'workshop.code': projected.code }),
        ...(projected.phase === undefined ? {} : { 'workshop.stage': projected.phase }),
        ...(projected.field === undefined ? {} : { 'workshop.field': projected.field }),
        ...(projected.reason === undefined ? {} : { 'workshop.reason': projected.reason }),
        ...(projected.providerStatus === undefined ? {} : { 'workshop.provider_status': String(projected.providerStatus) }),
      },
      ...(safeFailure === null
        ? {}
        : { contexts: { workshop: safeFailure } }),
    };
    return options.allowOriginalError === true && hint.originalException instanceof Error
      ? {
          ...sanitized,
          exception: originalErrorException(event, hint.originalException),
          message: undefined,
        }
      : sanitized;
  } catch {
    return null;
  }
}
