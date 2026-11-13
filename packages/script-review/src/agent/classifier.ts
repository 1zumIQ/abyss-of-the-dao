import 'server-only';

import type { ScriptReviewClassifier } from '@daoyuan/script-review/workflow/classifier';

/**
 * Script Review's risk classifier through an AI Gateway, which supplies the
 * provider credentials. Without the AI binding, as in local development unless
 * it opts in, the classifier is unavailable.
 */
export function createScriptReviewGatewayClassifier(binding: Readonly<{
  /** The Worker's AI binding, when it has one. */
  ai: Ai | undefined;
  /** This environment's AI Gateway for Script Review, so its logs, limits and spend stay apart. */
  gateway: string;
}>): ScriptReviewClassifier {
  return Object.freeze({
    async decide({ model, request, metadata, timeoutMs, retries }) {
      if (binding.ai === undefined) return { kind: 'unavailable' };
      const body = await binding.ai.run(model, request, {
        gateway: {
          id: binding.gateway,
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
