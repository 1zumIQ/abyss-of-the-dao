import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import ModalCharacterPage from './page';

const redirectMock = vi.hoisted(() => vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
}));

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

// An unregistered version keeps its 404 out of the response cache.
vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });
vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}));

describe('intercepted character modal route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
    window.localStorage.clear();
  });


  it('renders a route-level modal for a canonical character', async () => {
    const route = await ModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '林若悠' }),
    });

    expect(route).toMatchObject({
      props: {
        version: 'v51',
        data: {
          kind: 'found',
          canonicalName: '林若悠',
          characterAsset: {
            pathname: expect.stringMatching(/^\/_daoyuan\/catalog-modal\/v51\/characters\//u),
          },
          linksAsset: {
            pathname: expect.stringMatching(/^\/_daoyuan\/catalog-modal\/v51\/links\./u),
          },
        },
      },
    });
  });

  it('redirects alias modal URLs to canonical character paths', async () => {
    await expect(ModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }),
    })).rejects.toThrow('NEXT_REDIRECT:/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('returns not found for invalid versions', async () => {
    await expect(ModalCharacterPage({
      params: Promise.resolve({ version: 'latest', name: '林若悠' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('renders a missing-in-version modal instead of 404 when the character exists in other versions', async () => {
    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          <ModalInteractionProvider>
            {await ModalCharacterPage({
              params: Promise.resolve({ version: 'v49', name: '璃宫花火' }),
            })}
          </ModalInteractionProvider>
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(notFoundMock).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog', { name: '璃宫花火' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Detail version" })).toHaveTextContent('4.9');
  });
});
