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

  it('answers an unknown category with a 404 kept out of the response cache', async () => {
    await expect(LoreCategoryLayout({
      children: <div>Lore content</div>,
      params: Promise.resolve({ version: 'v52', category: '不存在的分类' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenCalledWith({ stale: 0, revalidate: 0, expire: 0 });
    expect(loreCatalogContentMock).not.toHaveBeenCalled();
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
