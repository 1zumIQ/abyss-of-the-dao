import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoreIndexRouteContent } from './LoreIndexRouteContent';

const getLoreIndexDataMock = vi.hoisted(() => vi.fn());

vi.mock('@/platform/catalog', () => ({
  wikiCatalog: { getLoreIndexData: getLoreIndexDataMock },
  loadCatalogSearchSession: async (version: string) => ({
    sourceVersion: version,
    searchRevision: `sha256:${'a'.repeat(64)}`,
    token: 'a'.repeat(64),
  }),
}));

vi.mock("@/features/lore/LoreCatalogShell", () => ({
  LoreCatalogShell: ({ children }: { children: React.ReactNode }) => (
    <article data-testid="lore-catalog">{children}</article>
  ),
}));

describe('LoreIndexRouteContent', () => {
  beforeEach(() => {
    getLoreIndexDataMock.mockResolvedValue({
      version: 'v52',
      generatedAt: '2026-07-27T00:00:00.000Z',
      entries: [],
      groups: [{
        category: '境界体系',
        count: 0,
        entries: [],
      }],
    });
  });

  it('loads the index inside the route Suspense boundary', async () => {
    render(await LoreIndexRouteContent({ version: 'v52' }));

    expect(getLoreIndexDataMock).toHaveBeenCalledWith('v52');
    expect(screen.getByTestId('lore-catalog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: "Lore" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '境界体系' })).toHaveAttribute(
      'href',
      '/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB',
    );
  });
});
