import 'server-only';

import type { ScriptReviewClassifier } from '@daoyuan/script-review/workflow/classifier';

import { SCRIPT_REVIEW_AI_GATEWAYS } from './script-review-gateway';

/**
 * Script Review's risk classifier through this environment's AI Gateway,
 * which supplies the provider credentials. Without the AI binding, as in
 * local development unless it opts in, the classifier is unavailable.
 */
export function createWorkshopScriptReviewClassifier(
  env: Readonly<Pick<Cloudflare.Env, 'AI' | 'DAOYUAN_ENVIRONMENT'>>,
): ScriptReviewClassifier {
  return Object.freeze({
    async decide({ model, request, metadata, timeoutMs, retries }) {
      if (env.AI === undefined) return { kind: 'unavailable' };
      const body = await env.AI.run(model, request, {
        gateway: {
          id: SCRIPT_REVIEW_AI_GATEWAYS[env.DAOYUAN_ENVIRONMENT],
          metadata,
          requestTimeoutMs: timeoutMs,
          retries,
          // Every attempt classifies afresh; a cached answer is not this attempt's evidence.
          skipCache: true,
        },
      });
      return { kind: 'answered', body };
    },
  });
}
