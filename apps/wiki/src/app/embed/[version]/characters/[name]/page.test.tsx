import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import CharacterEmbedPage, { generateStaticParams } from './page';

const redirectMock = vi.hoisted(() => vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
}));

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
}); });

vi.mock('@/modules/catalog/modal/character/CharacterModalShell', () => ({
  CharacterModalShell: ({ character, surface }: { character: { name: string }; surface: string }) => (
    <div data-testid="character-modal" data-surface={surface}>
      {character.name}
    </div>
  ),
  MissingCharacterModalShell: ({ name, surface }: { name: string; surface: string }) => (
    <div data-testid="missing-character-modal" data-surface={surface}>
      {name}
    </div>
  ),
}));

vi.mock('@/modules/catalog/modal/embed/client', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/catalog/modal/embed/client')>(),
  EmbedModalBridge: ({ children, canonicalPath }: { children: ReactNode; canonicalPath: string }) => (
    <div data-testid="embed-bridge" data-canonical-path={canonicalPath}>
      {children}
    </div>
  ),
  postEmbedClose: vi.fn(),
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
    expect(screen.getByTestId('character-modal')).toHaveAttribute('data-surface', 'embed');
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
    expect(screen.getByTestId('missing-character-modal')).toHaveAttribute('data-surface', 'embed');
  });
});
