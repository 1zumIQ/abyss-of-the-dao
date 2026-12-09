import 'server-only';

import { ThinkWorkflow, type ThinkWorkflowStep } from '@cloudflare/think/workflows';
import type { AgentWorkflowEvent } from 'agents/workflows';
import { runInvocation } from '@daoyuan/monitoring/invocation';

import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { registerWorkshopObservability } from '@/platform/providers/cloudflare/observability-server';
import { createWorkshopScriptReviewAnalysis } from '@/platform/script-review/analysis';

import type { WorkshopScriptReviewAgent } from '../script-review-agent';
import { createWorkshopScriptReviewAgentRuntime } from '../script-review-agent-runtime';
import { createWorkshopScriptReviewClassifier } from '../script-review-gateway';
import { openWorkshopScriptReviewSandbox } from '../script-review-sandbox';

/**
 * Configured Script Review analysis Workflow, started only by the attempt's
 * Agent. Script Review owns the stages, their wiring to the Agent and
 * settlement; this class binds the Sandbox, classifier, settings and the
 * attempt's Agent. The SDK wraps only a `run` this class declares itself, so
 * it is not Sentry-instrumented; failures reach Cloudflare observability
 * through the Workshop reporter.
 */
export class WorkshopScriptReviewWorkflow extends ThinkWorkflow<WorkshopScriptReviewAgent> {
  override async run(event: AgentWorkflowEvent<unknown>, step: ThinkWorkflowStep) {
    registerWorkshopObservability();
    // Each replay of the run is an invocation of its own, which a runtime termination may end.
    return runInvocation(
      { trigger: 'workflow', operation: 'run_script_review_workflow', executionId: event.instanceId },
      () => this.analyse(event, step),
      { announce: true },
    );
  }

  private async analyse(event: AgentWorkflowEvent<unknown>, step: ThinkWorkflowStep) {
    try {
      return await createWorkshopScriptReviewAnalysis({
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
