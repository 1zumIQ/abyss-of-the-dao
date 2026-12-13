import 'server-only';

import {
  scriptReviewRunnerJobCodec,
  type ScriptReviewRunnerJob,
  type ScriptReviewSandbox,
  type ScriptReviewSandboxResult,
} from '@daoyuan/script-review/workflow/sandbox';
import type { ScriptReviewStageInput } from '@daoyuan/script-review/workflow/stages';
import type { ScriptReviewToolStage } from '@daoyuan/script-review/domain/attempt';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  SANDBOX_USER,
  SandboxProcessFailed,
  startWorkshopSandboxContainer,
  WorkshopAgentSandbox,
} from './agent-sandbox';
import { workshopDurableObject } from './observed-entry';

/** The runner that image installs. */
const RUNNER = ['node', '--max-old-space-size=3072', '/opt/script-review/runner.ts'];
/** A container whose stage run never released it stops this long after its last job. */
const INACTIVITY_TIMEOUT_MS = 5 * 60_000;

/*
 * One analysis stage run's Sandbox: a container with internet access disabled
 * that receives each job on stdin and holds no state between jobs. It starts
 * on the first job, and the stage destroys it once its results are captured.
 */
/**
 * Runs one job, killing the runner past its deadline so a slow tool ends as a
 * timeout rather than a hung step. The deadline starts once the process runs,
 * after any container start, and stops when it exits: aborting after the exit
 * would raise an uncaught error in this object.
 */
function runSandboxJob(
  container: Container,
  job: ScriptReviewRunnerJob,
  timeoutMs: number,
): Effect.Effect<ScriptReviewSandboxResult, SandboxProcessFailed> {
  const controller = new AbortController();
  const run = Effect.gen(function* () {
    const runner = yield* Effect.tryPromise({
      try: () => container.exec(RUNNER, {
        stdin: new Blob([scriptReviewRunnerJobCodec.encodeJson(job)]).stream(),
        stderr: 'ignore',
        cwd: '/tmp',
        env: {},
        user: SANDBOX_USER,
        signal: controller.signal,
      }),
      catch: (cause) => new SandboxProcessFailed({ reason: 'exec_rejected', cause }),
    });
    // Only that the process ended matters here; reading its output below reports how.
    const exited = Effect.tryPromise(() => runner.exitCode).pipe(Effect.ignore);
    yield* Effect.forkScoped(Effect.raceFirst(
      exited,
      Effect.sleep(timeoutMs).pipe(Effect.andThen(Effect.sync(() => controller.abort()))),
    ));
    const output = yield* Effect.tryPromise({
      try: () => runner.output(),
      catch: (cause) => new SandboxProcessFailed({ reason: 'output_read_failed', cause }),
    });
    if (controller.signal.aborted) return { kind: 'timed_out' } as const;
    return { kind: 'exited', exitCode: output.exitCode, stdout: new TextDecoder().decode(output.stdout) } as const;
  });
  return Effect.scoped(run).pipe(Effect.catchTag('SandboxProcessFailed', (failure) => (
    controller.signal.aborted ? Effect.succeed({ kind: 'timed_out' } as const) : Effect.fail(failure)
  )));
}

/** The Sandbox class itself; tests construct it with a virtual clock. */
export class WorkshopScriptReviewSandboxBase extends WorkshopAgentSandbox {
  run(job: ScriptReviewRunnerJob, timeoutMs: number): Promise<ScriptReviewSandboxResult> {
    return this.runEffect(Effect.gen({ self: this }, function* () {
      const container = this.ctx.container;
      // Local development runs without Docker unless it opts into containers.
      if (container === undefined) return { kind: 'unavailable' } as const;
      if (!container.running) startWorkshopSandboxContainer(container);
      yield* portStep(() => container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
      return yield* runSandboxJob(container, job, timeoutMs);
    }));
  }
}

/**
 * Each call is an invocation named `script_review_sandbox.<method>`, with the
 * object's name (`<attempt>/<stage>`) as its work item.
 */
export const WorkshopScriptReviewSandbox = workshopDurableObject(WorkshopScriptReviewSandboxBase, {
  label: 'script_review_sandbox',
  subsystem: 'script_review',
});
export type WorkshopScriptReviewSandbox = WorkshopScriptReviewSandboxBase;

/**
 * The Sandbox of one stage run. A retried step reuses the run's instance; a
 * failed release is reported, and the inactivity timeout still stops it.
 */
export function openWorkshopScriptReviewSandbox(
  namespace: DurableObjectNamespace<WorkshopScriptReviewSandbox>,
  input: ScriptReviewStageInput,
  stage: ScriptReviewToolStage,
  workflowRunId: string,
): ScriptReviewSandbox {
  const sandbox = namespace.getByName(`${input.attemptId}/${stage}`);
  return Object.freeze({
    run: (job: ScriptReviewRunnerJob, timeoutMs: number) => sandbox.run(job, timeoutMs),
    release() {
      return runPromise(portStep(() => sandbox.release()).pipe(Effect.catch((error) => Effect.sync(() => {
        reportWorkshopFailure(error, {
          level: 'warning',
          boundary: 'workflow',
          subsystem: 'script_review',
          operation: 'release_script_review_sandbox',
          actionId: input.attemptId,
          executionId: workflowRunId,
          workItemId: input.submissionId,
          errorProjection: { kind: 'ScriptReviewSandboxError', phase: stage },
        });
      }))));
    },
  });
}
