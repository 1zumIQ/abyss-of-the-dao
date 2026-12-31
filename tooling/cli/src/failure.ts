import { homedir } from 'node:os';
import { resolve } from 'node:path';

import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { readFailureIdHeader, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { redactUrlQueries } from '@daoyuan/monitoring/redaction';
import * as z from 'zod';

const MAX_CHILDREN = 10;
const MAX_ISSUES = 10;
// Command output can echo an Authorization header or a token-bearing assignment.
// Authentication scheme names are case-insensitive.
const BEARER = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]+/giu;
const SECRET_ASSIGNMENT = /\b([A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY)[A-Z0-9_]*)=\S+/gu;
// A JSON parse error quotes up to 40 characters of its input, which can be a provider's answer or a token.
const QUOTED_JSON = /(?:\.\.\.)?"[\s\S]{0,60}?"(?:\.\.\.)? is not valid JSON/gu;
const LOCAL_ROOTS = [
  { root: resolve(import.meta.dirname, '../../..'), shown: '' },
  { root: homedir(), shown: '~/' },
].map(({ root, shown }) => ({
  // The whole path, or a stack frame's file URL, never the middle of a longer path.
  pattern: new RegExp(`(?<![\\w.~/-])(?:file://)?${root.replace(/[.+?^${}()|[\]\\]/gu, '\\$&')}/`, 'gu'),
  shown,
}));

/** Operator text with URL queries, bearer tokens, secret assignments and quoted JSON input redacted. */
export function redactCliText(value: string): string {
  return redactUrlQueries(value)
    .replace(BEARER, '$1 [Redacted]')
    .replace(SECRET_ASSIGNMENT, '$1=[Redacted]')
    .replace(QUOTED_JSON, 'the text is not valid JSON');
}

/** Paths in this checkout become repository-relative; paths in the operator's home start with `~/`. */
function withoutLocalRoots(text: string): string {
  return LOCAL_ROOTS.reduce((shortened, { pattern, shown }) => shortened.replace(pattern, shown), text);
}

/**
 * The fields a schema rejected, each with its issue code or, for a check the
 * schema's author wrote, that check's message. Never a received value.
 */
function describeSchemaIssues({ issues }: z.ZodError): string {
  const fields = issues.slice(0, MAX_ISSUES).map(({ path, code, message }) => (
    `${path.map(String).join('.') || '(root)'}: ${code === 'custom' ? redactCliText(message) : code}`
  ));
  return [...fields, ...(issues.length > MAX_ISSUES ? [`${issues.length - MAX_ISSUES} more`] : [])].join(', ');
}

function describe(value: unknown): string {
  if (value instanceof z.ZodError) return `Schema mismatch (${describeSchemaIssues(value)})`;
  if (value instanceof Error) return withoutLocalRoots(redactCliText(value.message || value.name));
  return typeof value === 'string' ? withoutLocalRoots(redactCliText(value)) : `non-Error ${typeof value}`;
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
 * Where a bug was thrown, for the log beside the failure text: the redacted
 * stack of the first error in the cause chain that its Effect run did not
 * declare. `null` when every failure was declared or is an outcome error,
 * whose message is written for the operator.
 */
export function cliDefectStack(error: unknown): string | null {
  let current = error;
  for (let depth = 0; depth < REPORTED_FAILURE_LIMITS.causes && current instanceof Error; depth += 1) {
    if (readFailureKind(current) === 'defect' && current.name !== 'OperationOutcomeError' && current.stack !== undefined) {
      return withoutLocalRoots(redactCliText(current.stack));
    }
    current = current.cause;
  }
  return null;
}

/**
 * The references that find a rejected request in the server's own records, as
 * a suffix for its message: the failure ID and Ray ID of the response, or
 * nothing when it carries neither.
 */
export function failureReferences(headers: Headers): string {
  const failureId = readFailureIdHeader(headers);
  const rayId = readRayIdHeader(headers);
  const references = [...(failureId ? [`failure ${failureId}`] : []), ...(rayId ? [`ray ${rayId}`] : [])];
  return references.length > 0 ? ` (${references.join(', ')})` : '';
}

/** A system or Node.js error's code, such as `ENOENT`, for {@link safeFailureCode}. */
export const SYSTEM_ERROR_CODE = /^E[A-Z_0-9]+$/u;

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
