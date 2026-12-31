import { translate } from '@daoyuan/i18n/core';
import { messages as routeCopy } from '@/app/composition/route-messages';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { messages as fortuneCopy } from './_components/messages';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import FortunePage, { generateMetadata } from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));
const getFortuneSummaryDataMock = vi.hoisted(() => vi.fn());

// An async server component, which the client renderer cannot resolve; PageSources.test.tsx covers it.
vi.mock('@/app/composition/PageSources', () => ({ PageSources: () => null }));
vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

vi.mock('@/features/fortune/data', () => ({
  getFortuneSummaryData: getFortuneSummaryDataMock,
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

describe('fortune route page', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    getFortuneSummaryDataMock.mockResolvedValue({
      stats: {
        fortuneCount: 1,
        byCategory: {
          true: 1,
          restricted: 0,
          female: 0,
          neutral: 0,
          male: 0,
          heavy: 0,
          'heavy-female': 0,
          tiandao: 0,
          jiuqi: 0,
        },
      },
      categories: [{ id: 'true', label: '真气运', count: 1 }],
      fortunes: [{
        id: 1,
        category: 'true',
        name: '机缘',
      }],
    });
  });


  it('renders server-provided fortune data on the first render', async () => {
    const page = await FortunePage({ params: Promise.resolve({ locale: 'en', version: 'v52' }) });
    render(
      <MobileShell tabs={[]} title="气运库" linkComponent={TestLink}>
        {page}
      </MobileShell>,
    );

    expect(screen.getByRole('main', { name: "Fortune library" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Search fortunes" })).toBeInTheDocument();
    expect(screen.queryByText("Loading fortunes")).not.toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button', { name: "Open filters and settings" }), { button: 0, ctrlKey: false });
    const filterActions = await screen.findByRole('group', { name: "Filter actions" });
    fireEvent.click(within(filterActions).getByRole('menuitem', { name: "Filters" }));
    expect(await screen.findByText(translate(fortuneCopy, 'en', 'visibleFortuneCountOne', { p0: 1, p1: 1 }))).toBeInTheDocument();
  });

  it('returns not found for invalid versions', async () => {
    await expect(FortunePage({ params: Promise.resolve({ locale: 'en', version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for the fortune gallery', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en', version: 'v52' }) });

    expect(metadata.title).toBe(formatWikiTitle(routeCopy.en.fortuneLibrary, '5.2'));
    expect(metadata.alternates?.canonical).toBe('/v52/fortunes');
    expect(metadata.openGraph?.url).toBe('/v52/fortunes');
  });
});
