import 'server-only';

import {
  configureSync,
  getLogger,
  type LogRecord,
  type Sink,
} from '@logtape/logtape';
import { getSentrySink, type SentryNamespace } from '@logtape/sentry';
import { serializeFailure, serializeFailureOrigin } from '@daoyuan/monitoring/failure-phase';
import { readInvocationFacts } from '@daoyuan/monitoring/invocation';

import {
  createSanitizedWorkshopFailure,
  markWorkshopErrorReported,
  rememberWorkshopFailureId,
} from '@daoyuan/workshop-observability/failure';
import {
  sanitizedWorkshopFailureSchema,
  type SanitizedWorkshopFailure,
  type WorkshopFailureContext,
  type WorkshopFailureEnvironment,
  type WorkshopFailureRuntime,
} from '@daoyuan/workshop-observability/failure/contract';
import { enrichWorkshopFailureContext } from './failure-phase';

const FAILURE_CATEGORY = ['daoyuan', 'workshop', 'failure'];

const configurationSymbol = Symbol.for('daoyuan.workshop.logtape.configured');

type ConfigurationGlobal = typeof globalThis & {
  [configurationSymbol]?: true;
};

type FailureConsole = Pick<Console, 'error' | 'warn'>;

const INTERNAL_FAILURE = Object.freeze({
  schemaVersion: 1,
  event: 'workshop.observability.internal_failure',
  level: 'error',
});

/** A reporting failure still carries the original exception and its owner labels. */
function writeInternalFailure(
  output: FailureConsole,
  exception?: unknown,
  context?: Pick<WorkshopFailureContext, 'boundary' | 'subsystem' | 'operation'>,
): void {
  try {
    output.error(JSON.stringify({
      ...INTERNAL_FAILURE,
      ...(context === undefined ? {} : {
        boundary: context.boundary, subsystem: context.subsystem, operation: context.operation,
      }),
      ...(exception === undefined ? {} : { exception: serializeFailure(exception) }),
      invocation: readInvocationFacts(),
    }));
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- This is the last-resort write for a failure inside reporting; a console that throws here has no channel left, and recursing would loop.
  } catch {}
}

function writeJson(
  output: FailureConsole,
  level: LogRecord['level'],
  failure: SanitizedWorkshopFailure,
  exception: unknown,
): void {
  try {
    // The invocation joins a record to its isolate's other work, which a termination leaves unnamed.
    const serialized = JSON.stringify({
      ...failure,
      ...(exception === undefined ? {} : { exception: serializeFailure(exception) }),
      invocation: readInvocationFacts(),
    });
    if (level === 'warning') output.warn(serialized);
    else output.error(serialized);
  } catch {
    writeInternalFailure(output);
  }
}

/** Writes the validated failure with the original exception that produced it and its invocation. */
export function createWorkshopConsoleSink(
  output: FailureConsole = console,
): Sink {
  return (record) => {
    try {
      const exception = record.properties.exception;
      const parsed = sanitizedWorkshopFailureSchema.safeParse(
        record.properties.failure,
      );
      if (!parsed.success) writeInternalFailure(output, exception);
      else writeJson(output, record.level, parsed.data, exception);
    } catch {
      writeInternalFailure(output);
    }
  };
}

function createMetaSink(output: FailureConsole = console): Sink {
  // LogTape reports a failed sink with its error.
  return (record) => writeInternalFailure(output, record.properties.error);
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
    const failureOrigin = serializeFailureOrigin(exception);
    return Object.freeze({
      category: [...FAILURE_CATEGORY, parsed.data.subsystem],
      level: record.level,
      message: ['Workshop server failure'],
      rawMessage: 'Workshop server failure',
      timestamp: Number.isFinite(record.timestamp) ? record.timestamp : Date.now(),
      properties: {
        failure: parsed.data,
        ...(exception === undefined ? {} : { exception }),
        ...(failureOrigin === undefined ? {} : { failureOrigin }),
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
      local: createWorkshopConsoleSink(),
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
  } catch (error) {
    // Initialization remains best-effort.
    writeInternalFailure(console, error);
  }
}

/**
 * Reports a failure in an isolate whose Workshop reporter was never installed,
 * such as an entry point that bypassed its wrapper. The failure still gets a
 * record and an ID, so a response that carries the ID resolves to it; the
 * record is an error-level line with `reporter: "unregistered"`, whatever
 * the failure's own level, so the missing installation is visible.
 */
export function reportUnregisteredWorkshopFailure(
  error: unknown,
  context: WorkshopFailureContext,
): SanitizedWorkshopFailure | null {
  try {
    const enriched = enrichWorkshopFailureContext(error, context);
    const failure = createSanitizedWorkshopFailure(error, 'cloudflare-worker', enriched)
      // An invalid owner projection must not cost the failure its record.
      ?? createSanitizedWorkshopFailure(error, 'cloudflare-worker', { ...enriched, errorProjection: { kind: 'UnknownFailure' } });
    if (failure === null) {
      writeInternalFailure(console, error, context);
      return null;
    }
    if (markWorkshopErrorReported(error, failure.level)) return null;
    rememberWorkshopFailureId(error, failure.failureId);
    console.error(JSON.stringify({
      ...failure,
      reporter: 'unregistered',
      ...(error === undefined ? {} : { exception: serializeFailure(error) }),
      invocation: readInvocationFacts(),
    }));
    return failure;
  } catch {
    writeInternalFailure(console, error, context);
    return null;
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
    if (failure === null) {
      // An invalid owner projection must not discard the failure it describes.
      writeInternalFailure(console, error, context);
      return null;
    }
    if (markWorkshopErrorReported(error, failure.level)) return null;
    rememberWorkshopFailureId(error, failure.failureId);
    const logger = getLogger([...FAILURE_CATEGORY, failure.subsystem]);
    // Sentry captures only error/fatal Error objects; the console keeps every exception.
    const properties = { failure, ...(error === undefined ? {} : { exception: error }) };
    if (failure.level === 'warning') logger.warn('Workshop server failure', properties);
    else if (failure.level === 'fatal') logger.fatal('Workshop server failure', properties);
    else logger.error('Workshop server failure', properties);
    return failure;
  } catch {
    return null;
  }
}
