import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import LoreEmbedPage, { generateStaticParams } from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

vi.mock('@/modules/catalog/modal/lore/LoreModalShell', () => ({
  LoreModalShell: ({ entry, surface }: { entry: { title: string }; surface: string }) => (
    <div data-testid="lore-modal" data-surface={surface}>
      {entry.title}
    </div>
  ),
}));

vi.mock('@daoyuan/catalog/embed/ui/modal-bridge', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/catalog/embed/ui/modal-bridge')>(),
  EmbedModalBridge: ({ children, canonicalPath }: { children: ReactNode; canonicalPath: string }) => (
    <div data-testid="embed-bridge" data-canonical-path={canonicalPath}>
      {children}
    </div>
  ),
  postEmbedClose: vi.fn(),
}));

describe('LoreEmbedPage', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  it('generates static params from lore entry params', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({
      version: 'v51',
      category: '境界体系',
      entry: '10-境界',
    });
  });

  it('renders the lore modal inside the embed bridge', async () => {
    const ui = await LoreEmbedPage({
      params: Promise.resolve({
        version: 'v51',
        category: encodeURIComponent('境界体系'),
        entry: '10-%E5%A2%83%E7%95%8C',
      }),
    });

    render(ui);

    expect(screen.getByTestId('embed-bridge')).toHaveAttribute(
      'data-canonical-path',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    );
    expect(screen.getByTestId('lore-modal')).toHaveAttribute('data-surface', 'embed');
  });
});
