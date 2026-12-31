import { readFailureSpans } from '@daoyuan/effect-kit/failure-run';
import { readFailureFacts, type FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { daoyuanFailureTags, WORKSHOP_FAILURE_TAGS } from '@daoyuan/monitoring/failure-reference';
import { parseSentryDsn } from '@daoyuan/monitoring/sentry';
import { ERROR_ONLY_SENTRY_OPTIONS } from '@daoyuan/monitoring/sentry-collection';
import { readBrowserDiagnosticContext, redactSentryEventUrlQueries } from '@daoyuan/monitoring/sentry-event';
import { WORKSHOP_TAVERN_IDENTIFIER_MAX_LENGTH, WORKSHOP_TAVERN_RESPONSE_FAILURES } from '@daoyuan/domain/tavern/read-limits';
import type { WorkshopTavernFailureDiagnostic } from '@daoyuan/domain/tavern';
import { readEmbedCapabilities } from '@daoyuan/embed/host/capabilities';
import type * as SentryBrowser from '@sentry/browser';

import { readTavernVersions } from '../host-operations/tavern-frame';
import { createHostFailureReport, hostOperationLabel, readHostFailureCheckpoint, type HostFailureReport } from '../host-operations/report';
import { createHostTraceId } from '../host-operations/scope';
import {
  WORKSHOP_FAILURE_REPORTER_KEY,
  forwardToWorkshopFailureReporter,
  readForwardedFailureId,
  type WorkshopFailureReporterBridge,
} from '../host-operations/failure-channel';
import type { WorkshopTavernRuntimeRegistration } from './contracts';
import * as z from 'zod';

import { readTavernWorkload, type TavernWorkloadFocus } from './host-workload';

type SentryModule = typeof import('./daoyuan-workshop-sentry.js');
type SentryClient = InstanceType<SentryModule['BrowserClient']>;
type SentryEnvelope = Parameters<ReturnType<SentryModule['makeFetchTransport']>['send']>[0];

let configuredDsn: string | null = null;
let configuredEnvironment: 'production' | 'preview' = 'production';
let configuredRelease: string | undefined;
let mayUseControllerBridge = true;
let consentEnabled = false;
let consentEpoch = 0;
let sdk: SentryModule | null = null;
let client: SentryClient | null = null;
let loading: Promise<void> | null = null;
const sanitizedEvents = new WeakMap<object, number>();

const consentEpochTag = 'daoyuan.internal_consent_epoch';
const bridgeKey = WORKSHOP_FAILURE_REPORTER_KEY;
export type WorkshopTavernFailureDiagnostics = Readonly<Record<string, unknown>> & Readonly<{
  diagnostic?: WorkshopTavernFailureDiagnostic;
  partial?: boolean;
  /** The mutation's known state effect; absent for a read or when it is not known. */
  outcome?: FailureOutcome;
  /** Regex IDs the failure's evidence names; always listed in the workload. */
  focusRegexIds?: readonly string[];
}>;

// The controller is bundled separately, so its diagnostics arrive as unknown data.
const identifierSchema = z.string().min(1).max(WORKSHOP_TAVERN_IDENTIFIER_MAX_LENGTH);
const focusInputSchema = z.object({
  focusRegexIds: z.array(identifierSchema).max(16).optional(),
  diagnostic: z.object({
    packageId: identifierSchema.optional(),
    entryId: identifierSchema.optional(),
  }).optional(),
});

/** The failed entry and named Regex IDs, or none when the input is unusable. */
function workloadFocus(diagnostics: unknown): TavernWorkloadFocus | undefined {
  const parsed = focusInputSchema.safeParse(diagnostics);
  if (!parsed.success) return undefined;
  const regexIds = parsed.data.focusRegexIds ?? [];
  const { packageId, entryId } = parsed.data.diagnostic ?? {};
  const entry = packageId !== undefined && entryId !== undefined ? { packageId, entryId } : null;
  return regexIds.length === 0 && entry === null ? undefined : { regexIds, entry };
}
let ownedBridge: WorkshopFailureReporterBridge | null = null;

function removeOwnedBridge(): void {
  if (ownedBridge === null) return;
  try {
    if (Reflect.get(globalThis, bridgeKey) === ownedBridge) {
      Reflect.deleteProperty(globalThis, bridgeKey);
    }
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A global the host made unreadable or undeletable belongs to another owner, which is not ours to remove.
  } catch {
    // A foreign replacement is not ours to remove.
  }
  ownedBridge = null;
}

/** The controller bundle supplies this public, build-time value. */
export function configureWorkshopTavernSentryReporter(
  dsn: unknown,
  registration: Pick<WorkshopTavernRuntimeRegistration, 'channel' | 'releaseId'>,
): void {
  mayUseControllerBridge = false;
  removeOwnedBridge();
  const nextDsn = parseSentryDsn(dsn);
  const environment = registration.channel === 'prod' ? 'production' : 'preview';
  consentEpoch += 1;
  consentEnabled = false;
  if (nextDsn !== configuredDsn || environment !== configuredEnvironment
    || registration.releaseId !== configuredRelease) {
    client = null;
    sdk = null;
    loading = null;
  }
  configuredDsn = nextDsn;
  configuredEnvironment = environment;
  configuredRelease = registration.releaseId;
  if (nextDsn !== null) {
    const bridge: WorkshopFailureReporterBridge = (operation, error, actionId, diagnostics) => {
      if (!consentEnabled) return;
      reportWorkshopTavernErrorToSentry(createHostFailureReport({
        operation,
        // A surface without an action forwards the ID it printed, so its copied
        // report and this event share `daoyuan.failure_id`.
        traceId: actionId ?? readForwardedFailureId(diagnostics) ?? createHostTraceId(),
        ...(actionId === undefined ? {} : { actionId }),
        error,
        ...(diagnostics === undefined ? {} : { diagnostics }),
      }));
    };
    try {
      if (Reflect.set(globalThis, bridgeKey, bridge)
        && Reflect.get(globalThis, bridgeKey) === bridge) {
        ownedBridge = bridge;
      }
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A host page that refuses the global keeps the bootstrap's failures in its own Console, as without a controller.
    } catch {
      // Failure to share with the bootstrap bundle keeps its errors local.
    }
  }
}

export function removeWorkshopTavernSentryBridge(): void {
  setWorkshopTavernReportingConsent(false);
  removeOwnedBridge();
}

/** Only the authenticated current iframe connection may call this through host.ts. */
export function setWorkshopTavernReportingConsent(enabled: boolean): void {
  consentEpoch += 1;
  consentEnabled = enabled && configuredDsn !== null;
}

function readTavernDiagnosticContext(): Record<string, unknown> {
  const versions = readTavernVersions(window);
  return {
    sillyTavernVersion: versions.sillyTavernVersion,
    jsSlashRunnerVersion: versions.jsSlashRunnerVersion,
    helperAvailable: versions.helperAvailable,
    capabilities: readEmbedCapabilities(window),
  };
}

function sanitizeTavernEvent(
  event: SentryBrowser.ErrorEvent,
): SentryBrowser.ErrorEvent | null {
  if (!consentEnabled || configuredDsn === null) return null;
  if (event.tags?.[consentEpochTag] !== String(consentEpoch)) return null;
  const tags = { ...event.tags };
  delete tags[consentEpochTag];
  const contexts = { ...event.contexts };
  const workload = contexts.tavern_workload;
  const evidence = contexts.host_evidence;
  const diagnostics = contexts.diagnostics;
  delete contexts.client;
  delete contexts.tavern;
  delete contexts.tavern_workload;
  delete contexts.host_evidence;
  delete contexts.diagnostics;
  const approved: SentryBrowser.ErrorEvent = redactSentryEventUrlQueries({
    ...event,
    environment: configuredEnvironment,
    release: configuredRelease,
    tags: { ...tags, 'daoyuan.app': 'scripts', 'daoyuan.runtime': 'tavern' },
    contexts: {
      client: readBrowserDiagnosticContext(window),
      tavern: readTavernDiagnosticContext(),
      ...(workload === undefined ? {} : { tavern_workload: workload }),
      ...(evidence === undefined ? {} : { host_evidence: evidence }),
      ...(diagnostics === undefined ? {} : { diagnostics }),
      ...contexts,
    },
  });
  sanitizedEvents.set(approved, consentEpoch);
  return approved;
}

function maySendEnvelope(envelope: SentryEnvelope, dsn: string): boolean {
  try {
    if (!consentEnabled || configuredDsn !== dsn) return false;
    const items = envelope[1];
    if (items.length === 0 || items.slice(1).some(([header]) => header.type !== 'attachment')) return false;
    const [header, payload] = items[0]!;
    if (header.type !== 'event' || typeof payload !== 'object' || payload === null) return false;
    const epoch = sanitizedEvents.get(payload);
    sanitizedEvents.delete(payload);
    return epoch === consentEpoch;
  } catch {
    // An envelope that cannot be checked is not sent without consent proof.
    return false;
  }
}

async function loadSentry(dsn: string): Promise<void> {
  try {
    const imported = await import('./daoyuan-workshop-sentry.js');
    if (!consentEnabled || configuredDsn !== dsn) return;
    const initialized = new imported.BrowserClient({
      dsn,
      environment: configuredEnvironment,
      release: configuredRelease,
      stackParser: imported.defaultStackParser,
      transport: (options) => {
        const transport = imported.makeFetchTransport(options);
        return {
          send: (envelope) => maySendEnvelope(envelope, dsn)
            ? transport.send(envelope)
            : Promise.resolve({}),
          flush: (timeout) => transport.flush(timeout),
        };
      },
      integrations: [
        imported.linkedErrorsIntegration({ limit: REPORTED_FAILURE_LIMITS.causes }),
        imported.linkedErrorDataIntegration(),
      ],
      normalizeDepth: REPORTED_FAILURE_LIMITS.depth,
      maxValueLength: REPORTED_FAILURE_LIMITS.textLength,
      ...ERROR_ONLY_SENTRY_OPTIONS,
      maxBreadcrumbs: 30,
      beforeSend: sanitizeTavernEvent,
    });
    initialized.init();
    sdk = imported;
    client = initialized;
  } catch (error) {
    // The Console already has the failure itself, and the next report loads the SDK again.
    console.warn('[DaoYuan Workshop] The failure report could not be sent.', error);
  }
}

/**
 * The bootstrap bundle has no SDK. It runs in a script frame and forwards to
 * the controller installed on its Tavern page through the shipped v1 bridge,
 * with the trace its Console line and notice print.
 */
function forwardToControllerBridge(report: HostFailureReport): void {
  if (!mayUseControllerBridge) return;
  forwardToWorkshopFailureReporter(window, {
    operation: report.operation,
    error: report.error,
    failureId: report.traceId,
    ...(report.actionId === undefined ? {} : { actionId: report.actionId }),
    ...(report.diagnostics === undefined ? {} : { diagnostics: report.diagnostics }),
  });
}

/**
 * The step a failure stopped at: its owner's diagnostic, then the stage the
 * error states, then the innermost Effect operation it left.
 */
export function readTavernFailureStage(
  error: unknown,
  diagnostic?: Pick<WorkshopTavernFailureDiagnostic, 'stage'>,
): string | undefined {
  return diagnostic?.stage ?? readFailureFacts(error)?.stage ?? readFailureSpans(error)[0];
}

/**
 * After consent, the SDK captures the original thrown value with its bounded
 * error data, grouped by the report's fingerprint and searchable by its trace.
 */
export function reportWorkshopTavernErrorToSentry(report: HostFailureReport): void {
  const dsn = configuredDsn;
  if (dsn === null) {
    forwardToControllerBridge(report);
    return;
  }
  if (!consentEnabled) return;
  const epoch = consentEpoch;
  const diagnostics = report.diagnostics as WorkshopTavernFailureDiagnostics | undefined;
  const workload = readTavernWorkload(window, workloadFocus(diagnostics));

  const capture = (): void => {
    if (!consentEnabled || consentEpoch !== epoch || configuredDsn !== dsn
      || sdk === null || client === null) return;
    try {
      const scope = new sdk.Scope();
      scope.setClient(client);
      scope.setTag(consentEpochTag, String(epoch));
      scope.setTag(WORKSHOP_FAILURE_TAGS.operation, report.operation);
      scope.setTag(WORKSHOP_FAILURE_TAGS.reason, report.reason);
      const response = report.evidence.request?.response;
      if (typeof response === 'object') {
        const failure = WORKSHOP_TAVERN_RESPONSE_FAILURES.find(value => value === response.failure);
        if (failure) scope.setTag(WORKSHOP_FAILURE_TAGS.classification, failure);
      }
      scope.setTag('workshop.trace_id', report.traceId);
      if (report.actionId !== undefined) scope.setTag(WORKSHOP_FAILURE_TAGS.actionId, report.actionId);
      const { hostOperation, conflictOrigin } = report.evidence;
      if (hostOperation !== undefined) scope.setTag(WORKSHOP_FAILURE_TAGS.hostOperation, hostOperation);
      // The same searchable origin and checkpoint the Workshop page's event
      // carries; the evidence reader admits only fixed-vocabulary labels.
      if (conflictOrigin !== undefined) scope.setTag(WORKSHOP_FAILURE_TAGS.origin, conflictOrigin);
      const checkpoint = readHostFailureCheckpoint(report);
      if (checkpoint !== undefined) scope.setTag(WORKSHOP_FAILURE_TAGS.checkpoint, checkpoint);
      scope.setFingerprint([...report.fingerprint]);
      scope.setContext('tavern_workload', workload ?? { source: 'unavailable' });
      if (Object.keys(report.evidence).length > 0) scope.setContext('host_evidence', report.evidence);
      if (diagnostics !== undefined) scope.setContext('diagnostics', diagnostics);
      if (diagnostics?.diagnostic !== undefined) {
        const { stage, field } = diagnostics.diagnostic;
        scope.setTag(WORKSHOP_FAILURE_TAGS.stage, stage);
        if (field !== undefined) scope.setTag(WORKSHOP_FAILURE_TAGS.field, field);
      }
      if (diagnostics?.partial !== undefined) scope.setTag('workshop.partial', diagnostics.partial);
      // The shared tags: an action's reports join the Workshop page's by action
      // ID; a report without one is identified by the trace its Console line
      // and the copied Character Creator report print.
      scope.setTags(daoyuanFailureTags({
        failureId: report.actionId === undefined ? report.traceId : undefined,
        actionId: report.actionId,
        operation: hostOperationLabel(report.operation),
        stage: readTavernFailureStage(report.error, diagnostics?.diagnostic),
        reason: report.reason,
        outcome: diagnostics?.outcome,
      }));
      scope.captureException(report.error);
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The SDK is the only remote channel, so its own failure has nowhere to go; the Console reporter already logged the failure with its trace.
    } catch {
      // Reporting cannot replace the original business result or local Console.
    }
  };

  if (sdk !== null && client !== null) {
    capture();
    return;
  }
  loading ??= loadSentry(dsn).finally(() => {
    loading = null;
  });
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- loadSentry settles its own failures, so this handler only keeps a rejection from reaching the host page as unhandled.
  void loading.then(capture, () => undefined);
}
