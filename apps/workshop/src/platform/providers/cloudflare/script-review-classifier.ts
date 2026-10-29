import 'server-only';

import type { ScriptReviewClassifier } from '@daoyuan/script-review/workflow/classifier';

/** Each environment's own AI Gateway, so its logs, limits and spend stay apart. */
const SCRIPT_REVIEW_AI_GATEWAYS = Object.freeze({
  production: 'daoyuan-workshop-script-review',
  preview: 'daoyuan-workshop-preview-script-review',
  development: 'daoyuan-workshop-local-script-review',
} as const satisfies Record<Cloudflare.Env['DAOYUAN_ENVIRONMENT'], string>);

/**
 * Script Review's risk classifier through this environment's AI Gateway,
 * which supplies the provider credentials. Without the AI binding, as in
 * local development unless it opts in, the classifier is unavailable.
 */
export function createWorkshopScriptReviewClassifier(
  env: Readonly<Pick<Cloudflare.Env, 'AI' | 'DAOYUAN_ENVIRONMENT'>>,
): ScriptReviewClassifier {
  return Object.freeze({
    async decide({ model, request, metadata, timeoutMs }) {
      if (env.AI === undefined) return { kind: 'unavailable' };
      const body = await env.AI.run(model, request, {
        gateway: {
          id: SCRIPT_REVIEW_AI_GATEWAYS[env.DAOYUAN_ENVIRONMENT],
          metadata,
          requestTimeoutMs: timeoutMs,
          // Every attempt classifies afresh; a cached answer is not this attempt's evidence.
          skipCache: true,
        },
      });
      return { kind: 'answered', body };
    },
  });
}
