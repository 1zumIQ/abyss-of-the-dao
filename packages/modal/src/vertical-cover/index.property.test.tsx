import { act, cleanup, fireEvent, render } from '@testing-library/react';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import { useModalVerticalCover } from './index';

/** Fixture geometry: the summary ends at 12 + 120 px; the compact reading starts there. */
const SUMMARY_TOP = 12;
const SUMMARY_HEIGHT = 120;
const READING_START = SUMMARY_TOP + SUMMARY_HEIGHT;
/** The shipped allowances: two pixels of scroll slack, 120 ms between one wheel burst's events, a 15 px pull. */
const BOUNDARY = READING_START + 2;
const WHEEL_BURST_GAP_MS = 120;
const PULL_DISTANCE = 15;
const DIRECTION_SLOP = 10;

const clock = installEffectTestClock();

/**
 * Animation frames the test paints by hand: frames stay on
 * `requestAnimationFrame`, and jsdom paints none a test could wait for.
 */
function installFrames() {
  let queued = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextId++;
    queued.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queued.delete(id); });
  return {
    /** Paints frames until none is waiting, as a browser would while time passes. */
    settle() {
      for (let frame = 0; frame < 60 && queued.size > 0; frame += 1) {
        const due = queued;
        queued = new Map();
        act(() => { for (const callback of due.values()) callback(frame * 16); });
      }
    },
  };
}

let frames: ReturnType<typeof installFrames>;

/** Lets `ms` pass: the cover's timers run, and the browser paints meanwhile. */
async function wait(ms: number): Promise<void> {
  await clock.advance(ms);
  frames.settle();
}

function renderCover(geometry: Readonly<{ clientHeight: number; scrollHeight?: number }>) {
  let current!: ReturnType<typeof useModalVerticalCover>;
  function CoverFixture() {
    const cover = useModalVerticalCover({ enabled: true, resetKey: 'entry' });
    current = cover;
    return (
      <section ref={cover.dialogRef}>
        <div ref={cover.contentRef}>
          <div ref={cover.summaryRef}><h2>Entry summary</h2></div>
          <div ref={cover.bodyRef}>Entry content</div>
        </div>
      </section>
    );
  }
  render(<CoverFixture />, { wrapper: clock.Provider });
  const dialog = current.dialogRef.current!;
  const content = current.contentRef.current!;
  const summary = current.summaryRef.current!;
  Object.defineProperties(summary, {
    offsetTop: { configurable: true, value: SUMMARY_TOP },
    offsetHeight: { configurable: true, value: SUMMARY_HEIGHT },
  });
  Object.defineProperty(content, 'clientHeight', { configurable: true, value: geometry.clientHeight });
  if (geometry.scrollHeight !== undefined) {
    Object.defineProperty(content, 'scrollHeight', { configurable: true, value: geometry.scrollHeight });
  }
  return { dialog, content, get cover() { return current; } };
}

/** Scroll positions cluster on the reading-start boundary, where the fixed bugs lived. */
const scrollTopArb = fc.oneof(
  fc.constantFrom(0, 1, 2, READING_START - 1, READING_START, BOUNDARY, BOUNDARY + 1, 180, 240),
  fc.integer({ min: 0, max: 400 }),
);
/** A native scroll may move the content before an input event arrives. */
const scrolledToArb = fc.option(scrollTopArb, { nil: null, freq: 2 });
const wheelDeltaArb = fc.oneof(
  { arbitrary: fc.constantFrom(-200, -80, -20, -1, 0, 1, 20, 80), weight: 1 },
  { arbitrary: fc.integer({ min: -240, max: -1 }), weight: 2 },
  { arbitrary: fc.integer({ min: 0, max: 240 }), weight: 1 },
);
const idleArb = fc.oneof(
  fc.constantFrom(0, WHEEL_BURST_GAP_MS - 1, WHEEL_BURST_GAP_MS, WHEEL_BURST_GAP_MS + 1, 200),
  fc.integer({ min: 0, max: 300 }),
);

