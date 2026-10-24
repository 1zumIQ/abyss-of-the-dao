import { parseSentryDsn, readBrowserDiagnosticContext, redactSentryEventUrlQueries } from '@daoyuan/monitoring/sentry';
import type { WorkshopTavernFailureDiagnostic } from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import { readEmbedCapabilities } from '@/platform/embed';
import type * as SentryBrowser from '@sentry/browser';

import { WORKSHOP_TAVERN_RUNTIME_KEY, type WorkshopTavernRuntimeRegistration } from './contracts';
import { z } from 'zod';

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
const bridgeKey = Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1');
export type WorkshopTavernFailureDiagnostics = Readonly<Record<string, unknown>> & Readonly<{
  diagnostic?: WorkshopTavernFailureDiagnostic;
  partial?: boolean;
  /** Regex IDs the failure's evidence names; always listed in the workload. */
  focusRegexIds?: readonly string[];
}>;

// The controller is bundled separately, so its diagnostics arrive as unknown data.
const focusInputSchema = z.object({
  focusRegexIds: z.array(z.string().min(1).max(128)).max(16).optional(),
  diagnostic: z.object({
    packageId: z.string().min(1).max(256).optional(),
    entryId: z.string().min(1).max(256).optional(),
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
type ReporterBridge = (operation: string, error: unknown, actionId?: string, diagnostics?: WorkshopTavernFailureDiagnostics) => void;
let ownedBridge: ReporterBridge | null = null;

function removeOwnedBridge(): void {
  if (ownedBridge === null) return;
  try {
    if (Reflect.get(globalThis, bridgeKey) === ownedBridge) {
      Reflect.deleteProperty(globalThis, bridgeKey);
    }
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
    const bridge: ReporterBridge = (operation, error, actionId, diagnostics) => {
      if (consentEnabled) reportWorkshopTavernErrorToSentry(operation, error, actionId, diagnostics);
    };
    try {
      if (Reflect.set(globalThis, bridgeKey, bridge)
        && Reflect.get(globalThis, bridgeKey) === bridge) {
        ownedBridge = bridge;
      }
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
  const helper = (window as Window & { TavernHelper?: {
    getTavernVersion?: () => string;
    getTavernHelperVersion?: () => string;
  } }).TavernHelper;
  const readVersion = (read: (() => string) | undefined): string | undefined => {
    try { return read?.call(helper); } catch { return undefined; }
  };
  return {
    sillyTavernVersion: readVersion(helper?.getTavernVersion),
    jsSlashRunnerVersion: readVersion(helper?.getTavernHelperVersion),
    helperAvailable: helper !== undefined,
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
  const diagnostics = contexts.diagnostics;
  delete contexts.client;
  delete contexts.tavern;
  delete contexts.tavern_workload;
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
      integrations: [imported.linkedErrorsIntegration(), imported.linkedErrorDataIntegration()],
      normalizeDepth: 8,
      maxValueLength: 16_384,
      sendDefaultPii: false,
      sendClientReports: false,
      enableLogs: false,
      maxBreadcrumbs: 30,
      tracePropagationTargets: [],
      beforeSend: sanitizeTavernEvent,
      beforeSendTransaction: () => null,
    });
    initialized.init();
    sdk = imported;
    client = initialized;
  } catch {
    // Remote diagnostics must never change the already-handled Tavern failure.
  }
}

/** The SDK captures the original thrown value and its diagnostic properties after consent. */
export function reportWorkshopTavernErrorToSentry(
  operation: string,
  error: unknown,
  actionId?: string,
  diagnostics?: WorkshopTavernFailureDiagnostics,
): void {
  const dsn = configuredDsn;
  if (dsn === null) {
    if (!mayUseControllerBridge) return;
    try {
      if (Reflect.get(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY) === undefined) return;
      const bridge: unknown = Reflect.get(globalThis, bridgeKey);
      if (typeof bridge === 'function') {
        (bridge as ReporterBridge)(operation, error, actionId, diagnostics);
      }
    } catch {
      // An old controller or malformed bridge leaves diagnostics local.
    }
    return;
  }
  if (!consentEnabled) return;
  const epoch = consentEpoch;
  const workload = readTavernWorkload(window, workloadFocus(diagnostics));

  const capture = (): void => {
    if (!consentEnabled || consentEpoch !== epoch || configuredDsn !== dsn
      || sdk === null || client === null) return;
    try {
      const scope = new sdk.Scope();
      scope.setClient(client);
      scope.setTag(consentEpochTag, String(epoch));
      scope.setTag('workshop.operation', operation);
      scope.setContext('tavern_workload', workload ?? { source: 'unavailable' });
      if (diagnostics !== undefined) scope.setContext('diagnostics', diagnostics);
      if (diagnostics?.diagnostic !== undefined) {
        const { stage, field, reason } = diagnostics.diagnostic;
        scope.setTag('workshop.stage', stage);
        if (field !== undefined) scope.setTag('workshop.field', field);
        if (reason !== undefined) scope.setTag('workshop.reason', reason);
      }
      if (diagnostics?.partial !== undefined) scope.setTag('workshop.partial', diagnostics.partial);
      if (actionId !== undefined) {
        scope.setTag('workshop.action_id', actionId);
      }
      scope.captureException(error);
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
  void loading.then(capture, () => undefined);
}
