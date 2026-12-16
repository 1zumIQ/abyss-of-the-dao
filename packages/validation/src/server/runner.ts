import 'server-only';

import * as Clock from 'effect/Clock';
import * as Data from 'effect/Data';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import {
  RuleExecutionError,
  runRuleset,
  type MaybePromise,
  type Ruleset,
  type RulesetResult,
} from '@daoyuan/rule-engine/engine';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import {
  validationFindingSchemaV1,
  type ValidationFindingV1,
} from '@daoyuan/rules/findings';
import {
  MAX_VALIDATION_REPORT_FINDINGS,
  completedValidationExecutionReportSchemaV1,
  validationExecutionReportDataSchemaV1,
  type ValidationExecutionReportDataV1,
} from '@daoyuan/validation/domain';
import {
  validationRuleFindingSchemaV1,
  type ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  WorkshopReplacementOriginal,
  WorkshopReplacementOriginalRequest,
  WorkshopReplacementOriginals,
  WorkshopValidationRuleInput,
} from '@daoyuan/rules/submission';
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
import { DymodContentCompilerError } from '@daoyuan/domain/dymod/payload-limits';
import type { EntryContentResolver } from '@daoyuan/domain/entry-content/resource';
import { verifyLegacyEntryContentRecord } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { materializeValidationSnapshot } from '@daoyuan/domain/submission/materialize';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

const validationExecutionIdentitySchemaV1 = z.strictObject({
  validationRunId: z.uuidv7(),
  snapshotId: z.uuidv7(),
});

const findingRuleIdentity = validationFindingSchemaV1.pick({ ruleId: true, ruleVersion: true, severity: true });
// Findings are detached and validated while normalizing rule output. Keep
// the report's own metadata, counts and gate checks on the assembled result.
const completedRunnerReport = completedValidationExecutionReportSchemaV1.safeExtend({
  findings: z.custom<ValidationFindingV1[]>(),
});

const VALIDATION_RULE_TIMEOUT_MS = 5_000;
/** Concurrent reads of the originals that replacements patch. */
const REPLACEMENT_ORIGINAL_READ_CONCURRENCY = 4;

/**
 * Reads the exact original one replacement patches: registered card source
 * for `daoyuan.core`, verified release content for a package. It answers
 * `{ unavailable }` for an original it can never supply; a thrown error is
 * transient and retries the run.
 */
export type ValidationReplacementOriginalReader = (
  request: WorkshopReplacementOriginalRequest,
) => Promise<WorkshopReplacementOriginal>;

/**
 * Supplies a run's replacement originals. `requests` and `create` are the
 * rules' own (`workshopReplacementOriginalRequests`,
 * `createWorkshopReplacementOriginals`), injected with the ruleset so the
 * runner never loads rule code itself.
 */
export type ValidationReplacementOriginalSource = Readonly<{
  read: ValidationReplacementOriginalReader;
  requests: (snapshot: ValidationSnapshotDataV3) => readonly WorkshopReplacementOriginalRequest[];
  create: (
    originals: Iterable<readonly [WorkshopReplacementOriginalRequest, WorkshopReplacementOriginal]>,
  ) => WorkshopReplacementOriginals;
}>;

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
  /** In-memory diagnostics; never added to the persisted validation report. */
  onFailure?: (error: unknown, projection: ValidationRunnerFailureDiagnostics) => void;
  /** Runs the rule deadlines and reads the clock; tests pass a virtual clock. */
  runner?: EffectRunner;
}>;

/** A rule, or the run's aggregate budget, outlived its deadline. Report classification keys on this class. */
class ValidationRuleTimeoutError extends Error {
  readonly _tag = 'ValidationRuleTimeoutError' as const;
  /** The rule whose deadline passed; absent when the aggregate deadline passed after the last rule. */
  readonly ruleId: string | undefined;

  constructor(ruleId?: string, options?: ErrorOptions) {
    super('Validation rule deadline exceeded', options);
    this.name = 'ValidationRuleTimeoutError';
    this.ruleId = ruleId;
  }
}

class ValidationReportFindingLimitError extends Error {}

/** `runRuleset` rejected: a rule threw, outlived its deadline or produced an invalid result. */
class ValidationRulesetFailed extends Data.TaggedError('ValidationRulesetFailed')<{ readonly cause: unknown }> {}

type RuleDeadline = Readonly<{
  ruleTimeoutMs: number;
  aggregateDeadlineAt: Date | undefined;
}>;

