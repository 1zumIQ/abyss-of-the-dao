import 'server-only';

import { WikiSummaryAgent, type WikiSummaryAgentDelivery } from '@daoyuan/wiki-authoring/agent/summary-agent';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { WIKI_AGENT_MODEL_ACCESS, WORKSHOP_WIKI_SDK } from './wiki-agent-gateway';

const WIKI_SUMMARY_AGENT_DELIVERY: WikiSummaryAgentDelivery<CloudflareEnv> = Object.freeze({
  telemetryId: 'WorkshopWikiSummaryAgent',
  agentBinding: 'WORKSHOP_WIKI_SUMMARY_AGENT',
  workflowBinding: 'WORKSHOP_WIKI_GENERATION_WORKFLOW',
  model: WIKI_AGENT_MODEL_ACCESS,
  sdk: WORKSHOP_WIKI_SDK,
  sdkBucket: (env) => env.WORKSHOP_PRIVATE_OBJECTS,
  // Wiki lanes run in the same Sandbox class as Script Review's attempts.
  sandboxes: (env) => env.WORKSHOP_SCRIPT_REVIEW_SANDBOX,
  reportSandboxReleaseFailure: (error, laneId) => reportWorkshopFailure(error, {
    level: 'warning',
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'release_wiki_summary_agent_sandbox',
    actionId: laneId,
    errorProjection: { kind: 'WikiGenerationSandboxError', phase: 'agent' },
  }),
});

/** Wiki Authoring's summary Agent in this Worker: its bindings, model access and failure reporting. */
export class WorkshopWikiSummaryAgent extends WikiSummaryAgent<CloudflareEnv> {
  protected override readonly delivery = WIKI_SUMMARY_AGENT_DELIVERY;
}
