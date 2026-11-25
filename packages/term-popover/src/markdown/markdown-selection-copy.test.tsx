import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarkdownSection } from './MarkdownSection';

function findTextNode(root: ParentNode, text: string): { node: Text; matchOffset: number } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const matchOffset = node.textContent?.indexOf(text) ?? -1;
    if (matchOffset >= 0) return { node: node as Text, matchOffset };
    node = walker.nextNode();
  }
  throw new Error(`Expected text node containing "${text}"`);
}

function selectRange({
  root = document.body,
  startText,
  startOffset,
  endText = startText,
  endOffset,
}: {
  root?: ParentNode;
  startText: string;
  startOffset: number;
  endText?: string;
  endOffset: number;
}) {
  const startMatch = findTextNode(root, startText);
  const endMatch = findTextNode(root, endText);
  const range = document.createRange();
  range.setStart(startMatch.node, startMatch.matchOffset + startOffset);
  range.setEnd(endMatch.node, endMatch.matchOffset + endOffset);

  const selection = window.getSelection();
  if (!selection) throw new Error('Expected selection API');
  selection.removeAllRanges();
  selection.addRange(range);
}

function copyFromMarkdownSection() {
  const clipboard = new Map<string, string>();
  const event = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', {
    value: {
      setData: vi.fn((type: string, value: string) => {
        clipboard.set(type, value);
      }),
    },
  });

  const target = window.getSelection()?.anchorNode?.parentElement;
  if (!target) throw new Error('Expected a selection target');
  target.dispatchEvent(event);

  return { clipboard, event };
}

describe('MarkdownSection source copy', () => {
  afterEach(() => {
    window.getSelection()?.removeAllRanges();
  });

  it('copies selected paragraph text as markdown plain text', () => {
    render(
      <MarkdownSection
        value="第一段普通文本"
        characterNames={[]}
        excludeNames={[]}
      />,
    );

    selectRange({ startText: '第一段普通文本', startOffset: 3, endOffset: 7 });
    const { clipboard, event } = copyFromMarkdownSection();

    expect(event.defaultPrevented).toBe(true);
    expect(clipboard.get('text/plain')).toBe('普通文本');
    expect(clipboard.get('text/markdown')).toBe('普通文本');
  });

  it('preserves inline markdown formatting for partial selections', () => {
    render(
      <MarkdownSection
        value="这是 **重要设定** 和 `灵力`。"
        characterNames={[]}
        excludeNames={[]}
      />,
    );

    selectRange({ startText: '重要设定', startOffset: 0, endOffset: 2 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('**重要**');

    selectRange({ startText: '灵力', startOffset: 0, endOffset: 1 });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('`灵`');
  });

  it('preserves explicit markdown links', () => {
    render(
      <MarkdownSection
        value="查看 [境界](https://example.com)。"
        characterNames={[]}
        excludeNames={[]}
      />,
    );

    selectRange({ startText: '境界', startOffset: 0, endOffset: 2 });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('[境界](https://example.com)');
  });

  it('keeps list markers for partial cross-item selections', () => {
    render(
      <MarkdownSection
        value={'- 第一项内容\n- 第二项内容'}
        characterNames={[]}
        excludeNames={[]}
      />,
    );

    selectRange({
      startText: '第一项内容',
      startOffset: 1,
      endText: '第二项内容',
      endOffset: 2,
    });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('- 一项内容\n- 第二');
  });

  it('preserves blank lines between selected paragraphs', () => {
    render(
      <MarkdownSection
        value={'第一段内容\n\n第二段内容'}
        characterNames={[]}
        excludeNames={[]}
      />,
    );

    selectRange({
      startText: '第一段内容',
      startOffset: 0,
      endText: '第二段内容',
      endOffset: 3,
    });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('第一段内容\n\n第二段');
  });

  it('keeps fenced code blocks for selected code lines', () => {
    render(
      <MarkdownSection
        value={'```ts\nconst a = 1;\nconst b = 2;\n```'}
        characterNames={[]}
        excludeNames={[]}
      />,
    );

    selectRange({ startText: 'const a = 1;', startOffset: 0, endOffset: 'const a = 1;'.length });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('```ts\nconst a = 1;\n```');
  });

  it('copies template syntax verbatim while keeping authored code fences', () => {
    const directive = '@@if getvar("地点")';
    const example = '<%= example %>';
    const source = [directive, '', '地点 <%= name %>', '', '```ejs-template', example, '```'].join('\n');
    render(<MarkdownSection value={source} characterNames={[]} excludeNames={[]} />);
    for (const disclosure of screen.getAllByRole<HTMLDetailsElement>('group')) disclosure.open = true;

    selectRange({
      startText: directive, startOffset: 0,
      endText: example, endOffset: example.length,
    });
    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe(source);
  });

  it('does not copy generated term links as explicit markdown links', () => {
    render(
      <MarkdownSection
        value="相关设定：境界"
        characterNames={[]}
        excludeNames={[]}
        loreLinks={[
          {
            terms: ['境界'],
            href: '/v52/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
          },
        ]}
      />,
    );

    expect(screen.getByRole('link', { name: '境界' })).toBeInTheDocument();

    selectRange({ startText: '境界', startOffset: 0, endOffset: 2 });

    expect(copyFromMarkdownSection().clipboard.get('text/plain')).toBe('境界');
  });

  it('falls back to default copy when the selection leaves the markdown section', () => {
    render(
      <>
        <MarkdownSection
          value="正文内容"
          characterNames={[]}
          excludeNames={[]}
        />
        <p>外部内容</p>
      </>,
    );

    selectRange({
      startText: '正文内容',
      startOffset: 0,
      endText: '外部内容',
      endOffset: 2,
    });
    const { clipboard, event } = copyFromMarkdownSection();

    expect(event.defaultPrevented).toBe(false);
    expect(clipboard.size).toBe(0);
  });

  it('falls back to default copy for collapsed selections', () => {
    render(
      <MarkdownSection
        value="正文内容"
        characterNames={[]}
        excludeNames={[]}
      />,
    );

    const { node, matchOffset } = findTextNode(document.body, '正文内容');
    const range = document.createRange();
    range.setStart(node, matchOffset + 1);
    range.collapse(true);
    const selection = window.getSelection();
    if (!selection) throw new Error('Expected selection API');
    selection.removeAllRanges();
    selection.addRange(range);

    const { clipboard, event } = copyFromMarkdownSection();

    expect(event.defaultPrevented).toBe(false);
    expect(clipboard.size).toBe(0);
  });
});