const NANOS_PER_MILLI = 1_000_000;

/** Milliseconds the monotonic clock moved since `startedAt`. */
function millisSince(startedAt: bigint): Effect.Effect<number> {
  return Effect.map(Clock.monotonicTimeNanos, (now) => Number(now - startedAt) / NANOS_PER_MILLI);
}

/**
 * Runs one rule under its budget, capped by what remains of the run's
 * aggregate deadline. A pending async rule is abandoned at the deadline.
 * JavaScript cannot preempt synchronous CPU work, so a rule's synchronous
 * segment is measured on the monotonic clock and its result is rejected
 * after control returns if the same budget was exceeded. A rule that throws
 * or rejects is a defect of the rule and leaves with its own identity.
 */
const evaluateRule = Effect.fn('validation.evaluate-rule')(function* (
  operation: () => MaybePromise<readonly ValidationRuleFindingV1[]>,
  ruleId: string,
  deadline: RuleDeadline,
) {
  const timedOut = () => Effect.fail(new ValidationRuleTimeoutError(ruleId));
  const remainingMs = deadline.aggregateDeadlineAt === undefined
    ? deadline.ruleTimeoutMs
    : deadline.aggregateDeadlineAt.getTime() - (yield* Clock.currentTimeMillis);
  if (remainingMs <= 0) return yield* timedOut();
  const timeoutMs = Math.min(deadline.ruleTimeoutMs, remainingMs);

  const startedAt = yield* Clock.monotonicTimeNanos;
  const pending = yield* Effect.sync(() => Promise.resolve(operation()));
  const synchronousMs = yield* millisSince(startedAt);
  if (synchronousMs >= timeoutMs) {
    // The deadline owns the result, but the rule may still reject; observing
    // that rejection keeps it from surfacing as unhandled. The observer starts
    // at once, so the rejection has a handler before this step returns. The
    // timeout reported for this rule decides the run; a rejection after its
    // budget carries nothing that run can use.
    yield* Effect.forkDetach(
      Effect.ignore(Effect.tryPromise({ try: () => pending, catch: (cause) => cause })),
      { startImmediately: true },
    );
    return yield* timedOut();
  }
  // Interrupting `Effect.promise` does not wait for the Promise, so a rule
  // that never settles cannot hold the run past its deadline.
  const findings = yield* Effect.promise(() => pending).pipe(Effect.timeoutOrElse({
    duration: Duration.millis(timeoutMs - synchronousMs),
    orElse: timedOut,
  }));
  if ((yield* millisSince(startedAt)) >= timeoutMs) return yield* timedOut();
  return findings;
});

type RunValidationRulesetInput = Readonly<{
  validationRunId: string;
  snapshotId: string;
  /** The stored snapshot; rules read it materialized through `entryContent`. */
  snapshot: StoredValidationSnapshotData;
  snapshotHash: string;
  /** A marked frozen snapshot's stored form; its reconstruction must match its identity. */
  legacySnapshot?: LegacyValidationSnapshot | null;
  registry: Ruleset<WorkshopValidationRuleInput, ValidationRuleFindingV1>;
  /** Reads this run's Regex/script resources once each. */
  entryContent: EntryContentResolver;
  /**
   * Supplies the originals the snapshot's replacements patch. Without it
   * every replacement's original is unavailable and blocks the gate.
   */
  replacementOriginals?: ValidationReplacementOriginalSource;
}>;

