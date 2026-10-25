import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import FortunePage, { generateMetadata } from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));
const getFortuneSummaryDataMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

vi.mock('@daoyuan/catalog-data/server/fortune', () => ({
  getFortuneSummaryData: getFortuneSummaryDataMock,
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

describe('fortune route page', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    getFortuneSummaryDataMock.mockResolvedValue({
      sourceVersion: 'v52',
      generatedAt: '2026-07-27T00:00:00.000Z',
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
        },
      },
      categories: [{ id: 'true', label: '真气运', count: 1 }],
      fortunes: [{
        id: 1,
        category: 'true',
        categoryLabel: '真气运',
        name: '机缘',
      }],
    });
  });


  it('renders server-provided fortune data on the first render', async () => {
    const page = await FortunePage({ params: Promise.resolve({ version: 'v52' }) });
    render(
      <MobileShell tabs={[]} title="气运库" linkComponent={TestLink}>
        {page}
      </MobileShell>,
    );

    expect(screen.getByRole('main', { name: "Fortune library" })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Search fortunes" })).toBeInTheDocument();
    expect(screen.queryByText("Loading fortune content")).not.toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button', { name: "Open filters and settings" }), { button: 0, ctrlKey: false });
    const filterActions = await screen.findByRole('group', { name: "Fortune filter actions" });
    fireEvent.click(within(filterActions).getByRole('menuitem', { name: "Filters" }));
    expect(await screen.findByText("Showing 1 / 1 fortunes")).toBeInTheDocument();
  });

  it('returns not found for invalid versions', async () => {
    await expect(FortunePage({ params: Promise.resolve({ version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for the fortune gallery', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en', version: 'v52' }) });

    expect(metadata.title).toBe('Fortune library - 5.2 - Daoyuan WIKI');
    expect(metadata.alternates?.canonical).toBe('/v52/fortunes');
    expect(metadata.openGraph?.url).toBe('/v52/fortunes');
  });
});
