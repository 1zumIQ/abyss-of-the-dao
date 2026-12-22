import 'server-only';

import * as Sentry from '@sentry/cloudflare';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';

import {
  isReturnedToCaller,
  markObservedEntry,
  observeObjectClass,
  observeWorkerHandler,
  observeWorkflowClass,
  type EntryObservation,
  type ObservedObjectOptions,
  type WorkerHandlerShape,
} from '@daoyuan/monitoring/entry';
import { logServerFailure } from '@daoyuan/monitoring/failure-record';
import type { InvocationMarker } from '@daoyuan/monitoring/invocation';
import { isFailureRecorded } from '@daoyuan/monitoring/recorded-failures';
import { logWikiServerFailure, type WikiServerFailureRecord } from '@daoyuan/wiki-observability/server';

/**
 * The one way a Wiki Worker export is written: each entry kind has one
 * wrapper here, which runs the invocation record and applies the Wiki Sentry
 * options (`wikiCloudflareSentryOptions`, passed by the Worker module), the
 * Wiki's reporter. The Worker's export test enumerates
 * `cloudflare-worker.ts` and fails on an export that bypassed them.
 */

function entryFailure(marker: InvocationMarker): WikiServerFailureRecord {
  const { trigger, operation, workItemId, executionId, attempt } = marker;
  return {
    event: 'wiki_entry_failure',
    operation,
    trigger,
    ...(workItemId === undefined ? {} : { workItemId }),
    ...(executionId === undefined ? {} : { executionId }),
    ...(attempt === undefined ? {} : { attempt }),
  };
}

/** The Wiki logs through `logWikiServerFailure`, which needs no installation. */
const wikiObservation: EntryObservation = {
  install: () => undefined,
  reportUncaught(error, marker: InvocationMarker) {
    // An owner that logged the failure before rethrowing keeps its record.
    if (isFailureRecorded(error, 'error')) return;
    logWikiServerFailure(entryFailure(marker), error);
  },
  // An attempt the runtime repeats is a warning; the last one is the failure.
  reportStepFailure(error, marker, { step, terminal }) {
    if (isFailureRecorded(error, terminal === false ? 'warning' : 'error')) return;
    const failure = { ...entryFailure(marker), step, terminal };
    if (terminal === false) logServerFailure('wiki', failure, error, 'warning');
    else logWikiServerFailure(failure, error);
  },
};

type EntryClass = abstract new (...args: never[]) => object;
type SentryOptions = (environment: unknown) => CloudflareOptions;
type ObjectOptions = Pick<ObservedObjectOptions, 'label' | 'operations' | 'identify' | 'announce'>;

/** The default export: fetch and Cron handlers. */
export function wikiWorkerHandler<Handler extends WorkerHandlerShape>(
  sentryOptions: SentryOptions,
  handler: Handler,
  markers: Readonly<{
    scheduled?: (controller: Parameters<NonNullable<Handler['scheduled']>>[0]) => Omit<InvocationMarker, 'trigger'>;
  }>,
): Handler {
  const observed = observeWorkerHandler(handler, wikiObservation, markers);
  const instrumented = Sentry.withSentry<CloudflareEnv>(
    sentryOptions,
    observed as unknown as ExportedHandler<CloudflareEnv>,
  ) as unknown as Handler;
  return markObservedEntry(instrumented, { kind: 'worker', name: 'default', sentry: true });
}

/**
 * The Sentry options of an entrypoint or Durable Object: a failure that goes
 * back to the caller owning the operation, which reports it (an entrypoint
 * method or fetch, an object's RPC method), drops the event the SDK captures
 * for it (`handled: false`, with no record or failure ID). Reports the entry
 * makes itself are sent as before.
 */
function callerReportedSentryOptions(options: SentryOptions): SentryOptions {
  return (environment) => {
    const base = options(environment);
    return {
      ...base,
      beforeSend: (event, hint) => (isReturnedToCaller(hint.originalException) || base.beforeSend === undefined
        ? null
        : base.beforeSend(event, hint)),
    };
  };
}

/** A Durable Object: its methods, alarm and fetch. */
export function wikiDurableObject<Base extends EntryClass>(
  sentryOptions: SentryOptions,
  ObjectClass: Base,
  options: ObjectOptions,
): Base {
  const observed = observeObjectClass(ObjectClass, {
    kind: 'durable_object',
    platformBase: DurableObject,
    observation: wikiObservation,
    ...options,
  });
  const instrumented = Sentry.instrumentDurableObjectWithSentry(
    callerReportedSentryOptions(sentryOptions),
    observed as never,
  ) as unknown as Base;
  return markObservedEntry(instrumented, { kind: 'durable_object', name: ObjectClass.name, sentry: true });
}

/**
 * An RPC entrypoint: each call is an invocation of its own. A method's
 * failure is reported once, by the caller; reports the entrypoint makes
 * itself reach Sentry through its own client.
 */
export function wikiEntrypoint<Base extends EntryClass>(
  sentryOptions: SentryOptions,
  EntrypointClass: Base,
  options: ObjectOptions,
): Base {
  const observed = observeObjectClass(EntrypointClass, {
    kind: 'entrypoint',
    platformBase: WorkerEntrypoint,
    observation: wikiObservation,
    ...options,
  });
  const instrumented = Sentry.withSentry(
    callerReportedSentryOptions(sentryOptions),
    observed as never,
  ) as unknown as Base;
  return markObservedEntry(instrumented, { kind: 'entrypoint', name: EntrypointClass.name, sentry: true });
}

export function wikiWorkflow<Base extends abstract new (...args: never[]) => { run(event: never, step: never): Promise<unknown> }>(
  sentryOptions: SentryOptions,
  WorkflowClass: Base,
  operation: string,
): Base {
  const observed = observeWorkflowClass(WorkflowClass, { operation, observation: wikiObservation });
  const instrumented = Sentry.instrumentWorkflowWithSentry(sentryOptions, observed as never) as unknown as Base;
  return markObservedEntry(instrumented, { kind: 'workflow', name: WorkflowClass.name, sentry: true });
}
