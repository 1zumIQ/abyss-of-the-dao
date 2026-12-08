import 'server-only';

import { runInvocation } from '@daoyuan/monitoring/invocation';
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

/** Wiki Authoring's summary Agent in this Worker: its bindings, model access and failure reporting. */
export class WorkshopWikiSummaryAgent extends WikiSummaryAgent<CloudflareEnv> {
  protected override readonly delivery = WIKI_SUMMARY_AGENT_DELIVERY;

  /**
   * An alarm runs the Agent's queued jobs, such as a review turn, and is the
   * invocation the runtime ends at its CPU or wall-time limit; its start record
   * names the attempt the Agent is addressed by.
   */
  override alarm(): Promise<void> {
    return runInvocation(
      { trigger: 'alarm', operation: 'wiki_summary_agent_alarm', workItemId: this.ctx.id.name },
      () => super.alarm(),
      { announce: true },
    );
  }
}
