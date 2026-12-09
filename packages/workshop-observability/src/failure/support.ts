import {
  failureIdSchema,
  LEGACY_WORKSHOP_FAILURE_ID_HEADER,
  readFailureIdHeader,
  renderDigestSchema,
} from '@daoyuan/monitoring/failure-reference';
import { z } from 'zod';

/**
 * Workshop's original failure ID header. Responses send it beside the shared
 * `X-DaoYuan-Failure-Id` for shipped Scripts releases and open pages.
 */
export const WORKSHOP_FAILURE_ID_HEADER = LEGACY_WORKSHOP_FAILURE_ID_HEADER;
export const workshopFailureIdSchema = failureIdSchema;
const diagnosticLabelSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/u);
const diagnosticMillisecondsSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

/** The server failure ID of a response, from the shared or the original Workshop header. */
export function readWorkshopFailureId(headers: Headers): string | null {
  return readFailureIdHeader(headers);
}

export type WorkshopFailureDetailsData = Readonly<{
  failureId?: string | null;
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
  /** Known state outcome, such as `rejected`, `not_sent` or `unconfirmed`. */
  outcome?: string | null;
  reason?: string | null;
  /** Public package and entry identifiers of the rejected content, when known. */
  packageId?: string | null;
  entryId?: string | null;
  durationMs?: number | null;
  budgetMs?: number | null;
  /** Client profile limit that stopped the operation, when one did. */
  profileViolation?: Readonly<{
    budget: string;
    actual: number;
    limit: number;
  }> | null;
}>;

/** Only audited operational labels enter a user-copyable report, never error.message. */
export function formatWorkshopFailureDetails(input: WorkshopFailureDetailsData): string {
  const lines: string[] = [];
  const id = workshopFailureIdSchema.safeParse(input.failureId);
  if (id.success) lines.push(`Diagnostic ID: ${id.data}`);
  const renderDigest = renderDigestSchema.safeParse(input.renderDigest);
  if (renderDigest.success) lines.push(`Render digest: ${renderDigest.data}`);
  for (const [label, value] of [
    ['Action ID', input.actionId], ['Error code', input.code], ['Operation', input.operation], ['Stage', input.stage],
    ['Field', input.field], ['Reason', input.reason], ['Outcome', input.outcome],
    ['Package', input.packageId], ['Entry', input.entryId],
  ] as const) {
    const parsed = diagnosticLabelSchema.safeParse(value);
    if (parsed.success) lines.push(`${label}：${parsed.data}`);
  }
  for (const [label, value] of [
    ['Duration', input.durationMs], ['Timeout budget', input.budgetMs],
  ] as const) {
    const parsed = diagnosticMillisecondsSchema.safeParse(value);
    if (parsed.success) lines.push(`${label}：${parsed.data} ms`);
  }
  const counter = z.number().int().nonnegative().safe();
  const violation = input.profileViolation ?? null;
  if (violation !== null) {
    const budget = diagnosticLabelSchema.safeParse(violation.budget);
    const actual = counter.safeParse(violation.actual);
    const limit = counter.safeParse(violation.limit);
    if (budget.success && actual.success && limit.success) {
      lines.push(`Budget: ${budget.data}`);
      lines.push(`Limit: ${limit.data}`);
      lines.push(`Detected: ${actual.data}`);
    }
  }
  const httpStatus = z.number().int().min(100).max(599).safeParse(input.httpStatus);
  if (httpStatus.success) lines.push(`HTTP status: ${httpStatus.data}`);
  const status = z.number().int().min(100).max(599).safeParse(input.providerStatus);
  if (status.success) lines.push(`Host HTTP status: ${status.data}`);
  return lines.join('\n');
}
