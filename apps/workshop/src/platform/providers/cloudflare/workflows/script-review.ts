import 'server-only';

import { ThinkWorkflow, type ThinkWorkflowStep } from '@cloudflare/think/workflows';
import type { AgentWorkflowEvent } from 'agents/workflows';

import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import type { ScriptReviewWorkflowStep } from '@daoyuan/script-review/workflow/analysis';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';
import { registerWorkshopObservability } from '@/platform/providers/cloudflare/observability';
import { createWorkshopScriptReviewAnalysis } from '@/platform/script-review/analysis';

import type { WorkshopScriptReviewAgent } from '../script-review-agent';

/**
 * Analysis step results are plain data, so the core's step drops only the
 * SDK's compile-time serializability constraint.
 */
function analysisStep(step: ThinkWorkflowStep): ScriptReviewWorkflowStep {
  return Object.freeze({
    do: step.do.bind(step) as ScriptReviewWorkflowStep['do'],
    prompt: (name, options) => step.prompt(name, options),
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
      return await createWorkshopScriptReviewAnalysis()(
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
