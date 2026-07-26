import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoreCatalogContent } from './LoreCatalogContent';

const getLoreIndexDataMock = vi.hoisted(() => vi.fn());
const loreCatalogShellMock = vi.hoisted(() => vi.fn());

vi.mock('@/modules/catalog/lore/query', () => ({
  getLoreIndexData: getLoreIndexDataMock,
}));

vi.mock('./LoreCatalogShell', () => ({
  LoreCatalogShell: (props: {
    children: React.ReactNode;
    generatedAt: string;
    groups: unknown[];
    version: string;
  }) => {
    loreCatalogShellMock(props);
    return <article data-testid="lore-catalog-shell">{props.children}</article>;
  },
}));

describe('LoreCatalogContent', () => {
  beforeEach(() => {
    getLoreIndexDataMock.mockReset();
    loreCatalogShellMock.mockReset();
  });

  it('loads the versioned index inside the Suspense subtree and preserves its revision', async () => {
    const groups = [{
      category: '境界体系',
      count: 0,
      entries: [],
    }];
    getLoreIndexDataMock.mockResolvedValue({
      version: 'v52',
      generatedAt: '2026-07-27T00:00:00.000Z',
      entries: [],
      groups,
    });

    render(await LoreCatalogContent({
      version: 'v52',
      children: <div>Lore content</div>,
    }));

    expect(screen.getByTestId('lore-catalog-shell')).toHaveTextContent('Lore content');
    expect(getLoreIndexDataMock).toHaveBeenCalledWith('v52');
    expect(loreCatalogShellMock).toHaveBeenCalledWith(expect.objectContaining({
      version: 'v52',
      generatedAt: '2026-07-27T00:00:00.000Z',
      groups,
    }));
  });
});
