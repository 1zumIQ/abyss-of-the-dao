import 'server-only';

import { performance } from 'node:perf_hooks';

import {
  RuleExecutionError,
  runRuleset,
  type Ruleset,
  type RulesetResult,
} from '@daoyuan/rule-engine/engine';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import { compareBinaryText } from '@daoyuan/domain/resolution';
import {
  validationFindingSchemaV1,
  type ValidationFindingV1,
} from '@daoyuan/rules/findings';
import {
  MAX_VALIDATION_REPORT_FINDINGS,
  validationExecutionReportDataSchemaV1,
  type ValidationExecutionReportDataV1,
} from '@daoyuan/validation/domain';
import {
  validationRuleFindingSchemaV1,
  type ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import {
  type StoredValidationSnapshotData,
  type ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import { deepFreeze } from './deep-freeze';
import type { LegacyValidationSnapshot } from './persistence';
import {
  EntryContentIntegrityError,
  EntryContentUnavailableError,
} from '@daoyuan/assets/server/entry-content-read-operations';
import { DYMOD_ARCHIVE_WRITER_PROFILE } from '@daoyuan/domain/dymod/build-profile';
import {
  workshopEntryResourceNativeBytesLowerBound,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
import { verifyLegacyEntryContentRecord } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { materializeValidationSnapshot } from '@daoyuan/domain/submission/materialize';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

const validationExecutionIdentitySchemaV1 = z.strictObject({
  validationRunId: z.uuidv7(),
  snapshotId: z.uuidv7(),
});

const validationReportFindingFieldsSchemaV1 = validationFindingSchemaV1.omit({
  source: true,
  ruleId: true,
  ruleVersion: true,
  severity: true,
});

const VALIDATION_RULE_TIMEOUT_MS = 5_000;

export type ValidationRunnerFailureDiagnostics = Readonly<{
  kind: 'ValidationRuleExecutionError';
  code: 'rule_execution_failed' | 'rule_execution_timed_out' | 'runner_input_invalid';
  phase?: 'evaluate' | 'complete';
  durationMs: number;
  counters: Readonly<Record<string, number>>;
}>;

type ValidationRunnerOptions = Readonly<{
  /** Test seam; ignored outside NODE_ENV=test. */
  ruleTimeoutMs?: number;
  /** Persisted wall-clock deadline shared by every retry of the durable job. */
  aggregateDeadlineAt?: Date;
  /** Durable runners use this boundary to renew their database claim lease. */
  onRuleComplete?: (progress: Readonly<{
    ordinal: number;
    ruleId: string;
  }>) => void | Promise<void>;
  /** In-memory diagnostics; never added to the persisted validation report. */
  onFailure?: (error: unknown, projection: ValidationRunnerFailureDiagnostics) => void;
}>;

class ValidationRuleTimeoutError extends Error {
  constructor(options?: ErrorOptions) {
    super('Validation rule deadline exceeded', options);
    this.name = 'ValidationRuleTimeoutError';
  }
}

class ValidationReportFindingLimitError extends Error {}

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

type RunValidationRulesetInput = Readonly<{
  validationRunId: string;
  snapshotId: string;
  /** The stored snapshot; rules read it materialized through `entryContent`. */
  snapshot: StoredValidationSnapshotData;
  snapshotHash: string;
  /** A marked frozen snapshot's stored form; its reconstruction must match its identity. */
  legacySnapshot?: LegacyValidationSnapshot | null;
  registry: Ruleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>;
  /** Reads this run's Regex/script resources once each. */
  entryContent: EntryContentResolver;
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

type ReportSnapshotIdentity = Pick<
  StoredValidationSnapshotData,
  'draftId' | 'revision' | 'sourceDraftHash' | 'catalogHash'
>;

function reportBase(
  input: RunValidationRulesetInput,
  snapshot: ReportSnapshotIdentity,
) {
  return {
    validationRunId: input.validationRunId,
    snapshotId: input.snapshotId,
    draftId: snapshot.draftId,
    revision: snapshot.revision,
    sourceDraftHash: snapshot.sourceDraftHash,
    snapshotHash: input.snapshotHash,
    catalogHash: snapshot.catalogHash,
    rulesetVersion: input.registry.rulesetVersion,
  } as const;
}

function failedReport(
  input: RunValidationRulesetInput,
  snapshot: ReportSnapshotIdentity,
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
 * Runs the ordered code-owned rules against the verified snapshot returned by
 * persistence. The operation freezes that detached DB projection in place once
 * so every rule and the submission candidate observe the same immutable value.
 */
export async function runValidationRuleset(
  input: RunValidationRulesetInput,
  options: ValidationRunnerOptions = {},
): Promise<ValidationExecutionReportDataV1> {
  validationExecutionIdentitySchemaV1.parse({
    validationRunId: input.validationRunId,
    snapshotId: input.snapshotId,
  });

  // Regex/script bodies are charged to private image storage, not to the
  // content quota, so their aggregate is bounded here from the recorded
  // resource lengths, before any body is read: content that cannot fit one
  // release payload is rejected now rather than when publication compiles it.
  if (
    workshopEntryResourceNativeBytesLowerBound(input.snapshot.draft.data.entries)
      > DYMOD_ARCHIVE_WRITER_PROFILE.limits.maxPayloadFileBytes
  ) {
    return failedReport(input, input.snapshot, {
      code: 'runner_input_invalid',
      message: 'Regex and script entries exceed the release content size limit',
      retryable: false,
    });
  }

  // Rules read complete entries. A missing object may reappear on a retry;
  // bytes that fail their identity or contract will not.
  let materialized: ValidationSnapshotDataV3;
  try {
    if (input.legacySnapshot && !await verifyLegacyEntryContentRecord(
      input.legacySnapshot.envelope,
      input.legacySnapshot,
      input.entryContent,
      canonicalJsonIdentity,
    )) {
      throw new EntryContentIntegrityError('Frozen validation snapshot does not match its recorded identity');
    }
    materialized = await materializeValidationSnapshot(input.snapshot, input.entryContent);
  } catch (error) {
    const retryable = error instanceof EntryContentUnavailableError;
    try {
      options.onFailure?.(error, {
      kind: 'ValidationRuleExecutionError',
      code: 'runner_input_invalid',
      durationMs: 0,
      counters: {
        ruleCount: input.registry.rules.length,
        completedRuleCount: 0,
        findingCount: 0,
        entryCount: Object.keys(input.snapshot.draft.data.entries).length,
        regexCount: input.snapshot.draft.data.ordering.regexOrder.length,
        styleCount: Object.keys(input.snapshot.draft.data.styles).length,
        assetCount: Object.keys(input.snapshot.assetSources).length,
        assetBytes: Object.values(input.snapshot.assetSources).reduce((total, asset) => total + asset.byteLength, 0),
        openingPresetCount: Object.keys(input.snapshot.draft.data.openingPresets).length,
        ruleTimeoutMs: VALIDATION_RULE_TIMEOUT_MS,
      },
      });
    } catch {
      // A diagnostic callback cannot change validation or durable retry results.
    }
    return failedReport(input, input.snapshot, {
      code: 'runner_input_invalid',
      message: retryable
        ? 'Validation could not read the entry content resources'
        : 'Validation entry content did not match its recorded resource',
      retryable,
    });
  }
  const snapshot = deepFreeze(materialized);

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
  let result: RulesetResult<ValidationRuleFindingV1>;
  let findingCount = 0;
  let completedRuleCount = 0;
  const executionStartedAt = performance.now();
  const observeFailure = (error: unknown, code: ValidationRunnerFailureDiagnostics['code']) => {
    const draft = snapshot.draft.data;
    const entries = Object.values(draft.entries);
    try {
      options.onFailure?.(error, {
        kind: 'ValidationRuleExecutionError',
        code,
        ...(error instanceof RuleExecutionError ? { phase: error.phase } : {}),
        durationMs: Math.max(0, Math.round(performance.now() - executionStartedAt)),
        counters: {
          ruleCount: input.registry.rules.length,
          completedRuleCount,
          findingCount,
          entryCount: entries.length,
          // A valid Draft orders every Regex entry exactly once.
          regexCount: draft.ordering.regexOrder.length,
          styleCount: Object.keys(draft.styles).length,
          assetCount: Object.keys(snapshot.assetSources).length,
          assetBytes: Object.values(snapshot.assetSources).reduce((total, asset) => total + asset.byteLength, 0),
          openingPresetCount: Object.keys(draft.openingPresets).length,
          ruleTimeoutMs,
        },
      });
    } catch {
      // A diagnostic callback cannot change validation or durable retry results.
    }
  };
  try {
    result = await runRuleset(input.registry, snapshot, {
      evaluate(operation) {
        const remainingMs = aggregateDeadlineAt === undefined
          ? ruleTimeoutMs
          : aggregateDeadlineAt.getTime() - Date.now();
        if (remainingMs <= 0) throw new ValidationRuleTimeoutError();
        return evaluateWithRuleDeadline(
          operation,
          Math.min(ruleTimeoutMs, remainingMs),
        );
      },
      normalizeFindings(findings) {
        const normalized = findings
          .map((finding) => validationRuleFindingSchemaV1.parse(finding))
          .sort(compareRuleFindings);
        if (findingCount + normalized.length > MAX_VALIDATION_REPORT_FINDINGS) {
          throw new ValidationReportFindingLimitError();
        }
        findingCount += normalized.length;
        // Validate V1 report fields before the rule's lease boundary, preserving
        // the report's stricter message contract and existing failure order.
        return normalized.map((finding) => validationReportFindingFieldsSchemaV1.parse(finding));
      },
      onRuleComplete: async ({ ruleId }, ordinal) => {
        await options.onRuleComplete?.({ ordinal, ruleId });
        completedRuleCount += 1;
      },
    });
  } catch (error) {
    if (error instanceof RuleExecutionError && error.phase === 'complete') {
      observeFailure(error, 'rule_execution_failed');
      return failedReport(input, snapshot, {
        code: 'rule_execution_failed',
        message: 'The validation execution lease could not be renewed',
        retryable: true,
      });
    }
    const cause = error instanceof RuleExecutionError ? error.cause : error;
    const timedOut = cause instanceof ValidationRuleTimeoutError;
    observeFailure(error, timedOut ? 'rule_execution_timed_out' : 'rule_execution_failed');
    return failedReport(input, snapshot, {
      code: timedOut ? 'rule_execution_timed_out' : 'rule_execution_failed',
      message: timedOut
        ? 'A validation rule exceeded its execution deadline'
        : cause instanceof ValidationReportFindingLimitError
          ? 'A validation rule produced an invalid result'
          : 'A validation rule could not complete',
      retryable: timedOut,
      ...(error instanceof RuleExecutionError ? { failedRuleId: error.ruleId } : {}),
    });
  }

  if (
    aggregateDeadlineAt !== undefined
    && Date.now() >= aggregateDeadlineAt.getTime()
  ) {
    observeFailure(new ValidationRuleTimeoutError(), 'rule_execution_timed_out');
    return failedReport(input, snapshot, {
      code: 'rule_execution_timed_out',
      message: 'The validation execution deadline was exceeded',
      retryable: true,
    });
  }
  const findings: ValidationFindingV1[] = result.results.flatMap((rule) => (
    rule.findings.map((finding) => validationFindingSchemaV1.parse({
      source: 'validation',
      ruleId: rule.ruleId,
      ruleVersion: rule.ruleVersion,
      code: finding.code,
      severity: rule.severity,
      message: finding.message,
      locator: finding.locator,
      relatedLocators: finding.relatedLocators,
    }))
  ));
  return validationExecutionReportDataSchemaV1.parse({
    ...reportBase(input, snapshot),
    status: 'completed',
    findings,
    summary: result.summary,
  });
}
