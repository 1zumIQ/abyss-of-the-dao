import 'server-only';

import { performance } from 'node:perf_hooks';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import { compareBinaryText } from '@/modules/resolution/domain';
import {
  validationFindingSchemaV1,
  type ValidationFindingV1,
} from '@/modules/content/domain';
import {
  MAX_VALIDATION_REPORT_FINDINGS,
  validationExecutionReportDataSchemaV1,
  type ValidationExecutionReportDataV1,
  type ValidationRuleFindingV1,
  type ValidationSnapshotDataV1,
} from '@/modules/validation/domain';

import { encodeValidationSnapshot } from './canonical';
import { cloneAndDeepFreeze } from './deep-freeze';
import type { ValidationRulesetRegistry } from './registry';
import { assertValidationRulesetRegistryIntegrity } from './registry';
import {
  parseRuleFindings,
} from './types';

const validationExecutionIdentitySchemaV1 = z.strictObject({
  validationRunId: z.uuidv7(),
  snapshotId: z.uuidv7(),
});

export const VALIDATION_RULE_TIMEOUT_MS = 5_000;

export type ValidationRunnerOptions = Readonly<{
  /** Test seam; ignored outside NODE_ENV=test. */
  ruleTimeoutMs?: number;
  /** Persisted wall-clock deadline shared by every retry of the durable job. */
  aggregateDeadlineAt?: Date;
  /** Durable runners use this boundary to renew their database claim lease. */
  onRuleComplete?: (progress: Readonly<{
    ordinal: number;
    ruleId: string;
  }>) => void | Promise<void>;
}>;

class ValidationRuleTimeoutError extends Error {
  constructor() {
    super('Validation rule deadline exceeded');
    this.name = 'ValidationRuleTimeoutError';
  }
}

async function withRuleDeadline<Value>(
  operation: Promise<Value>,
  timeoutMs: number,
): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new ValidationRuleTimeoutError()), timeoutMs);
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Timers can reject a pending async rule while the event loop remains
 * responsive. JavaScript cannot preempt synchronous CPU work, so synchronous
 * segments are measured with a monotonic clock and their result is rejected
 * after control returns if the same wall-clock budget was exceeded.
 */
async function evaluateWithRuleDeadline<Value>(
  operation: () => Value | Promise<Value>,
  timeoutMs: number,
): Promise<Value> {
  const startedAt = performance.now();
  const result = operation();
  const operationPromise = Promise.resolve(result);
  const synchronousElapsedMs = performance.now() - startedAt;
  if (synchronousElapsedMs >= timeoutMs) {
    throw new ValidationRuleTimeoutError();
  }

  const value = await withRuleDeadline(
    operationPromise,
    timeoutMs - synchronousElapsedMs,
  );
  if (performance.now() - startedAt >= timeoutMs) {
    throw new ValidationRuleTimeoutError();
  }
  return value;
}

export type RunValidationRulesetInput = Readonly<{
  validationRunId: string;
  snapshotId: string;
  snapshot: ValidationSnapshotDataV1;
  snapshotHash: string;
  registry: ValidationRulesetRegistry;
}>;

function compareRuleFindings(
  left: ValidationRuleFindingV1,
  right: ValidationRuleFindingV1,
): number {
  return compareBinaryText(
    requireCanonicalJson(left.locator),
    requireCanonicalJson(right.locator),
  ) || compareBinaryText(left.code, right.code)
    || compareBinaryText(left.message, right.message)
    || compareBinaryText(
      requireCanonicalJson(left.relatedLocators),
      requireCanonicalJson(right.relatedLocators),
    );
}

function reportBase(
  input: RunValidationRulesetInput,
  snapshot: ValidationSnapshotDataV1,
) {
  return {
    validationRunId: input.validationRunId,
    snapshotId: input.snapshotId,
    draftId: snapshot.draftId,
    revision: snapshot.revision,
    sourceDraftHash: snapshot.sourceDraftHash,
    snapshotHash: input.snapshotHash,
    catalogHash: snapshot.catalogHash,
    rulesetVersion: input.registry.descriptor.rulesetVersion,
    rulesetManifestHash: input.registry.descriptor.manifestHash,
  } as const;
}

function failedReport(
  input: RunValidationRulesetInput,
  snapshot: ValidationSnapshotDataV1,
  failure: Readonly<{
    code:
      | 'runner_input_invalid'
      | 'ruleset_integrity_failed'
      | 'rule_execution_failed'
      | 'rule_execution_timed_out';
    message: string;
    retryable: boolean;
    failedRuleId?: string;
  }>,
): ValidationExecutionReportDataV1 {
  return validationExecutionReportDataSchemaV1.parse({
    ...reportBase(input, snapshot),
    status: 'failed',
    failure,
  });
}

/**
 * Runs only code-owned rules against a detached, deeply frozen clone. A rule
 * exception, invalid output, or attempted input mutation fails the run as an
 * infrastructure problem and never becomes an author finding.
 */
