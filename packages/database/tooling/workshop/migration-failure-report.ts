import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

import { WorkshopMigrationError } from './migration-contract';
import type { WorkshopMigrationRunResult } from './safe-migration-runner';
import { WorkshopMigrationRunError } from './safe-migration-runner';

const SAFE_CODE = /^[A-Za-z0-9_.-]{1,64}$/u;
const SAFE_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/u;
const SAFE_TOOL_MESSAGE = /^(?:WORKSHOP_[A-Z_]+|POSTGRES_POOL_SESSION_CLEANUP_FAILED)(?:: (?:preview|production))?$/u;

/**
 * Driver and network messages can quote SQL values or hosts, so only an
 * error's class name and its machine code (SQLSTATE, errno) are printed.
 * Repository-owned migration errors keep their fixed messages.
 */
function describeError(error: unknown): string {
  if (error instanceof WorkshopMigrationError) return error.message;
  if (error instanceof Error && SAFE_TOOL_MESSAGE.test(error.message)) return error.message;
  if (typeof error !== 'object' || error === null) return typeof error;
  const name = error instanceof Error && SAFE_NAME.test(error.name) ? error.name : 'non-Error value';
  const code: unknown = Object.getOwnPropertyDescriptor(error, 'code')?.value;
  return typeof code === 'string' && SAFE_CODE.test(code) ? `${name} [${code}]`
    : typeof code === 'number' && Number.isSafeInteger(code) ? `${name} [${code}]`
      : name;
}

function causeLines(error: unknown, prefix: string, depth = 0): string[] {
  if (depth >= REPORTED_FAILURE_LIMITS.causes) return [`${prefix}cause: (further causes omitted)`];
  const lines: string[] = [];
  if (error instanceof AggregateError) {
    error.errors.forEach((child: unknown, index) => {
      lines.push(`${prefix}${index === 0 ? 'primary' : `cleanup ${index}`}: ${describeError(child)}`);
      lines.push(...causeLines(child, `${prefix}  `, depth + 1));
    });
  }
  const cause: unknown = error instanceof Error ? error.cause : undefined;
  if (cause !== undefined) {
    lines.push(`${prefix}cause: ${describeError(cause)}`);
    lines.push(...causeLines(cause, prefix, depth + 1));
  }
  return lines;
}

/**
 * The operator report for a failed `daoyuan db migrate --apply` run: the failure, what
 * this run committed, what is uncertain, and later cleanup failures, without
 * connection strings or driver messages.
 */
export function formatWorkshopMigrationFailure(
  target: string,
  error: unknown,
  completedRun?: WorkshopMigrationRunResult,
): string {
  // Pool cleanup failures wrap the runner's failure as the first aggregate member.
  const cleanupFailures = error instanceof AggregateError && error.errors[0] instanceof WorkshopMigrationRunError
    ? error.errors.slice(1) as unknown[]
    : [];
  const runFailure = error instanceof WorkshopMigrationRunError ? error
    : cleanupFailures.length > 0 ? (error as AggregateError).errors[0] as WorkshopMigrationRunError
      : undefined;
  const lines = [`Workshop migration failed: ${describeError(runFailure ?? error)}`];
  if (completedRun !== undefined) {
    // Only connection cleanup failed; the runner had already returned.
    lines.push(`  committed in this run: ${completedRun.applied.length}${completedRun.applied.length === 0 ? '' : ` (${completedRun.applied.join(', ')})`}`);
    lines.push(`  ${target} database journal is current; only connection cleanup failed`);
  } else if (runFailure !== undefined) {
    const { progress, lockReleaseFailure } = runFailure;
    lines.push(`  already applied before this run: ${progress.alreadyAppliedCount ?? 'unknown (journal not read)'}`);
    lines.push(`  committed in this run: ${progress.committed.length}${progress.committed.length === 0 ? '' : ` (${progress.committed.join(', ')})`}`);
    if (progress.interrupted !== null) {
      lines.push(progress.interrupted.commit === 'unknown'
        ? `  ${progress.interrupted.tag}: COMMIT was sent without an acknowledgement; rerun to reconcile the journal`
        : `  ${progress.interrupted.tag}: not committed`);
    }
    if (lockReleaseFailure !== null) lines.push(`  afterwards: ${lockReleaseFailure.message}`);
    for (const cleanup of cleanupFailures) lines.push(`  afterwards: connection cleanup failed: ${describeError(cleanup)}`);
    lines.push(...causeLines(runFailure.cause, '  '));
    return `${lines.join('\n')}\n`;
  } else {
    lines.push(`  committed in this run: unknown (the runner did not report progress)`);
  }
  lines.push(...causeLines(error, '  '));
  return `${lines.join('\n')}\n`;
}
