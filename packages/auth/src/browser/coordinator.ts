import type { AuthAdapterFailure, AuthFlowPhase } from './types';

export type AuthFlowControlReason = 'dismissed' | 'disposed' | 'replaced';

export type AuthFlowTerminal<Value> =
  | Readonly<{ kind: 'completed'; value: Value }>
  | Readonly<{ kind: 'failed'; failure: AuthAdapterFailure }>
  | Readonly<{ kind: 'cancelled'; reason: AuthFlowControlReason }>;

export type AuthCoordinatorClock = Readonly<{
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(timer: unknown): void;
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
  controller: AbortController;
  deadlineTimer?: unknown;
  handle: AuthFlowHandle<Value>;
};

export class AuthFlowCoordinator<Value> {
  readonly #clock: AuthCoordinatorClock;
  readonly #onState: (generation: number, phase: AuthFlowPhase) => void;
  readonly #onTerminal: (generation: number, terminal: AuthFlowTerminal<Value>) => void;
  #active: ActiveFlow<Value> | undefined;
  #generation = 0;

  constructor(options: Readonly<{
    clock: AuthCoordinatorClock;
    onState(generation: number, phase: AuthFlowPhase): void;
    onTerminal(generation: number, terminal: AuthFlowTerminal<Value>): void;
  }>) {
    this.#clock = options.clock;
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
      const active = this.#active!;
      if (active.deadlineTimer !== undefined) this.#clock.clearTimeout(active.deadlineTimer);
      const delayMs = Math.max(0, deadlineAt - this.#clock.now());
      active.deadlineTimer = this.#clock.setTimeout(() => {
        if (!isActive()) return;
        fail(failure);
      }, delayMs);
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
    if (active.deadlineTimer !== undefined) this.#clock.clearTimeout(active.deadlineTimer);
    if (!active.controller.signal.aborted) {
      active.controller.abort(new DOMException('Auth flow settled', 'AbortError'));
    }
    this.#onState(generation, phase);
    this.#onTerminal(generation, terminal);
    return true;
  }
}