type WheelStep =
  | Readonly<{ kind: 'wheel'; deltaY: number; scrolledTo: number | null }>
  | Readonly<{ kind: 'idle'; ms: number }>;

const wheelStepArb: fc.Arbitrary<WheelStep> = fc.oneof(
  { arbitrary: fc.record({ deltaY: wheelDeltaArb, scrolledTo: scrolledToArb }).map((wheel) => ({ kind: 'wheel' as const, ...wheel })), weight: 4 },
  { arbitrary: idleArb.map((ms) => ({ kind: 'idle' as const, ms })), weight: 1 },
);

type TouchStep =
  | Readonly<{ kind: 'start'; x: number; y: number; scrolledTo: number | null }>
  | Readonly<{ kind: 'move'; x: number; y: number; scrolledTo: number | null }>
  | Readonly<{ kind: 'end' }>;

const coordinateArb = fc.oneof(
  fc.integer({ min: 0, max: 600 }),
  fc.constantFrom(300 - PULL_DISTANCE, 300, 300 + PULL_DISTANCE, 300 + PULL_DISTANCE + 1, 300 + DIRECTION_SLOP),
);
const touchStepArb: fc.Arbitrary<TouchStep> = fc.oneof(
  { arbitrary: fc.record({ x: coordinateArb, y: coordinateArb, scrolledTo: scrolledToArb }).map((point) => ({ kind: 'start' as const, ...point })), weight: 2 },
  { arbitrary: fc.record({ x: coordinateArb, y: coordinateArb, scrolledTo: scrolledToArb }).map((point) => ({ kind: 'move' as const, ...point })), weight: 3 },
  { arbitrary: fc.constant({ kind: 'end' as const }), weight: 1 },
);

function scrollTo(content: HTMLElement, scrollTop: number | null) {
  if (scrollTop === null) return;
  content.scrollTop = scrollTop;
  fireEvent.scroll(content);
}

async function settleCompact(fixture: ReturnType<typeof renderCover>) {
  act(() => fixture.cover.collapse());
  await wait(1_000);
  expect(fixture.cover.isCollapsed).toBe(true);
}

