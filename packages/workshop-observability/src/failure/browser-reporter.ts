import { readRenderDigest } from '@daoyuan/monitoring/failure-reference';
import {
  createBrowserFailureChannel,
  type BrowserFailureReporter,
  type BrowserFailureUpload,
} from '@daoyuan/monitoring/browser-failure-channel';

import {
  createSanitizedWorkshopFailure,
  createWorkshopFailureId,
  reportCaughtWorkshopBrowserFailure,
} from './index';
import {
  sanitizedWorkshopFailureSchema,
  WORKSHOP_FAILURE_SCHEMA_VERSION,
  type SanitizedWorkshopFailure,
  type WorkshopFailureContext,
} from './contract';

/**
 * Remote destinations installed only by the optional browser SDK bootstrap
 * after user consent. Failures and capacity watermarks are separate facts; a
 * watermark reuses the shipped `workshop.failure` record shape so existing
 * remote grouping and tags stay stable, but it never carries an error.
 */
type WorkshopClientWatermarkReporter = (watermark: SanitizedWorkshopFailure) => void;

/** `recorded`: a server-rendered failure the server reported instead of the browser. */
type WorkshopClientFailureUpload = BrowserFailureUpload;

/** A server-rendered failure's record holds its render digest; the browser sends no second event. */
const failureChannel = createBrowserFailureChannel<SanitizedWorkshopFailure>({
  isRecordedElsewhere: (error) => readRenderDigest(error) !== null,
});
// Explicit capture projections share delivery with their local wrapper, including
// a later send-now action. Causes alone do not establish this relationship.
const capturedErrors = new WeakMap<object, Error>();
// Errors a reporting rule chose to report. Only these can be sent on request:
// a failure its owner deliberately leaves unreported, such as a 4xx rejection,
// never reaches the remote reporter, even with diagnostics on.
const reportedErrors = new WeakSet<object>();
let watermarkReporter: WorkshopClientWatermarkReporter | undefined;

export function setWorkshopClientRemoteReporter(
  reporter: BrowserFailureReporter<SanitizedWorkshopFailure>,
): void {
  failureChannel.setReporter(reporter);
}

export function setWorkshopClientWatermarkReporter(reporter: WorkshopClientWatermarkReporter): void {
  watermarkReporter = reporter;
}

type WorkshopClientFailureReportOptions = Readonly<{
  /** Canonical remote error; explicit uploads reuse this capture's delivery. */
  capture?: Error;
  /** HTTP adapters leave local failure presentation to their UI owner. */
  logToConsole?: boolean;
}>;

/** Observation-only capacity facts: labels and counters, never user content. */
type WorkshopClientWatermarkContext = Readonly<{
  operation: string;
  counters: Readonly<Record<string, number>>;
}>;

export type WorkshopClientFailureContext = Omit<WorkshopFailureContext, 'boundary' | 'level'>;

/** A value whose prototype lookup throws (a hostile Proxy) is not an Error. */
function isError(value: unknown): value is Error {
  try {
    return value instanceof Error;
  } catch {
    return false;
  }
}

function capturedErrorFor(error: unknown): unknown {
  return typeof error === 'object' && error !== null ? capturedErrors.get(error) ?? error : error;
}

/**
 * Reports locally, then remotely once per error while consent allows it.
 */
export function reportWorkshopClientFailure(
  error: unknown,
  context: WorkshopClientFailureContext,
  options: WorkshopClientFailureReportOptions = {},
): string | null {
  const localFailureId = reportCaughtWorkshopBrowserFailure(error, context, options.logToConsole !== false);
  if (typeof error === 'object' && error !== null) reportedErrors.add(error);
  const capturedError = capturedErrorFor(options.capture ?? error);
  if (typeof error === 'object' && error !== null && capturedError !== error && isError(capturedError)) {
    capturedErrors.set(error, capturedError);
  }
  void failureChannel.capture(
    capturedError,
    () => createBrowserFailure(capturedError, context, localFailureId),
  );
  return localFailureId;
}

