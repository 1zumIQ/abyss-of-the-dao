import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import ModalLorePage from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

// An unregistered version keeps its 404 out of the response cache.
vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

describe('intercepted lore modal route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });


  it('renders a route-level modal for a canonical lore entry', async () => {
    render(
      <ModalInteractionProvider>
        {await ModalLorePage({
          params: Promise.resolve({
            version: 'v51',
            category: '境界体系',
            entry: '10-境界',
          }),
        })}
      </ModalInteractionProvider>,
    );

    expect(await screen.findByRole('dialog', { name: '境界' })).toBeInTheDocument();
    // No entry number; an entry without keywords shows no keyword set.
    expect(screen.queryByText('#10')).not.toBeInTheDocument();
    expect(screen.queryByText('Keywords')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Share" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Favorites" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Previous character" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Next character" })).not.toBeInTheDocument();
  });

  it('returns not found for invalid versions', async () => {
    await expect(ModalLorePage({
      params: Promise.resolve({
        version: 'latest',
        category: '境界体系',
        entry: '10-境界',
      }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
