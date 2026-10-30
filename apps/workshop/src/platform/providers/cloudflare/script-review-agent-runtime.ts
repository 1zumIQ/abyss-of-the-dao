import 'server-only';

import type { ScriptReviewAgentRuntime } from '@daoyuan/script-review/workflow/agent-stage';

import type { WorkshopScriptReviewAgent } from './script-review-agent';
import { scriptReviewAgentCredentialAvailable } from './script-review-agent-model';
import { readScriptReviewTavernHelperManifest } from './script-review-references';
import { readScriptReviewAgentSettingsRows } from './script-review-settings';

type AgentRuntimeEnv = Readonly<Pick<
  Cloudflare.Env,
  'AI' | 'DAOYUAN_ENVIRONMENT' | 'WORKSHOP_PRIVATE_OBJECTS' | 'WORKSHOP_SCRIPT_REVIEW_SETTINGS'
>>;

/**
 * The Agent review stage's runtime: the operator-edited settings object, this
 * Worker's key secrets and AI binding, the private reference snapshot and the
 * attempt's Agent.
 */
export function createWorkshopScriptReviewAgentRuntime(
  env: object & AgentRuntimeEnv,
  agent: DurableObjectStub<WorkshopScriptReviewAgent>,
): ScriptReviewAgentRuntime {
  return Object.freeze({
    readSettings: () => readScriptReviewAgentSettingsRows(env.WORKSHOP_SCRIPT_REVIEW_SETTINGS),
    credentialAvailable: (provider) => scriptReviewAgentCredentialAvailable(env, provider),
    referencesAvailable: async () => (await readScriptReviewTavernHelperManifest(env.WORKSHOP_PRIVATE_OBJECTS)) !== null,
    prepare: (input) => agent.prepareReview(input),
    clearTurn: () => agent.clearMessages(),
  });
}
