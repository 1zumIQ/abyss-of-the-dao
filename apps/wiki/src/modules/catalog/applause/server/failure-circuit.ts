import 'server-only';

export type FailureCircuitOptions = {
  /** How long the circuit stays open before admitting one half-open probe. */
  cooldownMs?: number;
  /** Failures required within `failureWindowMs` while closed before opening. */
  failureThreshold?: number;
  /** Rolling window used to count closed-state failures. */
  failureWindowMs?: number;
  monotonicNow?: () => number;
};

type FailureCircuitState = 'closed' | 'open' | 'half-open';

/**
 * Opaque token from {@link FailureCircuit.tryAcquire}. Callers MUST end every
 * successful acquire with exactly one of {@link FailureCircuit.succeed} or
 * {@link FailureCircuit.fail} for that same permit. Generation fencing makes
 * stale succeed/fail calls no-ops so concurrent in-flight work cannot corrupt
 * a newer open/half-open epoch.
 */
export type FailureCircuitPermit = Readonly<{
  generation: number;
  halfOpen: boolean;
}>;

const DEFAULT_COOLDOWN_MS = 30_000;
const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_FAILURE_WINDOW_MS = 10_000;

/**
 * Process-local circuit breaker for applause Redis operations.
 *
 * Lifecycle (only supported path):
 * 1. `const permit = circuit.tryAcquire()` — undefined means fail-fast (open
 *    or another half-open probe is already out).
 * 2. Run the Redis operation.
 * 3. `circuit.succeed(permit)` on healthy completion, or `circuit.fail(permit)`
 *    on operational failure. Deterministic data rejections that still prove
 *    Redis is up should call `succeed` (see repository `opensCircuit: false`).
 *
 * Behavior:
 * - Closed: admit freely; open only after `failureThreshold` failures inside
 *   `failureWindowMs` (avoids tripping on a single serverless blip).
 * - Open: fail fast until cooldown elapses.
 * - Half-open: admit exactly one probe; success closes, failure re-opens.
 * - Generation mismatch on succeed/fail is intentionally a silent no-op so an
 *   older in-flight op cannot close a circuit that a newer failure already opened.
 */
export class FailureCircuit {
  private state: FailureCircuitState = 'closed';
  private openUntilMono = 0;
  private generation = 0;
  private failureTimestampsMono: number[] = [];
  private readonly cooldownMs: number;
  private readonly failureThreshold: number;
  private readonly failureWindowMs: number;
  private readonly monotonicNow: () => number;

  constructor(options: FailureCircuitOptions = {}) {
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
    this.failureThreshold = options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD;
    this.failureWindowMs = options.failureWindowMs ?? DEFAULT_FAILURE_WINDOW_MS;
    this.monotonicNow = options.monotonicNow ?? (() => performance.now());
    if (!Number.isSafeInteger(this.cooldownMs) || this.cooldownMs < 1) {
      throw new TypeError('Failure circuit cooldown must be a positive integer');
    }
    if (!Number.isSafeInteger(this.failureThreshold) || this.failureThreshold < 1) {
      throw new TypeError('Failure circuit threshold must be a positive integer');
    }
    if (!Number.isSafeInteger(this.failureWindowMs) || this.failureWindowMs < 1) {
      throw new TypeError('Failure circuit window must be a positive integer');
    }
  }

  /**
   * Acquire a work permit. Returns undefined while open (before cooldown) or
   * while a half-open probe is already in flight.
   */
  tryAcquire(): FailureCircuitPermit | undefined {
    if (this.state === 'closed') {
      return { generation: this.generation, halfOpen: false };
    }
    if (this.state === 'half-open') return undefined;
    if (this.monotonicNow() < this.openUntilMono) return undefined;
    this.state = 'half-open';
    return { generation: this.generation, halfOpen: true };
  }

  /**
   * Mark the permitted operation as healthy. Clears the closed failure budget.
   * Only a matching half-open permit closes the circuit; closed-permit success
   * only clears strike counts. Stale generation → no-op.
   */
  succeed(permit: FailureCircuitPermit): void {
    if (permit.generation !== this.generation) return;
    this.failureTimestampsMono = [];
    if (!permit.halfOpen || this.state !== 'half-open') return;
    this.state = 'closed';
    this.openUntilMono = 0;
    this.generation += 1;
  }

  /**
   * Mark the permitted operation as an operational failure. Closed state
   * accumulates toward the threshold; half-open probe failure re-opens
   * immediately. Stale generation → no-op.
   */
  fail(permit: FailureCircuitPermit): void {
    if (permit.generation !== this.generation) return;
    const now = this.monotonicNow();

    if (permit.halfOpen || this.state === 'half-open') {
      this.open(now);
      return;
    }

    this.failureTimestampsMono.push(now);
    this.pruneFailures(now);
    if (this.failureTimestampsMono.length >= this.failureThreshold) {
      this.open(now);
    }
  }

  private open(nowMono: number): void {
    this.state = 'open';
    this.openUntilMono = nowMono + this.cooldownMs;
    this.failureTimestampsMono = [];
    this.generation += 1;
  }

  private pruneFailures(nowMono: number): void {
    const oldestAllowed = nowMono - this.failureWindowMs;
    while (
      this.failureTimestampsMono.length > 0
      && this.failureTimestampsMono[0]! < oldestAllowed
    ) {
      this.failureTimestampsMono.shift();
    }
  }
}
