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
type FailureContext = (failure: SanitizedWorkshopFailure, write: () => void) => void;

const INTERNAL_FAILURE = Object.freeze({
  schemaVersion: 1,
  event: 'workshop.observability.internal_failure',
  level: 'error',
});

function writeJson(
  output: SafeConsole,
  level: LogRecord['level'],
  value: SanitizedWorkshopFailure,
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
  withFailureContext?: FailureContext,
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
      let written = false;
      const write = () => {
        written = true;
        writeJson(output, record.level, parsed.data);
      };
      try {
        if (withFailureContext === undefined) write();
        else withFailureContext(parsed.data, write);
      } catch {
        // A failed trace must neither suppress nor duplicate the original log.
        if (!written) write();
      }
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
  withFailureContext?: FailureContext;
}> = {}): void {
  const configurationGlobal = globalThis as ConfigurationGlobal;
  if (configurationGlobal[configurationSymbol]) return;
  configurationGlobal[configurationSymbol] = true;
  try {
    const sinks: Record<string, Sink> = {
      local: createWorkshopSafeConsoleSink(console, options.withFailureContext),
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
