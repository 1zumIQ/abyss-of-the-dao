import { render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import type { CharacterRecord } from '../domain/character';
import { PORTRAIT_STORAGE_KEY } from '../domain/preferences';
import { StandaloneCharacterPage } from './StandaloneCharacterPage';
import { UserPreferencesProvider } from './UserPreferencesProvider';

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
    window.localStorage.clear();
  });

  function renderPage() {
    return render(
      <UserPreferencesProvider initialVersion="v52">
        <StandaloneCharacterPage character={han} version="v52" navigationCharacters={[han]} />
      </UserPreferencesProvider>,
    );
  }

  it('does not SSR the default male image for switchable characters', () => {
    const html = renderToString(
      <UserPreferencesProvider initialVersion="v52">
        <StandaloneCharacterPage character={han} version="v52" navigationCharacters={[han]} />
      </UserPreferencesProvider>,
    );

    expect(html).not.toContain('han-male.webp');
    expect(html).not.toContain('han-male-thumb.webp');
  });

  it('hydrates portrait=female to the female portrait before rendering a concrete image', async () => {
    window.history.replaceState(null, '', '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female');

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-female.webp');
    });
    expect(screen.queryByRole('img', { name: '韩立' })).not.toHaveAttribute('src', 'han-male.webp');
    expect(screen.getByRole('button', { name: '显示女版立绘' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('uses the global female portrait default when no portrait query is present', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify('female'));
    window.history.replaceState(null, '', '/v52/characters/%E9%9F%A9%E7%AB%8B');

    renderPage();

    await waitFor(() => {
      expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-female.webp');
    });
    expect(screen.queryByRole('img', { name: '韩立' })).not.toHaveAttribute('src', 'han-male.webp');
  });
});
