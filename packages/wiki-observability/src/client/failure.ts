'use client';

import type { BrowserFailureReporter } from '@daoyuan/monitoring/browser-failure-channel';
import {
  createBrowserFailureReports,
  type BrowserFailureHandle,
} from '@daoyuan/monitoring/browser-failure-reports';
import { readFailureFacts, readFailureFault, type FailureFault, type FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { readRenderDigest } from '@daoyuan/monitoring/failure-reference';
import { formatFailureReport, type FailureReportInput } from '@daoyuan/monitoring/failure-report';

/** What a Wiki owner says about a browser failure. */
export type WikiClientFailureContext = Readonly<{
  /** The owner's fixed operation name. */
  operation: string;
  /** The step of the operation that failed and why, as single-token labels. */
  stage?: string | undefined;
  reason?: string | undefined;
  /** A failed write's known state effect; a read has none. */
  outcome?: FailureOutcome | undefined;
  /** The server failure ID of the response that failed. */
  failureId?: string | null | undefined;
  /** The status of that response. */
  httpStatus?: number | null | undefined;
  /** Cloudflare Ray ID of that response. */
  requestId?: string | null | undefined;
  /** Further facts: counts, sizes, statuses and resource names, never user content. */
  details?: Readonly<Record<string, unknown>>;
}>;

/** The record of a Wiki browser failure, as the consented reporter receives it. */
export type WikiClientFailure = Omit<WikiClientFailureContext, 'failureId'> & Readonly<{
  failureId: string;
  /** The shared component that failed below the operation, when it names itself. */
  fault?: FailureFault;
}>;

const reports = createBrowserFailureReports<WikiClientFailureContext, WikiClientFailure>({
  label: 'DaoYuan Wiki',
  sendsUnreported: true,
  consoleFacts({ stage, reason, outcome, httpStatus, details }) {
    const facts = Object.entries({ stage, reason, outcome, httpStatus: httpStatus ?? undefined, ...details })
      .filter(([, value]) => value !== undefined);
    return facts.length === 0 ? undefined : Object.fromEntries(facts);
  },
  createRecord(error, context, failureId) {
    const stated = readFailureFacts(error);
    const fault = readFailureFault(error);
    const stage = context.stage ?? stated?.stage;
    const reason = context.reason ?? stated?.reason;
    return {
      ...context,
      failureId,
      ...(stage === undefined ? {} : { stage }),
      ...(reason === undefined ? {} : { reason }),
      ...(fault === undefined ? {} : { fault }),
    };
  },
});

/** Installed only by the consented browser SDK bootstrap. */
export function setWikiClientRemoteReporter(reporter: BrowserFailureReporter<WikiClientFailure>): void {
  reports.setReporter(reporter);
}

/** Logs a caught client failure once and forwards it to Sentry when the user has opted in. Returns its failure ID. */
export const reportWikiClientFailure = reports.report;

/**
 * Sends a failure an error screen already shows, under the same diagnostic ID,
 * once user consent has installed the remote reporter. A failure sent earlier
 * is not sent again; its first delivery decides the outcome. A server-rendered
 * failure resolves `recorded`: the server's record holds its render digest.
 */
export const sendWikiClientFailure = reports.send;

/** This browser build's identity; Vinext replaces the expression at build time. */
function wikiBrowserRelease(): string | undefined {
  try {
    return process.env.__VINEXT_BUILD_ID;
  } catch {
    // Without the build-time replacement a browser has no `process`; the report names no release.
    return undefined;
  }
}

export type WikiFailureReportInput = Omit<FailureReportInput, 'app' | 'runtime' | 'release'>;

/**
 * The canonical copied report of a Wiki browser failure: audited labels, never
 * a message. A server-rendered failure is listed under its render digest.
 */
export function formatWikiFailureReport(input: WikiFailureReportInput): string {
  return formatFailureReport({
    ...input,
    renderDigest: input.renderDigest ?? readRenderDigest(input.error),
    app: 'wiki',
    runtime: 'browser',
    release: wikiBrowserRelease(),
  });
}

export type WikiClientFailureHandle = BrowserFailureHandle;

/**
 * The reference a failure surface shows and the send that uploads the failure
 * under that same diagnostic ID, once the user turns diagnostics on. One
 * handle per error, so a surface that re-renders keeps it. `upload` is null
 * for a server-rendered failure, which its render digest identifies.
 */
export const wikiClientFailureHandle = reports.handle;
