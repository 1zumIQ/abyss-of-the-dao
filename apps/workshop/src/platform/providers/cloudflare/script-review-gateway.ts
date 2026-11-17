import 'server-only';

import type { AgentModelAccess } from '@daoyuan/agent-runtime/model';
import type { PublishedAgentSdk } from '@daoyuan/agent-runtime/published-sdk';
import { buildScriptReviewReferencePrefix } from '@daoyuan/blob/workshop';
import { createScriptReviewGatewayClassifier } from '@daoyuan/script-review/agent/classifier';
import { scriptReviewAgentSettingsPolicy } from '@daoyuan/script-review/domain/agent-settings';
import { scriptReviewSdk } from '@daoyuan/script-review/domain/references';
import type { ScriptReviewClassifier } from '@daoyuan/script-review/workflow/classifier';

/** Each environment's own AI Gateway for Script Review, so its logs, limits and spend stay apart. */
const SCRIPT_REVIEW_AI_GATEWAYS = Object.freeze({
  production: 'daoyuan-workshop-script-review',
  preview: 'daoyuan-workshop-preview-script-review',
  development: 'daoyuan-workshop-local-script-review',
} as const satisfies Record<Cloudflare.Env['DAOYUAN_ENVIRONMENT'], string>);

/** How the Script Review Agent reaches its model: its own key secrets and gateways. */
export const SCRIPT_REVIEW_AGENT_MODEL_ACCESS = Object.freeze({
  agent: 'Script Review Agent',
  keySecretPrefix: scriptReviewAgentSettingsPolicy.keySecretPrefix,
  gateways: SCRIPT_REVIEW_AI_GATEWAYS,
}) satisfies AgentModelAccess;

/** The review SDK's published commits in this Worker's private bucket. */
export const WORKSHOP_SCRIPT_REVIEW_SDK = Object.freeze({
  name: 'review SDK',
  definition: scriptReviewSdk,
  prefix: buildScriptReviewReferencePrefix,
}) satisfies PublishedAgentSdk;

/**
 * Script Review's risk classifier through this environment's AI Gateway.
 * Without the AI binding, as in local development unless it opts in, the
 * classifier is unavailable.
 */
export function createWorkshopScriptReviewClassifier(
  env: Readonly<Pick<Cloudflare.Env, 'AI' | 'DAOYUAN_ENVIRONMENT'>>,
): ScriptReviewClassifier {
  return createScriptReviewGatewayClassifier({ ai: env.AI, gateway: SCRIPT_REVIEW_AI_GATEWAYS[env.DAOYUAN_ENVIRONMENT] });
}
