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
import { readFailureStage } from '@daoyuan/monitoring/failure-phase';
import type { InvocationMarker } from '@daoyuan/monitoring/invocation';
import { isFailureRecorded } from '@daoyuan/monitoring/recorded-failures';
import type {
  WorkshopFailureContext,
  WorkshopFailureSubsystem,
} from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopEntryFailure, reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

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
/** How the Sentry SDK marks what its Workflow instrumentation captures. */
const WORKFLOW_CAPTURE = 'auto.faas.cloudflare.workflow';
type EntryClass = abstract new (...args: never[]) => object;
type WorkflowClass = abstract new (...args: never[]) => { run(event: never, step: never): Promise<unknown> };

/** Who owns the failures of an entry no caller sees, and at which boundary. */
type EntryOwner = Readonly<{
  subsystem: WorkshopFailureSubsystem | ((marker: InvocationMarker) => WorkshopFailureSubsystem);
  boundary: EntryBoundary | ((marker: InvocationMarker) => EntryBoundary);
}>;

/** What every report of an entry's own failure states about the invocation. */
function markerContext(owner: EntryOwner, marker: InvocationMarker) {
  return {
    boundary: typeof owner.boundary === 'function' ? owner.boundary(marker) : owner.boundary,
    subsystem: typeof owner.subsystem === 'function' ? owner.subsystem(marker) : owner.subsystem,
    operation: marker.operation,
    ...(marker.workItemId === undefined ? {} : { workItemId: marker.workItemId }),
    ...(marker.executionId === undefined ? {} : { executionId: marker.executionId }),
    ...(marker.attempt === undefined ? {} : { attempt: marker.attempt }),
  };
}

function workshopObservation(owner: EntryOwner): EntryObservation {
  return {
    install: registerWorkshopObservability,
    reportUncaught: (error, marker) => reportWorkshopEntryFailure(error, markerContext(owner, marker)),
  };
}

/** A step's fixed words as a stage label: step names count rounds and items, which a label must not. */
function stepStage(step: string): string | undefined {
  const words = step.toLowerCase().match(/[a-z]+/gu);
  return words?.join('_').slice(0, 128);
}

/**
 * The Sentry options of a Workflow. The Agents SDK can reject a run before
 * the observed `run` starts, and only the SDK's own capture sees that failure:
 * it becomes a record of the Workflow instead of an event without identity.
 */
function workflowSentryOptions(owner: Readonly<{ subsystem: WorkshopFailureSubsystem; operation: string }>): SentryOptionsCallback {
  return (environment) => {
    const base = workshopCloudflareSentryOptions(environment);
    return {
      ...base,
      beforeSend: (event, hint) => {
        if (base.beforeSend === undefined) return null;
        const error = hint.originalException;
        if (
          typeof error === 'object' && error !== null && !isFailureRecorded(error)
          && event.exception?.values?.some(({ mechanism }) => mechanism?.type === WORKFLOW_CAPTURE)
        ) {
          registerWorkshopObservability();
          // The SDK sends one event per error object, so this event carries the record's identity itself.
          const failure = reportWorkshopFailure(error, { boundary: 'workflow', ...owner });
          return base.beforeSend({ ...event, contexts: { ...event.contexts, workshop: failure as Record<string, unknown> } }, hint);
        }
        return base.beforeSend(event, hint);
      },
    };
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
 * too. A step attempt that failed and will be tried again is a warning; the
 * last one is an error, as is a failure the run raises itself.
 */
export function workshopWorkflow<Base extends WorkflowClass>(
  WorkflowClass: Base,
  options: Readonly<{
    operation: string;
    subsystem: WorkshopFailureSubsystem;
    /** The operations of steps that have one of their own, by step name; the others are stages of the run's. */
    operations?: Readonly<Record<string, string>>;
    identify?: Parameters<typeof observeWorkflowClass>[1]['identify'];
  }>,
): Base {
  const { operation, subsystem, operations = {} } = options;
  const owner: EntryOwner = { subsystem, boundary: 'workflow' };
  const observed = observeWorkflowClass(WorkflowClass, {
    operation,
    observation: {
      ...workshopObservation(owner),
      reportStepFailure: (error, marker, { step, terminal }) => {
        const stage = readFailureStage(error) ?? stepStage(step);
        reportWorkshopEntryFailure(error, {
          ...markerContext(owner, marker),
          operation: operations[step] ?? marker.operation,
          level: terminal === false ? 'warning' : 'error',
          ...(stage === undefined ? {} : { stage }),
          ...(terminal === undefined ? {} : { terminal }),
        });
      },
    },
    ...(options.identify === undefined ? {} : { identify: options.identify }),
  });
  const instrumented = Sentry.instrumentWorkflowWithSentry(
    workflowSentryOptions({ subsystem, operation }),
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
      beforeSend: (event, hint) => (isReturnedToCaller(hint.originalException) || base.beforeSend === undefined
        ? null
        : base.beforeSend(event, hint)),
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
