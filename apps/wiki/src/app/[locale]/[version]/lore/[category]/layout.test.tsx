import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import LoreCategoryLayout from './layout';

const loreCatalogContentMock = vi.hoisted(() => vi.fn());
const loreCatalogContentState = vi.hoisted(() => ({
  suspended: false,
  pending: new Promise<never>(() => {}),
}));

vi.mock('@/app/composition/lore/LoreCatalogContent', () => ({
  LoreCatalogContent: (props: {
    children: React.ReactNode;
    version: string;
  }) => {
    if (loreCatalogContentState.suspended) {
      throw loreCatalogContentState.pending;
    }
    loreCatalogContentMock(props);
    return <article data-testid="lore-catalog">{props.children}</article>;
  },
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}); });

const cacheLife = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ cacheLife }));

describe('lore category layout', () => {
  beforeEach(() => {
    loreCatalogContentState.suspended = false;
    loreCatalogContentMock.mockClear();
    cacheLife.mockClear();
  });

  it('renders the not-found page of a parameter the route rejects instead of throwing', async () => {
    // The route's static params reject both; vinext renders their not-found page through this layout.
    render(await LoreCategoryLayout({
      children: <div>Category not found</div>,
      params: Promise.resolve({ version: 'v52', category: '不存在的分类' }),
    }));
    expect(screen.getByTestId('lore-catalog')).toHaveTextContent('Category not found');

    loreCatalogContentMock.mockClear();
    render(await LoreCategoryLayout({
      children: <div>Version not found</div>,
      params: Promise.resolve({ version: 'v99', category: '境界体系' }),
    }));
    expect(screen.getByText('Version not found')).toBeInTheDocument();
    expect(loreCatalogContentMock).not.toHaveBeenCalled();
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('renders the catalog shell from the category layout boundary', async () => {
    render(await LoreCategoryLayout({
      children: <div>Lore content</div>,
      params: Promise.resolve({ version: 'v52', category: '境界体系' }),
    }));

    expect(screen.getByTestId('lore-catalog')).toHaveTextContent('Lore content');
    expect(loreCatalogContentMock).toHaveBeenCalledWith(expect.objectContaining({
      version: 'v52',
    }));
  });

  it('shows the local catalog fallback while nested lore content suspends', async () => {
    loreCatalogContentState.suspended = true;

    render(await LoreCategoryLayout({
      children: <div>Lore content</div>,
      params: Promise.resolve({ version: 'v52', category: '境界体系' }),
    }));

    expect(screen.getByRole('status')).toHaveTextContent("Loading lore content");
    expect(screen.getByRole('status').closest('[aria-busy="true"]')).toBeNull();
  });
});
