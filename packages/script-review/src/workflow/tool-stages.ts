import 'server-only';

import { tavernHelperScriptModule } from '@daoyuan/rules/entry';
import type { ScriptReviewToolStage } from '@daoyuan/script-review/domain/attempt';
import {
  SCRIPT_REVIEW_REPORT_MAX_COMMENTS,
  type ScriptReviewComment,
} from '@daoyuan/script-review/domain/report';
import type { ScriptReviewScriptSource } from '@daoyuan/script-review/server/persistence';

import {
  SCRIPT_REVIEW_TOOLS,
  scriptReviewRunnerOutputCodec,
  type ScriptReviewDerivedViewStore,
  type ScriptReviewRunnerOperation,
  type ScriptReviewRunnerOutput,
  type ScriptReviewSandbox,
} from './sandbox';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { reportScriptReviewStageFailure, ScriptReviewStageIncident } from './stage-incident';
import { readScriptReviewStageSources, type ScriptReviewSubjectReader } from './script-sources';
import {
  SCRIPT_REVIEW_DERIVED_VIEW_MISSING,
  SCRIPT_REVIEW_STAGE_BUDGET_MS,
  scriptReviewStageFailed as failed,
  type ScriptReviewDerivedView,
  type ScriptReviewFindingKeys,
  type ScriptReviewOptionalStageResult,
  type ScriptReviewStageFailed as Failed,
  type ScriptReviewStageInput,
  type ScriptReviewStages,
} from './stages';
import {
  scriptReviewFindingKeys,
  appendScriptReviewToolComments,
  type ScriptReviewScannedView,
} from './tool-findings';

declare const Buffer: BufferConstructor;

/** webcrack's own output view; each unpacked bundle module gets a view after it. */
const MAIN_VIEW_ID = 'webcrack';
/** More modules fail the stage instead of going unscanned, since the derived scan covers every view in one stage run. */
const MAX_MODULE_VIEWS = 63;
/** Scanner JSON expands into nested span objects during decoding in the Workflow isolate. */
const MAX_SCAN_STDOUT_BYTES = 1024 * 1024;
/** Per-job deadlines inside one stage run's budget. */
const BUDGETS = Object.freeze({ scanMs: 2 * 60_000, deobfuscateMs: 5 * 60_000 });

type Tool = (typeof SCRIPT_REVIEW_TOOLS)[number]['name'];
type JobOutput<Operation extends ScriptReviewRunnerOperation> = Extract<
  ScriptReviewRunnerOutput,
  { ok: true; operation: Operation }
>;
type JobResult<Operation extends ScriptReviewRunnerOperation> =
  | Readonly<{ outcome: 'succeeded'; output: JobOutput<Operation> }>
  | Failed;
/** The script and view a job analyses, which a tool failure names. */
type Subject = Readonly<{ entryId: string; view: string }>;
type RunJob = <Operation extends ScriptReviewRunnerOperation>(
  job: Readonly<{ operation: Operation; code: string }>,
  subject: Subject,
) => Effect.Effect<JobResult<Operation>, unknown>;

const TOOLS = Object.freeze({
  scan: { tool: 'js-x-ray', code: 'JS_X_RAY', label: 'JS-X-Ray', budgetMs: BUDGETS.scanMs },
  deobfuscate: { tool: 'webcrack', code: 'WEBCRACK', label: 'webcrack', budgetMs: BUDGETS.deobfuscateMs },
} as const satisfies Record<ScriptReviewRunnerOperation, Readonly<{ tool: Tool; code: string; label: string; budgetMs: number }>>);
const TOOL_VERSIONS: ReadonlyMap<string, string> = new Map(SCRIPT_REVIEW_TOOLS.map(({ name, version }) => [name, version]));

/** Stage-level failures; per-script tool failures name the script. */
const FAILURES = {
  sandboxUnavailable: failed('SANDBOX_UNAVAILABLE', true, 'The analysis Sandbox is not available'),
  versionMismatch: failed('TOOL_VERSION_MISMATCH', true, 'The analysis Sandbox runs unexpected tool versions'),
  stageTimeout: failed('SANDBOX_STAGE_TIMEOUT', false, 'The analysis tools ran out of time for this submission'),
  tooManyViews: failed('WEBCRACK_TOO_MANY_VIEWS', false, 'webcrack unpacked more modules than the analysis covers'),
} as const;

function tooManyFindings(stage: ScriptReviewToolStage): Failed {
  return failed(
    `${stage.toUpperCase()}_TOO_MANY_FINDINGS`,
    false,
    `The tool findings exceed the report's limit of ${SCRIPT_REVIEW_REPORT_MAX_COMMENTS} comments`,
  );
}

