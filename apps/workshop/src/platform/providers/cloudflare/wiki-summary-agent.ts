import 'server-only';

import { WikiSummaryAgent, type WikiSummaryAgentDelivery } from '@daoyuan/wiki-authoring/agent/summary-agent';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { WORKSHOP_WIKI_SDK } from './wiki-sdk';
import { WIKI_AGENT_MODEL_ACCESS } from './wiki-agent-settings';

const WIKI_SUMMARY_AGENT_DELIVERY: WikiSummaryAgentDelivery<CloudflareEnv> = Object.freeze({
  telemetryId: 'WorkshopWikiSummaryAgent',
  agentBinding: 'WORKSHOP_WIKI_SUMMARY_AGENT',
  workflowBinding: 'WORKSHOP_WIKI_GENERATION_WORKFLOW',
  model: WIKI_AGENT_MODEL_ACCESS,
  sdk: WORKSHOP_WIKI_SDK,
  loader: (env) => env.WORKSHOP_AGENT_LOADER,
  sdkBucket: (env) => env.WORKSHOP_PRIVATE_OBJECTS,
  // Both Agent tasks retain their deployed sandbox namespace.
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

/**
 * Wiki Authoring's summary Agent in this Worker: its bindings, model access and
 * failure reporting. The Worker exports it through `workshopAgent`, which
 * observes its alarm; the Agents SDK routes by this class's name.
 */
export class WorkshopWikiSummaryAgent extends WikiSummaryAgent<CloudflareEnv> {
  protected override readonly delivery = WIKI_SUMMARY_AGENT_DELIVERY;
}
