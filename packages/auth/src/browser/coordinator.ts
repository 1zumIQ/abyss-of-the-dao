import * as Effect from 'effect/Effect';
import type * as Fiber from 'effect/Fiber';
import * as FiberHandle from 'effect/FiberHandle';
import * as Scope from 'effect/Scope';

import { fork, liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { AuthAdapterFailure, AuthFlowPhase } from './types';

export type AuthFlowControlReason = 'dismissed' | 'disposed' | 'replaced';

export type AuthFlowTerminal<Value> =
  | Readonly<{ kind: 'completed'; value: Value }>
  | Readonly<{ kind: 'failed'; failure: AuthAdapterFailure }>
  | Readonly<{ kind: 'cancelled'; reason: AuthFlowControlReason }>;

/** The wall clock a deadline is stated in; the wait itself runs on the runner's Clock. */
export type AuthCoordinatorClock = Readonly<{
  now(): number;
}>;

export type AuthFlowHandle<Value> = Readonly<{
  generation: number;
  signal: AbortSignal;
  isActive(): boolean;
  transition(phase: Exclude<AuthFlowPhase, 'idle' | 'failed' | 'cancelled'>): boolean;
  complete(value: Value, phase?: 'authenticated' | 'cancelled'): boolean;
  fail(failure: AuthAdapterFailure): boolean;
  setDeadline(deadlineAt: number, failure: AuthAdapterFailure): boolean;
}>;

type ActiveFlow<Value> = {
  generation: number;
  phase: AuthFlowPhase;
  /** Aborts the platform requests the flow started; the flow's own waits stop with it. */
  controller: AbortController;
  deadline?: Fiber.Fiber<void>;
  handle: AuthFlowHandle<Value>;
};

/**
 * One auth flow at a time, by generation. The active flow's deadline is the
 * coordinator's one timer slot: arming it again replaces it, and settling the
 * flow interrupts it.
 */
export class AuthFlowCoordinator<Value> {
  readonly #clock: AuthCoordinatorClock;
  readonly #runner: EffectRunner;
  readonly #deadline: FiberHandle.FiberHandle;
  readonly #onState: (generation: number, phase: AuthFlowPhase) => void;
  readonly #onTerminal: (generation: number, terminal: AuthFlowTerminal<Value>) => void;
  #active: ActiveFlow<Value> | undefined;
  #generation = 0;

  constructor(options: Readonly<{
    clock: AuthCoordinatorClock;
    runner?: EffectRunner;
    onState(generation: number, phase: AuthFlowPhase): void;
    onTerminal(generation: number, terminal: AuthFlowTerminal<Value>): void;
  }>) {
    this.#clock = options.clock;
    this.#runner = options.runner ?? liveRunner;
    // The slot lives as long as the coordinator; settling a flow empties it.
    this.#deadline = this.#runner.runSync(Scope.provide(FiberHandle.make(), this.#runner.runSync(Scope.make())));
    this.#onState = options.onState;
    this.#onTerminal = options.onTerminal;
  }

  begin(initialPhase: Exclude<AuthFlowPhase, 'idle' | 'failed' | 'cancelled'>): AuthFlowHandle<Value> {
    this.cancel('replaced');
    const generation = ++this.#generation;
    const controller = new AbortController();
    const isActive = () => this.#active?.generation === generation;
    const transition = (
      phase: Exclude<AuthFlowPhase, 'idle' | 'failed' | 'cancelled'>,
    ): boolean => {
      if (!isActive()) return false;
      this.#active!.phase = phase;
      this.#onState(generation, phase);
      return true;
    };
    const complete = (
      value: Value,
      phase: 'authenticated' | 'cancelled' = 'authenticated',
    ): boolean => (
      this.#settle(generation, phase, { kind: 'completed', value })
    );
    const fail = (failure: AuthAdapterFailure): boolean => (
      this.#settle(generation, 'failed', { kind: 'failed', failure })
    );
    const setDeadline = (deadlineAt: number, failure: AuthAdapterFailure): boolean => {
      if (!isActive() || !Number.isFinite(deadlineAt)) return false;
      const delayMs = Math.max(0, deadlineAt - this.#clock.now());
      const expire = Effect.sleep(delayMs).pipe(Effect.andThen(Effect.sync(() => {
        if (isActive()) fail(failure);
      })));
      const deadline = fork(expire, { runner: this.#runner });
      this.#active!.deadline = deadline;
      FiberHandle.setUnsafe(this.#deadline, deadline);
      return true;
    };
    const handle: AuthFlowHandle<Value> = Object.freeze({
      generation,
      signal: controller.signal,
      isActive,
      transition,
      complete,
      fail,
      setDeadline,
    });
    this.#active = {
      generation,
      phase: initialPhase,
      controller,
      handle,
    };
    this.#onState(generation, initialPhase);
    return handle;
  }

  cancel(reason: AuthFlowControlReason): boolean {
    const active = this.#active;
    if (!active) return false;
    return this.#settle(active.generation, 'cancelled', { kind: 'cancelled', reason });
  }

  get activeHandle(): AuthFlowHandle<Value> | undefined {
    return this.#active?.handle;
  }

  #settle(
    generation: number,
    phase: 'authenticated' | 'failed' | 'cancelled',
    terminal: AuthFlowTerminal<Value>,
  ): boolean {
    const active = this.#active;
    if (!active || active.generation !== generation) return false;
    this.#active = undefined;
    // Interrupting this flow's own deadline cannot touch one a newer flow armed since.
    active.deadline?.interruptUnsafe();
    if (!active.controller.signal.aborted) {
      active.controller.abort(new DOMException('Auth flow settled', 'AbortError'));
    }
    this.#onState(generation, phase);
    this.#onTerminal(generation, terminal);
    return true;
  }
}
