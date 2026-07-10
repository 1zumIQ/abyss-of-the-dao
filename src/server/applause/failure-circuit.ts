export type FailureCircuitOptions = {
  cooldownMs?: number;
  monotonicNow?: () => number;
};

type FailureCircuitState = 'closed' | 'open' | 'half-open';

export type FailureCircuitPermit = Readonly<{
  generation: number;
  halfOpen: boolean;
}>;

export class FailureCircuit {
  private state: FailureCircuitState = 'closed';
  private openUntilMono = 0;
  private generation = 0;
  private readonly cooldownMs: number;
  private readonly monotonicNow: () => number;

  constructor(options: FailureCircuitOptions = {}) {
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.monotonicNow = options.monotonicNow ?? (() => performance.now());
    if (!Number.isSafeInteger(this.cooldownMs) || this.cooldownMs < 1) {
      throw new TypeError('Failure circuit cooldown must be a positive integer');
    }
  }

  tryAcquire(): FailureCircuitPermit | undefined {
    if (this.state === 'closed') {
      return { generation: this.generation, halfOpen: false };
    }
    if (this.state === 'half-open') return undefined;
    if (this.monotonicNow() < this.openUntilMono) return undefined;
    this.state = 'half-open';
    return { generation: this.generation, halfOpen: true };
  }

  succeed(permit: FailureCircuitPermit): void {
    if (
      permit.generation !== this.generation
      || !permit.halfOpen
      || this.state !== 'half-open'
    ) return;
    this.state = 'closed';
    this.openUntilMono = 0;
    this.generation += 1;
  }

  fail(permit: FailureCircuitPermit): void {
    if (permit.generation !== this.generation) return;
    this.state = 'open';
    this.openUntilMono = this.monotonicNow() + this.cooldownMs;
    this.generation += 1;
  }
}
