import { render, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { preloadMarkdownRenderer } from '@daoyuan/term-popover/markdown/preload';
import type { ReactNode } from 'react';
import { SearchHighlightProvider } from '@/shared/search/SearchHighlight';
import { RenderedMarkdownSection } from '@/tooling/testing/rendered-entries';

function TestSharedHighlight({
  children,
}: {
  children: ReactNode;
  withCommentButton: boolean;
}) {
  return <mark title="Shared fragment">{children}</mark>;
}

const baseProps = {
  sourceKind: 'builtin' as const,
  excludeNames: [],
};

describe('MarkdownSection search highlights', () => {
  // A search has the renderer ready before a body opens over it.
  beforeAll(() => preloadMarkdownRenderer());

  it('highlights literal query matches without replacing generated term links', () => {
    render(
      <SearchHighlightProvider query="林若悠 灵石">
        <RenderedMarkdownSection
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
    expect(within(characterLink).getByRole('mark')).toHaveTextContent('林若悠');
    expect(screen.getAllByRole('mark').map((node) => node.textContent))
      .toEqual(['林若悠', '灵石']);
  });

  it('keeps a partially matched indexed term as one highlighted link', () => {
    render(
      <SearchHighlightProvider query="合欢 灵石">
        <RenderedMarkdownSection
          {...baseProps}
          value="合欢宗持有灵石。"
          loreLinks={[{
            terms: ['合欢宗'],
            href: '/v52/lore/sects/hehuan',
          }]}
        />
      </SearchHighlightProvider>,
    );

    const loreLink = screen.getByRole('link', { name: '合欢宗' });
    expect(within(loreLink).getByRole('mark')).toHaveTextContent('合欢');
    expect(screen.getAllByRole('mark').map((node) => node.textContent))
      .toEqual(['合欢', '灵石']);
  });

  it('keeps share highlights authoritative while highlighting other query matches', () => {
    render(
      <SearchHighlightProvider query="玉灵宫 灵石">
        <RenderedMarkdownSection
          {...baseProps}
          value="身份：玉灵宫圣女，持有灵石。"
          sharedFragment="身份：玉灵宫圣女"
          SharedFragmentHighlightComponent={TestSharedHighlight}
        />
      </SearchHighlightProvider>,
    );

    expect(screen.getByTitle('Shared fragment')).toHaveTextContent('身份：玉灵宫圣女');
    expect(screen.getAllByRole('mark').map((node) => node.textContent))
      .toEqual(['身份：玉灵宫圣女', '灵石']);
  });
});
