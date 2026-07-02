import { render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import type { CharacterRecord } from '../domain/character';
import { StandaloneCharacterPage } from './StandaloneCharacterPage';

const han = {
  id: 1,
  name: '韩立',
  aliases: [],
  enabled: true,
  sourceComment: '韩立',
  affiliation: '散修',
  gender: '男',
  world: '玄天界',
  realm: '炼气期',
  realmTier: '炼气期',
  rawText: '韩立 散修',
  image: 'han-male.webp',
  imageThumb: 'han-male-thumb.webp',
  portraitVariants: {
    female: {
      image: 'han-female.webp',
      imageThumb: 'han-female-thumb.webp',
    },
  },
} satisfies CharacterRecord;

describe('StandaloneCharacterPage', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('does not SSR the default male image for switchable characters', () => {
    const html = renderToString(
      <StandaloneCharacterPage character={han} version="v52" navigationCharacters={[han]} />,
    );

    expect(html).not.toContain('han-male.webp');
    expect(html).not.toContain('han-male-thumb.webp');
  });

  it('hydrates portrait=female to the female portrait before rendering a concrete image', async () => {
    window.history.replaceState(null, '', '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female');

    render(<StandaloneCharacterPage character={han} version="v52" navigationCharacters={[han]} />);

    await waitFor(() => {
      expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-female.webp');
    });
    expect(screen.queryByRole('img', { name: '韩立' })).not.toHaveAttribute('src', 'han-male.webp');
    expect(screen.getByRole('button', { name: '显示女版立绘' })).toHaveAttribute('aria-pressed', 'true');
  });
});
