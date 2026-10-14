/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WorkshopNavigationLink } from './WorkshopNavigationLink';

const prefetchPolicy = vi.hoisted(() => new Map<string, boolean | null | undefined>());

vi.mock('next/link', () => ({
  default: ({ href, prefetch, ...props }: { href: string; children?: ReactNode; prefetch?: boolean | null }) => {
    prefetchPolicy.set(href, prefetch);
    return <a href={href} {...props} />;
  },
}));

describe('WorkshopNavigationLink prefetch policy', () => {
  it('requests full public-route prefetch only while the link has intent', () => {
    render(
      <WorkshopNavigationLink href="/workshop/configurations">
        {"Local configuration"}</WorkshopNavigationLink>,
    );
    const link = screen.getByRole('link', { name: "Local configuration" });
    expect(prefetchPolicy.get('/workshop/configurations')).toBe(false);

    fireEvent.mouseEnter(link);
    fireEvent.focus(link);
    expect(prefetchPolicy.get('/workshop/configurations')).toBe(true);

    fireEvent.blur(link);
    expect(prefetchPolicy.get('/workshop/configurations')).toBe(false);
    fireEvent.touchStart(link);
    expect(prefetchPolicy.get('/workshop/configurations')).toBe(true);
    fireEvent.touchEnd(link);
    fireEvent.mouseEnter(link);
    expect(prefetchPolicy.get('/workshop/configurations')).toBe(false);
  });

  it('keeps protected destinations inert under pointer, keyboard and touch intent', () => {
    const routes = [
      '/workshop/admin/packages?view=all',
      '/workshop/create',
      '/workshop/dashboard#drafts',
      '/workshop/drafts/draft-1/basic',
      '/workshop/review',
    ];
    render(<>{routes.map((href) => (
      <WorkshopNavigationLink key={href} href={href}>
        {href}
      </WorkshopNavigationLink>
    ))}</>);

    for (const link of screen.getAllByRole('link')) {
      fireEvent.mouseEnter(link);
      fireEvent.focus(link);
      fireEvent.touchStart(link);
    }
    expect(routes.every((href) => prefetchPolicy.get(href) === false)).toBe(true);
  });
});
