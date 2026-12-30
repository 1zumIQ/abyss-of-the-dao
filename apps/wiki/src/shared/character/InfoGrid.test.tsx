import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import { fakeWrappingListLayout } from '@/shared/testing/wrapping-list-layout';

import { InfoGrid, type InfoGridCharacter } from './InfoGrid';
import { messages } from './messages';

const clock = installEffectTestClock();
const writeClipboardText = vi.hoisted(() => vi.fn());
vi.mock('@daoyuan/ui/clipboard', () => ({ writeClipboardText }));

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);

// Two rows of five slots: aliases that show, then the +N token.
let restoreLayout: () => void;
beforeAll(() => {
  restoreLayout = fakeWrappingListLayout(5);
});
afterAll(() => restoreLayout());

afterEach(() => {
  cleanup();
  writeClipboardText.mockReset();
});

const yaoxi: InfoGridCharacter = {
  aliases: ['瑶汐宫主', '广寒宫之主'],
  world: '玄天界',
  affiliation: '广寒宫',
  realmTier: '大乘期',
  realm: '大乘后期',
  gender: '女',
};

const aliasNames = (count: number) => Array.from({ length: count }, (_, index) => `alias${index + 1}`);

/** The aliases a person can see and copy, in order. */
function shownAliases(names: readonly string[]) {
  return names.filter((alias) => screen.queryByRole('button', { name: t('copyAlias', { p0: alias }) }));
}

/** The value a fact's term labels. */
function definitionOf(term: string) {
  const index = screen.getAllByRole('term').findIndex((item) => item.textContent === term);
  return screen.getAllByRole('definition')[index]!;
}

/**
 * What the polite live regions announce. They carry no role, so no role query
 * reaches them; `aria-live` is the accessibility contract they keep.
 */
function announcements() {
  return [...document.querySelectorAll('[aria-live]')].map((region) => region.textContent).filter(Boolean);
}

describe('InfoGrid', () => {
  it('lists the aliases, then each fact', () => {
    render(<InfoGrid character={yaoxi} />);

    expect(screen.getAllByRole('term').map((term) => term.textContent))
      .toEqual([t('aliases'), t('world'), t('affiliation'), t('realm'), t('gender')]);
    expect(shownAliases(yaoxi.aliases)).toEqual(['瑶汐宫主', '广寒宫之主']);
    expect(definitionOf(t('gender'))).toHaveTextContent('女');
  });

  it('links a filterable fact to its filtered gallery and leaves the rest plain text', () => {
    render(
      <InfoGrid
        character={yaoxi}
        filterHrefs={{ world: '/v55?world=玄天界', affiliation: '/v55?affiliation=广寒宫' }}
      />,
    );

    expect(within(definitionOf(t('world'))).getByRole('link', { name: t('filterGallery', { p0: '玄天界' }) }))
      .toHaveAttribute('href', '/v55?world=玄天界');
    expect(screen.getByRole('link', { name: t('filterGallery', { p0: '广寒宫' }) }))
      .not.toHaveAttribute('target');
    const realm = definitionOf(t('realm'));
    expect(realm).toHaveTextContent('大乘后期');
    expect(within(realm).queryByRole('link')).toBeNull();
    expect(within(realm).queryByRole('button')).toBeNull();
  });

  it('opens a fact’s gallery in a new tab from an embed', () => {
    render(<InfoGrid character={yaoxi} filterHrefs={{ world: '/v55?world=玄天界' }} openLinksInNewTab />);

    expect(screen.getByRole('link', { name: t('filterGallery', { p0: '玄天界' }) }))
      .toHaveAttribute('target', '_blank');
  });

  it('filters the gallery behind it in place and announces it until it clears', async () => {
    const filterInPlace = vi.fn(() => true);
    render(
      <InfoGrid character={yaoxi} filterHrefs={{ world: '/v55?world=玄天界' }} filterInPlace={filterInPlace} />,
      { wrapper: clock.Provider },
    );

    fireEvent.click(screen.getByRole('button', { name: t('filterGallery', { p0: '玄天界' }) }));

    expect(filterInPlace).toHaveBeenCalledWith('/v55?world=玄天界');
    expect(announcements()).toEqual([t('filtered')]);
    await clock.advance(1599);
    expect(announcements()).toEqual([t('filtered')]);
    await clock.advance(1);
    expect(announcements()).toEqual([]);
  });

  it('confirms nothing when the gallery could not be filtered in place', () => {
    render(<InfoGrid character={yaoxi} filterHrefs={{ world: '/v55?world=玄天界' }} filterInPlace={() => false} />);

    fireEvent.click(screen.getByRole('button', { name: t('filterGallery', { p0: '玄天界' }) }));

    expect(announcements()).toEqual([]);
  });

  it.each([
    ['an alias', '广寒宫之主'],
    // 68 code units without a break, within the Wiki's alias limit (WIKI_ENTRY_TEXT_LIMITS.name).
    ['a long alias whole', 'LinXianyiOfTheAzureWood'.repeat(3).slice(0, 68)],
  ])('copies %s and announces it until it clears', async (_, alias) => {
    writeClipboardText.mockResolvedValue({ ok: true, method: 'clipboard-api' });
    render(<InfoGrid character={{ ...yaoxi, aliases: ['瑶汐宫主', alias] }} />, { wrapper: clock.Provider });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t('copyAlias', { p0: alias }) }));
    });

    expect(writeClipboardText).toHaveBeenCalledWith(alias, { operation: 'copy-character-alias' });
    expect(announcements()).toEqual([t('aliasCopied')]);
    await clock.advance(1600);
    expect(announcements()).toEqual([]);
  });

  it('says nothing was copied when the clipboard refuses', async () => {
    writeClipboardText.mockResolvedValue({ ok: false, reason: 'permission-denied' });
    render(<InfoGrid character={yaoxi} />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: t('copyAlias', { p0: '瑶汐宫主' }) }));
    });

    expect(announcements()).toEqual([]);
  });

  it('folds aliases past two rows behind a +N token that ends the last row', () => {
    const aliases = aliasNames(13);
    render(<InfoGrid character={{ ...yaoxi, aliases }} />);

    expect(shownAliases(aliases)).toEqual(aliasNames(9));
    const more = screen.getByRole('button', { name: t('showAllAliases', { p0: 13 }) });
    expect(more).toHaveTextContent('+4');
    expect(more).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(more);
    expect(shownAliases(aliases)).toEqual(aliases);
    fireEvent.click(screen.getByRole('button', { name: t('collapse'), expanded: true }));
    expect(shownAliases(aliases)).toEqual(aliasNames(9));
  });

  it('waits for the browser to report the laid-out width before it folds', () => {
    let report: ResizeObserverCallback | undefined;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { report = callback; }
      observe() {}
      disconnect() {}
    });
    try {
      const aliases = aliasNames(13);
      const layoutRead = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get');
      render(<InfoGrid character={{ ...yaoxi, aliases }} />);
      expect(layoutRead).not.toHaveBeenCalled();
      layoutRead.mockRestore();

      act(() => report!([{ contentRect: { width: 320 } } as ResizeObserverEntry], {} as ResizeObserver));
      expect(shownAliases(aliases)).toEqual(aliasNames(9));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says there is no information for a character without aliases', () => {
    render(<InfoGrid character={{ ...yaoxi, aliases: [] }} />);

    expect(definitionOf(t('aliases'))).toHaveTextContent(t('noInformation'));
    expect(screen.queryByRole('button')).toBeNull();
  });
});
