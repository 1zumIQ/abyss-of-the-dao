import 'server-only';

import { runInvocation } from '@daoyuan/monitoring/invocation';
import { ScriptReviewAgent, type ScriptReviewAgentDelivery } from '@daoyuan/script-review/agent';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  createWorkshopScriptReviewClassifier,
  WORKSHOP_SCRIPT_REVIEW_SDK,
} from './script-review-gateway';
import { SCRIPT_REVIEW_AGENT_MODEL_ACCESS } from './script-review-settings';

const SCRIPT_REVIEW_AGENT_DELIVERY: ScriptReviewAgentDelivery<CloudflareEnv> = Object.freeze({
  telemetryId: 'WorkshopScriptReviewAgent',
  agentBinding: 'WORKSHOP_SCRIPT_REVIEW_AGENT',
  workflowBinding: 'WORKSHOP_SCRIPT_REVIEW_WORKFLOW',
  model: SCRIPT_REVIEW_AGENT_MODEL_ACCESS,
  sdk: WORKSHOP_SCRIPT_REVIEW_SDK,
  sdkBucket: (env) => env.WORKSHOP_PRIVATE_OBJECTS,
  sandboxes: (env) => env.WORKSHOP_SCRIPT_REVIEW_SANDBOX,
  classifier: createWorkshopScriptReviewClassifier,
  reportSandboxReleaseFailure: (error, attemptId) => reportWorkshopFailure(error, {
    level: 'warning',
    boundary: 'workflow',
    subsystem: 'script_review',
    operation: 'release_script_review_agent_sandbox',
    actionId: attemptId,
    errorProjection: { kind: 'ScriptReviewSandboxError', phase: 'agent' },
  }),
});

/** Script Review's attempt Agent in this Worker: its bindings, model access and failure reporting. */
export class WorkshopScriptReviewAgent extends ScriptReviewAgent<CloudflareEnv> {
  protected override readonly delivery = SCRIPT_REVIEW_AGENT_DELIVERY;

  /**
   * An alarm runs the Agent's queued jobs, such as a review turn, and is the
   * invocation the runtime ends at its CPU or wall-time limit; its start record
   * names the attempt the Agent is addressed by.
   */
  override alarm(): Promise<void> {
    return runInvocation(
      { trigger: 'alarm', operation: 'script_review_agent_alarm', workItemId: this.ctx.id.name },
      () => super.alarm(),
      { announce: true },
    );
  }
}
