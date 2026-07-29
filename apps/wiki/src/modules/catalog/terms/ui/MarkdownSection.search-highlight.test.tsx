import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { SearchHighlightProvider } from '@/shared/ui';
import { MarkdownSection } from './MarkdownSection';

function TestSharedHighlight({
  children,
}: {
  children: ReactNode;
  withCommentButton: boolean;
}) {
  return <mark className="c-shared-fragment-highlight">{children}</mark>;
}

const baseProps = {
  characterNames: [],
  excludeNames: [],
};

describe('MarkdownSection search highlights', () => {
  it('highlights literal query matches without replacing generated term links', () => {
    const { container } = render(
      <SearchHighlightProvider query="林若悠 灵石">
        <MarkdownSection
          {...baseProps}
          value="林若悠持有灵石。"
          characterLinks={[{
            terms: ['林若悠'],
            href: '/v52/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
          }]}
        />
      </SearchHighlightProvider>,
    );

    const characterLink = screen.getByRole('link', { name: '林若悠' });
    expect(characterLink).toHaveClass('c-character-link');
    expect(characterLink.closest('.c-search-highlight')).toHaveTextContent('林若悠');
    expect(Array.from(container.querySelectorAll('.c-search-highlight')).map((node) => node.textContent))
      .toEqual(['林若悠', '灵石']);
  });

  it('keeps share highlights authoritative while highlighting other query matches', () => {
    const { container } = render(
      <SearchHighlightProvider query="玉灵宫 灵石">
        <MarkdownSection
          {...baseProps}
          value="身份：玉灵宫圣女，持有灵石。"
          sharedFragment="身份：玉灵宫圣女"
          SharedFragmentHighlightComponent={TestSharedHighlight}
        />
      </SearchHighlightProvider>,
    );

    expect(container.querySelector('.c-shared-fragment-highlight')).toHaveTextContent('身份：玉灵宫圣女');
    expect(Array.from(container.querySelectorAll('.c-search-highlight')).map((node) => node.textContent))
      .toEqual(['灵石']);
  });
});
