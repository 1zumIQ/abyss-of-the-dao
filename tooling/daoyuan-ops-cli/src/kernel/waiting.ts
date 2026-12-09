import * as Data from 'effect/Data';
import type * as Effect from 'effect/Effect';

import { runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

/** A wait that ran out of time; `waitedFor` names what never happened. */
export class WaitTimedOut extends Data.TaggedError('WaitTimedOut')<{
  readonly waitedFor: string;
  readonly timeoutMs: number;
  readonly message: string;
}> {}

/** What an operation's wait runs under: its signal interrupts it, and tests swap the clock through `runner`. */
export type Waiting = Readonly<{ signal?: AbortSignal | undefined; runner?: EffectRunner | undefined }>;

/** Runs a wait from an operation's Promise code, failing with the error it raised. */
export function runWait<A, E>(effect: Effect.Effect<A, E>, { signal, runner }: Waiting): Promise<A> {
  return runPromise(effect, { ...(signal === undefined ? {} : { signal }), ...(runner === undefined ? {} : { runner }) });
}
