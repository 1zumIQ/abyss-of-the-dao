import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import { PORTRAIT_STORAGE_KEY } from '@/features/preferences/preferences';
import { RenderedCharacterPage } from '@/tooling/testing/rendered-entries';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';

const push = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ useRouter: () => ({ push }) });
});


function portrait(url: string) {
  return {
    url,
    width: 900,
    height: 1200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: `${url}.jpg`,
      width: 450,
      height: 600,
    },
  };
}

const malePortrait = portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/han-male.webp');
const femalePortrait = portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/han-female.webp');
const specialPortrait = portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/han-special.webp');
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
  images: [
    { ...malePortrait, theme: 'default', tags: [] },
    { ...femalePortrait, theme: 'female', tags: [] },
    { ...specialPortrait, theme: 'special', tags: [] },
  ],
} satisfies CharacterRecord;

describe('StandaloneCharacterPage', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/');
    window.localStorage.clear();
  });

  async function renderPage() {
    await act(async () => {
      render(
        <UserPreferencesProvider initialVersion="v52">
          <RenderedCharacterPage entry={{ kind: 'builtin', version: 'v52', character: han }} bodyLinks={{ characters: [han], lore: [] }} />
        </UserPreferencesProvider>,
      );
      await Promise.resolve();
    });
  }

  it('does not SSR the default male image for switchable characters', () => {
    const html = renderToString(
      <UserPreferencesProvider initialVersion="v52">
        <RenderedCharacterPage entry={{ kind: 'builtin', version: 'v52', character: han }} bodyLinks={{ characters: [han], lore: [] }} />
      </UserPreferencesProvider>,
    );

    expect(html).not.toContain(malePortrait.url);
  });

  it('hydrates portrait=female to the female portrait before rendering a concrete image', async () => {
    window.history.replaceState(null, '', '/v52/characters/%E9%9F%A9%E7%AB%8B?portrait=female');

    await renderPage();

    await waitFor(() => {
      expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', femalePortrait.url);
    });
    expect(screen.getByRole('switch', { name: "Use female portrait" })).toHaveAttribute('aria-checked', 'true');
  });

  it('uses the global female portrait default when no portrait query is present', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify('female'));
    window.history.replaceState(null, '', '/v52/characters/%E9%9F%A9%E7%AB%8B');

    await renderPage();

    await waitFor(() => {
      expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', femalePortrait.url);
    });
  });

  it('uses the global special portrait default when no portrait query is present', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify('special'));
    window.history.replaceState(null, '', '/v52/characters/%E9%9F%A9%E7%AB%8B');

    await renderPage();

    await waitFor(() => {
      expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', specialPortrait.url);
    });
    expect(screen.getByRole('switch', { name: "Use female portrait" }))
      .toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: "Use special portrait" }))
      .toHaveAttribute('aria-checked', 'true');
  });

  it('uses special before female when both global preferences are enabled', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify({
      schemaVersion: 3,
      data: { female: true, special: true },
    }));
    window.history.replaceState(null, '', '/v52/characters/%E9%9F%A9%E7%AB%8B');

    await renderPage();

    await waitFor(() => {
      expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', specialPortrait.url);
    });
  });

  it('keeps the hero actions ordered as rank badge, applause, then share', async () => {
    await renderPage();

    await screen.findByRole('img', { name: '韩立' });

    const applause = screen.getByRole('button', { name: 'Applaud 韩立' });
    const stats = screen.getByRole('button', { name: /View 韩立 popularity/ });
    const share = screen.getByRole('button', { name: 'Share' });
    expect(stats.compareDocumentPosition(applause) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
    expect(applause.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
  });

  it('updates body links when the route version and linked characters change', async () => {
    const character = { ...han, rawText: '韩立遇见林若悠。' };
    const navigation = [han, { ...han, name: '林若悠' }];
    const { rerender } = render(
      <UserPreferencesProvider initialVersion="v52">
        <RenderedCharacterPage entry={{ kind: 'builtin', version: 'v52', character: character }} bodyLinks={{ characters: navigation, lore: [] }} />
      </UserPreferencesProvider>,
    );
    await act(async () => { await Promise.resolve(); });

    const bodyLink = await screen.findByRole('link', { name: '林若悠' });
    expect(bodyLink).toHaveAttribute('href', '/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    rerender(
      <UserPreferencesProvider initialVersion="v52">
        <RenderedCharacterPage entry={{ kind: 'builtin', version: 'v53', character: character }} bodyLinks={{ characters: navigation, lore: [] }} />
      </UserPreferencesProvider>,
    );
    expect(screen.getByRole('link', { name: '林若悠' }))
      .toHaveAttribute('href', '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    rerender(
      <UserPreferencesProvider initialVersion="v52">
        <RenderedCharacterPage
          entry={{ kind: 'builtin', version: 'v53', character: character }}
          bodyLinks={{ characters: [han, { ...han, name: '林青', aliases: ['林若悠'] }], lore: [] }}
        />
      </UserPreferencesProvider>,
    );
    expect(screen.getByRole('link', { name: '林若悠' }))
      .toHaveAttribute('href', '/v53/characters/%E6%9E%97%E9%9D%92');
  });

  it.each(['', '/zh'])('steps to the next character in place, under "%s"', async (prefix) => {
    push.mockReset();
    window.history.replaceState(null, '', `${prefix}/v52/characters/%E9%9F%A9%E7%AB%8B`);
    render(
      <LocaleProvider initialLocale={prefix ? 'zh' : 'en'} localeAddress="">
        <UserPreferencesProvider initialVersion="v52">
          <RenderedCharacterPage
            entry={{ kind: 'builtin', version: 'v52', character: han }}
            bodyLinks={{ characters: [han], lore: [] }}
            neighbours={{ previous: null, next: { name: '林若悠', path: '/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0' } }}
          />
        </UserPreferencesProvider>
      </LocaleProvider>,
    );
    await act(async () => { await Promise.resolve(); });

    fireEvent.click(screen.getByRole('link', { name: /林若悠/u }));
    expect(push).toHaveBeenCalledWith(`${prefix}/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0`);
  });
});
