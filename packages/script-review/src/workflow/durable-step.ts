import 'server-only';

import * as Effect from 'effect/Effect';

import type { AgentConversationStep } from '@daoyuan/agent-runtime/conversation';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * One durable Workflow step whose body is an Effect. The body runs under the
 * step's signal, so a caller that stops waiting interrupts it too; a replayed
 * step returns its recorded output without running the body.
 */
export function durableStep<A>(
  step: Pick<AgentConversationStep, 'do'>,
  name: string,
  body: Effect.Effect<A, unknown>,
): Effect.Effect<A, unknown> {
  return portStep((signal) => step.do(name, () => runPromise(body, { signal })));
}
