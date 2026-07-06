import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import CharacterEmbedPage, { generateStaticParams } from './page';

const redirectMock = jest.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
});

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
}));

jest.mock('../../../../../components/CharacterModalShell', () => ({
  CharacterModalShell: ({ character, routeAdapter }: { character: { name: string }; routeAdapter: unknown }) => (
    <div data-testid="character-modal" data-has-adapter={routeAdapter ? 'true' : 'false'}>
      {character.name}
    </div>
  ),
  MissingCharacterModalShell: ({ name, routeAdapter }: { name: string; routeAdapter: unknown }) => (
    <div data-testid="missing-character-modal" data-has-adapter={routeAdapter ? 'true' : 'false'}>
      {name}
    </div>
  ),
}));

jest.mock('../../../../../components/EmbedModalBridge', () => ({
  EmbedModalBridge: ({ children, canonicalPath }: { children: ReactNode; canonicalPath: string }) => (
    <div data-testid="embed-bridge" data-canonical-path={canonicalPath}>
      {children}
    </div>
  ),
  postEmbedClose: jest.fn(),
}));

describe('CharacterEmbedPage', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
  });

  it('generates static params from modal character params', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).toContainEqual({ version: 'v49', name: '璃宫花火' });
  });

  it('renders the character modal inside the embed bridge', async () => {
    const ui = await CharacterEmbedPage({
      params: Promise.resolve({ version: 'v51', name: encodeURIComponent('林若悠') }),
    });

    render(ui);

    expect(screen.getByTestId('embed-bridge')).toHaveAttribute(
      'data-canonical-path',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
    expect(screen.getByTestId('character-modal')).toHaveAttribute('data-has-adapter', 'true');
  });

  it('redirects alias embed URLs to canonical embed paths', async () => {
    await expect(CharacterEmbedPage({
      params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }),
    })).rejects.toThrow('NEXT_REDIRECT:/embed/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('passes the embed route adapter into missing-character modal state', async () => {
    const ui = await CharacterEmbedPage({
      params: Promise.resolve({ version: 'v49', name: '璃宫花火' }),
    });

    render(ui);

    expect(notFoundMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('missing-character-modal')).toHaveAttribute('data-has-adapter', 'true');
  });
});
