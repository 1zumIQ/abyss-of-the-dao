import { systemTimers, type TimerHandle, type TimerPort } from '@daoyuan/effect-kit/timer-port';

const MAX_TIMER_DELAY = 2_147_483_647;

/** Expiry reads the wall clock itself, so it needs only the port's timers. */
export type WorkshopPreviewExpiryTimers = Pick<TimerPort, 'setTimeout' | 'clearTimeout'>;

/**
 * The session state snapshot expiry reads, and the transition it commits.
 * The runtime owns both; expiry only decides when they happen.
 */
type WorkshopPreviewSnapshotExpiryPort = Readonly<{
  now(): number;
  timers?: WorkshopPreviewExpiryTimers;
  /** The accepted Registry snapshot's expiry, or null before bootstrap. */
  expiresAt(): number | null;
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
  readonly #timers: WorkshopPreviewExpiryTimers;
  #expiryTimer: TimerHandle | null = null;

  constructor(port: WorkshopPreviewSnapshotExpiryPort) {
    this.#port = port;
    this.#timers = port.timers ?? systemTimers;
  }

  expireIfNecessary(): void {
    if (this.hasExpired()) this.commit();
  }

  hasExpired(): boolean {
    const expiresAt = this.#port.expiresAt();
    return expiresAt !== null
      && this.#port.now() >= expiresAt;
  }

  commit(): void {
    if (this.#port.expiresAt() === null || this.#port.isReadOnly()) return;
    this.#port.enterReadOnly();
    this.clear();
    this.#port.announce();
  }

  schedule(): void {
    this.clear();
    const expiresAt = this.#port.expiresAt();
    if (
      expiresAt === null
      || this.#port.isReadOnly()
      || this.#port.isDisposed()
    ) return;
    const remaining = expiresAt - this.#port.now();
    if (remaining <= 0) {
      this.expireIfNecessary();
      return;
    }
    this.#expiryTimer = this.#timers.setTimeout(() => {
      this.#expiryTimer = null;
      if (remaining > MAX_TIMER_DELAY) {
        this.schedule();
      } else {
        this.expireIfNecessary();
        if (!this.#port.isReadOnly()) this.schedule();
      }
    }, Math.min(remaining, MAX_TIMER_DELAY));
  }

  clear(): void {
    if (this.#expiryTimer === null) return;
    this.#timers.clearTimeout(this.#expiryTimer);
    this.#expiryTimer = null;
  }
}
