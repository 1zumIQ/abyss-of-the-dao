// @vitest-environment jsdom

import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  IntentLink,
  IntentPrefetchLink,
} from '@daoyuan/ui/intent-prefetch-link';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      'data-prefetch': String(prefetch),
      ...props,
    }, children),
  };
});

describe('IntentLink', () => {
  it('reports mouse, touch, and keyboard intent while preserving link handlers', () => {
    const onIntent = vi.fn();
    const onFocus = vi.fn();
    const onMouseEnter = vi.fn();
    const onTouchStart = vi.fn();
    render(
      <IntentLink
        href="/target"
        onIntent={onIntent}
        onFocus={onFocus}
        onMouseEnter={onMouseEnter}
        onTouchStart={onTouchStart}
      >
        Target
      </IntentLink>,
    );

    const link = screen.getByRole('link', { name: 'Target' });
    fireEvent.focus(link);
    fireEvent.blur(link);
    fireEvent.mouseEnter(link);
    fireEvent.mouseLeave(link);
    fireEvent.touchStart(link);

    expect(onIntent).toHaveBeenCalledTimes(3);
    expect(onMouseEnter).toHaveBeenCalledTimes(1);
    expect(onTouchStart).toHaveBeenCalledTimes(1);
    expect(onFocus).toHaveBeenCalledTimes(1);
  });

  it('activates automatic prefetch only while the current target has intent', () => {
    const onBlur = vi.fn();
    const onMouseLeave = vi.fn();
    const onTouchCancel = vi.fn();
    const onTouchEnd = vi.fn();
    render(
      <IntentPrefetchLink
        href="/first"
        onBlur={onBlur}
        onMouseLeave={onMouseLeave}
        onTouchCancel={onTouchCancel}
        onTouchEnd={onTouchEnd}
      >
        Target
      </IntentPrefetchLink>,
    );
    const link = screen.getByRole('link', { name: 'Target' });

    expect(link).toHaveAttribute('data-prefetch', 'false');
    fireEvent.mouseEnter(link);
    expect(link).toHaveAttribute('data-prefetch', 'null');
    fireEvent.mouseLeave(link);
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(onMouseLeave).toHaveBeenCalledTimes(1);

    fireEvent.focus(link);
    expect(link).toHaveAttribute('data-prefetch', 'null');
    fireEvent.blur(link);
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(onBlur).toHaveBeenCalledTimes(1);

    fireEvent.touchStart(link);
    expect(link).toHaveAttribute('data-prefetch', 'null');
    fireEvent.touchEnd(link);
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(onTouchEnd).toHaveBeenCalledTimes(1);

    fireEvent.touchStart(link);
    fireEvent.touchCancel(link);
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(onTouchCancel).toHaveBeenCalledTimes(1);
  });

  it('ignores compatibility mouse and focus intent after touch', () => {
    render(<IntentPrefetchLink href="/target">Target</IntentPrefetchLink>);
    const link = screen.getByRole('link', { name: 'Target' });

    fireEvent.touchStart(link);
    expect(link).toHaveAttribute('data-prefetch', 'null');
    fireEvent.touchEnd(link);
    expect(link).toHaveAttribute('data-prefetch', 'false');
    fireEvent.mouseEnter(link);
    expect(link).toHaveAttribute('data-prefetch', 'false');
    fireEvent.focus(link);
    expect(link).toHaveAttribute('data-prefetch', 'false');

    fireEvent.blur(link);
    fireEvent.focus(link);
    expect(link).toHaveAttribute('data-prefetch', 'null');
    fireEvent.blur(link);

    fireEvent.touchStart(link);
    fireEvent.touchEnd(link);
    fireEvent.mouseEnter(link);
    expect(link).toHaveAttribute('data-prefetch', 'false');
    fireEvent.mouseLeave(link);
    fireEvent.mouseEnter(link);
    expect(link).toHaveAttribute('data-prefetch', 'null');
  });

  it('keeps focus on a changing link without restoring intent when the old target returns', () => {
    const { rerender } = render(
      <IntentPrefetchLink href="/first">Target</IntentPrefetchLink>,
    );
    const firstLink = screen.getByRole('link', { name: 'Target' });

    act(() => firstLink.focus());
    expect(firstLink).toHaveAttribute('data-prefetch', 'null');

    rerender(<IntentPrefetchLink href="/second">Target</IntentPrefetchLink>);
    expect(firstLink).toHaveFocus();
    expect(firstLink).toHaveAttribute('href', '/second');
    expect(firstLink).toHaveAttribute('data-prefetch', 'false');

    rerender(<IntentPrefetchLink href="/first">Target</IntentPrefetchLink>);
    const restoredLink = screen.getByRole('link', { name: 'Target' });
    expect(restoredLink).toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseEnter(restoredLink);
    expect(restoredLink).toHaveAttribute('data-prefetch', 'null');
  });

  it('opts into full-route prefetch only during intent', () => {
    render(
      <IntentPrefetchLink href="/full" prefetchMode="full">
        Full target
      </IntentPrefetchLink>,
    );

    const link = screen.getByRole('link', { name: 'Full target' });
    expect(link).toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseEnter(link);
    expect(link).toHaveAttribute('data-prefetch', 'true');

    fireEvent.mouseLeave(link);
    expect(link).toHaveAttribute('data-prefetch', 'false');
  });
});
