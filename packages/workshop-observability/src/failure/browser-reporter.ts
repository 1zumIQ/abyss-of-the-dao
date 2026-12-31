import type { BrowserFailureReporter } from '@daoyuan/monitoring/browser-failure-channel';
import {
  createBrowserFailureReports,
  type BrowserFailureHandle,
} from '@daoyuan/monitoring/browser-failure-reports';
import { createFailureId, parseFailureId } from '@daoyuan/monitoring/failure-reference';

import { createSanitizedWorkshopFailure, describeWorkshopFailure } from './sanitizer';
import type { WorkshopFailureDetailsData } from './support';
import {
  sanitizedWorkshopFailureSchema,
  WORKSHOP_FAILURE_SCHEMA_VERSION,
  type SanitizedWorkshopFailure,
  type WorkshopFailureContext,
} from './contract';

/** For an owner that adds a duration or a phase to what an error states; without the Sentry filters `/failure` brings. */
export { projectWorkshopError } from './sanitizer';

/**
 * Remote destinations installed only by the optional browser SDK bootstrap
 * after user consent. Failures and capacity watermarks are separate facts; a
 * watermark reuses the shipped `workshop.failure` record shape so existing
 * remote grouping and tags stay stable, but it never carries an error.
 */
type WorkshopClientWatermarkReporter = (watermark: SanitizedWorkshopFailure) => void;

let watermarkReporter: WorkshopClientWatermarkReporter | undefined;

/** Observation-only capacity facts: labels and counters, never user content. */
type WorkshopClientWatermarkContext = Readonly<{
  operation: string;
  counters: Readonly<Record<string, number>>;
}>;

export type WorkshopClientFailureContext = Omit<WorkshopFailureContext, 'boundary' | 'level'>;

/** The record a browser failure is sent as, and its copied report is read from. */
function browserFailureRecord(
  error: unknown,
  context: WorkshopClientFailureContext,
  failureId: string,
): SanitizedWorkshopFailure | null {
  return createSanitizedWorkshopFailure(error, 'browser', {
    ...context,
    failureId,
    level: 'error',
    boundary: 'react',
  });
}

const reports = createBrowserFailureReports<WorkshopClientFailureContext, SanitizedWorkshopFailure>({
  label: 'DaoYuan Workshop',
  describe: ({ subsystem, operation }) => `${subsystem}.${operation}`,
  // A failure its owner deliberately leaves unreported, such as a 4xx
  // rejection, never reaches the remote reporter, even with diagnostics on.
  sendsUnreported: false,
  createRecord: browserFailureRecord,
});

export function setWorkshopClientRemoteReporter(
  reporter: BrowserFailureReporter<SanitizedWorkshopFailure>,
): void {
  reports.setReporter(reporter);
}

export function setWorkshopClientWatermarkReporter(reporter: WorkshopClientWatermarkReporter): void {
  watermarkReporter = reporter;
}

/** Reports locally, then remotely once per error while consent allows it. Returns the failure ID. */
export const reportWorkshopClientFailure = reports.report;

/**
 * Reports a failure that reached a surface without its owner filing it, such
 * as a bug in the code around a request. One an owner already filed, reported
 * or only noted, keeps that decision, and an abort is no failure.
 */
export function reportUnfiledWorkshopClientFailure(error: unknown, context: WorkshopClientFailureContext): void {
  if (reports.contextOf(error) !== undefined) return;
  if (error instanceof DOMException && error.name === 'AbortError') return;
  reports.report(error, context);
}

/** Names a failure its owner does not report, such as an expected rejection, for the surface that shows it. */
export const noteWorkshopClientFailure = reports.note;

/**
 * Sends a failure an error screen already shows, under the same diagnostic ID,
 * once user consent has installed the remote reporter. A failure captured
 * earlier is not sent again; its first delivery decides the outcome.
 */
export const sendWorkshopClientFailure = reports.send;

/**
 * The reference a failure surface shows and the send that uploads it. `upload`
 * is null until `reportWorkshopClientFailure` has reported the error, so a
 * failure its owner leaves unreported stays copy-only, and for a
 * server-rendered failure, which the server recorded.
 */
export type WorkshopClientFailureHandle = BrowserFailureHandle;

/** One handle per error; the ID is the server failure ID when the context supplies one. */
export const workshopClientFailureHandle = reports.handle;

/**
 * The copyable details of a failure, read from the record its event carries:
 * the ID, operation, stage, reason and outcome a user copies are the ones
 * Sentry shows. `context` names a failure nothing named before. A surface
 * adds its own subject facts, never a second reading of these.
 */
export function workshopClientFailureDetails(
  error: unknown,
  context: WorkshopClientFailureContext,
): WorkshopFailureDetailsData {
  const handle = reports.handle(error, context);
  const named = reports.contextOf(error) ?? context;
  const record = browserFailureRecord(error, named, handle.failureId);
  // An ID nothing recorded resolves to nothing; the server recorded the one its response carried.
  const recorded = reports.isReported(error) || parseFailureId(named.failureId) !== null;
  const reference = { failureId: recorded ? handle.failureId : null, occurredAt: handle.occurredAt, error, upload: handle.upload };
  if (record === null) return { ...reference, operation: named.operation };
  const { field, code, providerStatus, durationMs, budgetMs, origin, checkpoint, hostOperation, hostRelease } = record.error;
  return {
    ...reference,
    ...describeWorkshopFailure(record),
    serverFailureId: named.failureId,
    requestId: record.requestId,
    actionId: record.actionId,
    operation: record.operation,
    component: record.fault?.component,
    code: code ?? record.httpCode,
    outcome: record.outcome,
    httpStatus: record.httpStatus ?? record.fault?.httpStatus,
    field, providerStatus, durationMs, budgetMs, origin, checkpoint, hostOperation, hostRelease,
  };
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
      failureId: createFailureId(),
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