function toolFailure(
  operation: ScriptReviewRunnerOperation,
  reason: 'parse_failed' | 'tool_failed' | 'output_too_large' | 'timed_out',
  { entryId, view }: Subject,
): Failed {
  const { code, label } = TOOLS[operation];
  const subject = `${view} of script ${entryId}`;
  switch (reason) {
    case 'parse_failed':
      return failed(`${code}_PARSE_FAILED`, false, `${label} could not parse the ${subject}`);
    case 'output_too_large':
      return failed(`${code}_OUTPUT_TOO_LARGE`, false, `${label} output for the ${subject} exceeds its size limit`);
    case 'timed_out':
      return failed(`${code}_TIMEOUT`, false, `${label} timed out on the ${subject}`);
    case 'tool_failed':
      return failed(`${code}_FAILED`, false, `${label} failed on the ${subject}`);
  }
}

/**
 * One script's keys from a succeeded original scan's recorded step output, or
 * `null` when it has none for the script or they are malformed.
 */
function originalFindingKeys(keys: ScriptReviewFindingKeys | undefined, entryId: string): readonly string[] | null {
  if (keys === undefined || keys === null || typeof keys !== 'object' || !Object.hasOwn(keys, entryId)) return null;
  const entry: unknown = keys[entryId];
  return Array.isArray(entry) && entry.every((key) => typeof key === 'string') ? entry as readonly string[] : null;
}

function webcrackViewId(index: number): string {
  return index === 0 ? MAIN_VIEW_ID : `${MAIN_VIEW_ID}.module-${index}`;
}

/**
 * JS-X-Ray and webcrack stages run in one isolated Sandbox container per stage
 * run, which they release once their results are captured or the stage
 * failed. Source is always read from the verified frozen Submission;
 * derived code lives only in the attempt's review workspace.
 */
