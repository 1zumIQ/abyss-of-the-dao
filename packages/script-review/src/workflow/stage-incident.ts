import 'server-only';

import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import type { ScriptReviewStageInput } from './stages';

/** What kept a stage from its result. It carries names, codes and counts only, never source or tool output. */
export class ScriptReviewStageIncident extends Error {
  readonly _tag = 'ScriptReviewStageIncident';
  /** The analysis tool's process exit code; above 128 it names the signal that ended the process. */
  readonly exitCode?: number;

  constructor(
    /** The step of the stage that failed: reading its source, a tool, or the classifier. */
    readonly stage: 'source' | 'scan' | 'deobfuscate' | 'classifier',
    readonly reason: string,
    options?: ErrorOptions & Readonly<{ exitCode?: number }>,
  ) {
    super(`Script Review ${stage} failed: ${reason}`, options);
    this.name = 'ScriptReviewStageIncident';
    if (options?.exitCode !== undefined) this.exitCode = options.exitCode;
  }
}

/**
 * Records why a stage returns a finite failure. A returned failure is not
 * retried and its step output is JSON, so nothing after the stage can say
 * more than its code. A stage that throws is reported by the core instead.
 */
export function reportScriptReviewStageFailure(
  error: ScriptReviewStageIncident,
  input: Pick<ScriptReviewStageInput, 'attemptId' | 'submissionId'>,
): void {
  reportWorkshopFailure(error, {
    level: 'warning',
    boundary: 'workflow',
    subsystem: 'script_review',
    operation: 'run_script_review_analysis',
    actionId: input.attemptId,
    workItemId: input.submissionId,
    errorProjection: { ...projectWorkshopError(error), phase: error.stage },
  });
}
