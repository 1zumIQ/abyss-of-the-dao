import { render, screen } from '@testing-library/react';
import FortunePage, { generateMetadata, generateStaticParams } from './page';
import { FortunePageProvider } from '../../../components/FortunePageProvider';

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
}));

describe('fortune route page', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  it('generates static params for concrete versions', () => {
    expect(generateStaticParams()).toContainEqual({ version: 'v52' });
  });

  it('renders the fortune gallery for a version', async () => {
    const page = await FortunePage({ params: Promise.resolve({ version: 'v52' }) });
    render(<FortunePageProvider>{page}</FortunePageProvider>);

    expect(screen.getByRole('searchbox', { name: '搜索气运' })).toBeInTheDocument();
    expect(screen.getByText('749 / 749')).toBeInTheDocument();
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