function createBrowserFailure(
  error: unknown,
  context: WorkshopClientFailureContext,
  failureId: string | null,
): SanitizedWorkshopFailure | null {
  return createSanitizedWorkshopFailure(error, 'browser', {
    ...context,
    ...(failureId === null ? {} : { failureId }),
    level: 'error',
    boundary: 'react',
  });
}

/**
 * Sends a failure an error screen already shows, under the same diagnostic ID,
 * once user consent has installed the remote reporter. A failure captured
 * earlier is not sent again; its first delivery decides the outcome.
 */
export function sendWorkshopClientFailure(
  error: unknown,
  context: WorkshopClientFailureContext,
): Promise<WorkshopClientFailureUpload> {
  const capturedError = capturedErrorFor(error);
  return failureChannel.send(capturedError, () => (
    createBrowserFailure(capturedError, context, reportCaughtWorkshopBrowserFailure(error, context, false))
  ));
}

/**
 * The reference a failure surface shows and the send that uploads it: the
 * upload carries the same diagnostic ID, which is the server failure ID when
 * the context supplies one. `upload` is null until `reportWorkshopClientFailure`
 * has reported the error, so a failure its owner leaves unreported stays
 * copy-only, and for a server-rendered failure, which the server recorded.
 */
export type WorkshopClientFailureHandle = Readonly<{
  failureId: string | null;
  /** When the surface first described this failure, in epoch milliseconds. */
  occurredAt: number;
  upload: (() => Promise<WorkshopClientFailureUpload>) | null;
}>;

type ReportedFailureHandle = WorkshopClientFailureHandle & Readonly<{
  upload: () => Promise<WorkshopClientFailureUpload>;
}>;

const failureHandles = new WeakMap<object, Readonly<{
  reported: ReportedFailureHandle;
  unreported: WorkshopClientFailureHandle;
}>>();

/**
 * One handle per error, so a surface that re-derives its details on every
 * render keeps one diagnostic ID, time and upload identity for the failure.
 * Nothing is sent until `upload` runs under the user's consent.
 */
export function workshopClientFailureHandle(
  error: unknown,
  context: WorkshopClientFailureContext,
): WorkshopClientFailureHandle {
  if (typeof error !== 'object' || error === null) {
    return { failureId: reportCaughtWorkshopBrowserFailure(error, context, false), occurredAt: Date.now(), upload: null };
  }
  let handles = failureHandles.get(error);
  if (handles === undefined) {
    const reported: ReportedFailureHandle = {
      failureId: reportCaughtWorkshopBrowserFailure(error, context, false),
      occurredAt: Date.now(),
      upload: () => sendWorkshopClientFailure(error, context),
    };
    handles = { reported, unreported: { ...reported, upload: null } };
    failureHandles.set(error, handles);
  }
  // A server-rendered failure is already recorded under its render digest.
  return reportedErrors.has(error) && readRenderDigest(error) === null ? handles.reported : handles.unreported;
}

/**
 * Reports that a check is close to a client profile limit. This is a warning
 * fact about capacity, not a failure: it carries only the owner-provided
 * operation label and safe integer counters, so no user content can travel.
 */
export function reportWorkshopClientWatermark(
  context: WorkshopClientWatermarkContext,
): void {
  try {
    const watermark = sanitizedWorkshopFailureSchema.safeParse({
      schemaVersion: WORKSHOP_FAILURE_SCHEMA_VERSION,
      event: 'workshop.failure',
      failureId: createWorkshopFailureId(),
      level: 'warning',
      runtime: 'browser',
      environment: 'unknown',
      boundary: 'react',
      subsystem: 'session',
      operation: context.operation,
      error: {
        kind: 'client-profile-watermark',
        code: 'client-profile-watermark',
        counters: context.counters,
      },
    });
    if (!watermark.success) return;
    watermarkReporter?.(watermark.data);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A capacity watermark is a warning about the reporter's own inputs; a failure to send it has no channel left and must never break the preview.
  } catch {}
}
