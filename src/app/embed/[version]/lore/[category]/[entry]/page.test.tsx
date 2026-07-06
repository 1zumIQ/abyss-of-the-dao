import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import LoreEmbedPage, { generateStaticParams } from './page';

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
}));

jest.mock('../../../../../../components/LoreModalShell', () => ({
  LoreModalShell: ({ entry, routeAdapter }: { entry: { title: string }; routeAdapter: unknown }) => (
    <div data-testid="lore-modal" data-has-adapter={routeAdapter ? 'true' : 'false'}>
      {entry.title}
    </div>
  ),
}));

jest.mock('../../../../../../components/EmbedModalBridge', () => ({
  EmbedModalBridge: ({ children, canonicalPath }: { children: ReactNode; canonicalPath: string }) => (
    <div data-testid="embed-bridge" data-canonical-path={canonicalPath}>
      {children}
    </div>
  ),
  postEmbedClose: jest.fn(),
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
    expect(screen.getByTestId('lore-modal')).toHaveAttribute('data-has-adapter', 'true');
  });
});
