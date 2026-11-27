import 'server-only';

import { env } from 'cloudflare:workers';

import type { AgentModelAccess } from '@daoyuan/agent-runtime/model-access';
import { scriptReviewAgentSettingsPolicy, type ScriptReviewAgentSettingsViewV2 } from '@daoyuan/script-review/domain/agent-settings';

import { readAgentSettingsView, WorkshopAgentSettingsObject } from './agent-settings-object';

/**
 * The Script Review Agent's settings object. The shared settings object keeps
 * its tables; Script Review's policy gives their defaults and validates every
 * read.
 */
export class WorkshopScriptReviewSettings extends WorkshopAgentSettingsObject {
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env, scriptReviewAgentSettingsPolicy.defaults);
  }
}

/** How the Script Review Agent reaches its model: its own key secrets and gateways. */
export const SCRIPT_REVIEW_AGENT_MODEL_ACCESS = Object.freeze({
  agent: 'Script Review Agent',
  keySecretPrefix: scriptReviewAgentSettingsPolicy.keySecretPrefix,
  gatewayBinding: 'SCRIPT_REVIEW_AI_GATEWAY_ID' satisfies keyof Cloudflare.Env,
}) satisfies AgentModelAccess;

/**
 * The Script Review Agent settings as administrators see them: the decoded
 * rows, or the columns that keep them invalid, and whether the provider's
 * credential is set. Key values never leave the Worker.
 */
export function readWorkshopScriptReviewAgentSettingsView(): Promise<ScriptReviewAgentSettingsViewV2> {
  return readAgentSettingsView(env, {
    namespace: env.WORKSHOP_SCRIPT_REVIEW_SETTINGS,
    policy: scriptReviewAgentSettingsPolicy,
    model: SCRIPT_REVIEW_AGENT_MODEL_ACCESS,
  });
}
