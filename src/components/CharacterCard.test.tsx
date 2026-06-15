import { fireEvent, render, screen } from '@testing-library/react';
import { CharacterCard } from './CharacterCard';
import type { CharacterRecord } from '../domain/character';

const character = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '林若悠',
  affiliation: '玉灵宫',
  affiliations: ['玉灵宫'],
  gender: '女',
  world: '玄天界',
  realm: '元婴期',
  realmTier: '元婴期',
  rawText: '林若悠',
  image: 'https://cdn.daoyuan.mayuworld.com/characters/v51/images/林若悠.portrait.abcdef.webp',
  imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/v51/images/林若悠.thumb.123456.webp',
} satisfies CharacterRecord;

describe('CharacterCard', () => {
  it('uses imageThumb for gallery previews while preserving the full image on the record', () => {
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={jest.fn()}
        onOpen={jest.fn()}
      />,
    );

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', character.imageThumb);
  });

  it('falls back to the full portrait when the thumbnail fails', () => {
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={jest.fn()}
        onOpen={jest.fn()}
      />,
    );

    fireEvent.error(screen.getByRole('img', { name: '林若悠' }));

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', character.image);
  });
});