beforeEach(() => {
  frames = installFrames();
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: query.startsWith('(max-width:'),
    addEventListener() {},
    removeEventListener() {},
  })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('vertical cover restore intent', () => {
  it('restores a compact cover exactly on an upward wheel burst that began at the reading start', async () => {
    await fc.assert(
      fc.asyncProperty(scrolledToArb, fc.array(wheelStepArb, { minLength: 1, maxLength: 24 }), async (readingAt, steps) => {
        const fixture = renderCover({ clientHeight: 400 });
        try {
          await settleCompact(fixture);
          scrollTo(fixture.content, readingAt);
          // Independent model of the spec: a burst is a run of same-direction
          // wheel events with less than 120 ms between neighbours.
          let now = 0;
          let burst: { direction: number; origin: number; lastAt: number } | null = null;
          for (const step of steps) {
            let expected = false;
            if (step.kind === 'idle') {
              now += step.ms;
              await wait(step.ms);
            } else {
              scrollTo(fixture.content, step.scrolledTo);
              const scrollTop = fixture.content.scrollTop;
              if (burst !== null && now - burst.lastAt >= WHEEL_BURST_GAP_MS) burst = null;
              if (step.deltaY !== 0) {
                const direction = Math.sign(step.deltaY);
                if (burst === null || burst.direction !== direction) burst = { direction, origin: scrollTop, lastAt: now };
                burst.lastAt = now;
              }
              expected = step.deltaY < 0 && scrollTop <= BOUNDARY && burst !== null && burst.origin <= BOUNDARY;
              fireEvent.wheel(fixture.dialog, { deltaY: step.deltaY });
            }
            expect(fixture.cover.isCollapsed).toBe(!expected);
            if (expected) return;
          }
        } finally {
          cleanup();
        }
      }),
      { numRuns: 250, seed: 20261208 },
    );
  });

  it('restores a compact cover exactly on a vertical pull of more than 15 px that began at the reading start', async () => {
    await fc.assert(
      fc.asyncProperty(scrolledToArb, fc.array(touchStepArb, { minLength: 1, maxLength: 20 }), async (readingAt, steps) => {
        const fixture = renderCover({ clientHeight: 400 });
        try {
          await settleCompact(fixture);
          scrollTo(fixture.content, readingAt);
          let touch: { x: number; y: number; origin: number; direction: 'none' | 'horizontal' | 'vertical' } | null = null;
          for (const step of steps) {
            let expected = false;
            if (step.kind !== 'end') scrollTo(fixture.content, step.scrolledTo);
            if (step.kind === 'start') {
              touch = { x: step.x, y: step.y, origin: fixture.content.scrollTop, direction: 'none' };
              fireEvent.touchStart(fixture.dialog, { touches: [{ clientX: step.x, clientY: step.y }] });
            } else if (step.kind === 'end') {
              touch = null;
              fireEvent.touchEnd(fixture.dialog);
            } else {
              if (touch !== null) {
                const dx = Math.abs(step.x - touch.x);
                const pull = step.y - touch.y;
                if (touch.direction === 'none' && (dx > DIRECTION_SLOP || Math.abs(pull) > DIRECTION_SLOP)) {
                  touch.direction = dx > Math.abs(pull) ? 'horizontal' : 'vertical';
                }
                expected = touch.direction === 'vertical' && touch.origin <= BOUNDARY && pull > PULL_DISTANCE;
              }
              fireEvent.touchMove(fixture.dialog, { cancelable: true, touches: [{ clientX: step.x, clientY: step.y }] });
            }
            expect(fixture.cover.isCollapsed).toBe(!expected);
            if (expected) return;
          }
        } finally {
          cleanup();
        }
      }),
      { numRuns: 250, seed: 20261209 },
    );
  });
});

describe('vertical cover long summary reading', () => {
  /** A 110 px viewport over a 132 px summary leaves 22 px of summary to read. */
  const CLIENT_HEIGHT = 110;
  const SUMMARY_OVERFLOW = READING_START - CLIENT_HEIGHT;

  it('never collapses or passes the summary end within a wheel burst that began inside the summary', async () => {
    const stepArb = fc.oneof(
      fc.integer({ min: 1, max: 60 }).map((deltaY) => ({ kind: 'wheel' as const, deltaY })),
      idleArb.map((ms) => ({ kind: 'idle' as const, ms })),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { minLength: 1, maxLength: 24 }), async (steps) => {
        const fixture = renderCover({ clientHeight: CLIENT_HEIGHT, scrollHeight: 1_000 });
        try {
          let now = 0;
          let burst: { origin: number; lastAt: number } | null = null;
          for (const step of steps) {
            if (step.kind === 'idle') {
              now += step.ms;
              await wait(step.ms);
              continue;
            }
            if (burst !== null && now - burst.lastAt >= WHEEL_BURST_GAP_MS) burst = null;
            burst ??= { origin: fixture.content.scrollTop, lastAt: now };
            burst.lastAt = now;
            fireEvent.wheel(fixture.dialog, { deltaY: step.deltaY, cancelable: true });
            if (fixture.cover.isCollapsed) {
              // Only a fresh burst from the summary's end may reveal the body.
              expect(burst.origin).toBeGreaterThanOrEqual(SUMMARY_OVERFLOW);
              return;
            }
            if (burst.origin < SUMMARY_OVERFLOW) {
              expect(fixture.content.scrollTop).toBeLessThanOrEqual(SUMMARY_OVERFLOW);
            }
          }
        } finally {
          cleanup();
        }
      }),
      { numRuns: 120, seed: 20261210 },
    );
  });
});
