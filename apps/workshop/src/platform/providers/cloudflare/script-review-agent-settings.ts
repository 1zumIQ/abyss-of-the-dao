import 'server-only';

import { env } from 'cloudflare:workers';

import {
  scriptReviewAgentSettingsPolicy,
  type ScriptReviewAgentSettingsViewV2,
} from '@daoyuan/script-review/domain/agent-settings';

import { readAgentSettingsView } from './agent-settings-object';
import { SCRIPT_REVIEW_AGENT_MODEL_ACCESS } from './script-review-gateway';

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
