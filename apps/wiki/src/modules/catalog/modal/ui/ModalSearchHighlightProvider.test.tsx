import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { ModalInteractionProvider } from '@/modules/catalog/modal/client/ModalInteractionProvider';
import { SearchHighlightedText } from '@/shared/ui/SearchHighlight';
import { ModalSearchHighlightProvider } from './ModalSearchHighlightProvider';

function renderHighlight({
  backgroundSearch,
  text,
}: {
  backgroundSearch?: string;
  text: string;
}) {
  return render(
    <ModalInteractionProvider initialState={{ backgroundSearch }}>
      <ModalSearchHighlightProvider>
        <p><SearchHighlightedText text={text} /></p>
      </ModalSearchHighlightProvider>
    </ModalInteractionProvider>,
  );
}

describe('ModalSearchHighlightProvider', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/v53/characters/test');
  });

  it('recovers the search query from canonical modal background state', () => {
    const { container } = renderHighlight({
      backgroundSearch: '?q=%E7%81%B5%E7%9F%B3&gender=%E5%A5%B3',
      text: '随身携带灵石',
    });

    expect(container.querySelector('.c-search-highlight')).toHaveTextContent('灵石');
    expect(window.location.search).toBe('');
  });

  it('keeps an explicit detail query authoritative over background state', () => {
    window.history.replaceState(null, '', '/v53/characters/test?q=%E4%B8%B9%E8%8D%AF');

    const { container } = renderHighlight({
      backgroundSearch: '?q=%E7%81%B5%E7%9F%B3',
      text: '灵石可以购买丹药',
    });

    expect(Array.from(container.querySelectorAll('.c-search-highlight')).map((node) => node.textContent))
      .toEqual(['丹药']);
  });
});
