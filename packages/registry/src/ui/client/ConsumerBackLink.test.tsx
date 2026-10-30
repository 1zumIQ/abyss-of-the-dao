/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  withSessionHistoryMarker,
} from '@daoyuan/workshop-client/browser/session-history';

import { ConsumerBackLink } from './ConsumerBackLink';

const navigation = vi.hoisted(() => ({
  router: { back: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation.router,
}));

vi.mock('next/link', () => ({
  default: ({ children, href, prefetch: _prefetch, ...props }: Readonly<{
    children: ReactNode;
    href: string;
    prefetch?: boolean | null;
  }>) => <a {...props} href={href}>{children}</a>,
}));

function renderLink() {
  return render(
    <ConsumerBackLink fallbackHref={'/workshop' as Route}>
      Back to directory
    </ConsumerBackLink>,
  );
}

describe('ConsumerBackLink', () => {
  beforeEach(() => {
    navigation.router.back.mockReset();
  });

  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('goes back without reloading when session history exists', () => {
    window.history.replaceState(
      withSessionHistoryMarker(
        window.history.state ?? {},
        { sessionId: 'session-1', position: 2 },
      ),
      '',
      '/workshop/packages/dlc%3Adaoyuan.recovery',
    );
    renderLink();

    const link = screen.getByRole('link', { name: "Back to directory" });
    expect(fireEvent.click(link)).toBe(false);

    expect(navigation.router.back).toHaveBeenCalledOnce();
  });

  it('falls back to a client-side link when no history marker exists', () => {
    renderLink();

    const link = screen.getByRole('link', { name: "Back to directory" });
    expect(link).toHaveAttribute('href', '/workshop');
    expect(fireEvent.click(link)).toBe(true);

    expect(navigation.router.back).not.toHaveBeenCalled();
  });

  it('falls back to a client-side link at the first history position', () => {
    window.history.replaceState(
      withSessionHistoryMarker(
        window.history.state ?? {},
        { sessionId: 'session-1', position: 0 },
      ),
      '',
      '/workshop/packages/dlc%3Adaoyuan.recovery',
    );
    renderLink();

    expect(fireEvent.click(screen.getByRole('link', { name: "Back to directory" })))
      .toBe(true);

    expect(navigation.router.back).not.toHaveBeenCalled();
  });
});
