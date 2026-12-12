import { systemTimers } from '@daoyuan/effect-kit/timer-port';

/**
 * The Worker's timer seam. The Worker runtime stays Effect-free, so its
 * default runs on the kit's `systemTimers`; tests pass their own.
 */
export type WorkshopPreviewWorkerTimer = Readonly<{
  set(callback: () => void, delayMilliseconds: number): unknown;
  clear(handle: unknown): void;
}>;

const MAX_TIMER_DELAY = 2_147_483_647;
const defaultTimer: WorkshopPreviewWorkerTimer = Object.freeze({
  set: (callback, delayMilliseconds) => systemTimers.setTimeout(callback, delayMilliseconds),
  clear: (handle) => { systemTimers.clearTimeout(handle); },
});

/**
 * The session state snapshot expiry reads, and the transition it commits.
 * The runtime owns both; expiry only decides when they happen.
 */
type WorkshopPreviewSnapshotExpiryPort = Readonly<{
  now(): number;
  timer?: WorkshopPreviewWorkerTimer;
  /** The accepted Registry snapshot's expiry, or null before bootstrap. */
  expiresAt(): string | null;
  isReadOnly(): boolean;
  isDisposed(): boolean;
  /** Makes the session read-only and invalidates in-flight actions. */
  enterReadOnly(): void;
  /** Tells the latest action that the snapshot expired. */
  announce(): void;
}>;

/** Owns the expiry timer of the accepted Registry snapshot. */
export class WorkshopPreviewSnapshotExpiry {
  readonly #port: WorkshopPreviewSnapshotExpiryPort;
  readonly #timer: WorkshopPreviewWorkerTimer;
  #expiryTimer: unknown = null;

  constructor(port: WorkshopPreviewSnapshotExpiryPort) {
    this.#port = port;
    this.#timer = port.timer ?? defaultTimer;
  }

  expireIfNecessary(emit: boolean): void {
    if (this.hasExpired()) this.commit(emit);
  }

  hasExpired(): boolean {
    const expiresAt = this.#port.expiresAt();
    return expiresAt !== null
      && this.#port.now() >= Date.parse(expiresAt);
  }

  commit(emit: boolean): void {
    if (this.#port.expiresAt() === null || this.#port.isReadOnly()) return;
    this.#port.enterReadOnly();
    this.clear();
    if (emit) this.#port.announce();
  }

  schedule(): void {
    this.clear();
    const expiresAt = this.#port.expiresAt();
    if (
      expiresAt === null
      || this.#port.isReadOnly()
      || this.#port.isDisposed()
    ) return;
    const remaining = Date.parse(expiresAt) - this.#port.now();
    if (remaining <= 0) {
      this.expireIfNecessary(true);
      return;
    }
    this.#expiryTimer = this.#timer.set(() => {
      this.#expiryTimer = null;
      if (remaining > MAX_TIMER_DELAY) {
        this.schedule();
      } else {
        this.expireIfNecessary(true);
        if (!this.#port.isReadOnly()) this.schedule();
      }
    }, Math.min(remaining, MAX_TIMER_DELAY));
  }

  clear(): void {
    if (this.#expiryTimer === null) return;
    this.#timer.clear(this.#expiryTimer);
    this.#expiryTimer = null;
  }
}
