import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { IntentLink } from './IntentLink';
import { IntentPrefetchLink } from './IntentPrefetchLink';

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
    fireEvent.mouseEnter(link);
    fireEvent.touchStart(link);
    fireEvent.focus(link);

    expect(onIntent).toHaveBeenCalledTimes(3);
    expect(onMouseEnter).toHaveBeenCalledTimes(1);
    expect(onTouchStart).toHaveBeenCalledTimes(1);
    expect(onFocus).toHaveBeenCalledTimes(1);
  });

  it('activates automatic prefetch only for the current intent target', () => {
    const { rerender } = render(
      <IntentPrefetchLink href="/first">Target</IntentPrefetchLink>,
    );
    const link = screen.getByRole('link', { name: 'Target' });

    expect(link).toHaveAttribute('data-prefetch', 'false');
    fireEvent.mouseEnter(link);
    expect(link).toHaveAttribute('data-prefetch', 'null');

    rerender(<IntentPrefetchLink href="/second">Target</IntentPrefetchLink>);
    expect(link).toHaveAttribute('data-prefetch', 'false');

    fireEvent.focus(link);
    expect(link).toHaveAttribute('data-prefetch', 'null');
  });
});
