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
import { readScriptReviewStageSources, type ScriptReviewSourceReader } from './script-sources';
import {
  SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  SCRIPT_REVIEW_STAGE_BUDGET_MS,
  scriptReviewStageFailed as failed,
  type ScriptReviewDerivedView,
  type ScriptReviewFindingKeys,
  type ScriptReviewOptionalStageResult,
  type ScriptReviewStageFailed as Failed,
  type ScriptReviewStageInput,
  type ScriptReviewStageResult,
  type ScriptReviewStages,
} from './stages';
import {
  scriptReviewFindingKeys,
  scriptReviewToolComments,
  type ScriptReviewScannedView,
} from './tool-findings';

/** webcrack's own output view; each unpacked bundle module gets a view after it. */
const MAIN_VIEW_ID = 'webcrack';
/** More modules fail the stage instead of going unscanned, since the derived scan covers every view in one stage run. */
const MAX_MODULE_VIEWS = 63;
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
  derivedViewMissing: failed('DERIVED_VIEW_MISSING', true, 'A webcrack output view is missing from the review workspace'),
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
export function createScriptReviewToolStages<Transaction>(options: ScriptReviewSourceReader<Transaction> & Readonly<{
  openSandbox: (input: ScriptReviewStageInput, stage: ScriptReviewToolStage) => ScriptReviewSandbox;
  derivedViews: ScriptReviewDerivedViewStore;
  now?: () => number;
}>): Pick<ScriptReviewStages, 'originalScan' | 'deobfuscate' | 'derivedScan'> {
  const now = options.now ?? Date.now;

  /**
   * Reads the verified source, then runs a stage body in its own container and
   * always releases it. Every stage covers exactly the scripts the precheck verified.
   */
  async function inSandbox<Output>(
    input: ScriptReviewStageInput,
    stage: ScriptReviewToolStage,
    body: (
      scripts: readonly ScriptReviewScriptSource[],
      run: <Operation extends ScriptReviewRunnerOperation>(
        job: Readonly<{ operation: Operation; code: string }>,
        subject: Subject,
      ) => Promise<JobResult<Operation>>,
    ) => Promise<Output>,
  ): Promise<Output | Failed> {
    const scripts = await readScriptReviewStageSources(options, input);
    if (scripts === null) return { outcome: 'failed', failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };

    const sandbox = options.openSandbox(input, stage);
    const deadline = now() + SCRIPT_REVIEW_STAGE_BUDGET_MS;
    try {
      return await body(scripts, async (job, subject) => {
        const remaining = deadline - now();
        if (remaining <= 0) return FAILURES.stageTimeout;
        const { budgetMs, tool } = TOOLS[job.operation];
        const result = await sandbox.run(job, Math.min(budgetMs, remaining));
        if (result.kind === 'unavailable') return FAILURES.sandboxUnavailable;
        if (result.kind === 'timed_out') return toolFailure(job.operation, 'timed_out', subject);
        // A runner that exits without a result crashed, for example out of memory.
        if (result.exitCode !== 0) return toolFailure(job.operation, 'tool_failed', subject);
        // An unreadable result, or one of another protocol version from an
        // image this Worker was not deployed with, throws: the core retries the step.
        const { data: output } = scriptReviewRunnerOutputCodec.decodeJson(result.stdout);
        if (!output.ok) {
          if (output.reason === 'job_rejected') throw new Error('The Script Review runner rejected the job');
          return toolFailure(job.operation, output.reason, subject);
        }
        if (output.operation !== job.operation) throw new Error('The Script Review runner answered another operation');
        if (output.version !== TOOL_VERSIONS.get(tool)) return FAILURES.versionMismatch;
        return { outcome: 'succeeded', output: output as JobOutput<typeof job.operation> };
      });
    } finally {
      await sandbox.release();
    }
  }

  function withinLimit(
    stage: ScriptReviewToolStage,
    comments: readonly ScriptReviewComment[],
  ): ScriptReviewStageResult<Readonly<{ comments: readonly ScriptReviewComment[] }>> {
    return comments.length > SCRIPT_REVIEW_REPORT_MAX_COMMENTS
      ? tooManyFindings(stage)
      : { outcome: 'succeeded', output: { comments } };
  }

  return Object.freeze({
    async originalScan(input) {
      return inSandbox(input, 'original_scan', async (scripts, run) => {
        const comments: ScriptReviewComment[] = [];
        const findingKeys: Record<string, readonly string[]> = {};
        for (const { entryId, content } of scripts) {
          const module = tavernHelperScriptModule(content);
          const scanned = await run({ operation: 'scan', code: module.code }, { entryId, view: 'original source' });
          if (scanned.outcome === 'failed') return scanned;
          // The derived scan's baseline, so it need not scan the original again.
          findingKeys[entryId] = [...scriptReviewFindingKeys(scanned.output)];
          comments.push(...scriptReviewToolComments({
            entryId,
            view: { kind: 'original' },
            text: content,
            moduleOffset: module.offset,
            moduleText: module.code,
            scan: scanned.output,
          }));
        }
        const result = withinLimit('original_scan', comments);
        return result.outcome === 'succeeded' ? { outcome: 'succeeded', output: { comments, findingKeys } } : result;
      });
    },

    async deobfuscate(input): Promise<ScriptReviewOptionalStageResult<Readonly<{
      derivedViews: readonly ScriptReviewDerivedView[];
    }>>> {
      // Views of an earlier try, or of a failed or thrown run, never outlive this run's outcome.
      const result = await inSandbox(input, 'deobfuscation', async (scripts, run) => {
        await options.derivedViews.clear();
        const derivedViews: ScriptReviewDerivedView[] = [];
        for (const { entryId, content } of scripts) {
          const deobfuscated = await run(
            { operation: 'deobfuscate', code: tavernHelperScriptModule(content).code },
            { entryId, view: 'original source' },
          );
          if (deobfuscated.outcome === 'failed') return deobfuscated;
          const { code, modules } = deobfuscated.output;
          if (code === null) continue;
          if (modules.length > MAX_MODULE_VIEWS) return FAILURES.tooManyViews;
          for (const [index, viewCode] of [code, ...modules].entries()) {
            const view = { entryId, derivedViewId: webcrackViewId(index) };
            await options.derivedViews.write(view, viewCode);
            derivedViews.push(view);
          }
        }
        return { outcome: 'succeeded', output: { derivedViews } } as const;
      }).catch(async (error: unknown) => {
        // The thrown error is what the core retries and records, not a failed clear.
        await options.derivedViews.clear().catch(() => undefined);
        throw error;
      });
      if (result.outcome === 'failed') {
        await options.derivedViews.clear();
        return result;
      }
      return result.output.derivedViews.length === 0
        ? { outcome: 'not_applicable', detail: 'webcrack output has the same syntax as the original source' }
        : result;
    },

    async derivedScan(input) {
      return inSandbox(input, 'derived_scan', async (scripts, run) => {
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
            const original = await run(
              { operation: 'scan', code: tavernHelperScriptModule(content).code },
              { entryId, view: 'original source' },
            );
            if (original.outcome === 'failed') return original;
            reported = new Set(scriptReviewFindingKeys(original.output));
          }
          for (const view of views) {
            const code = await options.derivedViews.read(view);
            if (code === null) return FAILURES.derivedViewMissing;
            const scanned = await run({ operation: 'scan', code }, { entryId, view: `${view.derivedViewId} view` });
            if (scanned.outcome === 'failed') return scanned;
            const scannedView: ScriptReviewScannedView = {
              entryId,
              view: { kind: 'derived', derivedViewId: view.derivedViewId },
              text: code,
              moduleOffset: 0,
              moduleText: code,
              scan: scanned.output,
            };
            comments.push(...scriptReviewToolComments(scannedView, reported));
            for (const key of scriptReviewFindingKeys(scanned.output)) reported.add(key);
          }
        }
        return withinLimit('derived_scan', comments);
      });
    },
  });
}
