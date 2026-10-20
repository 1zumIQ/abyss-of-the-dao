import 'server-only';

import {
  configureSync,
  getLogger,
  type LogRecord,
  type Sink,
} from '@logtape/logtape';
import { getSentrySink, type SentryNamespace } from '@logtape/sentry';

import {
  createSanitizedWorkshopFailure,
  isErrorObject,
  markWorkshopErrorReported,
  sanitizedWorkshopFailureSchema,
  type SanitizedWorkshopFailure,
  type WorkshopFailureContext,
  type WorkshopFailureEnvironment,
  type WorkshopFailureRuntime,
} from '@/platform/observability';
import { enrichWorkshopFailureContext } from './failure-phase';

const FAILURE_CATEGORY = ['daoyuan', 'workshop', 'failure'];

const configurationSymbol = Symbol.for('daoyuan.workshop.logtape.configured');

type ConfigurationGlobal = typeof globalThis & {
  [configurationSymbol]?: true;
};

type SafeConsole = Pick<Console, 'error' | 'warn'>;

const INTERNAL_FAILURE = Object.freeze({
  schemaVersion: 1,
  event: 'workshop.observability.internal_failure',
  level: 'error',
});

const MAX_LOGGED_EXCEPTION_DEPTH = 5;
const MAX_LOGGED_TEXT_LENGTH = 4_096;
const LOGGED_EXCEPTION_KEYS = [
  'name', 'message', 'code', 'status', 'retryable', 'overloaded', 'remote', 'stack',
] as const;

type LoggedException = Partial<Record<
  typeof LOGGED_EXCEPTION_KEYS[number],
  string | number | boolean
>>;

type WorkshopFailureLog = SanitizedWorkshopFailure & Readonly<{
  exception?: readonly LoggedException[];
}>;

function readErrorProperty(error: object, key: string): unknown {
  try {
    return Reflect.get(error, key);
  } catch {
    return undefined;
  }
}

