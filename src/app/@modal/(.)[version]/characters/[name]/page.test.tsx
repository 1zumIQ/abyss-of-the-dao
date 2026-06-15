import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { UserPreferencesProvider } from '../../../../../components/UserPreferencesProvider';
import ModalCharacterPage from './page';

const mockResolveShareLandingFromSearchParams = jest.fn();

const redirectMock = jest.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
});

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: jest.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

jest.mock('../../../../../server/share-resolution', () => {
  const actual = jest.requireActual('../../../../../server/share-resolution');
  return {
    ...actual,
    resolveShareLandingFromSearchParams: (...args: unknown[]) => mockResolveShareLandingFromSearchParams(...args),
  };
});

describe('intercepted character modal route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
    mockResolveShareLandingFromSearchParams.mockClear();
    mockResolveShareLandingFromSearchParams.mockImplementation(async (options) => {
      const actual = jest.requireActual('../../../../../server/share-resolution');
      return actual.resolveShareLandingFromSearchParams({
        ...(options as Record<string, unknown>),
        store: {
          create: jest.fn(),
          get: jest.fn(async () => null),
        },
      });
    });
    window.localStorage.clear();
  });

  it('renders a route-level modal for a canonical character', async () => {
    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          {await ModalCharacterPage({
            params: Promise.resolve({ version: 'v51', name: '林若悠' }),
            searchParams: Promise.resolve({}),
          })}
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
  });

  it('uses the modal version query as the current modal version when the background version is different', async () => {
    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          {await ModalCharacterPage({
            params: Promise.resolve({ version: 'v51', name: '商心慈' }),
            searchParams: Promise.resolve({
              modalVersion: 'v49',
              modalSequenceVersion: 'v51',
            }),
          })}
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(await screen.findByRole('dialog', { name: '商心慈' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: '详情版本' })).toHaveTextContent('4.9');
  });

  it('passes direct share query context into the route modal content', async () => {
    const user = userEvent.setup();

    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          {await ModalCharacterPage({
            params: Promise.resolve({ version: 'v51', name: '林若悠' }),
            searchParams: Promise.resolve({
              rev: '2',
              message: '这段很关键',
              fragment: '身份：玉灵宫圣女',
            }),
          })}
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const highlight = dialog.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('身份：玉灵宫圣女');

    await user.click(within(highlight as HTMLElement).getByRole('button', { name: '查看分享评论' }));
    expect(await screen.findByRole('status')).toHaveTextContent('这段很关键');
  });

  it('resolves short share query context into the route modal content', async () => {
    const user = userEvent.setup();
    mockResolveShareLandingFromSearchParams.mockResolvedValueOnce({
      name: '林若悠',
      version: 'v49',
      rev: 2,
      message: '这段很关键',
      fragment: '能力：空明幻体',
    });

    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          {await ModalCharacterPage({
            params: Promise.resolve({ version: 'v49', name: '林若悠' }),
            searchParams: Promise.resolve({ share: 'frag123xyz' }),
          })}
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(mockResolveShareLandingFromSearchParams).toHaveBeenCalledWith({
      routeName: '林若悠',
      routeVersion: 'v49',
      searchParams: { share: 'frag123xyz' },
    });

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const highlight = dialog.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('能力：空明幻体');

    await user.click(within(highlight as HTMLElement).getByRole('button', { name: '查看分享评论' }));
    expect(await screen.findByRole('status')).toHaveTextContent('这段很关键');
  });

  it('redirects alias modal URLs to canonical character paths', async () => {
    await expect(ModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }),
      searchParams: Promise.resolve({}),
    })).rejects.toThrow('NEXT_REDIRECT:/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it.each([
    [
      { share: 'frag123xyz' },
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz',
    ],
    [
      { fragment: '身份：玉灵宫圣女' },
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?fragment=%E8%BA%AB%E4%BB%BD%EF%BC%9A%E7%8E%89%E7%81%B5%E5%AE%AB%E5%9C%A3%E5%A5%B3',
    ],
  ])('preserves modal share query params when redirecting aliases to canonical paths', async (searchParams, expectedPath) => {
    await expect(ModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }),
      searchParams: Promise.resolve(searchParams),
    })).rejects.toThrow(`NEXT_REDIRECT:${expectedPath}`);
  });

  it('returns not found for invalid versions', async () => {
    await expect(ModalCharacterPage({
      params: Promise.resolve({ version: 'latest', name: '林若悠' }),
      searchParams: Promise.resolve({}),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('renders a missing-in-version modal instead of 404 when the character exists in other versions', async () => {
    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          {await ModalCharacterPage({
            params: Promise.resolve({ version: 'v49', name: '璃宫花火' }),
            searchParams: Promise.resolve({}),
          })}
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(notFoundMock).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog', { name: '璃宫花火' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('4.9 暂无璃宫花火的人物设定');
    expect(screen.getByRole('combobox', { name: '详情版本' })).toHaveTextContent('4.9');
  });
});
