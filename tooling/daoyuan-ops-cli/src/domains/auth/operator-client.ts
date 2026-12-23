import type { OperationContext } from '@daoyuan/cli/operation';
import { createOperatorClient, resolveOperatorCredential, type OperatorClient } from '@daoyuan/cli/operator';
import type { Target } from '@daoyuan/cli/target';
import { portStep } from '@daoyuan/effect-kit/ports';
import * as Effect from 'effect/Effect';

import { step } from '../../kernel/step';

/** Resolves the operator credential as its own step and returns a client for the target. */
export const operatorClient = Effect.fn('ops-cli.auth.operator-client')(function* (target: Target, context: OperationContext): Effect.fn.Return<OperatorClient, unknown> {
  const credential = yield* step(context, 'resolve-credential', portStep(() => resolveOperatorCredential(target, context.environment, context.repositoryRoot)));
  return createOperatorClient(target, credential, context.signal);
});
