import 'server-only';

import { DurableObject } from 'cloudflare:workers';

import {
  scriptReviewRunnerJobCodec,
  type ScriptReviewRunnerJob,
  type ScriptReviewSandbox,
  type ScriptReviewSandboxResult,
} from '@daoyuan/script-review/workflow/sandbox';
import type {
  ScriptReviewStageInput,
  ScriptReviewToolStage,
} from '@daoyuan/script-review/workflow/stages';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';

/** The image built from `containers/script-review`, named in each environment's container. */
const IMAGE = 'script-review';
/** The runner that image installs. */
const RUNNER = ['node', '--max-old-space-size=3072', '/opt/script-review/runner.ts'];
// Only the owner of files the runner creates: under the `durable_object`
// scheduling policy every process keeps root's capabilities, so isolation
// rests on the per-stage container and its disabled internet access.
const RUNNER_USER = '1000:1000';
/** A container whose stage run never released it stops this long after its last job. */
const INACTIVITY_TIMEOUT_MS = 5 * 60_000;

/**
 * One analysis stage run's Sandbox: a container with internet access disabled
 * that receives each job on stdin and holds no state between jobs. It starts
 * on the first job, and the stage destroys it once its results are captured.
 */
export class WorkshopScriptReviewSandbox extends DurableObject<CloudflareEnv> {
  async run(job: ScriptReviewRunnerJob, timeoutMs: number): Promise<ScriptReviewSandboxResult> {
    const container = this.ctx.container;
    // Local development runs without Docker unless it opts into containers.
    if (container === undefined) return { kind: 'unavailable' };
    if (!container.running) {
      const image = container.images[IMAGE];
      if (image === undefined) throw new Error('The Script Review Sandbox image is not configured');
      container.start({ image, instance: 'standard-1', enableInternet: false, entrypoint: ['sleep', 'infinity'] });
    }
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
    // Aborting kills the runner, so a slow tool ends as a timeout rather than a
    // hung step. Aborting after the process exited would raise an uncaught
    // error in this object, so the deadline stops as soon as it exits.
    const controller = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const runner = await container.exec(RUNNER, {
        stdin: new Blob([scriptReviewRunnerJobCodec.encodeJson(job)]).stream(),
        stderr: 'ignore',
        cwd: '/tmp',
        env: {},
        user: RUNNER_USER,
        signal: controller.signal,
      });
      // The deadline starts once the process runs, after any container start.
      deadline = setTimeout(() => controller.abort(), timeoutMs);
      void runner.exitCode.then(() => clearTimeout(deadline), () => clearTimeout(deadline));
      const output = await runner.output();
      if (controller.signal.aborted) return { kind: 'timed_out' };
      return { kind: 'exited', exitCode: output.exitCode, stdout: new TextDecoder().decode(output.stdout) };
    } catch (error) {
      if (controller.signal.aborted) return { kind: 'timed_out' };
      throw error;
    } finally {
      clearTimeout(deadline);
    }
  }

  async release(): Promise<void> {
    const container = this.ctx.container;
    if (container?.running) await container.destroy();
  }
}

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
    async release() {
      try {
        await sandbox.release();
      } catch (error) {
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
      }
    },
  });
}