export async function runValidationRuleset(
  input: RunValidationRulesetInput,
  options: ValidationRunnerOptions = {},
): Promise<ValidationExecutionReportDataV1> {
  validationExecutionIdentitySchemaV1.parse({
    validationRunId: input.validationRunId,
    snapshotId: input.snapshotId,
  });

  let snapshot: ValidationSnapshotDataV1;
  try {
    const encoded = encodeValidationSnapshot(input.snapshot);
    if (encoded.snapshotHash !== input.snapshotHash) {
      return failedReport(input, input.snapshot, {
        code: 'runner_input_invalid',
        message: 'The frozen validation input could not be verified',
        retryable: false,
      });
    }
    snapshot = cloneAndDeepFreeze(encoded.envelope.data);
  } catch {
    return failedReport(input, input.snapshot, {
      code: 'runner_input_invalid',
      message: 'The frozen validation input could not be verified',
      retryable: false,
    });
  }

  try {
    assertValidationRulesetRegistryIntegrity(input.registry);
  } catch {
    return failedReport(input, snapshot, {
      code: 'ruleset_integrity_failed',
      message: 'The validation ruleset could not be verified',
      retryable: false,
    });
  }

  const findings: ValidationFindingV1[] = [];
  const ruleTimeoutMs = process.env.NODE_ENV === 'test'
    ? (options.ruleTimeoutMs ?? VALIDATION_RULE_TIMEOUT_MS)
    : VALIDATION_RULE_TIMEOUT_MS;
  if (!Number.isSafeInteger(ruleTimeoutMs) || ruleTimeoutMs <= 0) {
    return failedReport(input, snapshot, {
      code: 'runner_input_invalid',
      message: 'The validation runner configuration is invalid',
      retryable: false,
    });
  }
  const aggregateDeadlineAt = options.aggregateDeadlineAt;
  if (
    aggregateDeadlineAt !== undefined
    && Number.isNaN(aggregateDeadlineAt.getTime())
  ) {
    return failedReport(input, snapshot, {
      code: 'runner_input_invalid',
      message: 'The validation runner configuration is invalid',
      retryable: false,
    });
  }
  for (const registered of input.registry.rules) {
    try {
      const remainingMs = aggregateDeadlineAt === undefined
        ? ruleTimeoutMs
        : aggregateDeadlineAt.getTime() - Date.now();
      if (remainingMs <= 0) throw new ValidationRuleTimeoutError();
      const ruleFindings = [...parseRuleFindings(
        await evaluateWithRuleDeadline(
          () => registered.definition.evaluate(snapshot),
          Math.min(ruleTimeoutMs, remainingMs),
        ),
      )].sort(compareRuleFindings);
      if (findings.length + ruleFindings.length > MAX_VALIDATION_REPORT_FINDINGS) {
        return failedReport(input, snapshot, {
          code: 'rule_execution_failed',
          message: 'A validation rule produced an invalid result',
          retryable: false,
          failedRuleId: registered.descriptor.ruleId,
        });
      }
      findings.push(...ruleFindings.map((finding) => validationFindingSchemaV1.parse({
        source: 'validation',
        ruleId: registered.descriptor.ruleId,
        ruleVersion: registered.descriptor.ruleVersion,
        code: finding.code,
        severity: registered.descriptor.severity,
        message: finding.message,
        locator: finding.locator,
        relatedLocators: finding.relatedLocators,
      })));
    } catch (error) {
      return failedReport(input, snapshot, {
        code: error instanceof ValidationRuleTimeoutError
          ? 'rule_execution_timed_out'
          : 'rule_execution_failed',
        message: error instanceof ValidationRuleTimeoutError
          ? 'A validation rule exceeded its execution deadline'
          : 'A validation rule could not complete',
        retryable: error instanceof ValidationRuleTimeoutError,
        failedRuleId: registered.descriptor.ruleId,
      });
    }
    try {
      await options.onRuleComplete?.({
        ordinal: registered.descriptor.ordinal,
        ruleId: registered.descriptor.ruleId,
      });
    } catch {
      return failedReport(input, snapshot, {
        code: 'rule_execution_failed',
        message: 'The validation execution lease could not be renewed',
        retryable: true,
      });
    }
  }

  if (
    aggregateDeadlineAt !== undefined
    && Date.now() >= aggregateDeadlineAt.getTime()
  ) {
    return failedReport(input, snapshot, {
      code: 'rule_execution_timed_out',
      message: 'The validation execution deadline was exceeded',
      retryable: true,
    });
  }
  const errorCount = findings.filter(({ severity }) => severity === 'error').length;
  const warningCount = findings.filter(({ severity }) => severity === 'warning').length;
  const infoCount = findings.length - errorCount - warningCount;
  return validationExecutionReportDataSchemaV1.parse({
    ...reportBase(input, snapshot),
    status: 'completed',
    findings,
    summary: {
      errorCount,
      warningCount,
      infoCount,
      gate: errorCount === 0 ? 'passed' : 'blocked',
    },
  });
}
