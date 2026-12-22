import 'server-only';

import { ThinkWorkflow, type ThinkWorkflowStep } from '@cloudflare/think/workflows';
import type { AgentWorkflowEvent } from 'agents/workflows';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { workshopWorkflow } from '@/platform/providers/cloudflare/observed-entry';
import { createWorkshopScriptReviewAnalysis } from '@/platform/script-review/analysis';

import type { WorkshopScriptReviewAgent } from '../script-review-agent';
import { createWorkshopScriptReviewAgentRuntime } from '../script-review-agent-runtime';
import { createWorkshopScriptReviewClassifier } from '../script-review-gateway';
import { openWorkshopScriptReviewSandbox } from '../script-review-sandbox';

/**
 * Configured Script Review analysis Workflow, started only by the attempt's
 * Agent. Script Review owns the stages, their wiring to the Agent and
 * settlement; this class binds the Sandbox, classifier, settings and the
 * attempt's Agent.
 */
/** The run itself; tests drive it with the step the Agents SDK would extend. */
export class WorkshopScriptReviewWorkflowBase extends ThinkWorkflow<WorkshopScriptReviewAgent> {
  override run(event: AgentWorkflowEvent<unknown>, step: ThinkWorkflowStep) {
    return this.analyse(event, step);
  }

  private analyse(event: AgentWorkflowEvent<unknown>, step: ThinkWorkflowStep) {
    return runPromise(portStep(() => createWorkshopScriptReviewAnalysis({
      openSandbox: (input, stage) => openWorkshopScriptReviewSandbox(
        this.env.WORKSHOP_SCRIPT_REVIEW_SANDBOX,
        input,
        stage,
        event.instanceId,
      ),
      classifier: createWorkshopScriptReviewClassifier(this.env),
      settings: createWorkshopScriptReviewAgentRuntime(this.env),
      agent: this.agent,
    })(
      { payload: event.payload, workflowRunId: event.instanceId },
      step,
    )).pipe(
      // The core settles every stage failure; only start, settle or invalid
      // input failures end the run here, leaving the attempt unsettled.
      Effect.tapError((error) => Effect.sync(() => {
        const input = scriptReviewWorkflowInputCodec.safeDecode(event.payload);
        reportWorkshopFailure(error, {
          boundary: 'workflow',
          subsystem: 'script_review',
          operation: 'run_script_review_workflow',
          executionId: event.instanceId,
          terminal: true,
          ...(input.success ? { actionId: input.data.data.attemptId, workItemId: input.data.data.attemptId } : {}),
        });
      })),
    ));
  }
}

/**
 * Each replay of the run is an announced invocation of its own. The Agents SDK
 * wraps only a `run` the exported class declares itself, which the observed
 * class does, so the run is Sentry-instrumented too.
 */
export const WorkshopScriptReviewWorkflow = workshopWorkflow(WorkshopScriptReviewWorkflowBase, {
  operation: 'run_script_review_workflow',
  subsystem: 'script_review',
  identify: (event) => {
    const input = scriptReviewWorkflowInputCodec.safeDecode(event.payload);
    return input.success ? { workItemId: input.data.data.attemptId } : {};
  },
});
export type WorkshopScriptReviewWorkflow = WorkshopScriptReviewWorkflowBase;
