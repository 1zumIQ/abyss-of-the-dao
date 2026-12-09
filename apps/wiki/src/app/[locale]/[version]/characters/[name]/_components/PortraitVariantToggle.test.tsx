import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PortraitVariantToggle } from './PortraitVariantToggle';

describe('PortraitVariantToggle', () => {
  it('toggles to the opposite portrait variant from the whole switch control', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitVariantToggle activeVariant="male" onChange={onChange} />);

    const switchControl = screen.getByRole('switch', { name: "Use female portrait" });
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

    const switchControl = screen.getByRole('switch', { name: "Use female portrait" });
    expect(switchControl).toHaveAttribute('aria-checked', 'true');

    await user.click(switchControl);

    expect(onChange).toHaveBeenCalledWith('male');
  });

  it('toggles between default and special portraits in special mode', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitVariantToggle activeVariant="male" alternateVariant="special" onChange={onChange} />);

    const switchControl = screen.getByRole('switch', { name: "Use special portrait" });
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

    const switchControl = screen.getByRole('switch', { name: "Use special portrait" });
    expect(switchControl).toHaveAttribute('aria-checked', 'true');

    await user.click(switchControl);

    expect(onChange).toHaveBeenCalledWith('male');
  });

  it('reports a click tap through onTapVariantChange alongside onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onTapVariantChange = vi.fn();

    render(
      <PortraitVariantToggle
        activeVariant="male"
        onChange={onChange}
        onTapVariantChange={onTapVariantChange}
      />,
    );

    await user.click(screen.getByRole('switch', { name: "Use female portrait" }));

    expect(onChange).toHaveBeenCalledWith('female');
    expect(onTapVariantChange).toHaveBeenCalledWith('female');
  });

  it.each([
    {
      label: 'female',
      activeVariant: 'male',
      alternateVariant: undefined,
      accessibleName: 'Use female portrait',
      expectedVariant: 'female',
    },
    {
      label: 'special',
      activeVariant: 'special',
      alternateVariant: 'special',
      accessibleName: 'Use special portrait',
      expectedVariant: 'male',
    },
  ] as const)(
    'previews the $label switch target on mouse hover without committing',
    ({ activeVariant, alternateVariant, accessibleName, expectedVariant }) => {
      const onChange = vi.fn();
      const onPreviewVariantChange = vi.fn();
      render(
        <PortraitVariantToggle
          activeVariant={activeVariant}
          alternateVariant={alternateVariant}
          onChange={onChange}
          onPreviewVariantChange={onPreviewVariantChange}
        />,
      );

      const switchControl = screen.getByRole('switch', { name: accessibleName });
      fireEvent.pointerEnter(switchControl, { pointerType: 'touch' });
      expect(onPreviewVariantChange).not.toHaveBeenCalled();

      fireEvent.pointerEnter(switchControl, { pointerType: 'mouse' });
      expect(onPreviewVariantChange).toHaveBeenCalledWith(expectedVariant);
      expect(onChange).not.toHaveBeenCalled();

      fireEvent.pointerLeave(switchControl, { pointerType: 'mouse' });
      expect(onPreviewVariantChange).toHaveBeenLastCalledWith(null);
      expect(onChange).not.toHaveBeenCalled();
    },
  );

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
      clientX = 0,
    ) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, {
        touches: type === 'touchend' || type === 'touchcancel' ? [] : [{ clientX, clientY: 0 }],
      });
      fireEvent(element, event);
    };

    beforeEach(() => {
      now = 0;
      // jsdom reports zero layout; give the two-segment pill an 88px track (44px pitch).
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 88 } as DOMRect);
      // @daoyuan/modal's usePortraitSwitchDrag times the flick with performance.now(); this spy is its only clock seam.
      vi.spyOn(performance, 'now').mockImplementation(() => now);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('switches variant when the drag ends past half a segment', () => {
      const onChange = vi.fn();
      render(<PortraitVariantToggle activeVariant="male" onChange={onChange} />);

      const switchControl = screen.getByRole('switch', { name: "Use female portrait" });
      fireTouch(switchControl, 'touchstart', 0);
      fireTouch(switchControl, 'touchmove', 12);
      fireTouch(switchControl, 'touchmove', 30);
      now = 200;
      fireTouch(switchControl, 'touchend');

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith('female');
    });

    it('does not report a drag commit as a tap', () => {
      const onChange = vi.fn();
      const onTapVariantChange = vi.fn();
      render(
        <PortraitVariantToggle
          activeVariant="male"
          onChange={onChange}
          onTapVariantChange={onTapVariantChange}
        />,
      );

      const switchControl = screen.getByRole('switch', { name: "Use female portrait" });
      fireTouch(switchControl, 'touchstart', 0);
      fireTouch(switchControl, 'touchmove', 30);
      now = 200;
      fireTouch(switchControl, 'touchend');

      expect(onChange).toHaveBeenCalledWith('female');
      expect(onTapVariantChange).not.toHaveBeenCalled();
    });

    it('previews the nearest variant while dragging and clears before release commits', async () => {
      const events: string[] = [];
      const onChange = vi.fn((variant: string) => events.push(`change:${variant}`));
      const onPreviewVariantChange = vi.fn((variant: string | null) =>
        events.push(`preview:${variant}`),
      );
      render(
        <PortraitVariantToggle
          activeVariant="male"
          onChange={onChange}
          onPreviewVariantChange={onPreviewVariantChange}
        />,
      );

      const switchControl = screen.getByRole('switch', { name: "Use female portrait" });
      fireTouch(switchControl, 'touchstart', 0);
      fireTouch(switchControl, 'touchmove', 12);
      await flushAnimationFrame();
      fireTouch(switchControl, 'touchmove', 30);
      await flushAnimationFrame();

      expect(onPreviewVariantChange).toHaveBeenNthCalledWith(1, 'male');
      expect(onPreviewVariantChange).toHaveBeenNthCalledWith(2, 'female');
      expect(onChange).not.toHaveBeenCalled();

      now = 200;
      fireTouch(switchControl, 'touchend');

      expect(events).toEqual([
        'preview:male',
        'preview:female',
        'preview:null',
        'change:female',
      ]);
    });

    it('clears a special-variant drag preview on touchcancel without committing', async () => {
      const onChange = vi.fn();
      const onPreviewVariantChange = vi.fn();
      render(
        <PortraitVariantToggle
          activeVariant="male"
          alternateVariant="special"
          onChange={onChange}
          onPreviewVariantChange={onPreviewVariantChange}
        />,
      );

      const switchControl = screen.getByRole('switch', { name: "Use special portrait" });
      fireTouch(switchControl, 'touchstart', 0);
      fireTouch(switchControl, 'touchmove', 30);
      await flushAnimationFrame();
      fireTouch(switchControl, 'touchcancel');

      expect(onPreviewVariantChange).toHaveBeenNthCalledWith(1, 'special');
      expect(onPreviewVariantChange).toHaveBeenLastCalledWith(null);
      expect(onChange).not.toHaveBeenCalled();
    });

    it('does not commit a drag that snaps back below half a segment', () => {
      const onChange = vi.fn();
      render(<PortraitVariantToggle activeVariant="male" onChange={onChange} />);

      const switchControl = screen.getByRole('switch', { name: "Use female portrait" });
      fireTouch(switchControl, 'touchstart', 0);
      fireTouch(switchControl, 'touchmove', 15);
      now = 200;
      fireTouch(switchControl, 'touchend');

      expect(onChange).not.toHaveBeenCalled();
    });

    it('treats movements below the drag threshold as a tap', () => {
      const onChange = vi.fn();
      const onPreviewVariantChange = vi.fn();
      render(
        <PortraitVariantToggle
          activeVariant="male"
          onChange={onChange}
          onPreviewVariantChange={onPreviewVariantChange}
        />,
      );

      const switchControl = screen.getByRole('switch', { name: "Use female portrait" });
      fireTouch(switchControl, 'touchstart', 0);
      fireTouch(switchControl, 'touchmove', 5);
      now = 200;
      fireTouch(switchControl, 'touchend');

      expect(onChange).not.toHaveBeenCalled();
      expect(onPreviewVariantChange).not.toHaveBeenCalled();
    });
  });
});
