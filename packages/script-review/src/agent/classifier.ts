import 'server-only';

import { NonRetryableError } from 'cloudflare:workflows';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import {
  scriptReviewDecisionsUsage,
  type ScriptReviewClassifier,
  type ScriptReviewClassifierResult,
} from '@daoyuan/script-review/workflow/classifier';

type ClassifierCall = Parameters<ScriptReviewClassifier['decide']>[0];

/**
 * One call through the gateway, bounded by the call's budget. The budget
 * interrupts the request, which aborts it, and settles as `timed_out`.
 */
const callGateway = Effect.fn('script-review.classifier-call')(function* (
  ai: Ai,
  gateway: string,
  call: ClassifierCall,
) {
  const { model, request, metadata, timeoutMs, retries, budgetMs, signal } = call;
  return yield* Effect.tryPromise({
    try: (interrupted) => ai.run(model, request, {
      extraHeaders: { 'cf-aig-no-wholesale': 'true' },
      gateway: {
        id: gateway,
        metadata,
        requestTimeoutMs: timeoutMs,
        retries,
        // Every attempt classifies afresh; a cached answer is not this attempt's evidence.
        skipCache: true,
      },
      // The gateway's final attempt ignores `requestTimeoutMs`, so only the signal bounds it.
      signal: signal === undefined ? interrupted : AbortSignal.any([signal, interrupted]),
    }),
    // The gateway already retried the request, so the Workflow step does not.
    catch: (error) => Object.assign(
      new NonRetryableError(error instanceof Error ? error.message : 'The risk classifier request failed'),
      { cause: error },
    ),
  }).pipe(
    Effect.map((body): ScriptReviewClassifierResult => {
      // One line per call with its counters, so its cost, cache writes included, can be computed.
      console.info(JSON.stringify({
        event: 'script_review.classifier_call',
        ...metadata,
        model,
        usage: scriptReviewDecisionsUsage(body),
      }));
      return { kind: 'answered', body };
    }),
    Effect.timeoutOrElse({
      duration: Duration.millis(budgetMs),
      orElse: () => Effect.succeed<ScriptReviewClassifierResult>({ kind: 'timed_out' }),
    }),
  );
});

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
}>, options: Readonly<{
  /** The clock for each call's budget; tests pass a virtual one. */
  runner?: EffectRunner;
}> = {}): ScriptReviewClassifier {
  const runner = options.runner ?? liveRunner;
  return Object.freeze({
    decide(call) {
      const answer: ReturnType<typeof callGateway> = binding.ai === undefined || !binding.gateway
        ? Effect.succeed({ kind: 'unavailable' })
        : callGateway(binding.ai, binding.gateway, call);
      // The caller's abort interrupts the call, which rejects with the caller's reason.
      return runPromise(answer, {
        runner,
        ...(call.signal === undefined ? {} : { signal: call.signal }),
      });
    },
  });
}
