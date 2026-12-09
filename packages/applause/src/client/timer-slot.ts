'use client';

import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import type * as Fiber from 'effect/Fiber';
import * as FiberHandle from 'effect/FiberHandle';
import * as Scope from 'effect/Scope';

import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';

/**
 * The shortest wait a slot takes. On the live clock it is a platform timer
 * task, ordered like the zero-delay `setTimeout` it replaces; a callback never
 * runs inside the call that armed it.
 */
const SOONEST = Duration.millis(0.001);

/**
 * One timer concern of a client owner, on the owner's runner. Arming it
 * again replaces the armed timer, clearing it interrupts that timer, and
 * disposing it closes its scope for good.
 */
export class TimerSlot {
  readonly #runner: EffectRunner;
  readonly #scope: Scope.Closeable;
  readonly #handle: FiberHandle.FiberHandle;
  #fiber: Fiber.Fiber<void> | undefined;

  constructor(runner: EffectRunner) {
    this.#runner = runner;
    this.#scope = runner.runSync(Scope.make());
    this.#handle = runner.runSync(Scope.provide(FiberHandle.make(), this.#scope));
  }

  get armed(): boolean {
    return this.#fiber !== undefined;
  }

  arm(delayMs: number, fire: () => void): void {
    const wait = Effect.sleep(delayMs > 0 ? Duration.millis(delayMs) : SOONEST);
    const fiber: Fiber.Fiber<void> = fork(wait.pipe(Effect.andThen(Effect.sync(() => {
      if (this.#fiber !== fiber) return;
      this.#fiber = undefined;
      fire();
    }))), { runner: this.#runner });
    this.#fiber = fiber;
    FiberHandle.setUnsafe(this.#handle, fiber);
  }

  clear(): void {
    const fiber = this.#fiber;
    this.#fiber = undefined;
    fiber?.interruptUnsafe();
  }

  dispose(): void {
    this.clear();
    fork(Scope.close(this.#scope, Exit.void), { runner: this.#runner });
  }
}
