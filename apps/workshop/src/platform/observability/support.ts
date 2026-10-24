import { z } from 'zod';

/** Additive HTTP metadata: old clients ignore it; old responses may omit it. */
export const WORKSHOP_FAILURE_ID_HEADER = 'X-Workshop-Failure-Id';
export const workshopFailureIdSchema = z.uuid().refine((value) => value !== '00000000-0000-4000-8000-000000000000');
const diagnosticLabelSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_.:-]+$/u);
const diagnosticMillisecondsSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export function readWorkshopFailureId(headers: Headers): string | null {
  const parsed = workshopFailureIdSchema.safeParse(headers.get(WORKSHOP_FAILURE_ID_HEADER));
  return parsed.success ? parsed.data : null;
}

export type WorkshopFailureDetailsData = Readonly<{
  failureId?: string | null;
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
