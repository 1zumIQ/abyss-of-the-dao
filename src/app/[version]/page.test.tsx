import { render, screen } from '@testing-library/react';
import RootPage from '../page';
import VersionPage, { dynamicParams, generateStaticParams } from './page';

const redirectMock = jest.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
});

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: jest.fn() }),
}));

describe('version app routes', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
  });

  it('redirects the root route to the default concrete version', () => {
    expect(() => RootPage()).toThrow('NEXT_REDIRECT:/v51');
    expect(redirectMock).toHaveBeenCalledWith('/v51');
  });

  it('generates static params for concrete versions only', () => {
    expect(generateStaticParams()).toEqual([
      { version: 'v49' },
      { version: 'v50' },
      { version: 'v51' },
    ]);
    expect(dynamicParams).toBe(false);
  });

  it('renders a version page from server data', async () => {
    render(await VersionPage({ params: Promise.resolve({ version: 'v51' }) }));

    expect(await screen.findByText('《道渊》人物小全')).toBeInTheDocument();
    expect(screen.getByText('林若悠')).toBeInTheDocument();
  });

  it('returns not found for invalid versions', async () => {
    await expect(VersionPage({ params: Promise.resolve({ version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalled();
  });
});
