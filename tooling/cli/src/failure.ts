import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { redactUrlQueries } from '@daoyuan/monitoring/redaction';

const MAX_CHILDREN = 10;
// Command output can echo an Authorization header or a token-bearing assignment.
// Authentication scheme names are case-insensitive.
const BEARER = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/giu;
const SECRET_ASSIGNMENT = /\b([A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY)[A-Z0-9_]*)=\S+/gu;

/** Operator text with URL queries, bearer tokens and secret assignments redacted. */
export function redactCliText(value: string): string {
  return redactUrlQueries(value)
    .replace(BEARER, '$1 [Redacted]')
    .replace(SECRET_ASSIGNMENT, '$1=[Redacted]');
}

function describe(value: unknown): string {
  if (value instanceof Error) return redactCliText(value.message || value.name);
  return typeof value === 'string' ? redactCliText(value) : `non-Error ${typeof value}`;
}

function lines(error: unknown, indent: string, depth: number, seen: Set<unknown>): string[] {
  if (!(error instanceof Error)) return [];
  if (depth >= REPORTED_FAILURE_LIMITS.causes) return [`${indent}(further causes omitted)`];
  const output: string[] = [];
  if (error instanceof AggregateError) {
    const children: unknown[] = error.errors;
    children.slice(0, MAX_CHILDREN).forEach((child, index) => {
      output.push(`${indent}[${index + 1}/${children.length}] ${describe(child)}`);
      if (!seen.has(child)) {
        seen.add(child);
        output.push(...lines(child, `${indent}  `, depth + 1, seen));
      }
    });
    if (children.length > MAX_CHILDREN) output.push(`${indent}(${children.length - MAX_CHILDREN} more failures omitted)`);
  }
  const cause: unknown = error.cause;
  if (cause !== undefined && !seen.has(cause)) {
    seen.add(cause);
    output.push(`${indent}Cause: ${describe(cause)}`);
    output.push(...lines(cause, indent, depth + 1, seen));
  }
  return output;
}

/**
 * The final stderr text of a failed operational command: the failure, every
 * aggregated failure and the cause chain, bounded and redacted. Commands keep
 * their own exit code; this only formats what they report.
 */
export function formatCliFailure(error: unknown, fallback: string): string {
  const head = error instanceof Error || typeof error === 'string' ? describe(error) : fallback;
  return [head, ...lines(error, '  ', 0, new Set([error]))].join('\n');
}

/**
 * A failure description safe to report: the error's `code`, else its message,
 * only when it matches the allow-listed `pattern` (fixed codes or messages
 * known to name variables only). Anything else may quote driver messages,
 * secrets, SQL values or hosts and is replaced by `fallback`.
 */
export function safeFailureCode(error: unknown, pattern: RegExp, fallback: string): string {
  // A fresh expression, so a global or sticky pattern's lastIndex cannot skip a match.
  const allowed = new RegExp(pattern.source, pattern.flags.replace(/[gy]/gu, ''));
  const matches = (value: unknown): value is string => typeof value === 'string' && allowed.test(value);
  if (typeof error === 'object' && error !== null && 'code' in error && matches(error.code)) return error.code;
  return error instanceof Error && matches(error.message) ? error.message : fallback;
}
