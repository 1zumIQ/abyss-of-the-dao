import 'server-only';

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
  loader: (env) => env.WORKSHOP_AGENT_LOADER,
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

/**
 * Script Review's attempt Agent in this Worker: its bindings, model access and
 * failure reporting. The Worker exports it through `workshopAgent`, which
 * observes its alarm; the Agents SDK routes by this class's name.
 */
export class WorkshopScriptReviewAgent extends ScriptReviewAgent<CloudflareEnv> {
  protected override readonly delivery = SCRIPT_REVIEW_AGENT_DELIVERY;
}
