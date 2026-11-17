/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConsumerBackLink } from './ConsumerBackLink';

vi.mock('next/link', () => ({
  default: ({ children, href, prefetch: _prefetch, ...props }: Readonly<{
    children: ReactNode;
    href: string;
    prefetch?: boolean | null;
  }>) => <a {...props} href={href}>{children}</a>,
}));

function listSessionEntries(paths: readonly string[], currentIndex: number) {
  const entries = paths.map((path, index) => ({ index, url: new URL(path, window.location.origin).href }));
  Object.defineProperty(window, 'navigation', {
    configurable: true,
    value: { currentEntry: entries[currentIndex], entries: () => entries },
  });
}

function renderLink() {
  render(
    <ConsumerBackLink fallbackHref={'/workshop' as Route}>
      Back to directory
    </ConsumerBackLink>,
  );
  return screen.getByRole('link', { name: "Back to directory" });
}

describe('ConsumerBackLink', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'navigation');
  });

  it('returns to the directory entry past detours, keeping its sort', () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    listSessionEntries([
      '/workshop?sort=latest',
      '/workshop/packages/mod%3Aa',
      '/workshop/publishers/pub-a',
      '/workshop/packages/mod%3Ab',
    ], 3);

    expect(fireEvent.click(renderLink())).toBe(false);
    expect(go).toHaveBeenCalledWith(-3);
  });

  it('navigates to the directory when the session holds no directory entry', () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    listSessionEntries(['/workshop/packages/mod%3Aa', '/workshop/packages/mod%3Ab'], 1);

    const link = renderLink();
    expect(link).toHaveAttribute('href', '/workshop');
    expect(fireEvent.click(link)).toBe(true);
    expect(go).not.toHaveBeenCalled();
  });
});
