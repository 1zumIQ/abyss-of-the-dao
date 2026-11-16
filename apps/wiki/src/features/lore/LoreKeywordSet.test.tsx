import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { LoreKeywordSet } from './LoreKeywordSet';

/** Lays the set out five slots to a row: keywords that show, then the +N token. */
const PER_ROW = 5;
const offsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop')!;

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement) {
      const set = this.closest('.c-lore-keys, .c-lore__keys');
      if (!set) return 0;
      const slots = [...set.querySelectorAll('[data-lore-key]:not([hidden]), [data-lore-keys-more]')];
      return Math.floor(slots.indexOf(this) / PER_ROW) * 30;
    },
  });
});

afterAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTop);
});

afterEach(cleanup);

const keys = (count: number) => Array.from({ length: count }, (_, index) => `key${index + 1}`);

function visibleKeys() {
  return within(screen.getByRole('list')).getAllByRole('listitem')
    .filter((item) => item.hasAttribute('data-lore-key') && !item.hidden)
    .map((item) => item.textContent);
}

describe('LoreKeywordSet', () => {
  it('folds what does not fit in two rows behind a +N token that ends the last row', () => {
    render(<LoreKeywordSet keys={keys(12)} title="key1" />);

    // Two rows of five: nine keywords and the token.
    expect(visibleKeys()).toEqual(keys(9));
    const more = screen.getByRole('button', { name: 'Show all 12 keywords' });
    expect(more).toHaveTextContent('+3');
    expect(more).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(more);
    expect(visibleKeys()).toEqual(keys(12));
    expect(screen.getByRole('button', { name: 'Show fewer' })).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(visibleKeys()).toEqual(keys(9));
  });

  it('names the Modal token by what it does next, as its visible text does', () => {
    render(<LoreKeywordSet keys={keys(12)} title="key1" variant="modal" />);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 12 keywords' }));
    expect(screen.getByRole('button', { name: 'Show fewer' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows every keyword without a token when they fit', () => {
    render(<LoreKeywordSet keys={keys(4)} title="key1" />);
    expect(visibleKeys()).toEqual(keys(4));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('leads with the entry name and labels the set with its count', () => {
    render(<LoreKeywordSet keys={['北冥雪原', '北冥']} title="北冥雪原" />);
    expect(screen.getByRole('list', { name: 'Keywords, 2 in all' })).toBeInTheDocument();
    expect(screen.getByText('北冥雪原').closest('li')).toHaveClass('is-primary');
    expect(screen.getByText('北冥').closest('li')).not.toHaveClass('is-primary');
  });
});
