import type { ApplauseEmbedGestureIntent, ApplauseGestureStart } from './applause-embed-messages';

type Move = Extract<ApplauseEmbedGestureIntent, { kind: 'pointer-move' }>;

export function isApplauseActivationKey(key: string): key is 'Enter' | ' ' {
  return key === 'Enter' || key === ' ';
}

/** A press of the primary button; a touch pointer that has not made contact reports -1. */
export function isPrimaryApplausePointer(button: number | undefined, pointerType: string | undefined): boolean {
  return button === undefined
    || button === 0
    || (pointerType === 'touch' && button === -1);
}

export function exceedsApplausePressSlop(dx: number, dy: number, document: Document): boolean {
  const rootFontSize = parseFloat(document.defaultView?.getComputedStyle(document.documentElement).fontSize ?? '') || 16;
  return Math.hypot(dx, dy) >= rootFontSize * 0.625;
}

/** One unsent press, retained until the other side can actually handle input. */
export class PendingApplauseGesture {
  private readonly startedAt: number;
  private endedAt?: number;
  private cancelled = false;
  private move?: Move;

  /** `now` reads a monotonic clock in milliseconds; the widget passes its own timers' clock. */
  constructor(private readonly start: ApplauseGestureStart, private readonly now: () => number = () => performance.now()) {
    this.startedAt = now() - start.elapsedMs;
  }

  update(intent: ApplauseEmbedGestureIntent, document: Document): 'cancelled' | 'released' | undefined {
    if (this.endedAt !== undefined) return;
    const start = this.start;
    if (start.kind === 'key-start') {
      if (intent.kind !== 'key-end' || intent.key !== start.key) return;
    } else {
      if (!('pointerId' in intent) || intent.pointerId !== start.pointerId) return;
      if (intent.kind === 'pointer-cancel' || (intent.kind === 'pointer-move'
        && exceedsApplausePressSlop(intent.clientX - start.clientX, intent.clientY - start.clientY, document))) {
        this.cancelled = true;
        this.endedAt = this.now();
        return 'cancelled';
      }
      if (intent.kind === 'pointer-move') {
        this.move = intent;
        return;
      }
      if (intent.kind !== 'pointer-end') return;
    }
    this.endedAt = this.now();
    return 'released';
  }

  replay(): ApplauseEmbedGestureIntent[] {
    if (this.cancelled) return [];
    const start = this.start;
    // A released press gets one short action even if the entire hold happened offline.
    const elapsedMs = this.endedAt === undefined ? Math.max(0, this.now() - this.startedAt) : 0;
    const intents: ApplauseEmbedGestureIntent[] = [{ ...start, elapsedMs }];
    if (this.move) intents.push(this.move);
    if (this.endedAt !== undefined) intents.push(start.kind === 'key-start'
      ? { kind: 'key-end', key: start.key }
      : { kind: 'pointer-end', pointerId: start.pointerId });
    return intents;
  }
}
