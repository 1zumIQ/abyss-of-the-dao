import { render, screen } from '@testing-library/react';
import RootPage from '../page';
import VersionPage, { dynamicParams, generateStaticParams } from './page';

const redirectMock = jest.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
});

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

type RootPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

const rootPage = RootPage as (props?: RootPageProps) => unknown;

async function expectRootRedirect(props: RootPageProps | undefined, path: string) {
  await expect(Promise.resolve().then(() => rootPage(props))).rejects.toThrow(`NEXT_REDIRECT:${path}`);
  expect(redirectMock).toHaveBeenCalledWith(path);
}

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

  it('redirects the root route to the default concrete version', async () => {
    await expectRootRedirect(undefined, '/v51');
  });

  it('preserves root share query params when redirecting to the default version', async () => {
    await expectRootRedirect(
      { searchParams: Promise.resolve({ share: 'abc123xyz', message: 'A+B' }) },
      '/v51?share=abc123xyz&message=A%2BB',
    );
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
