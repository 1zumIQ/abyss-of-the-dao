import 'server-only';

import { NonRetryableError } from 'cloudflare:workflows';

import { scriptReviewDecisionsUsage, type ScriptReviewClassifier } from '@daoyuan/script-review/workflow/classifier';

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
    async decide({ model, request, metadata, timeoutMs, retries, budgetMs, signal }) {
      if (binding.ai === undefined || !binding.gateway) return { kind: 'unavailable' };
      const deadline = new AbortController();
      const timer = setTimeout(() => deadline.abort(), budgetMs);
      try {
        const body = await binding.ai.run(model, request, {
          extraHeaders: { 'cf-aig-no-wholesale': 'true' },
          gateway: {
            id: binding.gateway,
            metadata,
            requestTimeoutMs: timeoutMs,
            retries,
            // Every attempt classifies afresh; a cached answer is not this attempt's evidence.
            skipCache: true,
          },
          // The gateway's final attempt ignores `requestTimeoutMs`, so only the caller's signal bounds it.
          signal: signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal,
        });
        // One line per call with its counters, so its cost, cache writes included, can be computed.
        console.info(JSON.stringify({
          event: 'script_review.classifier_call',
          ...metadata,
          model,
          usage: scriptReviewDecisionsUsage(body),
        }));
        return { kind: 'answered', body };
      } catch (error) {
        signal?.throwIfAborted();
        if (deadline.signal.aborted) return { kind: 'timed_out' };
        // The gateway already retried the request, so the Workflow step does not.
        throw Object.assign(
          new NonRetryableError(error instanceof Error ? error.message : 'The risk classifier request failed'),
          { cause: error },
        );
      } finally {
        clearTimeout(timer);
      }
    },
  });
}
