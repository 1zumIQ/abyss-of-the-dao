import 'server-only';

import type { PublishedAgentSdk } from '@daoyuan/agent-runtime/published-sdk';
import { buildScriptReviewReferencePrefix } from '@daoyuan/blob/workshop';
import { createScriptReviewGatewayClassifier } from '@daoyuan/script-review/agent/classifier';
import { scriptReviewSdk } from '@daoyuan/script-review/domain/references';
import type { ScriptReviewClassifier } from '@daoyuan/script-review/workflow/classifier';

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
  env: Readonly<Pick<Cloudflare.Env, 'AI' | 'SCRIPT_REVIEW_AI_GATEWAY_ID'>>,
): ScriptReviewClassifier {
  return createScriptReviewGatewayClassifier({ ai: env.AI, gateway: env.SCRIPT_REVIEW_AI_GATEWAY_ID });
}
