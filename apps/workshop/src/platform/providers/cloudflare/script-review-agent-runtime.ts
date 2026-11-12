import 'server-only';

import type { ScriptReviewAgentRuntime } from '@daoyuan/script-review/workflow/agent-stage';

import { agentCredentialAvailable } from './agent-model';
import { readAgentSdkManifest } from './agent-sdk';
import { readAgentSettingsRows } from './agent-settings-object';
import type { WorkshopScriptReviewAgent } from './script-review-agent';
import { SCRIPT_REVIEW_AGENT_MODEL_ACCESS, WORKSHOP_SCRIPT_REVIEW_SDK } from './script-review-gateway';

type AgentRuntimeEnv = Readonly<Pick<
  Cloudflare.Env,
  'AI' | 'DAOYUAN_ENVIRONMENT' | 'WORKSHOP_PRIVATE_OBJECTS' | 'WORKSHOP_SCRIPT_REVIEW_SETTINGS'
>>;

/**
 * The Agent review stage's runtime: the operator-edited settings object, this
 * Worker's key secrets and AI binding, the private review SDK publications and
 * the attempt's Agent.
 */
export function createWorkshopScriptReviewAgentRuntime(
  env: object & AgentRuntimeEnv,
  agent: DurableObjectStub<WorkshopScriptReviewAgent>,
): ScriptReviewAgentRuntime {
  return Object.freeze({
    readSettings: () => readAgentSettingsRows(env.WORKSHOP_SCRIPT_REVIEW_SETTINGS),
    credentialAvailable: (provider) => agentCredentialAvailable(env, SCRIPT_REVIEW_AGENT_MODEL_ACCESS, provider),
    readSdkManifest: (revision) => readAgentSdkManifest(env.WORKSHOP_PRIVATE_OBJECTS, WORKSHOP_SCRIPT_REVIEW_SDK, revision),
    prepare: (input) => agent.prepareReview(input),
    clearTurn: () => agent.clearMessages(),
  });
}
