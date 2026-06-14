import { render, screen } from '@testing-library/react';
import { UserPreferencesProvider } from '../../../../../components/UserPreferencesProvider';
import ModalCharacterPage from './page';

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
}));

describe('intercepted character modal route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
    window.localStorage.clear();
  });

  it('renders a route-level modal for a canonical character', async () => {
    render(
      <UserPreferencesProvider initialVersion="v51">
        {await ModalCharacterPage({
          params: Promise.resolve({ version: 'v51', name: '林若悠' }),
          searchParams: Promise.resolve({}),
        })}
      </UserPreferencesProvider>,
    );

    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
  });

  it('passes direct share query context into the route modal content', async () => {
    render(
      <UserPreferencesProvider initialVersion="v51">
        {await ModalCharacterPage({
          params: Promise.resolve({ version: 'v51', name: '林若悠' }),
          searchParams: Promise.resolve({
            rev: '2',
            message: '这段很关键',
            fragment: '身份：玉灵宫圣女',
          }),
        })}
      </UserPreferencesProvider>,
    );

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const highlight = dialog.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('身份：玉灵宫圣女');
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
});
