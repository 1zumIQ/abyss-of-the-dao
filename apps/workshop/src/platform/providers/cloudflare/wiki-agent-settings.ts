import 'server-only';

import { env } from 'cloudflare:workers';

import type { AgentModelAccess } from '@daoyuan/agent-runtime/model-access';
import { wikiAgentSettingsPolicy, type WikiAgentSettingsView } from '@daoyuan/wiki-authoring/agent/settings';

import { readAgentSettingsView, WorkshopAgentSettingsObject } from './agent-settings-object';

/**
 * The WikiSummaryAgent's settings object: its own class and namespace, so its
 * provider rows, model, budget and SDK commit are selected apart from Script
 * Review's. The shared settings object keeps the tables; the Wiki policy gives
 * their defaults and validates every read.
 */
export class WorkshopWikiAgentSettings extends WorkshopAgentSettingsObject {
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env, wikiAgentSettingsPolicy.defaults);
  }
}

/** How the WikiSummaryAgent reaches its model: its own key secrets and gateways. */
export const WIKI_AGENT_MODEL_ACCESS = Object.freeze({
  agent: 'WikiSummaryAgent',
  keySecretPrefix: wikiAgentSettingsPolicy.keySecretPrefix,
  gatewayBinding: 'WIKI_AI_GATEWAY_ID' satisfies keyof Cloudflare.Env,
}) satisfies AgentModelAccess;

/**
 * The WikiSummaryAgent settings as administrators see them: the decoded rows,
 * or the columns that keep them invalid, and whether the provider's
 * credential is set. Key values never leave the Worker.
 */
export function readWorkshopWikiAgentSettingsView(): Promise<WikiAgentSettingsView> {
  return readAgentSettingsView(env, {
    namespace: env.WORKSHOP_WIKI_AGENT_SETTINGS,
    policy: wikiAgentSettingsPolicy,
    model: WIKI_AGENT_MODEL_ACCESS,
  });
}
