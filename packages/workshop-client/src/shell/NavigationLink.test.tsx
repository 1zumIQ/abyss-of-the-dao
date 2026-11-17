/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NavigationLink } from './NavigationLink';

const prefetchPolicy = vi.hoisted(() => new Map<string, boolean | null | undefined>());

vi.mock('next/link', () => ({
  default: ({ href, prefetch, ...props }: { href: string; children?: ReactNode; prefetch?: boolean | null }) => {
    prefetchPolicy.set(href, prefetch);
    return <a href={href} {...props} />;
  },
}));

type IntentEvent = 'mouseEnter' | 'mouseLeave' | 'focus' | 'blur' | 'touchStart' | 'touchEnd';

function perform(link: HTMLElement, events: readonly IntentEvent[]): void {
  for (const event of events) fireEvent[event](link);
}

describe('NavigationLink prefetch policy', () => {
  it.each([
    { events: [], prefetch: false },
    { events: ['mouseEnter'], prefetch: true },
    { events: ['focus'], prefetch: true },
    { events: ['mouseEnter', 'mouseLeave'], prefetch: false },
    { events: ['focus', 'blur'], prefetch: false },
    { events: ['touchStart'], prefetch: true },
    { events: ['touchStart', 'touchEnd'], prefetch: false },
    // The compatibility mouse event a tap synthesizes is not new intent.
    { events: ['touchStart', 'touchEnd', 'mouseEnter'], prefetch: false },
  ] as const)('prefetches a public route fully only under intent (after $events)', ({ events, prefetch }) => {
    render(<NavigationLink href="/workshop/configurations">Local configuration</NavigationLink>);

    perform(screen.getByRole('link', { name: 'Local configuration' }), events);

    expect(prefetchPolicy.get('/workshop/configurations')).toBe(prefetch);
  });

  describe.each([
    '/workshop/admin/packages?view=all',
    '/workshop/create',
    '/workshop/dashboard#drafts',
    '/workshop/drafts/draft-1/basic',
    '/workshop/review',
  ])('protected destination %s', (href) => {
    it.each([
      { events: [], prefetch: false },
      { events: ['mouseEnter'], prefetch: null },
      { events: ['mouseEnter', 'mouseLeave'], prefetch: false },
    ] as const)('prefetches only its loading shell under intent (after $events)', ({ events, prefetch }) => {
      render(<NavigationLink href={href}>{href}</NavigationLink>);

      perform(screen.getByRole('link', { name: href }), events);

      expect(prefetchPolicy.get(href)).toBe(prefetch);
    });
  });
});