/** Signed URLs carry credentials in their query; the rest is diagnostic. */
function loggedText(value: string): string {
  return value
    .replace(/(https?:\/\/[^\s?#]*)\?[^\s#]*/gu, '$1?[redacted]')
    .slice(0, MAX_LOGGED_TEXT_LENGTH);
}

/**
 * The reported error and its causes: identity, provider code/status and the
 * documented Workers retry flags. Other properties and request data are not read.
 */
function describeLoggedException(error: Error): LoggedException[] {
  const chain: LoggedException[] = [];
  const seen = new Set<object>();
  for (
    let current: unknown = error;
    isErrorObject(current) && !seen.has(current) && seen.size < MAX_LOGGED_EXCEPTION_DEPTH;
    current = readErrorProperty(current, 'cause')
  ) {
    seen.add(current);
    const entry: LoggedException = {};
    for (const key of LOGGED_EXCEPTION_KEYS) {
      const value = readErrorProperty(current, key);
      if (typeof value === 'string') entry[key] = loggedText(value);
      else if (typeof value === 'boolean' || Number.isSafeInteger(value)) entry[key] = value as number | boolean;
    }
    chain.push(entry);
  }
  return chain;
}

function writeJson(
  output: SafeConsole,
  level: LogRecord['level'],
  value: WorkshopFailureLog,
): void {
  try {
    const serialized = JSON.stringify(value);
    if (level === 'warning') output.warn(serialized);
    else output.error(serialized);
  } catch {
    try {
      output.error(JSON.stringify(INTERNAL_FAILURE));
    } catch {
      // Observability must never replace application control flow.
    }
  }
}

export function createWorkshopSafeConsoleSink(
  output: SafeConsole = console,
): Sink {
  return (record) => {
    try {
      const parsed = sanitizedWorkshopFailureSchema.safeParse(
        record.properties.failure,
      );
      if (!parsed.success) {
        output.error(JSON.stringify(INTERNAL_FAILURE));
        return;
      }
      const exception = record.properties.exception;
      writeJson(output, record.level, isErrorObject(exception)
        ? { ...parsed.data, exception: describeLoggedException(exception) }
        : parsed.data);
    } catch {
      try {
        output.error(JSON.stringify(INTERNAL_FAILURE));
      } catch {
        // A broken console is not an application failure.
      }
    }
  };
}

function createMetaSink(output: SafeConsole = console): Sink {
  return () => {
    try {
      output.error(JSON.stringify(INTERNAL_FAILURE));
    } catch {
      // Meta logging is deliberately terminal and non-recursive.
    }
  };
}

function sanitizeSentryRecord(record: LogRecord): LogRecord | null {
  try {
    if (
      record.category.length < FAILURE_CATEGORY.length + 1
      || !FAILURE_CATEGORY.every((part, index) => record.category[index] === part)
      || (record.level !== 'error' && record.level !== 'fatal')
    ) return null;
    const parsed = sanitizedWorkshopFailureSchema.safeParse(
      record.properties.failure,
    );
    if (!parsed.success || (
      parsed.data.boundary === 'next-request'
      && parsed.data.subsystem === 'observability'
      && parsed.data.operation === 'handle_next_request'
    )) return null;
    const exception = record.properties.exception;
    return Object.freeze({
      category: [...FAILURE_CATEGORY, parsed.data.subsystem],
      level: record.level,
      message: ['Workshop server failure'],
      rawMessage: 'Workshop server failure',
      timestamp: Number.isFinite(record.timestamp) ? record.timestamp : Date.now(),
      properties: {
        failure: parsed.data,
        ...(isErrorObject(exception) ? { exception } : {}),
      },
    });
  } catch {
    return null;
  }
}

export function configureWorkshopServerObservability(options: Readonly<{
  sentry?: SentryNamespace;
}> = {}): void {
  const configurationGlobal = globalThis as ConfigurationGlobal;
  if (configurationGlobal[configurationSymbol]) return;
  configurationGlobal[configurationSymbol] = true;
  try {
    const sinks: Record<string, Sink> = {
      local: createWorkshopSafeConsoleSink(),
      meta: createMetaSink(),
    };
    if (options.sentry !== undefined) {
      sinks.sentry = getSentrySink({
        sentry: options.sentry,
        breadcrumbs: false,
        errorPropertyNames: ['exception'],
        beforeSend: sanitizeSentryRecord,
      });
    }
    configureSync({
      sinks,
      loggers: [
        {
          category: FAILURE_CATEGORY,
          sinks: options.sentry === undefined ? ['local'] : ['local', 'sentry'],
          lowestLevel: 'warning',
          parentSinks: 'override',
        },
        {
          category: ['logtape', 'meta'],
          sinks: ['meta'],
          lowestLevel: 'error',
          parentSinks: 'override',
        },
      ],
    });
  } catch {
    try {
      console.error(JSON.stringify(INTERNAL_FAILURE));
    } catch {
      // Initialization remains best-effort.
    }
  }
}

export function reportWorkshopServerFailure(
  error: unknown,
  runtime: WorkshopFailureRuntime,
  context: WorkshopFailureContext,
  environment: WorkshopFailureEnvironment = 'unknown',
): SanitizedWorkshopFailure | null {
  try {
    const failure = createSanitizedWorkshopFailure(
      error,
      runtime,
      enrichWorkshopFailureContext(error, context),
      environment,
    );
    if (failure === null) return null;
    if (markWorkshopErrorReported(error, failure.level)) return null;
    const logger = getLogger([...FAILURE_CATEGORY, failure.subsystem]);
    const properties = {
      failure,
      ...(failure.level === 'warning' || !isErrorObject(error)
        ? {}
        : { exception: error }),
    };
    if (failure.level === 'warning') logger.warn('Workshop server failure', properties);
    else if (failure.level === 'fatal') logger.fatal('Workshop server failure', properties);
    else logger.error('Workshop server failure', properties);
    return failure;
  } catch {
    return null;
  }
}
