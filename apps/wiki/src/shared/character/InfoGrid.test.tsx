import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { InfoGrid, type InfoGridCharacter } from './InfoGrid';

const writeClipboardText = vi.hoisted(() => vi.fn());
vi.mock('@daoyuan/ui/clipboard', () => ({ writeClipboardText }));

/** Lays the alias list out five slots to a row: aliases that show, then the +N token. */
const PER_ROW = 5;
const offsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop')!;

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement) {
      const list = this.closest('.c-facts__alias-list');
      if (!list) return 0;
      const slots = [...list.querySelectorAll('[data-fact-alias]:not([hidden]), [data-fact-aliases-more]')];
      return Math.floor(slots.indexOf(this.closest('[data-fact-alias]') ?? this) / PER_ROW) * 30;
    },
  });
});

afterAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTop);
});

afterEach(() => {
  cleanup();
  writeClipboardText.mockReset();
  vi.useRealTimers();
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

function visibleAliases() {
  return [...document.querySelectorAll<HTMLElement>('[data-fact-alias]')]
    .filter((item) => !item.hidden)
    .map((item) => item.querySelector('.c-facts__alias-text')!.textContent);
}

describe('InfoGrid', () => {
  it('lists the aliases, then each fact, and links a fact to its filtered gallery', () => {
    render(
      <InfoGrid
        character={yaoxi}
        filterHrefs={{ world: '/v55?world=玄天界', affiliation: '/v55?affiliation=广寒宫' }}
      />,
    );

    const panel = document.querySelector('dl.c-facts')!;
    expect([...panel.querySelectorAll(':scope > div > dt')].map((label) => label.textContent))
      .toEqual(['Aliases', 'World', 'Faction', 'Realm', 'Gender']);
    expect(visibleAliases()).toEqual(['瑶汐宫主', '广寒宫之主']);
    expect(screen.getByRole('link', { name: 'Filter the gallery by 玄天界' }))
      .toHaveAttribute('href', '/v55?world=玄天界');
    expect(screen.getByRole('link', { name: 'Filter the gallery by 广寒宫' }))
      .not.toHaveAttribute('target');
    // A fact without a filter is plain text.
    expect(within(panel as HTMLElement).getByText('大乘后期').closest('a')).toBeNull();
  });

  it('opens a fact’s gallery in a new tab from an embed', () => {
    render(<InfoGrid character={yaoxi} filterHrefs={{ world: '/v55?world=玄天界' }} openLinksInNewTab />);

    expect(screen.getByRole('link', { name: 'Filter the gallery by 玄天界' }))
      .toHaveAttribute('target', '_blank');
  });

  it('filters the gallery behind it in place and says so in the cell until it clears', () => {
    vi.useFakeTimers();
    const filterInPlace = vi.fn(() => true);
    render(<InfoGrid character={yaoxi} filterHrefs={{ world: '/v55?world=玄天界' }} filterInPlace={filterInPlace} />);

    const world = screen.getByRole('button', { name: 'Filter the gallery by 玄天界' });
    fireEvent.click(world);

    expect(filterInPlace).toHaveBeenCalledWith('/v55?world=玄天界');
    expect(world.closest('.c-facts__cell')).toHaveClass('is-done');
    expect(screen.getByTestId('fact-filter-status')).toHaveTextContent('Filtered');

    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(world.closest('.c-facts__cell')).not.toHaveClass('is-done');
    expect(screen.getByTestId('fact-filter-status')).toBeEmptyDOMElement();
  });

  it('confirms nothing when the gallery could not be filtered in place', () => {
    render(<InfoGrid character={yaoxi} filterHrefs={{ world: '/v55?world=玄天界' }} filterInPlace={() => false} />);

    const world = screen.getByRole('button', { name: 'Filter the gallery by 玄天界' });
    fireEvent.click(world);

    expect(world.closest('.c-facts__cell')).not.toHaveClass('is-done');
  });

  it('copies an alias and says so in place until it clears', async () => {
    vi.useFakeTimers();
    writeClipboardText.mockResolvedValue({ ok: true, method: 'clipboard-api' });
    render(<InfoGrid character={yaoxi} />);

    const alias = screen.getByRole('button', { name: 'Copy alias 广寒宫之主' });
    await act(async () => {
      fireEvent.click(alias);
    });

    expect(writeClipboardText).toHaveBeenCalledWith('广寒宫之主', { operation: 'copy-character-alias' });
    expect(alias).toHaveClass('is-done');
    expect(screen.getByTestId('alias-copy-status')).toHaveTextContent('Copied');

    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(alias).not.toHaveClass('is-done');
    expect(screen.getByTestId('alias-copy-status')).toBeEmptyDOMElement();
  });

  it('says nothing was copied when the clipboard refuses', async () => {
    writeClipboardText.mockResolvedValue({ ok: false, reason: 'permission-denied' });
    render(<InfoGrid character={yaoxi} />);

    const alias = screen.getByRole('button', { name: 'Copy alias 瑶汐宫主' });
    await act(async () => {
      fireEvent.click(alias);
    });

    expect(alias).not.toHaveClass('is-done');
  });

  it('folds aliases past two rows behind a +N token that ends the last row', () => {
    render(<InfoGrid character={{ ...yaoxi, aliases: aliasNames(13) }} />);

    expect(visibleAliases()).toEqual(aliasNames(9));
    const more = screen.getByRole('button', { name: 'Show all 13 aliases' });
    expect(more).toHaveTextContent('+4');

    fireEvent.click(more);
    expect(visibleAliases()).toEqual(aliasNames(13));
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }));
    expect(visibleAliases()).toEqual(aliasNames(9));
  });

  it('says there is no information for a character without aliases', () => {
    render(<InfoGrid character={{ ...yaoxi, aliases: [] }} />);

    expect(screen.getByText('No information')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
