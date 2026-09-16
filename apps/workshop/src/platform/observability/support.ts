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
  reason?: string | null;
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
  if (id.success) lines.push(`诊断编号：${id.data}`);
  for (const [label, value] of [
    ['操作编号', input.actionId], ['错误代码', input.code], ['操作', input.operation], ['阶段', input.stage],
    ['字段', input.field], ['原因', input.reason],
  ] as const) {
    const parsed = diagnosticLabelSchema.safeParse(value);
    if (parsed.success) lines.push(`${label}：${parsed.data}`);
  }
  for (const [label, value] of [
    ['耗时', input.durationMs], ['超时预算', input.budgetMs],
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
      lines.push(`预算：${budget.data}`);
      lines.push(`上限：${limit.data}`);
      lines.push(`本次检测到：${actual.data}`);
    }
  }
  const status = z.number().int().min(100).max(599).safeParse(input.providerStatus);
  if (status.success) lines.push(`宿主 HTTP 状态：${status.data}`);
  return lines.join('\n');
}
