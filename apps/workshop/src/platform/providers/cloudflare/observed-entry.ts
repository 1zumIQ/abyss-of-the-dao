import 'server-only';

import * as Sentry from '@sentry/cloudflare';
import type { CloudflareOptions } from '@sentry/cloudflare';
import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';

import {
  isReturnedToCaller,
  markObservedEntry,
  observeAgentClass,
  observeObjectClass,
  observeWorkerHandler,
  observeWorkflowClass,
  type EntryObservation,
  type ObservedObjectOptions,
  type WorkerHandlerShape,
} from '@daoyuan/monitoring/entry';
import type { InvocationMarker } from '@daoyuan/monitoring/invocation';
import type {
  WorkshopFailureContext,
  WorkshopFailureSubsystem,
} from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopEntryFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  registerWorkshopObservability,
  workshopCloudflareSentryOptions,
} from './observability-server';

/**
 * The one way a Workshop Worker export is written. Each entry kind has one
 * wrapper here, which installs the Workshop reporter, runs the invocation
 * record (`runInvocation`) and applies the Workshop Sentry options. The
 * Worker's export test enumerates `cloudflare-worker.ts` and fails on an
 * export that bypassed them.
 */

type EntryBoundary = WorkshopFailureContext['boundary'];
type SentryOptionsCallback = (environment: unknown) => CloudflareOptions;
type EntryClass = abstract new (...args: never[]) => object;
type WorkflowClass = abstract new (...args: never[]) => { run(event: never, step: never): Promise<unknown> };

/** Who owns the failures of an entry no caller sees, and at which boundary. */
type EntryOwner = Readonly<{
  subsystem: WorkshopFailureSubsystem | ((marker: InvocationMarker) => WorkshopFailureSubsystem);
  boundary: EntryBoundary | ((marker: InvocationMarker) => EntryBoundary);
}>;

function workshopObservation(owner: EntryOwner): EntryObservation {
  return {
    install: registerWorkshopObservability,
    reportUncaught: (error, marker) => reportWorkshopEntryFailure(error, {
      boundary: typeof owner.boundary === 'function' ? owner.boundary(marker) : owner.boundary,
      subsystem: typeof owner.subsystem === 'function' ? owner.subsystem(marker) : owner.subsystem,
      operation: marker.operation,
      ...(marker.workItemId === undefined ? {} : { workItemId: marker.workItemId }),
      ...(marker.executionId === undefined ? {} : { executionId: marker.executionId }),
      ...(marker.attempt === undefined ? {} : { attempt: marker.attempt }),
    }),
  };
}

/** The default export: fetch, Cron and Queue handlers. */
export function workshopWorkerHandler<Handler extends WorkerHandlerShape>(
  handler: Handler,
  options: EntryOwner & Readonly<{
    scheduled?: (controller: Parameters<NonNullable<Handler['scheduled']>>[0]) => Omit<InvocationMarker, 'trigger'>;
  }>,
): Handler {
  const observed = observeWorkerHandler(handler, workshopObservation(options), options);
  const instrumented = Sentry.withSentry<CloudflareEnv>(
    workshopCloudflareSentryOptions,
    observed as unknown as ExportedHandler<CloudflareEnv>,
  ) as unknown as Handler;
  return markObservedEntry(instrumented, { kind: 'worker', name: 'default', sentry: true });
}

/**
 * A Workflow. The Agents SDK wraps only a `run` the exported class declares
 * itself, which the observed class does, so `ThinkWorkflow`s are instrumented
 * too.
 */
export function workshopWorkflow<Base extends WorkflowClass>(
  WorkflowClass: Base,
  options: Readonly<{
    operation: string;
    subsystem: WorkshopFailureSubsystem;
    identify?: Parameters<typeof observeWorkflowClass>[1]['identify'];
  }>,
): Base {
  const observed = observeWorkflowClass(WorkflowClass, {
    operation: options.operation,
    observation: workshopObservation({ subsystem: options.subsystem, boundary: 'workflow' }),
    ...(options.identify === undefined ? {} : { identify: options.identify }),
  });
  const instrumented = Sentry.instrumentWorkflowWithSentry(
    workshopCloudflareSentryOptions,
    observed as never,
  ) as unknown as Base;
  return markObservedEntry(instrumented, { kind: 'workflow', name: WorkflowClass.name, sentry: true });
}

type ObjectOptions = Readonly<{
  /** Snake-case label; a method's operation is `<label>.<method>` unless `operations` names it. */
  label: string;
  subsystem: WorkshopFailureSubsystem;
  operations?: Readonly<Record<string, string>>;
  identify?: ObservedObjectOptions['identify'];
  announce?: readonly string[];
}>;

/**
 * The Sentry options of an entrypoint or Durable Object: a failure that goes
 * back to the caller owning the operation, which reports it (an entrypoint
 * method or fetch, an object's RPC method), drops the event the SDK captures
 * for it (`handled: false`, with no record or failure ID). Reports the entry
 * makes itself are sent as before.
 */
function callerReportedSentryOptions(options: SentryOptionsCallback): SentryOptionsCallback {
  return (environment) => {
    const base = options(environment);
    return {
      ...base,
      beforeSend: (event, hint) => (isReturnedToCaller(hint.originalException)
        ? null
        : base.beforeSend?.(event, hint) ?? event),
    };
  };
}

const workshopCallerReportedSentryOptions = callerReportedSentryOptions(workshopCloudflareSentryOptions);

/** A Durable Object: its methods, alarm and fetch. */
export function workshopDurableObject<Base extends EntryClass>(ObjectClass: Base, options: ObjectOptions): Base {
  const observed = observeObjectClass(ObjectClass, {
    kind: 'durable_object',
    platformBase: DurableObject,
    observation: workshopObservation({ subsystem: options.subsystem, boundary: 'scheduled' }),
    ...options,
  });
  const instrumented = Sentry.instrumentDurableObjectWithSentry(
    workshopCallerReportedSentryOptions,
    observed as never,
  ) as unknown as Base;
  return markObservedEntry(instrumented, { kind: 'durable_object', name: ObjectClass.name, sentry: true });
}

/**
 * An RPC entrypoint: each call is an invocation of its own. A method's
 * failure is reported once, by the caller; reports the entrypoint makes
 * itself reach Sentry through its own client.
 */
export function workshopEntrypoint<Base extends EntryClass>(EntrypointClass: Base, options: ObjectOptions): Base {
  const observed = observeObjectClass(EntrypointClass, {
    kind: 'entrypoint',
    platformBase: WorkerEntrypoint,
    observation: workshopObservation({ subsystem: options.subsystem, boundary: 'workflow' }),
    ...options,
  });
  const instrumented = Sentry.withSentry(
    workshopCallerReportedSentryOptions,
    observed as never,
  ) as unknown as Base;
  return markObservedEntry(instrumented, { kind: 'entrypoint', name: EntrypointClass.name, sentry: true });
}

/** An Agent: the Agents SDK owns its prototype, so only its construction and alarm are wrapped. */
export function workshopAgent<Base extends EntryClass>(
  AgentClass: Base,
  options: Readonly<{ alarmOperation: string; subsystem: WorkshopFailureSubsystem }>,
): Base {
  const observed = observeAgentClass(AgentClass, {
    alarmOperation: options.alarmOperation,
    observation: workshopObservation({ subsystem: options.subsystem, boundary: 'workflow' }),
  });
  const instrumented = Sentry.instrumentAgentWithSentry(
    workshopCloudflareSentryOptions,
    observed as never,
  ) as unknown as Base;
  return markObservedEntry(instrumented, { kind: 'agent', name: AgentClass.name, sentry: true });
}
