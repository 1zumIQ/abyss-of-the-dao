import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePortraitSwitchDrag } from './use-portrait-switch-drag';

/** Two segments 44 px apart; a 15 px drag clears the drag threshold but not half a pitch. */
const PITCH_PX = 44;
const DRAG_PX = 15;

function Switch({ onIndexChange }: Readonly<{ onIndexChange: (index: number) => void }>) {
  const { rootRef } = usePortraitSwitchDrag({
    segmentSelector: 'button',
    count: 2,
    activeIndex: 0,
    onIndexChange,
  });
  return (
    <div ref={(element) => { rootRef.current = element; }} role="group" aria-label="Portrait">
      <button type="button">First</button>
      <button type="button">Second</button>
    </div>
  );
}

/** A touch event at `timeStamp`, the gesture's only clock. */
function touch(
  element: Element,
  type: 'touchstart' | 'touchmove' | 'touchend',
  timeStamp: number,
  clientX = 0,
): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { touches: type === 'touchend' ? [] : [{ clientX, clientY: 0 }] });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  fireEvent(element, event);
}

beforeEach(() => {
  // jsdom lays nothing out: place the segments one pitch apart.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const left = this.textContent === 'Second' ? PITCH_PX : 0;
    return { left, top: 0, width: PITCH_PX, height: PITCH_PX } as DOMRect;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('portrait switch drag', () => {
  it.each([
    ['a fast flick moves one segment', 20, [1]],
    ['a slow drag of the same distance stays put', 400, []],
  ] as const)('%s', (_case, durationMs, changes) => {
    const onIndexChange = vi.fn();
    render(<Switch onIndexChange={onIndexChange} />);
    const group = screen.getByRole('group', { name: 'Portrait' });

    touch(group, 'touchstart', 1_000, 0);
    touch(group, 'touchmove', 1_000 + durationMs / 2, DRAG_PX);
    touch(group, 'touchend', 1_000 + durationMs);

    expect(onIndexChange.mock.calls.map(([index]) => index)).toEqual(changes);
  });
});
