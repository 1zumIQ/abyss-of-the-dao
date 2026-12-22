import {
  failureIdSchema,
  LEGACY_WORKSHOP_FAILURE_ID_HEADER,
  readFailureIdHeader,
  readRenderDigest,
} from '@daoyuan/monitoring/failure-reference';
import type { BrowserFailureUpload } from '@daoyuan/monitoring/browser-failure-channel';
import type { FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { formatFailureReport } from '@daoyuan/monitoring/failure-report';

/**
 * Workshop's original failure ID header. Responses send it beside the shared
 * `X-DaoYuan-Failure-Id` for shipped Scripts releases and open pages.
 */
export const WORKSHOP_FAILURE_ID_HEADER = LEGACY_WORKSHOP_FAILURE_ID_HEADER;
export const workshopFailureIdSchema = failureIdSchema;

/** The server failure ID of a response, from the shared or the original Workshop header. */
export function readWorkshopFailureId(headers: Headers): string | null {
  return readFailureIdHeader(headers);
}

/** Sends one failure a surface shows, under the diagnostic ID its copied report carries. */
export type WorkshopFailureUpload = () => Promise<BrowserFailureUpload>;

export type WorkshopFailureDetailsData = Readonly<{
  /** The reference: the ID the browser event, if sent, and this report share. */
  failureId?: string | null;
  /** The server failure ID of the response, listed when it differs from `failureId`. */
  serverFailureId?: string | null;
  /** Cloudflare Ray ID of the response that failed. */
  requestId?: string | null;
  /** When the failure was observed, in epoch milliseconds. */
  occurredAt?: number | null;
  /** Render digest of a server-rendered failure: its server record's reference. */
  renderDigest?: string | null;
  actionId?: string | null;
  code?: string | null;
  operation?: string | null;
  stage?: string | null;
  field?: string | null;
  providerStatus?: number | null;
  /** HTTP status of the Workshop response that failed, when one arrived. */
  httpStatus?: number | null;
  /** The known state effect of a write. */
  outcome?: FailureOutcome | null;
  reason?: string | null;
  /** The shared component that failed below the operation. */
  component?: string | null;
  /** The action the server committed before this failure, such as before the read that refreshes its view. */
  committedAction?: string | null;
  /** Public package and entry identifiers of the rejected content, when known. */
  packageId?: string | null;
  entryId?: string | null;
  durationMs?: number | null;
  budgetMs?: number | null;
  /** The guard that refused a write and where its owner checked it, when it named them. */
  origin?: string | null;
  checkpoint?: string | null;
  /** The host-side operation the failure came from. */
  hostOperation?: string | null;
  /** The release of the separately deployed host the failure came from. */
  hostRelease?: string | null;
  /** Client profile limit that stopped the operation, when one did. */
  profileViolation?: Readonly<{
    budget: string;
    actual: number;
    limit: number;
  }> | null;
  /** The failed value; the report lists its cause chain by names and codes. */
  error?: unknown;
  /** Present when this failure can be sent on request. */
  upload?: WorkshopFailureUpload | null;
}>;

function isHttpStatus(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599;
}

/** This browser build's identity; Vinext replaces the expression at build time. */
function workshopBrowserRelease(): string | undefined {
  try {
    return process.env.__VINEXT_BUILD_ID;
  } catch {
    return undefined;
  }
}

/**
 * The canonical copied report of a Workshop browser failure. Only audited
 * operational labels enter it, never `error.message`.
 */
export function formatWorkshopFailureDetails(input: WorkshopFailureDetailsData): string {
  const violation = input.profileViolation ?? null;
  return formatFailureReport({
    reference: input.failureId,
    renderDigest: input.renderDigest ?? readRenderDigest(input.error),
    app: 'workshop',
    runtime: 'browser',
    release: workshopBrowserRelease(),
    time: input.occurredAt,
    operation: input.operation,
    stage: input.stage,
    reason: input.reason,
    component: input.component,
    code: input.code,
    outcome: input.outcome,
    httpStatus: input.httpStatus,
    serverFailureId: input.serverFailureId,
    rayId: input.requestId,
    actionId: input.actionId,
    facts: [
      ['Committed action', input.committedAction],
      ['Field', input.field],
      ['Origin', input.origin],
      ['Checkpoint', input.checkpoint],
      ['Host operation', input.hostOperation],
      ['Host release', input.hostRelease],
      ['Package', input.packageId],
      ['Entry', input.entryId],
      ['Duration (ms)', input.durationMs],
      ['Timeout budget (ms)', input.budgetMs],
      ...(violation === null ? [] : [
        ['Budget', violation.budget],
        ['Limit', violation.limit],
        ['Detected', violation.actual],
      ] as const),
      ['Host HTTP status', isHttpStatus(input.providerStatus) ? input.providerStatus : null],
    ],
    error: input.error,
  });
}
