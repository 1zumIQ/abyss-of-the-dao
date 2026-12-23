import { LocaleProvider } from '@daoyuan/i18n/react';
import { render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PageSources } from './PageSources';

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ useRouter: () => ({ prefetch: vi.fn() }) });
});
vi.mock('@/platform/catalog', () => ({ loadPublishedVersionKeys: async () => ['v56', 'v57'] }));

/** Renders the footer with a browser that has not asked about Workshop browsing before. */
async function show(props: ComponentProps<typeof PageSources>) {
  render(
    <LocaleProvider initialLocale={props.locale} localeAddress="">
      <SWRConfig value={{ provider: () => new Map() }}>{await PageSources(props)}</SWRConfig>
    </LocaleProvider>,
  );
}

/** Every link the footer shows, by address. */
const hrefs = () => screen.getAllByRole('link').map((link) => link.getAttribute('href'));

/** The HEAD that says whether the Wiki admits Workshop browsing. */
const stubBrowsing = (status: number) => vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status })));

/** A reader who scrolls to everything on the page. */
function readToTheEnd() {
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private readonly report: IntersectionObserverCallback) {}
    observe(target: Element) {
      this.report([{ target, isIntersecting: true } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
    unobserve() {}
    disconnect() {}
  });
}

beforeEach(readToTheEnd);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('page sources', () => {
  it('links a builtin entry to its document, its source and the same section of every other source', async () => {
    stubBrowsing(204);
    await show({ locale: 'zh', page: '/v56/lore/a/1-b', section: 'lore', version: 'v56' });

    await waitFor(() => expect(hrefs()).toEqual([
      '/md/v56/lore/a/1-b', '/md/v56', '/zh/v57/lore', '/zh/v56/lore', '/zh/vws/lore', '/zh/vws',
    ]));
    expect(screen.getByRole('link', { current: true })).toHaveAttribute('href', '/zh/v56/lore');
  });

  it('keeps the Workshop out of a stored builtin page while browsing is off', async () => {
    stubBrowsing(404);
    await show({ locale: 'en', page: '/v57', section: 'character', version: 'v57' });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(hrefs()).toEqual(['/md/v57', '/v57', '/v56']);
  });

  it('asks about Workshop browsing only once the reader reaches the links', async () => {
    vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
    stubBrowsing(204);
    await show({ locale: 'en', page: '/v57', section: 'character', version: 'v57' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('falls back to the Workshop home from fortunes, which only a version has', async () => {
    stubBrowsing(204);
    await show({ locale: 'en', page: '/v57/fortunes', section: 'fortune', version: 'v57' });
    await waitFor(() => expect(hrefs()).toEqual(['/md/v57/fortunes', '/md/v57', '/v57/fortunes', '/v56/fortunes', '/vws']));
  });

  it('names no document while agent-friendly publishing is off', async () => {
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');
    await show({ locale: 'en', page: '/vws', section: 'home', version: null });
    expect(hrefs()).toEqual(['/v57', '/v56', '/vws']);
    expect(screen.getByRole('link', { current: true })).toHaveAttribute('href', '/vws');
  });
});
