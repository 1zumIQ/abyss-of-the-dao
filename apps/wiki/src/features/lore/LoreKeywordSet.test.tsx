import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { fakeWrappingListLayout } from '@/shared/testing/wrapping-list-layout';

import { LoreKeywordSet } from './LoreKeywordSet';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);

// Two rows of five slots: keywords that show, then the +N token.
let restoreLayout: () => void;
beforeAll(() => {
  restoreLayout = fakeWrappingListLayout(5);
});
afterAll(() => restoreLayout());

afterEach(cleanup);

const keys = (count: number) => Array.from({ length: count }, (_, index) => `key${index + 1}`);

/** The keyword items a person can see, without the +N token's item. */
function shownKeywordItems() {
  return within(screen.getByRole('list')).getAllByRole('listitem')
    .filter((item) => within(item).queryByRole('button') === null);
}

const shownKeywords = () => shownKeywordItems().map((item) => item.textContent);

describe.each(['page', 'modal'] as const)('LoreKeywordSet (%s)', (variant) => {
  it('folds what does not fit in two rows behind a +N token that ends the last row', () => {
    render(<LoreKeywordSet keys={keys(12)} title="key1" variant={variant} />);

    // Two rows of five: nine keywords and the token.
    expect(shownKeywords()).toEqual(keys(9));
    const more = screen.getByRole('button', { name: t('showAllKeywords', { count: 12 }), expanded: false });
    expect(more).toHaveTextContent('+3');
  });

  it('opens the folded keywords in place and folds them again', () => {
    render(<LoreKeywordSet keys={keys(12)} title="key1" variant={variant} />);

    fireEvent.click(screen.getByRole('button', { name: t('showAllKeywords', { count: 12 }) }));
    expect(shownKeywords()).toEqual(keys(12));

    fireEvent.click(screen.getByRole('button', { name: t('showFewerKeywords'), expanded: true }));
    expect(shownKeywords()).toEqual(keys(9));
  });

  it('shows every keyword without a token when they fit', () => {
    render(<LoreKeywordSet keys={keys(4)} title="key1" variant={variant} />);
    expect(shownKeywords()).toEqual(keys(4));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('labels the set with its count', () => {
    render(<LoreKeywordSet keys={['北冥雪原', '北冥']} title="北冥雪原" variant={variant} />);
    expect(screen.getByRole('list', { name: t('entryKeywordCount', { count: 2 }) })).toBeInTheDocument();
  });
});

describe('LoreKeywordSet', () => {
  it('marks the entry’s own name for the gold token the stylesheet draws', () => {
    render(<LoreKeywordSet keys={['北冥雪原', '北冥']} title="北冥雪原" />);
    // `is-primary` is the hook the stylesheet reads; the emphasis has no accessible equivalent to query.
    const [entryName, other] = shownKeywordItems();
    expect(entryName).toHaveTextContent('北冥雪原');
    expect(entryName).toHaveClass('is-primary');
    expect(other).not.toHaveClass('is-primary');
  });
});
