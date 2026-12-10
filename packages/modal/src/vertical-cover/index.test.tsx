import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import { useModalVerticalCover } from './index';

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

function renderCover() {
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
    offsetTop: { configurable: true, value: 12 },
    offsetHeight: { configurable: true, value: 120 },
  });
  Object.defineProperty(content, 'clientHeight', { configurable: true, value: 110 });
  return { dialog, content, get cover() { return current; } };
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
  vi.unstubAllGlobals();
});

describe('vertical cover gestures', () => {
  it('requires a new gesture at the top before returning from reading to the cover', async () => {
    const fixture = renderCover();
    act(() => fixture.cover.collapse());
    const readingStart = fixture.content.scrollTop;
    await wait(1_000);

    fixture.content.scrollTop = 240;
    fireEvent.touchStart(fixture.dialog, {
      touches: [{ clientX: 220, clientY: 220 }],
    });
    fireEvent.touchMove(fixture.dialog, {
      touches: [{ clientX: 220, clientY: 420 }],
    });
    expect(fixture.cover.isCollapsed).toBe(true);
    fireEvent.touchEnd(fixture.dialog);

    fireEvent.wheel(fixture.dialog, { deltaY: -80 });
    fixture.content.scrollTop = 180;
    fireEvent.scroll(fixture.content);
    fireEvent.wheel(fixture.dialog, { deltaY: -80 });
    fixture.content.scrollTop = 0;
    fireEvent.scroll(fixture.content);
    fireEvent.wheel(fixture.dialog, { deltaY: -20 });
    expect(fixture.cover.isCollapsed).toBe(true);

    await wait(200);
    fireEvent.wheel(fixture.dialog, { deltaY: 80 });
    fixture.content.scrollTop = 180;
    fireEvent.scroll(fixture.content);
    fireEvent.wheel(fixture.dialog, { deltaY: -80 });
    fixture.content.scrollTop = 0;
    fireEvent.scroll(fixture.content);
    fireEvent.wheel(fixture.dialog, { deltaY: -20 });
    expect(fixture.cover.isCollapsed).toBe(true);

    await wait(200);
    fixture.content.scrollTop = readingStart;
    fireEvent.wheel(fixture.dialog, { deltaY: -20 });
    expect(fixture.cover.isCollapsed).toBe(false);
  });

  it('uses wheel and touch intent when the expanded content cannot scroll', async () => {
    const fixture = renderCover();
    Object.defineProperty(fixture.content, 'scrollTop', {
      configurable: true,
      get: () => 0,
      set() {},
    });

    fireEvent.wheel(fixture.dialog, { deltaY: 10 });
    expect(fixture.cover.isCollapsed).toBe(false);
    fireEvent.wheel(fixture.dialog, { deltaY: 15 });
    expect(fixture.cover.isCollapsed).toBe(true);

    await wait(1_000);
    fireEvent.scroll(fixture.content);
    expect(fixture.cover.isCollapsed).toBe(true);
    fireEvent.wheel(fixture.dialog, { deltaY: -20 });
    expect(fixture.cover.isCollapsed).toBe(false);

    await wait(1_000);
    fireEvent.touchStart(fixture.dialog, {
      touches: [{ clientX: 220, clientY: 260 }],
    });
    fireEvent.touchMove(fixture.dialog, {
      touches: [{ clientX: 220, clientY: 230 }],
    });
    expect(fixture.cover.isCollapsed).toBe(true);
  });
});
