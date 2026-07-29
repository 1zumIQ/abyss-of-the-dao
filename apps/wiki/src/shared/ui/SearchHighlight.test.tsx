import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  SearchHighlightedText,
  SearchHighlightLocationProvider,
  SearchHighlightProvider,
} from './SearchHighlight';

describe('SearchHighlightedText', () => {
  it('marks every visible query term with the shared catalog highlight style', () => {
    const { container } = render(
      <SearchHighlightProvider query="灵石 丹药">
        <p><SearchHighlightedText text="灵石可以购买丹药与灵石法器" /></p>
      </SearchHighlightProvider>,
    );

    expect(Array.from(container.querySelectorAll('.c-search-highlight')).map((node) => node.textContent))
      .toEqual(['灵石', '丹药', '灵石']);
    expect(container.querySelector('.c-search-highlight')).toHaveClass('c-catalog-highlight');
  });

  it('reads q from the current modal location and reacts to navigation', () => {
    window.history.replaceState(null, '', '/modal/v52/characters/test?q=%E7%81%B5%E7%9F%B3');

    const { container } = render(
      <SearchHighlightLocationProvider>
        <SearchHighlightedText text="随身携带灵石" />
      </SearchHighlightLocationProvider>,
    );

    expect(screen.getByText('灵石')).toHaveClass('c-search-highlight');

    act(() => {
      window.history.replaceState(null, '', '/modal/v52/characters/test');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(container.querySelector('.c-search-highlight')).toBeNull();
  });
});