function sortRuleFindings(findings: ValidationRuleFindingV1[]): ValidationRuleFindingV1[] {
  if (findings.length < 2) return findings;
  return findings.map(finding => ({
    finding,
    locator: requireCanonicalJson(finding.locator),
    related: requireCanonicalJson(finding.relatedLocators),
  })).sort((left, right) => compareBinaryText(left.locator, right.locator)
    || compareBinaryText(left.finding.code, right.finding.code)
    || compareBinaryText(left.finding.message, right.finding.message)
    || compareBinaryText(left.related, right.related))
    .map(({ finding }) => finding);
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

type RulesetExecution = Readonly<{
  deadline: RuleDeadline;
  onFailure: ValidationRunnerOptions['onFailure'];
  /** Runs each rule's deadline on the same clock as the run. */
  runner: EffectRunner;
}>;

/**
 * Runs the ordered rules against the frozen snapshot and assembles the
 * report. A rule that fails, outlives its deadline or returns an invalid
 * result settles as a failed report, as does a passed aggregate deadline.
 */
const executeRuleset = Effect.fn('validation.run-ruleset')(function* (
  input: RunValidationRulesetInput,
  snapshot: ValidationSnapshotDataV3,
  replacementOriginals: WorkshopReplacementOriginals | undefined,
  execution: RulesetExecution,
) {
  const { deadline, onFailure, runner } = execution;
  let findingCount = 0;
  let completedRuleCount = 0;
  const executionStartedAt = yield* Clock.monotonicTimeNanos;
  const observeFailure = (error: unknown, code: ValidationRunnerFailureDiagnostics['code']) => Effect.flatMap(
    millisSince(executionStartedAt),
    (elapsedMs) => Effect.sync(() => {
      const draft = snapshot.draft.data;
      const entries = Object.values(draft.entries);
      try {
        onFailure?.(error, {
          kind: 'ValidationRuleExecutionError',
          code,
          ...(error instanceof RuleExecutionError ? { phase: error.phase } : {}),
          durationMs: Math.max(0, Math.round(elapsedMs)),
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
            ruleTimeoutMs: deadline.ruleTimeoutMs,
          },
        });
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- the failure itself still settles the run; a diagnostic callback that throws cannot change validation or durable retry results
      } catch {
        // See the directive above.
      }
    }),
  );

  const failed = (error: unknown) => {
    const cause = error instanceof RuleExecutionError ? error.cause : error;
    const timedOut = cause instanceof ValidationRuleTimeoutError;
    return observeFailure(error, timedOut ? 'rule_execution_timed_out' : 'rule_execution_failed').pipe(
      Effect.map(() => failedReport(input, snapshot, {
        code: timedOut ? 'rule_execution_timed_out' : 'rule_execution_failed',
        message: timedOut
          ? 'A validation rule exceeded its execution deadline'
          : cause instanceof ValidationReportFindingLimitError
            ? 'A validation rule produced an invalid result'
            : 'A validation rule could not complete',
        retryable: timedOut,
        ...(error instanceof RuleExecutionError ? { failedRuleId: error.ruleId } : {}),
      })),
    );
  };

  const completed = Effect.fnUntraced(function* (result: RulesetResult<ValidationRuleFindingV1>) {
    if (
      deadline.aggregateDeadlineAt !== undefined
      && (yield* Clock.currentTimeMillis) >= deadline.aggregateDeadlineAt.getTime()
    ) {
      yield* observeFailure(new ValidationRuleTimeoutError(), 'rule_execution_timed_out');
      return failedReport(input, snapshot, {
        code: 'rule_execution_timed_out',
        message: 'The validation execution deadline was exceeded',
        retryable: true,
      });
    }
    const findings = result.results.flatMap((rule): ValidationFindingV1[] => {
      if (!rule.findings.length) return [];
      const identity = findingRuleIdentity.parse({ ruleId: rule.ruleId, ruleVersion: rule.ruleVersion, severity: rule.severity });
      return rule.findings.map(finding => ({
        source: 'validation', ruleId: identity.ruleId, ruleVersion: identity.ruleVersion,
        code: finding.code, severity: identity.severity, message: finding.message,
        locator: finding.locator, relatedLocators: finding.relatedLocators,
      }));
    });
    return completedRunnerReport.parse({
      ...reportBase(input, snapshot),
      status: 'completed',
      findings,
      summary: result.summary,
    });
  });

  return yield* Effect.tryPromise({
    try: () => runRuleset(input.registry, replacementOriginals === undefined ? snapshot : { ...snapshot, replacementOriginals }, {
      evaluate: (operation, rule) => runPromise(evaluateRule(operation, rule.ruleId, deadline), { runner }),
      normalizeFindings(findings) {
        const normalized = sortRuleFindings(findings.map(finding => validationRuleFindingSchemaV1.parse(finding)));
        if (findingCount + normalized.length > MAX_VALIDATION_REPORT_FINDINGS) {
          throw new ValidationReportFindingLimitError();
        }
        findingCount += normalized.length;
        // The persisted report has a stricter message contract than the rules.
        for (const finding of normalized) validationFindingSchemaV1.shape.message.parse(finding.message);
        return normalized;
      },
      onRuleComplete: () => {
        completedRuleCount += 1;
      },
    }),
    catch: (cause) => new ValidationRulesetFailed({ cause }),
  }).pipe(
    Effect.flatMap(completed),
    Effect.catchTag('ValidationRulesetFailed', ({ cause }) => failed(cause)),
  );
});

