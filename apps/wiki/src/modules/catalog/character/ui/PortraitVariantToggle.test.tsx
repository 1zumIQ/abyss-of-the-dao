import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PortraitVariantToggle } from './index';

describe('PortraitVariantToggle', () => {
  it('toggles to the opposite portrait variant from the whole switch control', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitVariantToggle activeVariant="male" onChange={onChange} />);

    const switchControl = screen.getByRole('switch', { name: '使用女版立绘' });
    expect(switchControl).toHaveAttribute('aria-checked', 'false');
    expect(switchControl).toHaveTextContent('♂');
    expect(switchControl).toHaveTextContent('♀');

    await user.click(switchControl);

    expect(onChange).toHaveBeenCalledWith('female');
  });

  it('switches back to the male portrait when the female portrait is active', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitVariantToggle activeVariant="female" onChange={onChange} />);

    const switchControl = screen.getByRole('switch', { name: '使用女版立绘' });
    expect(switchControl).toHaveAttribute('aria-checked', 'true');

    await user.click(switchControl);

    expect(onChange).toHaveBeenCalledWith('male');
  });

  it('toggles between default and special portraits in special mode', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitVariantToggle activeVariant="male" alternateVariant="special" onChange={onChange} />);

    const switchControl = screen.getByRole('switch', { name: '使用特殊立绘' });
    expect(switchControl).toHaveAttribute('aria-checked', 'false');
    expect(switchControl).toHaveTextContent('♀');
    expect(switchControl).toHaveTextContent('♥');

    await user.click(switchControl);

    expect(onChange).toHaveBeenCalledWith('special');
  });

  it('switches back to the default portrait when the special portrait is active', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitVariantToggle activeVariant="special" alternateVariant="special" onChange={onChange} />);

    const switchControl = screen.getByRole('switch', { name: '使用特殊立绘' });
    expect(switchControl).toHaveAttribute('aria-checked', 'true');

    await user.click(switchControl);

    expect(onChange).toHaveBeenCalledWith('male');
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
      // jsdom reports zero layout; give the two-segment pill an 88px track (44px pitch).
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 88 } as DOMRect);
      vi.spyOn(performance, 'now').mockImplementation(() => now);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('switches variant when the drag ends past half a segment', () => {
      const onChange = vi.fn();
      render(<PortraitVariantToggle activeVariant="male" onChange={onChange} />);

      const switchControl = screen.getByRole('switch', { name: '使用女版立绘' });
      fireTouch(switchControl, 'touchstart', 0);
      fireTouch(switchControl, 'touchmove', 12);
      fireTouch(switchControl, 'touchmove', 30);
      now = 200;
      fireTouch(switchControl, 'touchend');

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('female');
    });

    it('follows the finger while dragging and snaps back below half a segment', () => {
      const onChange = vi.fn();
      const { container } = render(<PortraitVariantToggle activeVariant="male" onChange={onChange} />);

      const switchControl = screen.getByRole('switch', { name: '使用女版立绘' });
      const thumb = container.querySelector<HTMLElement>('.c-portrait-switch__thumb');
      expect(thumb).not.toBeNull();

      fireTouch(switchControl, 'touchstart', 0);
      fireTouch(switchControl, 'touchmove', 15);
      expect(thumb!.style.transform).toContain('+ 15px');

      now = 200;
      fireTouch(switchControl, 'touchend');

      expect(onChange).not.toHaveBeenCalled();
      expect(thumb!.style.transform).toContain('+ 0px');
    });

    it('treats movements below the drag threshold as a tap', () => {
      const onChange = vi.fn();
      render(<PortraitVariantToggle activeVariant="male" onChange={onChange} />);

      const switchControl = screen.getByRole('switch', { name: '使用女版立绘' });
      fireTouch(switchControl, 'touchstart', 0);
      fireTouch(switchControl, 'touchmove', 5);
      now = 200;
      fireTouch(switchControl, 'touchend');

      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
