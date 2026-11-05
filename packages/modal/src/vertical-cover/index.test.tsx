import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useModalVerticalCover } from './index';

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
  render(<CoverFixture />);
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
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: query.startsWith('(max-width:'),
    addEventListener() {},
    removeEventListener() {},
  })));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('vertical cover gestures', () => {
  it('requires a new gesture at the top before returning from reading to the cover', () => {
    const fixture = renderCover();
    act(() => fixture.cover.collapse());
    const readingStart = fixture.content.scrollTop;
    act(() => { vi.advanceTimersByTime(1_000); });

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

    act(() => { vi.advanceTimersByTime(200); });
    fireEvent.wheel(fixture.dialog, { deltaY: 80 });
    fixture.content.scrollTop = 180;
    fireEvent.scroll(fixture.content);
    fireEvent.wheel(fixture.dialog, { deltaY: -80 });
    fixture.content.scrollTop = 0;
    fireEvent.scroll(fixture.content);
    fireEvent.wheel(fixture.dialog, { deltaY: -20 });
    expect(fixture.cover.isCollapsed).toBe(true);

    act(() => { vi.advanceTimersByTime(200); });
    fixture.content.scrollTop = readingStart;
    fireEvent.wheel(fixture.dialog, { deltaY: -20 });
    expect(fixture.cover.isCollapsed).toBe(false);
  });

  it('uses wheel and touch intent when the expanded content cannot scroll', () => {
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

    act(() => { vi.advanceTimersByTime(1_000); });
    fireEvent.scroll(fixture.content);
    expect(fixture.cover.isCollapsed).toBe(true);
    fireEvent.wheel(fixture.dialog, { deltaY: -20 });
    expect(fixture.cover.isCollapsed).toBe(false);

    act(() => { vi.advanceTimersByTime(1_000); });
    fireEvent.touchStart(fixture.dialog, {
      touches: [{ clientX: 220, clientY: 260 }],
    });
    fireEvent.touchMove(fixture.dialog, {
      touches: [{ clientX: 220, clientY: 230 }],
    });
    expect(fixture.cover.isCollapsed).toBe(true);
  });
});
