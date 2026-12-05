import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_VERSION_KEY, PUBLISHED_VERSION_KEYS, VERSION_LABELS } from '@daoyuan/content/versioning';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import type { ReactNode } from 'react';
import ChangelogPage from './page';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { messages } from './_components/messages';

vi.mock('./_components/ChangelogTimeline', () => ({ ChangelogTimeline: () => null }));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/changelog',
}); });

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      as: displayHref,
      prefetch: _prefetch,
      onNavigate: _onNavigate,
      scroll: _scroll,
      children,
      ...props
    }: {
      href: string;
      as?: string;
      prefetch?: boolean | null;
      onNavigate?: unknown;
      scroll?: unknown;
      children?: ReactNode;
    }) => React.createElement('a', {
      href: displayHref ?? href,
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

async function renderChangelogPage() {
  const tree = await ChangelogPage();
  return render(tree);
}

describe('Changelog route chrome', () => {
  it('exposes the section routes and marks the current section', async () => {
    await renderChangelogPage();
    fireEvent.click(screen.getByRole('button', { name: "Switch section: Changelog" }));

    for (const [name, href] of [
      ['Characters', `/${DEFAULT_VERSION_KEY}`], ['Lore', `/${DEFAULT_VERSION_KEY}/lore`],
      ['Fortunes', `/${DEFAULT_VERSION_KEY}/fortunes`], ['Changelog', '/changelog'],
    ]) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
    }

    expect(screen.getByRole('link', { name: 'Changelog' }))
      .toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: "Characters" }))
      .not.toHaveAttribute('aria-current');

    expect(screen.getByRole('link', { name: "Daoyuan Workshop" })).toHaveAttribute(
      'href',
      '/workshop',
    );
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('button', { name: "Switch section: Changelog" }));
    await flushPendingUpdates();
  });

  it('renders the page-owned header, directory and reader shell', async () => {
    await renderChangelogPage();

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByText("Version directory")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: "Version changelog" })).toBeInTheDocument();
    for (const version of PUBLISHED_VERSION_KEYS) {
      expect(screen.getByRole('link', { name: `${VERSION_LABELS[version]} ${messages.en.version}` }))
        .toHaveAttribute('href', `#version-${version}`);
    }
  });

});
