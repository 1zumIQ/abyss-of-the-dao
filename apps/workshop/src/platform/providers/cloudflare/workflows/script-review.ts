import 'server-only';

import { ThinkWorkflow, type ThinkWorkflowStep } from '@cloudflare/think/workflows';
import type { AgentWorkflowEvent } from 'agents/workflows';

import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import type { ScriptReviewWorkflowStep } from '@daoyuan/script-review/workflow/analysis';
import type { ScriptReviewDerivedViewStore } from '@daoyuan/script-review/workflow/sandbox';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';
import { registerWorkshopObservability } from '@/platform/providers/cloudflare/observability';
import { createWorkshopScriptReviewAnalysis } from '@/platform/script-review/analysis';

import type { WorkshopScriptReviewAgent } from '../script-review-agent';
import { createWorkshopScriptReviewAgentRuntime } from '../script-review-agent-runtime';
import { createWorkshopScriptReviewClassifier } from '../script-review-classifier';
import { openWorkshopScriptReviewSandbox } from '../script-review-sandbox';

/**
 * Analysis step results are plain data, so the core's step drops only the
 * SDK's compile-time serializability constraint. The runtime's step is an RPC
 * stub, whose methods can only be called, never bound.
 */
function analysisStep(step: ThinkWorkflowStep): ScriptReviewWorkflowStep {
  const stepDo = (name: string, policy: Parameters<ScriptReviewWorkflowStep['do']>[1], callback: () => Promise<never>) => (
    step.do(name, policy, callback)
  );
  return Object.freeze({
    do: stepDo as ScriptReviewWorkflowStep['do'],
    prompt: (name, options) => step.prompt(name, options),
    sleep: (name, duration) => step.sleep(name, duration),
  });
}

/** The attempt Agent's review workspace, which holds the derived views. */
function derivedViewStore(agent: DurableObjectStub<WorkshopScriptReviewAgent>): ScriptReviewDerivedViewStore {
  return Object.freeze({
    clear: () => agent.clearDerivedViews(),
    write: (view, code) => agent.writeDerivedView(view, code),
    read: (view) => agent.readDerivedView(view),
  });
}

/**
 * Configured Script Review analysis Workflow, started only by the attempt's
 * Agent. Script Review's core owns the stages and settlement. The SDK wraps
 * only a `run` this class declares itself, so it is not Sentry-instrumented;
 * failures reach Cloudflare observability through the Workshop reporter.
 */
export class WorkshopScriptReviewWorkflow extends ThinkWorkflow<WorkshopScriptReviewAgent> {
  override async run(event: AgentWorkflowEvent<unknown>, step: ThinkWorkflowStep) {
    registerWorkshopObservability();
    try {
      return await createWorkshopScriptReviewAnalysis({
        openSandbox: (input, stage) => openWorkshopScriptReviewSandbox(
          this.env.WORKSHOP_SCRIPT_REVIEW_SANDBOX,
          input,
          stage,
          event.instanceId,
        ),
        derivedViews: derivedViewStore(this.agent),
        classifier: createWorkshopScriptReviewClassifier(this.env),
        agent: createWorkshopScriptReviewAgentRuntime(this.env, this.agent),
        releaseAgent: () => this.agent.releaseReview(),
      })(
        { payload: event.payload, workflowRunId: event.instanceId },
        analysisStep(step),
      );
    } catch (error) {
      // The core settles every stage failure; only start, settle or invalid
      // input failures end the run here, leaving the attempt unsettled.
      const input = scriptReviewWorkflowInputCodec.safeDecode(event.payload);
      reportWorkshopFailure(error, {
        boundary: 'workflow',
        subsystem: 'script_review',
        operation: 'run_script_review_workflow',
        executionId: event.instanceId,
        ...(input.success ? { actionId: input.data.data.attemptId } : {}),
      });
      throw error;
    }
  }
}
