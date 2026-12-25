import 'server-only';

import { env } from 'cloudflare:workers';

import type { AgentModelAccess } from '@daoyuan/agent-runtime/model-access';
import { scriptReviewAgentSettingsPolicy, type ScriptReviewAgentSettingsViewV2 } from '@daoyuan/script-review/domain/agent-settings';

import { readAgentSettingsView, WorkshopAgentSettingsObject } from './agent-settings-object';
import { workshopDurableObject } from './observed-entry';

/**
 * The Script Review Agent's settings object. The shared settings object keeps
 * its tables; Script Review's policy gives their defaults and validates every
 * read.
 */
class WorkshopScriptReviewSettingsBase extends WorkshopAgentSettingsObject {
  constructor(ctx: DurableObjectState, env: CloudflareEnv) {
    super(ctx, env, scriptReviewAgentSettingsPolicy.defaults);
  }
}

/** Each read is an invocation named `script_review_settings.<method>`. */
export const WorkshopScriptReviewSettings = workshopDurableObject(WorkshopScriptReviewSettingsBase, {
  label: 'script_review_settings',
  subsystem: 'script_review',
});
export type WorkshopScriptReviewSettings = WorkshopScriptReviewSettingsBase;

/** How the Script Review Agent reaches its model: its own key secrets and gateways. */
export const SCRIPT_REVIEW_AGENT_MODEL_ACCESS = Object.freeze({
  agent: 'Script Review Agent',
  keySecretPrefix: scriptReviewAgentSettingsPolicy.keySecretPrefix,
  allowOpenAIUnifiedBilling: true,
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
