import 'server-only';

import { env } from 'cloudflare:workers';

import {
  decodeScriptReviewAgentSettings,
  scriptReviewAgentSettingsView,
  type ScriptReviewAgentSettingsViewV2,
} from '@daoyuan/script-review/domain/agent-settings';

import { scriptReviewAgentCredentialAvailable } from './script-review-agent-model';
import { readScriptReviewAgentSettingsRows } from './script-review-settings';

/**
 * The Script Review Agent settings as administrators see them: the decoded
 * rows, or the columns that keep them invalid, and whether the provider's
 * credential is set. Key values never leave the Worker.
 */
export async function readWorkshopScriptReviewAgentSettingsView(): Promise<ScriptReviewAgentSettingsViewV2> {
  const rows = await readScriptReviewAgentSettingsRows(env.WORKSHOP_SCRIPT_REVIEW_SETTINGS);
  const result = decodeScriptReviewAgentSettings(rows);
  const keyConfigured = result.kind === 'configured'
    && await scriptReviewAgentCredentialAvailable(env, result.settings.provider);
  return scriptReviewAgentSettingsView(result, () => keyConfigured);
}
