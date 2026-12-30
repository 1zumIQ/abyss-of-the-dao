import type { Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PageSources } from './PageSources';

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ useRouter: () => ({ prefetch: vi.fn() }) });
});
vi.mock('@/platform/catalog', () => ({ loadPublishedVersionKeys: async () => ['v56', 'v57'] }));

async function show(props: ComponentProps<typeof PageSources> & { locale: Locale }) {
  render(
    <LocaleProvider initialLocale={props.locale} localeAddress="">
      {await PageSources(props)}
    </LocaleProvider>,
  );
}

/** Every link in the markup, by address. */
const hrefs = () => screen.getAllByRole('link', { hidden: true }).map((link) => link.getAttribute('href'));

afterEach(() => vi.unstubAllEnvs());

describe('page sources', () => {
  it('links a builtin entry to its document, its source and the same section of every version, out of sight', async () => {
    await show({ locale: 'zh', page: '/v56/lore/a/1-b', section: 'lore', version: 'v56' });
    expect(hrefs()).toEqual(['/md/v56/lore/a/1-b', '/md/v56', '/zh/v57/lore', '/zh/v56/lore']);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('links a Workshop entry to the Workshop list and home', async () => {
    await show({ locale: 'en', page: '/vws/lore', section: 'lore', version: null });
    expect(hrefs()).toEqual(['/md/vws/lore', '/md/vws', '/v57/lore', '/v56/lore', '/vws/lore', '/vws']);
  });

  it('names no document while agent-friendly publishing is off', async () => {
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');
    await show({ locale: 'en', page: '/vws', section: 'home', version: null });
    expect(hrefs()).toEqual(['/v57', '/v56', '/vws']);
  });
});