/**
 * Runs the ordered code-owned rules against the verified snapshot returned by
 * persistence. The operation freezes that detached DB projection in place once
 * so every rule and the submission candidate observe the same immutable value.
 */
export const evaluateValidationRuleset = Effect.fn('validation.evaluate-validation-ruleset')(function* (
  input: RunValidationRulesetInput,
  options: ValidationRunnerOptions = {},
): Effect.fn.Return<ValidationExecutionReportDataV1, unknown> {
  validationExecutionIdentitySchemaV1.parse({
    validationRunId: input.validationRunId,
    snapshotId: input.snapshotId,
  });

  // Rules read complete entries. A missing object may reappear on a retry;
  // bytes that fail their identity or contract will not.
  const read = yield* Effect.result(Effect.gen(function* () {
    if (input.legacySnapshot && !(yield* awaitPort(verifyLegacyEntryContentRecord(
      input.legacySnapshot.envelope,
      input.legacySnapshot,
      input.entryContent,
      canonicalJsonIdentity,
    )))) {
      return yield* Effect.fail(new EntryContentIntegrityError('Frozen validation snapshot does not match its recorded identity'));
    }
    return yield* awaitPort(materializeValidationSnapshot(input.snapshot, input.entryContent));
  }).pipe(Effect.catchDefect(Effect.fail)));
  if (Result.isFailure(read)) {
    const error = read.failure;
    const retryable = error instanceof EntryContentUnavailableError;
    const oversized = error instanceof DymodContentCompilerError && error.code === 'CONTENT_LIMIT_EXCEEDED';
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
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- the failed report below still settles the run; a diagnostic callback that throws cannot change validation or durable retry results
    } catch {
      // See the directive above.
    }
    return failedReport(input, input.snapshot, {
      code: 'runner_input_invalid',
      message: oversized
        ? 'Regex and script entries exceed the release content size limit'
        : retryable
          ? 'Validation could not read the entry content resources'
          : 'Validation entry content did not match its recorded resource',
      retryable,
    });
  }
  const materialized: ValidationSnapshotDataV3 = read.success;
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
  // Every original is read before rules run: the rules' port is synchronous.
  const source = input.replacementOriginals;
  const requests = source === undefined ? [] : source.requests(snapshot);
  let replacementOriginals: WorkshopReplacementOriginals | undefined;
  if (source !== undefined && requests.length > 0) {
    const reader = source.read;
    const originals = yield* Effect.result(Effect.forEach(
      requests,
      (request) => portStep(() => reader(request)).pipe(
        Effect.map((original) => [request, deepFreeze(original)] as const),
      ),
      { concurrency: REPLACEMENT_ORIGINAL_READ_CONCURRENCY },
    ).pipe(Effect.catchDefect(Effect.fail)));
    if (Result.isFailure(originals)) {
      try {
        options.onFailure?.(originals.failure, {
          kind: 'ValidationRuleExecutionError',
          code: 'runner_input_invalid',
          durationMs: 0,
          counters: {
            ruleCount: input.registry.rules.length,
            completedRuleCount: 0,
            findingCount: 0,
            entryCount: Object.keys(snapshot.draft.data.entries).length,
            regexCount: snapshot.draft.data.ordering.regexOrder.length,
            styleCount: Object.keys(snapshot.draft.data.styles).length,
            assetCount: Object.keys(snapshot.assetSources).length,
            assetBytes: Object.values(snapshot.assetSources).reduce((total, asset) => total + asset.byteLength, 0),
            openingPresetCount: Object.keys(snapshot.draft.data.openingPresets).length,
            ruleTimeoutMs,
          },
        });
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- the failed report below still settles the run; a diagnostic callback that throws cannot change validation or durable retry results
      } catch {
        // See the directive above.
      }
      return failedReport(input, snapshot, {
        code: 'runner_input_invalid',
        message: 'Validation could not read the entries that replacements patch',
        retryable: true,
      });
    }
    replacementOriginals = source.create(originals.success);
  }
  return yield* executeRuleset(input, snapshot, replacementOriginals, {
    deadline: { ruleTimeoutMs, aggregateDeadlineAt },
    onFailure: options.onFailure,
    runner: options.runner ?? liveRunner,
  });
});

/** Runs the ruleset with the options' runner, which owns the rules' clock. */
export function runValidationRuleset(
  input: RunValidationRulesetInput,
  options: ValidationRunnerOptions = {},
): Promise<ValidationExecutionReportDataV1> {
  return runPromise(evaluateValidationRuleset(input, options), { runner: options.runner ?? liveRunner });
}