export function createScriptReviewToolStages<Transaction>(options: ScriptReviewSubjectReader<Transaction> & Readonly<{
  openSandbox: (input: ScriptReviewStageInput, stage: ScriptReviewToolStage) => ScriptReviewSandbox;
  derivedViews: ScriptReviewDerivedViewStore;
  now?: () => number;
}>): Pick<ScriptReviewStages, 'originalScan' | 'deobfuscate' | 'derivedScan'> {
  const now = options.now ?? Date.now;

  /**
   * Reads the verified source, then runs a stage body in its own container and
   * always releases it. Every stage covers exactly the scripts the precheck verified.
   */
  function inSandbox<Output>(
    input: ScriptReviewStageInput,
    stage: ScriptReviewToolStage,
    body: (scripts: readonly ScriptReviewScriptSource[], run: RunJob) => Effect.Effect<Output, unknown>,
  ): Effect.Effect<Output | Failed, unknown> {
    return Effect.gen(function* () {
      const read = yield* readScriptReviewStageSources(options, input);
      if (!read.ok) return { outcome: 'failed', failure: read.failure } as const;
      const scripts = read.value;

      const sandbox = options.openSandbox(input, stage);
      const deadline = now() + SCRIPT_REVIEW_STAGE_BUDGET_MS;
      const run: RunJob = <Operation extends ScriptReviewRunnerOperation>(
        job: Readonly<{ operation: Operation; code: string }>,
        subject: Subject,
      ): Effect.Effect<JobResult<Operation>, unknown> => Effect.gen(function* () {
        const remaining = deadline - now();
        if (remaining <= 0) return FAILURES.stageTimeout;
        const { budgetMs, tool } = TOOLS[job.operation];
        const result = yield* portStep(() => sandbox.run(job, Math.min(budgetMs, remaining)));
        if (result.kind === 'unavailable') return FAILURES.sandboxUnavailable;
        if (result.kind === 'timed_out') return toolFailure(job.operation, 'timed_out', subject);
        const incident = (reason: string, options?: ConstructorParameters<typeof ScriptReviewStageIncident>[2]) => (
          new ScriptReviewStageIncident(job.operation, reason, options)
        );
        // A runner that exits without a result crashed, for example out of memory.
        if (result.exitCode !== 0) {
          reportScriptReviewStageFailure(incident('exited', { exitCode: result.exitCode }), input);
          return toolFailure(job.operation, 'tool_failed', subject);
        }
        // An unreadable result, or one of another protocol version from an
        // image this Worker was not deployed with, fails: the core retries the step.
        if (job.operation === 'scan' && Buffer.byteLength(result.stdout, 'utf8') > MAX_SCAN_STDOUT_BYTES) {
          return toolFailure('scan', 'output_too_large', subject);
        }
        const { data: output } = yield* Effect.try({
          try: () => scriptReviewRunnerOutputCodec.decodeJson(result.stdout),
          catch: (cause) => incident('output_malformed', { cause }),
        });
        if (!output.ok) {
          if (output.reason === 'job_rejected') return yield* Effect.fail(incident('job_rejected'));
          if (output.reason === 'tool_failed') reportScriptReviewStageFailure(incident('tool_failed'), input);
          return toolFailure(job.operation, output.reason, subject);
        }
        if (output.operation !== job.operation) return yield* Effect.fail(incident('operation_mismatch'));
        if (output.version !== TOOL_VERSIONS.get(tool)) {
          reportScriptReviewStageFailure(incident('version_mismatch'), input);
          return FAILURES.versionMismatch;
        }
        return { outcome: 'succeeded', output: output as JobOutput<typeof job.operation> } as const;
      });
      return yield* body(scripts, run).pipe(Effect.ensuring(Effect.orDie(portStep(() => sandbox.release()))));
    });
  }

  return Object.freeze({
    originalScan(input) {
      return runPromise(inSandbox(input, 'original_scan', (scripts, run) => Effect.gen(function* () {
        const comments: ScriptReviewComment[] = [];
        const findingKeys: Record<string, readonly string[]> = {};
        for (const { entryId, content } of scripts) {
          const module = tavernHelperScriptModule(content);
          const scanned = yield* run({ operation: 'scan', code: module.code }, { entryId, view: 'original source' });
          if (scanned.outcome === 'failed') return scanned;
          const keys = new Set<string>();
          if (!appendScriptReviewToolComments({
            entryId,
            view: { kind: 'original' },
            text: content,
            moduleOffset: module.offset,
            moduleText: module.code,
            scan: scanned.output,
          }, comments, keys)) return tooManyFindings('original_scan');
          findingKeys[entryId] = [...keys];
        }
        return { outcome: 'succeeded', output: { comments, findingKeys } } as const;
      })));
    },

    deobfuscate(input): Promise<ScriptReviewOptionalStageResult<Readonly<{
      derivedViews: readonly ScriptReviewDerivedView[];
    }>>> {
      return runPromise(Effect.gen(function* () {
        // Views of an earlier try, or of a failed or thrown run, never outlive this run's outcome.
        const result = yield* inSandbox(input, 'deobfuscation', (scripts, run) => Effect.gen(function* () {
          yield* portStep(() => options.derivedViews.clear());
          const derivedViews: ScriptReviewDerivedView[] = [];
          for (const { entryId, content } of scripts) {
            const deobfuscated = yield* run(
              { operation: 'deobfuscate', code: tavernHelperScriptModule(content).code },
              { entryId, view: 'original source' },
            );
            if (deobfuscated.outcome === 'failed') return deobfuscated;
            const { code, modules } = deobfuscated.output;
            if (code === null) continue;
            if (modules.length > MAX_MODULE_VIEWS) return FAILURES.tooManyViews;
            for (const [index, viewCode] of [code, ...modules].entries()) {
              const view = { entryId, derivedViewId: webcrackViewId(index) };
              yield* portStep(() => options.derivedViews.write(view, viewCode));
              derivedViews.push(view);
            }
          }
          return { outcome: 'succeeded', output: { derivedViews } } as const;
        })).pipe(Effect.onError(() => (
          // The stage's own failure is what the core retries and records, and a
          // retry clears the views again before it writes any.
          Effect.ignore(portStep(() => options.derivedViews.clear()))
        )));
        if (result.outcome === 'failed') {
          yield* portStep(() => options.derivedViews.clear());
          return result;
        }
        return result.output.derivedViews.length === 0
          ? { outcome: 'not_applicable', detail: 'webcrack output has the same syntax as the original source' } as const
          : result;
      }));
    },

    derivedScan(input) {
      return runPromise(inSandbox(input, 'derived_scan', (scripts, run) => Effect.gen(function* () {
        const comments: ScriptReviewComment[] = [];
        for (const { entryId, content } of scripts) {
          const views = input.derivedViews.filter((view) => view.entryId === entryId);
          if (views.length === 0) continue;
          // Derived views report only what the original view does not show,
          // and each finding once per script. The original scan's keys are the
          // baseline; without them the original is scanned here, never assumed clean.
          const baseline = originalFindingKeys(input.originalFindingKeys, entryId);
          let reported: Set<string>;
          if (baseline !== null) {
            reported = new Set(baseline);
          } else {
            const original = yield* run(
              { operation: 'scan', code: tavernHelperScriptModule(content).code },
              { entryId, view: 'original source' },
            );
            if (original.outcome === 'failed') return original;
            reported = scriptReviewFindingKeys(original.output);
          }
          for (const view of views) {
            const code = yield* portStep(() => options.derivedViews.read(view));
            if (code === null) return SCRIPT_REVIEW_DERIVED_VIEW_MISSING;
            const scanned = yield* run({ operation: 'scan', code }, { entryId, view: `${view.derivedViewId} view` });
            if (scanned.outcome === 'failed') return scanned;
            const scannedView: ScriptReviewScannedView = {
              entryId,
              view: { kind: 'derived', derivedViewId: view.derivedViewId },
              text: code,
              moduleOffset: 0,
              moduleText: code,
              scan: scanned.output,
            };
            if (!appendScriptReviewToolComments(scannedView, comments, reported)) return tooManyFindings('derived_scan');
          }
        }
        return { outcome: 'succeeded', output: { comments } } as const;
      })));
    },
  });
}
