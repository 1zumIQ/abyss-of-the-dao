import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PortraitIndexToggle } from './index';

describe('PortraitIndexToggle', () => {
  it('renders one numbered button per portrait and marks the active one', () => {
    render(<PortraitIndexToggle count={3} activeIndex={1} onChange={vi.fn()} />);

    const group = screen.getByRole('group', { name: '切换立绘' });
    expect(group).toHaveTextContent('123');

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(3);
    expect(buttons[0]).toHaveAccessibleName('第 1 张立绘');
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'false');
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[1]).toHaveAttribute('data-active', 'true');
  });

  it('emits the zero-based index of the clicked illustration', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitIndexToggle count={2} activeIndex={0} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: '第 2 张立绘' }));

    expect(onChange).toHaveBeenCalledWith(1);
  });

  it('renders nothing when there is only a single portrait', () => {
    const { container } = render(<PortraitIndexToggle count={1} activeIndex={0} onChange={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });

  describe('touch drag', () => {
    let now = 0;

    const fireTouch = (element: Element, type: 'touchstart' | 'touchmove' | 'touchend', clientX = 0) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { touches: type === 'touchend' ? [] : [{ clientX, clientY: 0 }] });
      fireEvent(element, event);
    };

    beforeEach(() => {
      now = 0;
      // jsdom reports zero layout; give the three-segment pill a 132px track (44px pitch).
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 132 } as DOMRect);
      vi.spyOn(performance, 'now').mockImplementation(() => now);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('moves the active illustration when the drag crosses a segment', () => {
      const onChange = vi.fn();
      render(<PortraitIndexToggle count={3} activeIndex={1} onChange={onChange} />);

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', 0);
      fireTouch(group, 'touchmove', 12);
      fireTouch(group, 'touchmove', 30);
      now = 200;
      fireTouch(group, 'touchend');

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith(2);
    });

    it('snaps back to the active illustration below half a segment', () => {
      const onChange = vi.fn();
      render(<PortraitIndexToggle count={3} activeIndex={1} onChange={onChange} />);

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', 0);
      fireTouch(group, 'touchmove', 15);
      now = 200;
      fireTouch(group, 'touchend');

      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
