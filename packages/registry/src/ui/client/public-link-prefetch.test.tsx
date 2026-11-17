/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import type { Route } from 'next';
import type { MouseEvent, ReactNode } from 'react';
import { translate } from '@daoyuan/i18n/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { registryMessages } from '@daoyuan/registry/messages';

import { ReleaseHistory } from '@daoyuan/registry/ui/ReleaseHistory';

import { ConsumerBackLink } from './ConsumerBackLink';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import { PackageCard } from './PackageCard';

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);

const prefetchPolicy = vi.hoisted(() => new Map<string, boolean | null | undefined>());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ back: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({ href, prefetch, replace, onClick, ...props }: {
    href: string;
    children?: ReactNode;
    prefetch?: boolean | null;
    replace?: boolean;
    onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  }) => {
    prefetchPolicy.set(href, prefetch);
    return (
      <a
        href={href}
        {...props}
        onClick={(event) => {
          onClick?.(event);
          if (event.defaultPrevented) return;
          // Client navigation writes one history entry, or rewrites the current one for replace links.
          event.preventDefault();
          if (replace) window.history.replaceState(null, '', href);
          else window.history.pushState(null, '', href);
        }}
      />
    );
  },
}));

const PUBLISHER_ID = `pub_v1_${'a'.repeat(32)}`;
const PACKAGE_ID = `mod:${PUBLISHER_ID}.snow`;
const PACKAGE_HREF = `/workshop/packages/${encodeURIComponent(PACKAGE_ID)}`;

const item: PublicPackageListItemV1 = {
  packageId: PACKAGE_ID,
  type: 'mod',
  publisher: {
    publisherId: PUBLISHER_ID,
    currentDisplayName: 'Snow Author',
    currentAvatarUrl: null,
  },
  thumbnail: null,
  latestRelease: {
    version: '1.2.0',
    displayName: 'Snow',
    summary: 'A quiet snow package',
    tags: [],
    publishedAt: '2026-07-19T02:00:00.000Z',
  },
};

function expectIntentOnlyPrefetch(name: RegExp | string) {
  const link = screen.getByRole('link', { name });
  const href = link.getAttribute('href') ?? '';
  // The link stays out of viewport prefetch until the reader expresses intent.
  expect(prefetchPolicy.get(href)).toBe(false);

  fireEvent.mouseEnter(link);
  expect(prefetchPolicy.get(href)).toBe(true);
}

describe('public Registry link prefetch', () => {
  beforeEach(() => prefetchPolicy.clear());

  it.each([
    ['package', 'Snow', PACKAGE_HREF],
    ['publisher', /Snow Author/u, `/workshop/publishers/${PUBLISHER_ID}`],
  ])('fully prefetches the card\'s %s target only on intent', (_target, name, href) => {
    render(<PackageCard item={item} downloadCount={null} />);

    expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
    expectIntentOnlyPrefetch(name);
  });

  function renderHistory(selectedVersion: string) {
    render(
      <ReleaseHistory
        history={{
          packageId: PACKAGE_ID,
          releases: [
            { version: '1.2.0', displayName: 'Snow', publishedAt: '2026-07-19T02:00:00.000Z', availability: 'available' },
            { version: '1.1.0', displayName: 'Snow', publishedAt: '2026-07-18T02:00:00.000Z', availability: 'available' },
          ],
        }}
        selectedVersion={selectedVersion}
        latestAvailableVersion="1.2.0"
      />,
    );
  }

  it('links the latest release to the package page and fully prefetches it only on intent', () => {
    renderHistory('1.1.0');

    expect(screen.getByRole('link', { name: /v1\.2\.0/u })).toHaveAttribute('href', PACKAGE_HREF);
    expectIntentOnlyPrefetch(/v1\.2\.0/u);
  });

  it('marks the selected release current and fully prefetches it only on intent', () => {
    renderHistory('1.1.0');

    expect(screen.getByRole('link', { name: /v1\.1\.0/u })).toHaveAttribute('aria-current', 'page');
    expectIntentOnlyPrefetch(/v1\.1\.0/u);
  });

  it('switches versions in place so Back leaves the package instead of revisiting versions', () => {
    window.history.replaceState(null, '', PACKAGE_HREF);
    renderHistory('1.2.0');
    const entries = window.history.length;

    fireEvent.click(screen.getByRole('link', { name: /v1\.1\.0/u }));
    expect(window.location.pathname).toBe(`${PACKAGE_HREF}/releases/1.1.0`);
    fireEvent.click(screen.getByRole('link', { name: /v1\.2\.0/u }));

    expect(window.location.pathname).toBe(PACKAGE_HREF);
    expect(window.history.length).toBe(entries);
  });

  it('fully prefetches the back link fallback only on intent', () => {
    render(<ConsumerBackLink fallbackHref={PACKAGE_HREF as Route}>Back to package</ConsumerBackLink>);

    expectIntentOnlyPrefetch(/Back to package/u);
  });

  it('prefetches the missing-content directory link only on intent', () => {
    render(<ConsumerMissingContent />);

    expectIntentOnlyPrefetch(t('back_to_public_directory'));
  });
});
