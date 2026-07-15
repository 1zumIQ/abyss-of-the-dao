import { render, screen, waitFor } from '@testing-library/react';
import FortunePage, { generateMetadata, generateStaticParams } from './page';
import { FortunePageProvider } from '../../../components/FortunePageProvider';
import { getFortuneData } from '@/modules/catalog/fortune/query';
import type { FortuneData } from '@/modules/catalog/fortune/domain';

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
}));

describe('fortune route page', () => {
  let initialData: FortuneData;

  beforeAll(async () => {
    initialData = await getFortuneData('v52');
  });

  beforeEach(() => {
    notFoundMock.mockClear();
  });

  it('generates static params for concrete versions', () => {
    expect(generateStaticParams()).toContainEqual({ version: 'v52' });
  });

  it('renders the fortune gallery for a version', async () => {
    const page = await FortunePage({ params: Promise.resolve({ version: 'v52' }) });
    render(<FortunePageProvider version="v52" initialData={initialData}>{page}</FortunePageProvider>);

    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: '搜索气运' })).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText('749 / 749')).toBeInTheDocument();
    });
  });

  it('renders a loading skeleton before data is available', async () => {
    const page = await FortunePage({ params: Promise.resolve({ version: 'v52' }) });
    render(<FortunePageProvider version="v52" initialData={initialData}>{page}</FortunePageProvider>);

    expect(screen.getByText('正在加载气运库…')).toBeInTheDocument();

    // Flush the async data load to avoid dangling state updates.
    await waitFor(() => {
      expect(screen.queryByText('正在加载气运库…')).not.toBeInTheDocument();
    });
  });

  it('returns not found for invalid versions', async () => {
    await expect(FortunePage({ params: Promise.resolve({ version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for the fortune gallery', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v52' }) });

    expect(metadata.title).toBe('气运库 - 5.2 - 《道渊》人物小全');
    expect(metadata.alternates?.canonical).toBe('/v52/fortunes');
    expect(metadata.openGraph?.url).toBe('/v52/fortunes');
  });
});
