import 'server-only';

import { agentCredentialAvailable } from '@daoyuan/agent-runtime/model-access';
import { readAgentSdkManifest } from '@daoyuan/agent-runtime/published-sdk';
import type { ScriptReviewAgentAnalysisRuntime } from '@daoyuan/script-review/agent/analysis';

import { readAgentSettingsRows } from './agent-settings-object';
import { WORKSHOP_SCRIPT_REVIEW_SDK } from './script-review-gateway';
import { SCRIPT_REVIEW_AGENT_MODEL_ACCESS } from './script-review-settings';

type AgentRuntimeEnv = Readonly<Pick<
  Cloudflare.Env,
  'AI' | 'DAOYUAN_ENVIRONMENT' | 'WORKSHOP_PRIVATE_OBJECTS' | 'WORKSHOP_SCRIPT_REVIEW_SETTINGS'
>>;

/**
 * The Agent review stage's runtime in this Worker: the operator-edited
 * settings object, the key secrets and AI binding, and the private review SDK
 * publications. Script Review reaches the attempt's Agent itself.
 */
export function createWorkshopScriptReviewAgentRuntime(
  env: object & AgentRuntimeEnv,
): ScriptReviewAgentAnalysisRuntime<unknown>['settings'] {
  return Object.freeze({
    readSettings: () => readAgentSettingsRows(env.WORKSHOP_SCRIPT_REVIEW_SETTINGS),
    credentialAvailable: (provider) => agentCredentialAvailable(env, SCRIPT_REVIEW_AGENT_MODEL_ACCESS, provider),
    readSdkManifest: (revision) => readAgentSdkManifest(env.WORKSHOP_PRIVATE_OBJECTS, WORKSHOP_SCRIPT_REVIEW_SDK, revision),
  });
}
