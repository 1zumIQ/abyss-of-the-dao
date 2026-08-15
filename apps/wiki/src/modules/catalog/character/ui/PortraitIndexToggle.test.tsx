import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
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
  });

  it('emits the zero-based index of the clicked illustration', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitIndexToggle count={2} activeIndex={0} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: '第 2 张立绘' }));

    expect(onChange).toHaveBeenCalledWith(1);
  });

  it('reports a click tap through onTapIndexChange alongside onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onTapIndexChange = vi.fn();

    render(
      <PortraitIndexToggle
        count={3}
        activeIndex={0}
        onChange={onChange}
        onTapIndexChange={onTapIndexChange}
      />,
    );

    await user.click(screen.getByRole('button', { name: '第 3 张立绘' }));

    expect(onChange).toHaveBeenCalledWith(2);
    expect(onTapIndexChange).toHaveBeenCalledWith(2);
  });

  it('previews fine-pointer hover targets without committing and clears on leave', () => {
    const onChange = vi.fn();
    const onPreviewIndexChange = vi.fn();

    render(
      <PortraitIndexToggle
        count={3}
        activeIndex={0}
        onChange={onChange}
        onPreviewIndexChange={onPreviewIndexChange}
      />,
    );

    const group = screen.getByRole('group', { name: '切换立绘' });
    const [, secondButton, thirdButton] = screen.getAllByRole('button');

    fireEvent.pointerEnter(secondButton, { pointerType: 'touch' });
    expect(onPreviewIndexChange).not.toHaveBeenCalled();

    fireEvent.pointerEnter(secondButton, { pointerType: 'mouse' });
    fireEvent.pointerEnter(thirdButton, { pointerType: 'mouse' });

    expect(onPreviewIndexChange).toHaveBeenNthCalledWith(1, 1);
    expect(onPreviewIndexChange).toHaveBeenNthCalledWith(2, 2);
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.pointerLeave(group, { pointerType: 'mouse' });
    expect(onPreviewIndexChange).toHaveBeenLastCalledWith(null);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('renders nothing when there is only a single portrait', () => {
    const { container } = render(<PortraitIndexToggle count={1} activeIndex={0} onChange={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });

  describe('touch drag', () => {
    let now = 0;

    const flushAnimationFrame = async () => {
      await act(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve());
      }));
    };

    const fireTouch = (
      element: Element,
      type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel',
      {
        clientX = 0,
        clientY = 0,
      }: {
        clientX?: number;
        clientY?: number;
      } = {},
    ) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, {
        touches: type === 'touchend' || type === 'touchcancel' ? [] : [{ clientX, clientY }],
      });
      fireEvent(element, event);
    };

    beforeEach(() => {
      now = 0;
      // jsdom reports zero layout; give the three-segment pill a 132px track (44px pitch).
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        width: 132,
        height: 132,
      } as DOMRect);
      vi.spyOn(performance, 'now').mockImplementation(() => now);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('moves the active illustration when the drag crosses a segment', () => {
      const onChange = vi.fn();
      render(<PortraitIndexToggle count={3} activeIndex={1} onChange={onChange} />);

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', { clientX: 0 });
      fireTouch(group, 'touchmove', { clientX: 12 });
      fireTouch(group, 'touchmove', { clientX: 30 });
      now = 200;
      fireTouch(group, 'touchend');

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith(2);
    });

    it('does not report a drag commit as a tap', () => {
      const onChange = vi.fn();
      const onTapIndexChange = vi.fn();
      render(
        <PortraitIndexToggle
          count={3}
          activeIndex={1}
          onChange={onChange}
          onTapIndexChange={onTapIndexChange}
        />,
      );

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', { clientX: 0 });
      fireTouch(group, 'touchmove', { clientX: 30 });
      now = 200;
      fireTouch(group, 'touchend');

      expect(onChange).toHaveBeenCalledWith(2);
      expect(onTapIndexChange).not.toHaveBeenCalled();
    });

    it('previews the nearest segment while dragging and clears before release commits', async () => {
      const events: string[] = [];
      const onChange = vi.fn((index: number) => events.push(`change:${index}`));
      const onPreviewIndexChange = vi.fn((index: number | null) =>
        events.push(`preview:${index}`),
      );
      render(
        <PortraitIndexToggle
          count={3}
          activeIndex={1}
          onChange={onChange}
          onPreviewIndexChange={onPreviewIndexChange}
        />,
      );

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', { clientX: 0 });
      fireTouch(group, 'touchmove', { clientX: 12 });
      await flushAnimationFrame();
      fireTouch(group, 'touchmove', { clientX: 30 });
      await flushAnimationFrame();

      expect(onPreviewIndexChange).toHaveBeenNthCalledWith(1, 1);
      expect(onPreviewIndexChange).toHaveBeenNthCalledWith(2, 2);
      expect(onChange).not.toHaveBeenCalled();

      now = 200;
      fireTouch(group, 'touchend');

      expect(events).toEqual(['preview:1', 'preview:2', 'preview:null', 'change:2']);
    });

    it('publishes only the latest drag preview in an animation frame', async () => {
      const onPreviewIndexChange = vi.fn();
      render(
        <PortraitIndexToggle
          count={3}
          activeIndex={1}
          onPreviewIndexChange={onPreviewIndexChange}
        />,
      );

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', { clientX: 0 });
      fireTouch(group, 'touchmove', { clientX: 12 });
      fireTouch(group, 'touchmove', { clientX: 30 });

      expect(onPreviewIndexChange).not.toHaveBeenCalled();
      await flushAnimationFrame();
      expect(onPreviewIndexChange).toHaveBeenCalledOnce();
      expect(onPreviewIndexChange).toHaveBeenCalledWith(2);
    });

    it('clears a drag preview on touchcancel without committing', async () => {
      const onChange = vi.fn();
      const onPreviewIndexChange = vi.fn();
      render(
        <PortraitIndexToggle
          count={3}
          activeIndex={1}
          onChange={onChange}
          onPreviewIndexChange={onPreviewIndexChange}
        />,
      );

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', { clientX: 0 });
      fireTouch(group, 'touchmove', { clientX: 30 });
      await flushAnimationFrame();
      fireTouch(group, 'touchcancel');

      expect(onPreviewIndexChange).toHaveBeenNthCalledWith(1, 2);
      expect(onPreviewIndexChange).toHaveBeenLastCalledWith(null);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('snaps back to the active illustration below half a segment', () => {
      const onChange = vi.fn();
      render(<PortraitIndexToggle count={3} activeIndex={1} onChange={onChange} />);

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', { clientX: 0 });
      fireTouch(group, 'touchmove', { clientX: 15 });
      now = 200;
      fireTouch(group, 'touchend');

      expect(onChange).not.toHaveBeenCalled();
    });

    it('previews and commits higher indices from positive vertical movement', async () => {
      const events: string[] = [];
      const onChange = vi.fn((index: number) => events.push(`change:${index}`));
      const onPreviewIndexChange = vi.fn((index: number | null) =>
        events.push(`preview:${index}`),
      );
      render(
        <PortraitIndexToggle
          count={3}
          activeIndex={1}
          vertical
          onChange={onChange}
          onPreviewIndexChange={onPreviewIndexChange}
        />,
      );

      const group = screen.getByRole('group', { name: '切换立绘' });

      fireTouch(group, 'touchstart', { clientX: 100, clientY: 0 });
      fireTouch(group, 'touchmove', { clientX: 100, clientY: 12 });
      await flushAnimationFrame();
      fireTouch(group, 'touchmove', { clientX: 100, clientY: 30 });
      await flushAnimationFrame();

      expect(onChange).not.toHaveBeenCalled();
      expect(onPreviewIndexChange).toHaveBeenNthCalledWith(1, 1);
      expect(onPreviewIndexChange).toHaveBeenNthCalledWith(2, 2);

      now = 200;
      fireTouch(group, 'touchend');

      expect(events).toEqual(['preview:1', 'preview:2', 'preview:null', 'change:2']);
    });

    it('clears a vertical drag preview on touchcancel without committing', async () => {
      const onChange = vi.fn();
      const onPreviewIndexChange = vi.fn();
      render(
        <PortraitIndexToggle
          count={3}
          activeIndex={1}
          vertical
          onChange={onChange}
          onPreviewIndexChange={onPreviewIndexChange}
        />,
      );

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', { clientX: 100, clientY: 0 });
      fireTouch(group, 'touchmove', { clientX: 100, clientY: -30 });
      await flushAnimationFrame();
      fireTouch(group, 'touchcancel');

      expect(onPreviewIndexChange).toHaveBeenNthCalledWith(1, 0);
      expect(onPreviewIndexChange).toHaveBeenLastCalledWith(null);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('ignores cross-axis movement in the vertical variant', () => {
      const onChange = vi.fn();
      const onPreviewIndexChange = vi.fn();
      render(
        <PortraitIndexToggle
          count={7}
          activeIndex={3}
          vertical
          onChange={onChange}
          onPreviewIndexChange={onPreviewIndexChange}
        />,
      );

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireTouch(group, 'touchstart', { clientX: 0, clientY: 100 });
      fireTouch(group, 'touchmove', { clientX: 44, clientY: 100 });
      now = 200;
      fireTouch(group, 'touchend');

      expect(onPreviewIndexChange).not.toHaveBeenCalled();
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
