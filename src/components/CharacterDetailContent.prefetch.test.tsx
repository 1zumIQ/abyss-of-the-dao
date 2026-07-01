import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MarkdownSection } from './CharacterDetailContent';
import { StandaloneCharacterPage } from './StandaloneCharacterPage';
import type { CharacterRecord } from '../domain/character';

jest.mock('next/link', () => {
  const React = jest.requireActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
      ...props,
    }, children),
  };
});

describe('MarkdownSection detail route prefetching', () => {
  it('keeps generated character detail links on the default prefetch strategy', () => {
    render(
      <MarkdownSection
        value="相关人物：乔梦玉"
        characterNames={[]}
        excludeNames={[]}
        characterLinks={[
          {
            terms: ['乔梦玉'],
            href: '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89',
          },
        ]}
      />,
    );

    expect(screen.getByRole('link', { name: '乔梦玉' })).not.toHaveAttribute('data-prefetch');
  });
});

const baseCharacter = {
  id: 1,
  name: '林若悠',
  aliases: [],
  enabled: true,
  sourceComment: '林若悠',
  affiliation: '玉灵宫',
  affiliations: ['玉灵宫'],
  gender: '女',
  world: '玄天界',
  realm: '元婴期',
  realmTier: '元婴期',
  rawText: '林若悠',
  image: 'lin.png',
} satisfies CharacterRecord;

describe('StandaloneCharacterPage detail route prefetching', () => {
  it('keeps bottom navigation links on the default prefetch strategy', () => {
    const previousCharacter = { ...baseCharacter, id: 2, name: '乔梦玉', image: 'qiao.png' } satisfies CharacterRecord;
    const nextCharacter = { ...baseCharacter, id: 3, name: '苏明月', image: 'su.png' } satisfies CharacterRecord;

    render(
      <StandaloneCharacterPage
        character={baseCharacter}
        version="v51"
        navigationCharacters={[previousCharacter, baseCharacter, nextCharacter]}
      />,
    );

    const bottomNav = screen.getByRole('navigation', { name: '人物导航' });

    expect(within(bottomNav).getByRole('link', { name: '上一位 乔梦玉' })).not.toHaveAttribute('data-prefetch');
    expect(within(bottomNav).getByRole('link', { name: '下一位 苏明月' })).not.toHaveAttribute('data-prefetch');
  });
});
