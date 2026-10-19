import { parseSentryDsn } from '@daoyuan/monitoring/sentry';
import type * as SentryBrowser from '@sentry/browser';

import { WORKSHOP_TAVERN_RUNTIME_KEY, type WorkshopTavernRuntimeRegistration } from './contracts';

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
const actionIdPattern = /^[a-zA-Z0-9_-]{8,128}$/u;
const bridgeKey = Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1');
type ReporterBridge = (operation: string, error: unknown, actionId?: string) => void;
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
    const bridge: ReporterBridge = (operation, error, actionId) => {
      if (consentEnabled) reportWorkshopTavernErrorToSentry(operation, error, actionId);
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

function nonErrorKind(value: unknown): string {
  return value === null ? 'null' : typeof value;
}

function safeStackFilename(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (value.startsWith('data:')) return '[inline script]';
  if (value.startsWith('blob:')) return '[blob script]';
  return value.split(/[?#]/u, 1)[0];
}

function sanitizeTavernEvent(
  event: SentryBrowser.ErrorEvent,
  hint: SentryBrowser.EventHint,
): SentryBrowser.ErrorEvent | null {
  try {
    // Attachments travel in the hint rather than the event body.
    hint.attachments = [];
    if (!consentEnabled || configuredDsn === null) return null;
    if (event.tags?.[consentEpochTag] !== String(consentEpoch)) return null;

    const values = event.exception?.values?.map((value) => ({
      type: value.type,
      value: value.value,
      ...(value.stacktrace?.frames === undefined ? {} : {
        stacktrace: {
          frames: value.stacktrace.frames.map((frame) => ({
            filename: safeStackFilename(frame.filename),
            function: frame.function,
            lineno: frame.lineno,
            colno: frame.colno,
            in_app: frame.in_app,
          })),
        },
      }),
    }));
    if (values === undefined || values.length === 0) return null;

    const operation = event.tags?.['workshop.operation'];
    const actionId = event.tags?.['workshop.action_id'];
    const sanitized: SentryBrowser.ErrorEvent = {
      type: undefined,
      event_id: event.event_id,
      timestamp: event.timestamp,
      platform: 'javascript',
      level: 'error',
      environment: configuredEnvironment,
      release: configuredRelease,
      exception: { values },
      tags: {
        ...(typeof operation === 'string' ? { 'workshop.operation': operation } : {}),
        ...(typeof actionId === 'string' && actionIdPattern.test(actionId)
          ? { 'workshop.action_id': actionId } : {}),
      },
    };
    sanitizedEvents.set(sanitized, consentEpoch);
    return sanitized;
  } catch {
    return null;
  }
}

function maySendEnvelope(envelope: SentryEnvelope, dsn: string): boolean {
  try {
    if (!consentEnabled || configuredDsn !== dsn) return false;
    const items = envelope[1];
    if (items.length !== 1) return false;
    const [header, payload] = items[0]!;
    return header.type === 'event'
      && typeof payload === 'object'
      && payload !== null
      && sanitizedEvents.get(payload) === consentEpoch;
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
      integrations: [imported.linkedErrorsIntegration()],
      sendDefaultPii: false,
      sendClientReports: false,
      enableLogs: false,
      maxBreadcrumbs: 0,
      tracePropagationTargets: [],
      beforeSend: sanitizeTavernEvent,
      beforeSendTransaction: () => null,
      beforeBreadcrumb: () => null,
    });
    initialized.init();
    sdk = imported;
    client = initialized;
  } catch {
    // Remote diagnostics must never change the already-handled Tavern failure.
  }
}

/** Capture the original Error in Tavern's realm; never inspect non-Error objects. */
export function reportWorkshopTavernErrorToSentry(
  operation: string,
  error: unknown,
  actionId?: string,
): void {
  const dsn = configuredDsn;
  if (dsn === null) {
    if (!mayUseControllerBridge) return;
    try {
      if (Reflect.get(globalThis, WORKSHOP_TAVERN_RUNTIME_KEY) === undefined) return;
      const bridge: unknown = Reflect.get(globalThis, bridgeKey);
      if (typeof bridge === 'function') {
        (bridge as ReporterBridge)(operation, error, actionId);
      }
    } catch {
      // An old controller or malformed bridge leaves diagnostics local.
    }
    return;
  }
  if (!consentEnabled) return;
  const epoch = consentEpoch;
  let captured: Error;
  try {
    captured = error instanceof Error
      ? error
      : new Error(`Tavern non-Error failure (${nonErrorKind(error)})`);
  } catch {
    captured = new Error(`Tavern non-Error failure (${nonErrorKind(error)})`);
  }

  const capture = (): void => {
    if (!consentEnabled || consentEpoch !== epoch || configuredDsn !== dsn
      || sdk === null || client === null) return;
    try {
      const scope = new sdk.Scope();
      scope.setClient(client);
      scope.setTag(consentEpochTag, String(epoch));
      scope.setTag('workshop.operation', operation);
      if (actionId !== undefined && actionIdPattern.test(actionId)) {
        scope.setTag('workshop.action_id', actionId);
      }
      scope.captureException(captured);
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
