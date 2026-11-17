/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopShellTestNavigation } from './__fixtures__/navigation';
import { messages } from './messages';
import { WorkshopShell } from './WorkshopShell';
import { WorkshopBrowserAuthProvider } from './useWorkshopBrowserAuth';

vi.mock('next/navigation', () => ({
  usePathname: () => '/workshop',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({ href, prefetch: _prefetch, onNavigate: _onNavigate, children, ...props }: {
      href: string;
      prefetch?: boolean | null;
      onNavigate?: unknown;
      children?: ReactNode;
    }) => React.createElement('a', { href, ...props }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

function renderShell() {
  render(
    <WorkshopBrowserAuthProvider>
      <WorkshopShell reportingAvailable={false} navigation={workshopShellTestNavigation('/workshop')}>
        <p>Page content</p>
      </WorkshopShell>
    </WorkshopBrowserAuthProvider>,
  );
}

describe('WorkshopShell', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps global navigation in a header banner', () => {
    renderShell();

    // The desktop header and the mobile top bar are both banners; one of them holds Settings.
    const headers = screen.getAllByRole('banner')
      .filter((banner) => within(banner).queryByRole('button', { name: t('workshopheader.settings') }));
    expect(headers).toHaveLength(1);
  });

  it('renders the page in a single main landmark the skip link targets', () => {
    renderShell();

    const main = screen.getByRole('main');
    expect(main).toHaveTextContent('Page content');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('link', { name: t('workshopshell.skipToMainContent') }))
      .toHaveAttribute('href', `#${main.id}`);
    expect(main).toHaveAttribute('tabindex', '-1');
  });

  it('renders no page footer', () => {
    renderShell();

    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
  });

  it('offers the directory sidebar toggle, expanded, on directory routes', () => {
    renderShell();

    expect(screen.getByRole('button', { name: t('workshopheader.toggleDirectorySidebar') }))
      .toHaveAttribute('aria-expanded', 'true');
  });
});
